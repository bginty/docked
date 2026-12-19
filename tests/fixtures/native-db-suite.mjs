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
const run = (cmd, args, env, stdio = "inherit") =>
  new Promise((ready, reject) => {
    const child = spawn(cmd, args, { windowsHide: true, stdio, env });
    child.once("error", reject);
    child.once("close", (code) => ready(code ?? 1));
  });

const windows = process.platform === "win32";
let started = false;
let code = 1;
try {
  await pg.initialise();
  await pg.start();
  started = true;
  const database = "docked_free_play_test_" + Date.now();
  await pg.createDatabase(database);
  const url = new URL("postgres://127.0.0.1:" + port + "/" + database);
  url.username = "postgres";
  url.password = password;
  const env = { ...process.env, COMMERCIAL_GAMEPLAY_TEST_DB: url.href };
  delete env.AUSTRALIAN_SALARY_TEST_DB;
  delete env.PREMIUM_MEMBER_TEST_DB;
  if (process.argv.includes("--focused-native")) {
    code = await run(process.execPath, [
      "node_modules/tsx/dist/cli.mjs", "--test", "--test-concurrency=2",
      "tests/database/affordable-credit-products.test.ts",
      "tests/database/commercial-marketplace.test.ts",
      "tests/database/commercial-preserved-collection.test.ts",
    ], env);
  } else {
    code = windows
      ? await run(process.env.ComSpec || "cmd.exe", ["/d", "/c", "npm.cmd", "run", "db:test"], env)
      : await run("npm", ["run", "db:test"], env);
  }
} finally {
  if (started && windows) {
    // Use pg_ctl as in scripts/commercial-local-postgres.mjs on Windows.
    const stop = await run(
      resolve(dirname(runtime), "@embedded-postgres/windows-x64/native/bin/pg_ctl.exe"),
      ["-D", directory, "-m", "fast", "-w", "-t", "30", "stop"],
      process.env,
      "ignore",
    );
    if (stop !== 0) throw Error("Could not stop disposable PostgreSQL");
    pg.process = undefined;
  } else if (started) {
    await pg.stop();
  }
}
process.exitCode = code;
