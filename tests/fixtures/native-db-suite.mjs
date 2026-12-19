// Test-only local PostgreSQL runner. See tests/fixtures/native-db-suite.md.
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";

const runtime = resolve(
  process.env.DOCKED_LOCAL_PG_MODULE ??
    "tmp/free-play-postgres-runtime/node_modules/embedded-postgres",
);
if (JSON.parse(readFileSync(resolve(runtime, "package.json"), "utf8")).version !== "17.10.0-beta.17")
  throw Error("Pinned local PostgreSQL runtime required");
const { default: EmbeddedPostgres } = await import(
  pathToFileURL(resolve(runtime, "dist/index.js")).href
);
const run = (cmd, args, env, stdio = "inherit") =>
  new Promise((ready, reject) => {
    const child = spawn(cmd, args, { windowsHide: true, stdio, env });
    child.once("error", reject);
    child.once("close", (code) => ready(code ?? 1));
  });

const windows = process.platform === "win32";
const clusters = [];

// Role definitions are cluster-wide. A distinct database per test alone cannot
// exercise migrations that intentionally reject a pre-existing runtime role.
async function startCluster() {
  const socket = createServer();
  await new Promise((ready, reject) => {
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", ready);
  });
  const port = socket.address().port;
  await new Promise((ready) => socket.close(ready));
  const password = randomBytes(32).toString("hex");
  const directory = resolve("tmp", "db-test-" + randomBytes(12).toString("hex"));
  const pg = new EmbeddedPostgres({
    databaseDir: directory,
    user: "postgres",
    password,
    port,
    persistent: true,
    createPostgresUser: false,
    authMethod: "scram-sha-256",
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    postgresFlags: ["-h", "127.0.0.1"],
    onLog: () => {},
    onError: () => {},
  });
  await pg.initialise();
  await pg.start();
  clusters.push({ pg, directory });
  const database = "docked_free_play_test_" + Date.now();
  await pg.createDatabase(database);
  const url = new URL("postgres://127.0.0.1:" + port + "/" + database);
  url.username = "postgres";
  url.password = password;
  return url.href;
}

async function stopCluster({ pg, directory }) {
  if (!windows) return pg.stop();
  const stop = await run(
    resolve(dirname(runtime), "@embedded-postgres/windows-x64/native/bin/pg_ctl.exe"),
    ["-D", directory, "-m", "fast", "-w", "-t", "30", "stop"],
    process.env,
    "ignore",
  );
  if (stop !== 0) throw Error("Could not stop disposable PostgreSQL");
  pg.process = undefined;
}

const mode = process.argv[2];
if (process.argv.length > 3 || (mode && !["--focused-native", "--validate"].includes(mode)))
  throw Error("Use no argument, --focused-native, or --validate");
let code = 1;
try {
  const env = { ...process.env };
  delete env.AUSTRALIAN_SALARY_TEST_DB;
  delete env.PREMIUM_MEMBER_TEST_DB;
  env.COMMERCIAL_RECEIPTS_TEST_DB = await startCluster();
  env.COMMERCIAL_MARKET_TEST_DB = await startCluster();
  env.COMMERCIAL_COLLECTION_TEST_DB = await startCluster();
  if (mode === "--focused-native") {
    code = await run(process.execPath, [
      "node_modules/tsx/dist/cli.mjs", "--test", "--test-concurrency=2",
      "tests/database/affordable-credit-products.test.ts",
      "tests/database/commercial-marketplace.test.ts",
      "tests/database/commercial-preserved-collection.test.ts",
    ], env);
  } else {
    const script = mode === "--validate" ? "validate" : "db:test";
    code = windows
      ? await run(process.env.ComSpec || "cmd.exe", ["/d", "/c", "npm.cmd", "run", script], env)
      : await run("npm", ["run", script], env);
  }
} finally {
  const stopped = await Promise.allSettled(clusters.map(stopCluster));
  if (stopped.some((result) => result.status === "rejected"))
    throw Error("Could not stop all disposable PostgreSQL clusters");
}
// The pinned runtime hooks beforeExit with code 0. Preserve npm's actual status.
process.exit(code);
