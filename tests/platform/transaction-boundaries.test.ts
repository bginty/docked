import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";
import type { Sql } from "postgres";
import {
  assertAppleReviewAccess,
  assertAppleReviewRole,
} from "../../src/server/apple-review-access";

async function sources(directory: string): Promise<string[]> {
  return (
    await Promise.all(
      (await readdir(directory, { withFileTypes: true })).map((e) =>
        e.isDirectory()
          ? sources(path.join(directory, e.name))
          : e.name.endsWith(".ts")
            ? [path.join(directory, e.name)]
            : [],
      ),
    )
  ).flat();
}
function calls(root: ts.Node) {
  const result: ts.CallExpression[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) result.push(node);
    ts.forEachChild(node, visit);
  };
  visit(root);
  return result;
}
// The reviewer holds a sandbox transaction while checking the signed-in
// session on the app pool. Never permit a second acquisition of either pool.
function isReviewerSessionRead(
  source: ts.SourceFile,
  transaction: ts.CallExpression,
  inner: ts.CallExpression,
) {
  const access = inner.parent;
  const callback = transaction.arguments[0];
  if (
    source.fileName !== "src/server/member-apple-review.ts" ||
    transaction.expression.getText(source) !==
      "reviewPool(grant.database).begin" ||
    !callback ||
    !ts.isArrowFunction(callback) ||
    !ts.isBlock(callback.body) ||
    callback.parameters[0]?.getText(source) !== "tx" ||
    !ts.isCallExpression(access) ||
    access.expression.getText(source) !== "assertAppleReviewAccess" ||
    access.arguments[0] !== inner ||
    inner.getText(source) !== "db()" ||
    access.arguments[1]?.getText(source) !== "tx as unknown as Sql" ||
    !ts.isAwaitExpression(access.parent) ||
    access.parent.parent !== callback.body.statements[1]
  )
    return false;
  const owner = ts.findAncestor(transaction, ts.isFunctionDeclaration);
  return (
    owner?.name?.text === "withApplePreviewPacks" &&
    callback.body.statements[0].getText(source) ===
      "await assertAppleReviewRole(tx as unknown as Sql);" &&
    callback.body.statements[2]?.getText(source) ===
      "return { result: await operation() };"
  );
}

