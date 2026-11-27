"""Build the single 2026 import from local, completed regular-season records.

Arguments: source directory, catalogue CSV, verified NFL GSIS crosswalk JSON,
output directory. AFL parsing uses Beautiful Soup. All joins are checked before
writing the publication. Existing season values are never copied forward.
"""
import csv
import hashlib
import json
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from decimal import Decimal, ROUND_FLOOR, ROUND_HALF_UP
from pathlib import Path
from bs4 import BeautifulSoup

source, catalogue_path, nfl_ids_path, output = map(Path, sys.argv[1:])
output.mkdir(parents=True, exist_ok=True)

def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))

def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as file:
        return list(csv.DictReader(file))

def mean(total, games):
    return float((Decimal(total) / games).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))

def nfl_average(centipoints, games):
    # Match the existing app's Math.round(totalCentipoints / appearances),
    # including its tie rule for negative half-centipoints.
    rounded = (Decimal(centipoints) / games + Decimal("0.5")).to_integral_value(rounding=ROUND_FLOOR)
    return float(rounded / 100)

def norm(value):
    return "".join(c for c in unicodedata.normalize("NFKD", value.casefold()) if c.isalnum())

def entry(total_score, games, stats):
    return {"averageScore": mean(total_score, games), "finalAppearances": games,
            "stats": {key: mean(total, games) for key, total in stats.items()}}

def afl_rows(table):
    columns = [c.get_text(strip=True) for c in table.select("thead tr")[-1].find_all(["td", "th"])]
    for row in table.select("tbody tr"):
        cells = row.find_all("td", recursive=False)
        link = row.select_one('a[href*="players/"]')
        assert link and len(cells) == len(columns)
        last, first = link.get_text(strip=True).split(", ", 1)
        yield link["href"].split("players/")[-1], f"{first} {last}", dict(zip(columns, (c.get_text(strip=True) for c in cells)))

def afl_records():
    keys = dict(kicks="KI", marks="MK", handballs="HB", disposals="DI", goals="GL",
                behinds="BH", hitouts="HO", tackles="TK", freesFor="FF", freesAgainst="FA")
    # Published AFL Fantasy Classic event values, applied to unrounded season totals.
    weights = dict(kicks=3, handballs=2, marks=3, tackles=4, goals=6, behinds=1,
                   hitouts=1, freesFor=1, freesAgainst=-3)
    html = (source / "aflseas.html").read_text(encoding="latin1")
    reg, finals = re.split(r"<b>Finals(?:</b>)?</td>", html, flags=re.I)
    match_ids = r'\.\./stats/games/2026/(\d+\.html)'
    assert len(set(re.findall(match_ids, reg))) == 207
    final_ids = set(re.findall(match_ids, finals))
    assert len(final_ids) == 11
    season = BeautifulSoup((source / "afl.html").read_bytes(), "html.parser")
    players = {}
    for pid, name, row in afl_rows(season.select_one("table.sortable")):
        assert pid not in players
        players[pid] = [name, int(row["GM"]), {k: int(row[v] or 0) for k, v in keys.items()}]
    for game in sorted(final_ids):
        page = BeautifulSoup((source / ("final-" + game)).read_bytes(), "html.parser")
        teams = [t for t in page.select("table") if t.thead and t.select_one('tbody a[href*="players/"]')
                 and "KI" in [c.get_text(strip=True) for c in t.select("thead tr")[-1].find_all("th")]]
        assert len(teams) == 2
        for table in teams:
            appearances = list(afl_rows(table))
            assert len({p[0] for p in appearances}) == len(appearances) == 23
            for pid, _, row in appearances:
                players[pid][1] -= 1
                for k, v in keys.items():
                    players[pid][2][k] -= int(row[v] or 0)
    assert sum(p[1] for p in players.values()) == 207 * 46
    by_name = defaultdict(list)
    for pid, (name, games, stats) in players.items():
        assert 0 <= games <= 23 and min(stats.values()) >= 0
        assert stats["disposals"] == stats["kicks"] + stats["handballs"]
        if games:
            key = pid if name == "Bailey Williams" else norm(name)
            by_name[key].append(entry(sum(stats[k] * v for k, v in weights.items()), games, stats))
    return by_name

