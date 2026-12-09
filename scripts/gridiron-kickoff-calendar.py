"""Prepare a verified NFL round calendar. Outputs data only; never contacts Docked."""
import argparse
import csv
import gzip
import hashlib
import io
import json
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

CLUBS = set("ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAX KC LAC LAR LV MIA MIN NE NO NYG NYJ PHI PIT SEA SF TB TEN WAS".split())
ALIASES = {"AZ": "ARI", "LA": "LAR", "JAC": "JAX", "WSH": "WAS"}
SCHEDULE = "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv"
ROSTER = "https://github.com/nflverse/nflverse-data/releases/download/rosters/roster_{year}.csv.gz"


def club(value):
    value = ALIASES.get(value, value)
    if value not in CLUBS:
        raise ValueError(f"Unknown NFL club {value}")
    return value


def fetch(url):
    with urlopen(Request(url, headers={"User-Agent": "Docked scheduled kickoff verification"}), timeout=30) as response:
        body = response.read(8_000_001)
        if len(body) > 8_000_000:
            raise ValueError("Source exceeds size limit")
        return body


def official_fixtures(body, year, week):
    text = body.decode().replace(r'\"', '"')
    decoder = json.JSONDecoder()
    result = set()
    for marker in re.finditer(r'\{"id":"[a-f0-9-]+","homeTeam":\{"id":', text):
        obj, _ = decoder.raw_decode(text[marker.start():])
        if obj.get("season") != year or obj.get("week") != week or obj.get("seasonType") != "REG":
            continue
        home = club(obj["homeTeam"]["currentLogo"].rsplit("/", 1)[1])
        away = club(obj["awayTeam"]["currentLogo"].rsplit("/", 1)[1])
        when = datetime.fromisoformat(obj["time"].replace("Z", "+00:00")).astimezone(timezone.utc)
        result.add((away, home, when))
    return result


def build_calendar(year, week, games, roster, official):
    rows = [r for r in csv.DictReader(io.StringIO(games.decode())) if r["game_type"] == "REG" and
            r["season"] == str(year) and r["week"] == str(week)]
    fixtures = {}
    teams = {}
    for row in rows:
        away, home = club(row["away_team"]), club(row["home_team"])
        local = datetime.strptime(row["gameday"]+" "+row["gametime"], "%Y-%m-%d %H:%M").replace(tzinfo=ZoneInfo("America/New_York"))
        utc = local.astimezone(timezone.utc)
        if away == home or away in teams or home in teams:
            raise ValueError("Duplicate club in round calendar")
        key = (away, home, utc)
        fixtures[key] = row["game_id"]
        game = {"game": row["game_id"], "kickoff": utc.isoformat()}
        teams.update({away: game, home: game})
    league = official_fixtures(official, year, week)
    if not 12 <= len(rows) <= 16 or set(fixtures) != league:
        raise ValueError(f"Round {week} fixture mismatch. NFL-only {league - set(fixtures)}; nflverse-only {set(fixtures) - league}")
    last = max(t for _, _, t in fixtures)
    for bye in sorted(CLUBS - teams.keys()):
        teams[bye] = {"game": None, "kickoff": last.isoformat()}
    source = [p for p in csv.DictReader(io.StringIO(gzip.decompress(roster).decode("utf-8-sig")))
              if p["season"] == str(year) and p["game_type"] == "REG" and p["week"].isdigit()
              and int(p["week"]) <= week and re.fullmatch(r"00-\d+", p["gsis_id"]) and p["team"]]
    observed = max(int(p["week"]) for p in source)
    if observed < week - 1:
        raise ValueError("No recent roster for this round")
    # A bye club may have no weekly file. Carry its preceding roster only when
    # the schedule confirms that bye and there is no newer player observation.
    observed_clubs = {club(p["team"]) for p in source if int(p["week"]) == observed}
    playing = {club(r[k]) for r in csv.DictReader(io.StringIO(games.decode()))
               if r["game_type"] == "REG" and r["season"] == str(year) and r["week"] == str(observed)
               for k in ("away_team", "home_team")}
    latest = {}
    for p in source:
        if int(p["week"]) >= observed - 1:
            latest[p["gsis_id"]] = max(int(p["week"]), latest.get(p["gsis_id"], 0))
    roster_clubs = {}
    for p in source:
        pid, at, team = p["gsis_id"], int(p["week"]), club(p["team"])
        if at != latest.get(pid) or (at != observed and (team in playing or team in observed_clubs)):
            continue
        if p["status"] in {"ACT", "INA", "RES", "DEV", "EXE", "SUS", "PUP"}:
            roster_clubs.setdefault(pid, set()).add(team)
    return {"season":year, "week":week, "observedRosterWeek":observed, "teams":teams,
            "playerClubs":{pid:next(iter(c)) for pid,c in roster_clubs.items() if len(c)==1},
            "sourceHashes":{label:hashlib.sha256(body).hexdigest() for label,body in
                            [("league",official),("schedule",games),("rosters",roster)]}}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("year", type=int)
    parser.add_argument("weeks", nargs="+", type=int, choices=range(14,19))
    args = parser.parse_args()
    urls = [SCHEDULE, ROSTER.format(year=args.year)] + [
        f"https://www.nfl.com/schedules/{args.year}/by-week/week-{w}" for w in args.weeks]
    with ThreadPoolExecutor(max_workers=4) as workers:
        games, roster, *official = workers.map(fetch, urls)
    print(json.dumps([build_calendar(args.year, w, games, roster, data) for w,data in zip(args.weeks,official)]))