test("server transaction callbacks never reacquire global DB, identity, policy or analytics connections", async () => {
  const findings: string[] = [];
  let reviewerSessionReads = 0;
  const globalHelpers = new Set([
    "db",
    "reviewPool",
    "rateLimit",
    "rateLimitStatus",
    "identity",
    "requireIdentity",
    "requireRole",
    "authClient",
    "regionAccess",
    "communityAccess",
    "requireCommunityAccess",
    "recordAnalytics",
    "previewCommunityPolicy",
  ]);
  for (const file of [
    ...(await sources("src/server")),
    ...(await sources("src/app/api")),
  ]) {
    const source = ts.createSourceFile(
      file,
      await readFile(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    for (const call of calls(source)) {
      const name = ts.isIdentifier(call.expression)
        ? call.expression.text
        : ts.isPropertyAccessExpression(call.expression)
          ? call.expression.name.text
          : "";
      if (
        !["begin", "withCommunityActor", "reservedTransaction"].includes(name)
      )
        continue;
      for (const callback of call.arguments.filter(
        (a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a),
      )) {
        for (const inner of calls(callback)) {
          if (
            ts.isIdentifier(inner.expression) &&
            globalHelpers.has(inner.expression.text)
          ) {
            if (isReviewerSessionRead(source, call, inner)) {
              reviewerSessionReads++;
              continue;
            }
            const line =
              source.getLineAndCharacterOfPosition(inner.getStart()).line + 1;
            findings.push(`${file}:${line} ${inner.expression.text}`);
          }
        }
      }
    }
  }
  assert.deepEqual(
    findings,
    [],
    "pool max=1 would self-deadlock; pass the current transaction or consume durable budgets before beginning it",
  );
  assert.equal(
    reviewerSessionReads,
    1,
    "review changes to the cross-pool read",
  );
  const [review, transport, main] = await Promise.all(
    ["member-apple-review", "apple-review-transport", "db"].map((name) =>
      readFile(path.join("src/server", name + ".ts"), "utf8"),
    ),
  );
  assert.match(review, /reviewPool,?\s*\} from "\.\/apple-review-transport"/);
  assert.match(review, /import \{ db, rateLimit \} from "\.\/db"/);
  assert.match(review, /if \(!appleFullPreview\(process.env\)\)\s*throw Error/);
  assert.match(
    transport,
    /function reviewPool\(database: string\) \{\s*return \(pool \?\?= postgres\(database,/,
  );
  assert.match(
    main,
    /function db\(\)[\s\S]+?const raw = postgres\(process.env.DATABASE_URL,/,
  );
});

test("Apple review requires a restricted sandbox role and independent session and control reads", async () => {
  const role = {
    name: "docked_apple_review",
    privileged: false,
    customer_access: false,
  };
  const roleQuery = (row: typeof role) => (async () => [row]) as unknown as Sql;
  await assertAppleReviewRole(roleQuery(role));
  for (const change of [
    { name: "docked_app" },
    { privileged: true },
    { customer_access: true },
  ])
    await assert.rejects(
      assertAppleReviewRole(roleQuery({ ...role, ...change })),
      /Dedicated Apple Sandbox role/,
    );

  const actor = {
    member: "member",
    email: "review@example.invalid",
    session: "session",
    purpose: "app-review",
    deployment: "preview",
    terms: "terms",
    privacy: "privacy",
  };
  for (const [session, control] of [
    [true, true],
    [false, true],
    [true, false],
    [false, false],
  ]) {
    const reads: string[] = [];
    const app = Object.assign(
      async (query: TemplateStringsArray, ...args: string[]) => {
        reads.push("app");
        assert.match(query.join("?"), /from public\.profiles/);
        assert.deepEqual(args.slice(2), [
          actor.session,
          actor.member,
          actor.terms,
          actor.privacy,
          actor.email,
        ]);
        return session ? [{}] : [];
      },
      { unsafe: (relation: string) => relation },
    );
    const sandbox = async (query: TemplateStringsArray, ...args: string[]) => {
      reads.push("sandbox");
      assert.match(
        query.join("?"),
        /from apple_review_sandbox\.control[\s\S]+for share$/,
      );
      assert.deepEqual(args, [actor.member, actor.purpose, actor.deployment]);
      return control ? [{}] : [];
    };
    const access = assertAppleReviewAccess(
      app as unknown as Sql,
      sandbox as unknown as Sql,
      actor,
    );
    if (session && control) await access;
    else await assert.rejects(access, /Sandbox reviewer denied/);
    assert.deepEqual(reads, ["app", "sandbox"]);
  }
});

test("notification actions retain explicit per-user limits on their transaction boundary", async () => {
  for (const [file, functionName, scope, limit] of [
    [
      "src/server/community-social.ts",
      "mutateCommunityNotifications",
      "social:notifications",
      30,
    ],
  ] as const) {
    const source = ts.createSourceFile(
      file,
      await readFile(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    const fn = source.statements.find(
      (n) => ts.isFunctionDeclaration(n) && n.name?.text === functionName,
    );
    assert.ok(fn, functionName);
    const invocation = calls(fn).find(
      (c) =>
        ts.isIdentifier(c.expression) &&
        c.expression.text === "withCommunityActor",
    );
    assert.ok(
      invocation && invocation.arguments.length === 4,
      `${functionName} must retain a durable budget`,
    );
    const budget = invocation.arguments[3];
    assert.ok(ts.isObjectLiteralExpression(budget));
    const values = Object.fromEntries(
      budget.properties
        .filter(ts.isPropertyAssignment)
        .map((p) => [p.name.getText(source), p.initializer.getText(source)]),
    );
    assert.equal(values.scope, JSON.stringify(scope));
    assert.equal(values.limit, String(limit));
  }
});