def nrl_records():
    official = read_json(source / "nrl-current.json")
    archive = read_json(source / "nrl-archive.json")
    def scores(players):
        return {p["id"]: p["stats"].get("scores") for p in players}
    assert scores(official) == scores(archive)
    schedule = {int("2026" + str(g["id"])): r["id"] for r in read_json(source / "nrl-teams.json")
                if r["status"] == "complete" and not r["is_final"] for g in r["matches"] if g["status"] == "complete"}
    observed, boxes = set(), {}
    for file in sorted((source / "nrl-matches").glob("*.json")):
        game = read_json(file)
        match, rd = int(game["matchId"]), int(game["roundNumber"])
        assert match not in observed and schedule[match] == rd and game["startTime"].startswith("2026")
        observed.add(match)
        for p in game["players"]:
            key = (p["playerId"], rd)
            assert key not in boxes
            boxes[key] = p
    assert observed == set(schedule) and len(observed) == 204
    keys = dict(runMetres="allRunMetres", tackles="tacklesMade", tries="tries", lineBreaks="lineBreaks",
                tryAssists="tryAssists", tackleBreaks="tackleBreaks", offloads="offloads")
    corrections = 0
    names = defaultdict(list)
    for p in official:
        s = p["stats"]
        per_round = s.get("scores") or {}
        n = s.get("games_played") or 0
        assert n == len(per_round) and sum(per_round.values()) == (s.get("total_points") or 0)
        if not n:
            continue
        lines = [boxes[p["id"], int(rd)] for rd in per_round]
        corrections += sum(box["fantasyPointsTotal"] != points for box, points in zip(lines, per_round.values()))
        totals = {k: sum(line[v] for line in lines) for k, v in keys.items() if all(line[v] is not None for line in lines)}
        if all(line["conversions"] is not None and line["penaltyGoals"] is not None for line in lines):
            totals["goals"] = sum(line["conversions"] + line["penaltyGoals"] for line in lines)
        names[norm(p["first_name"] + " " + p["last_name"])].append(entry(s["total_points"], n, totals))
    print("NRL match-centre / final fantasy round-score differences:", corrections)
    return names

def nfl_records():
    # Use the last full week for which the score and snap sources both cover every game.
    cutoff = 11
    schedule = {r["game_id"] for r in read_csv(source / "games.csv") if r["season"] == "2026"
                and r["game_type"] == "REG" and int(r["week"]) <= cutoff and r["result"] != ""}
    weekly = [r for r in read_csv(source / "nflweek.csv") if r["season_type"] == "REG" and r["season"] == "2026"]
    snaps = [r for r in read_csv(source / "nflsnaps.csv") if r["season"] == "2026" and r["game_type"] == "REG"
             and int(r["week"]) <= cutoff]
    assert schedule == {r["game_id"] for r in weekly if int(r["week"]) <= cutoff} == {r["game_id"] for r in snaps}
    assert len(schedule) == 163
    positions = {"QB","RB","TE","WR"}
    directory = read_csv(source / "nflplayers.csv")
    pfr = {r["pfr_id"]: r["gsis_id"] for r in directory if r["pfr_id"] and r["gsis_id"]}
    assert len(pfr) == sum(bool(r["pfr_id"] and r["gsis_id"]) for r in directory)
    by_game = defaultdict(dict)
    appeared = defaultdict(set)
    for r in weekly:
        pid, game = r["player_id"], r["game_id"]
        assert game not in by_game[pid]
        by_game[pid][game] = r
        if game in schedule:
            appeared[pid].add(game)
    for r in snaps:
        if any(int(r[k]) > 0 for k in ["offense_snaps","defense_snaps","st_snaps"]) and r["pfr_player_id"] in pfr:
            appeared[pfr[r["pfr_player_id"]]].add(r["game_id"])
    keys = dict(passing_yards="passing_yards", passing_attempts="attempts", passing_completions="completions",
                passing_touchdowns="passing_tds", interceptions_thrown="passing_interceptions", rushing_attempts="carries",
                rushing_yards="rushing_yards", rushing_touchdowns="rushing_tds", receptions="receptions",
                receiving_targets="targets", receiving_yards="receiving_yards", receiving_touchdowns="receiving_tds")
    weights = dict(passing_yards=4, passing_tds=400, passing_interceptions=-200, passing_2pt_conversions=200,
                   rushing_yards=10, rushing_tds=600, rushing_2pt_conversions=200, receiving_yards=10, receptions=100,
                   receiving_tds=600, receiving_2pt_conversions=200, fumbles_lost_total=-200)
    season = {r["player_id"]: r for r in read_csv(source / "nflreg.csv") if r["season"] == "2026" and r["season_type"] == "REG"}
    ids = read_json(nfl_ids_path)
    result, downloadable = {}, []
    mapped = set(pfr.values())
    for player in ids:
        pid, key = player["upstream"], player["player_id"]
        if player["position"] not in positions or not appeared[pid] or pid not in mapped:
            continue
        games = len(appeared[pid])
        whole = by_game[pid]
        fields = set(weights) | set(keys.values())
        for field in fields:
            total = sum(int(r[field]) for r in whole.values())
            assert total == (int(season[pid][field]) if pid in season else 0), (pid,field)
        totals = {field: sum(int(r[field]) for game, r in whole.items() if game in schedule) for field in fields}
        points = sum(totals[k] * v for k, v in weights.items())
        stats = {k: mean(totals[field], games) for k,field in keys.items()}
        assert key not in result
        result[key] = {"baseCentipoints":points,"finalAppearances":games,"stats":stats}
        downloadable.append({"gsis_id":pid,"season":2026,"through_week":cutoff,"regular_season_appearances":games,
                             "base_centipoints":points,**{"avg_"+k:v for k,v in stats.items()}})
    write_csv(output / "nfl-2026.csv", list(downloadable[0]), sorted(downloadable,key=lambda r:r["gsis_id"]))
    return result

