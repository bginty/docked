import { cp, readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
// A checkout nested inside another npm project can have a nested Next output root.
const root = path.resolve(".next/standalone");
const { relativeAppDir = "" } = JSON.parse(
  await readFile(".next/required-server-files.json", "utf8"),
);
const app = path.resolve(root, relativeAppDir);
if (app !== root && !app.startsWith(root + path.sep))
  throw new Error("Invalid standalone app path");
// Next standalone output needs its static assets copied beside the server.
await cp("public", path.join(app, "public"), { recursive: true });
await cp(".next/static", path.join(app, ".next/static"), { recursive: true });
const child = spawn(
  process.execPath,
  [path.join(app, "server.js")],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      HOSTNAME: "127.0.0.1",
      PORT: process.env.PORT ?? "3000",
    },
  },
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => child.kill(signal));
child.on("error", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code ?? 0;
});
