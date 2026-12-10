// Check official club matchups and UTC kickoffs before release and before each round.
// --update refreshes only the local reviewable SQL file. This tool has no database access.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
const operation = new URL("./gridiron-2026-verified-club-kickoffs.sql", import.meta.url);
const previous = await readFile(operation, "utf8");
const all = [];
for (const week of [14, 15, 16, 17, 18]) {
  const url = "https://www.nfl.com/schedules/2026/by-week/week-" + week;
  const response = await fetch(url, { signal: AbortSignal.timeout(25000) });
  assert(response.ok, url + " HTTP " + response.status);
  const html = await response.text();
  const games = new Map();
  function visit(value) {
    if (!value || typeof value !== "object") return;
    if (value.week === week && value.season === 2026 && value.seasonType === "REG" &&
        value.homeTeam && value.awayTeam && Object.hasOwn(value, "hideCategory")) {
      const club = team => {
        const value = team.currentLogo.split("/").pop();
        assert(/^[A-Z]{2,3}$/.test(value));
        return value === "AZ" ? "ARI" : value === "LA" ? "LAR" : value;
      };
      assert(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value.id));
      assert(value.time === null || /^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value.time));
      games.set(value.id, [week, value.id, club(value.awayTeam), club(value.homeTeam), value.time]);
    }
    for (const item of Object.values(value)) visit(item);
  }
  for (const chunk of html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) {
    for (const line of JSON.parse(chunk[1]).split("\n")) {
      let data;
      try { data = JSON.parse(line.slice(line.indexOf(":") + 1)); } catch { continue; }
      visit(data);
    }
  }
  const rows = [...games.values()];
  assert.equal(rows.length, week === 14 ? 15 : 16, "Incomplete Week " + week);
  assert.equal(new Set(rows.flatMap(row => row.slice(2,4))).size, rows.length * 2, "Duplicate team");
  all.push(...rows);
}
const values = all.map(([w,id,away,home,time]) =>
  " (" + w + ",'" + id + "'::uuid,'" + away + "','" + home + "'," +
    (time ? "'" + time + "'::timestamptz" : "null::timestamptz") + ")").join(",\n");
const start = "insert into nfl_fixture_import values\n";
const normalised = previous.replaceAll("\r\n", "\n");
const from = normalised.indexOf(start), to = normalised.indexOf(";\n", from);
assert(from >= 0 && to > from);
const result = normalised.slice(0, from + start.length) + values + normalised.slice(to);
if (process.argv.includes("--update")) await writeFile(operation, result);
else assert.equal(result === normalised, true, "Official fixtures changed. Run with --update and review the SQL diff.");
console.log(all.length + " official matchups, " + all.filter(row => row[4]).length + " confirmed kickoffs.");