def write_csv(path, fields, rows):
    with path.open("w", newline="", encoding="utf8") as f:
        writer = csv.DictWriter(f, fields, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)

roster = read_csv(catalogue_path)
expected = {"afl":"e3d6f6067d6438c278482711a379fb51","nrl":"f501d3e0a6f809d9bfdef5e7fe2d61e4","nfl":"b2f94cb0ac2a0f8f319589213873e4ce"}
for sport, checksum in expected.items():
    ids = sorted(r["player_id"] for r in roster if r["sport"] == sport)
    assert len(ids) == len(set(ids)) and hashlib.md5(",".join(ids).encode()).hexdigest() == checksum
aliases = {"cameronmackenzie":"cammackenzie","cameronrayner":"camrayner","edallan":"edwardallan",
           "harrisonjones":"harryjones","harrisonpetty":"harrypetty","lachiegulbin":"lachlangulbin",
           "mattcottrell":"matthewcottrell","matthewroberts":"mattroberts","mauriceriolijr":"mauricerioli",
           "mitchelllewis":"mitchlewis","olliedempsey":"oliverdempsey","ollieflorent":"oliverflorent",
           "clintgutherson":"clintongutherson","kliro":"kayaliro","nichohynes":"nicholashynes","samhughes":"samuelhughes",
           "suafaalogo":"sualauvifaalogo","tomcant":"thomascant","tomduffy":"thomasduffy","tomjenkins":"thomasjenkins",
           "bradenuele":"bradenhamlinuele"}
names = {"afl":afl_records(), "nrl":nrl_records()}
known = {sport:{} for sport in expected}
known["nfl"] = nfl_records()
dups = Counter((r["sport"], norm(r["player_name"])) for r in roster)
claimed = set()
for r in roster:
    sport, key = r["sport"], norm(r["player_name"])
    if sport == "nfl":
        continue
    if r["player_id"] == "1bd689eb-42db-4083-a58c-4e63f34462e4":
        # Q141800493's stored profileSource is Aston_Warwick. Match the NRL
        # Roosters player while preserving the issued card's display name.
        assert sport == "nrl" and r["team"] == "Sydney Roosters" and key == "ashtonwarwick"
        key = "astonwarwick"
    elif sport == "afl" and key == "baileywilliams":
        key = {"Western Bulldogs":"B/Bailey_Williams0.html","West Coast":"B/Bailey_Williams1.html"}[r["team"]]
    elif dups[sport,key] != 1:
        continue
    records = names[sport]
    if key not in records:
        key = aliases.get(key,key)
    if len(records.get(key, [])) == 1:
        assert (sport,key) not in claimed
        claimed.add((sport,key))
        known[sport][r["player_id"]] = records[key][0]
references = {"afl":"AFL Tables 2026 home-and-away totals; AFL Fantasy Classic scoring weights",
              "nfl":"nflverse regular-season statistics and positive snap counts through week 11; Docked full PPR",
              "nrl":"NRL Fantasy 2026 R1–27 final scores and NRL match centres for the same appearances"}
datasets = [{"sport":sport,"season":2026,"sourceReference":references[sport],
             "publicDisplayApproval":"Founder-requested offline season statistics update; sources credited on /roster-sources",
             "players":dict(sorted(known[sport].items()))} for sport in ["nfl","afl","nrl"]]
(output/"public-player-averages.json").write_text(json.dumps({"datasets":datasets},indent=2,ensure_ascii=False)+"\n", encoding="utf8")
rows = []
for r in roster:
    row = {k:r[k] for k in ["sport","player_id","player_name","position","team"]}
    row["season"] = 2026
    p = known[r["sport"]].get(r["player_id"])
    if p:
        row.update(appearances=p["finalAppearances"],average_score=p.get("averageScore") if "averageScore" in p
                   else nfl_average(p["baseCentipoints"],p["finalAppearances"]),source_reference=references[r["sport"]], **p["stats"])
    rows.append(row)
write_csv(output/"Docked-2026-season-averages.csv", list(roster[0]), rows)
print("Verified player coverage:", {s:len(d) for s,d in known.items()})
