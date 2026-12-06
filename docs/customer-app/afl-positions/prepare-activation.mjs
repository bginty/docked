import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function activationSQL() {
  const local = (name) =>
    readFileSync(new URL(name, import.meta.url), "utf8").trim();
  return [
    "BEGIN;",
    "SET LOCAL lock_timeout='2s';",
    "SET LOCAL statement_timeout='15s';",
    "LOCK TABLE public_gameplay.personal_teams, beta_fantasy.round_drafts, beta_fantasy.team_rollovers, beta_fantasy.entries, beta_fantasy.competitions IN SHARE MODE;",
    "CREATE TEMP TABLE reviewed_team_impact ON COMMIT DROP AS",
    local("impact.sql"),
    local("activate-data.sql"),
    "COMMIT;",
  ].join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.stdout.write(activationSQL() + "\n");
}
