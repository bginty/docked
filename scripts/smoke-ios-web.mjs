// Exercise the built web app on loopback without any account, store, or database credentials.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { setTimeout as pause } from "node:timers/promises";

const require = createRequire(import.meta.url);
for (const envFile of [
  ".env",
  ".env.local",
  ".env.production",
  ".env.production.local",
])
  assert(!existsSync(envFile), "Use a clean worktree without " + envFile);
assert(existsSync(".next/BUILD_ID"), "Run the production web build first");
const probe = createServer();
await new Promise((done, fail) =>
  probe.once("error", fail).listen(0, "127.0.0.1", done),
);
const port = probe.address().port;
await new Promise((done) => probe.close(done));
const env = { NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1" };
for (const key of ["PATH", "SystemRoot", "WINDIR", "TMP", "TEMP", "TMPDIR"])
  if (process.env[key]) env[key] = process.env[key];
const child = spawn(
  process.execPath,
  [
    require.resolve("next/dist/bin/next"),
    "start",
    "-H",
    "127.0.0.1",
    "-p",
    String(port),
  ],
  { env, stdio: "inherit", windowsHide: true },
);
const base = "http://127.0.0.1:" + port;
const get = (path) =>
  fetch(base + path, { redirect: "manual", signal: AbortSignal.timeout(8000) });
try {
  let aasa;
  for (let i = 0; i < 120; i++) {
    assert.equal(
      child.exitCode,
      null,
      "Server stopped before serving the build",
    );
    try {
      aasa = await get("/.well-known/apple-app-site-association");
      break;
    } catch {
      await pause(250);
    }
  }
  assert.equal(aasa?.status, 200);
  assert.deepEqual(await aasa.json(), { applinks: { details: [] } });
  assert.equal(aasa.headers.get("set-cookie"), null);
  for (const [path, heading] of [
    ["/privacy", "How Docked handles App Store purchases"],
    ["/refund-policy", "App Store purchases and refunds"],
  ]) {
    const apple = await get(path + "?store=apple");
    assert.equal(apple.status, 200);
    assert(
      (await apple.text()).includes(heading),
      "Missing App Store wording at " + path,
    );
    const ordinary = await get(path);
    assert.equal(ordinary.status, 200);
    assert(!(await ordinary.text()).includes('id="apple-purchase-notice"'));
  }
  const purchase = await get("/api/store/apple/commercial");
  assert.equal(purchase.status, 503);
  assert.match(purchase.headers.get("cache-control") ?? "", /no-store/);
  const worker = await get("/api/store/apple/scheduled");
  assert(
    [401, 403].includes(worker.status),
    "Scheduler must require authentication",
  );
  console.log(
    "PASS: public association, four policy reads, closed checkout and authenticated scheduler",
  );
} finally {
  child.kill();
}
