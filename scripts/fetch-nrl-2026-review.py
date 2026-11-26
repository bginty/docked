"""Collect official completed 2026 NRL regular-season box scores for the offline review."""
import concurrent.futures
import html
import json
import re
import sys
import time
import urllib.request
from pathlib import Path

cache = Path(sys.argv[1])
target = cache / "nrl-matches"
target.mkdir(exist_ok=True)

def fetch(url):
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Docked historical statistics review"})
            with urllib.request.urlopen(req, timeout=35) as response:
                body = response.read().decode("utf-8")
            raw = re.search(r'\bq-data="([^"]+)"', body)
            if raw is None:
                raise ValueError("Missing match data")
            return json.loads(html.unescape(raw.group(1)))
        except (TimeoutError, OSError):
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)

def round_urls(rd):
    data = fetch(f"https://www.nrl.com/draw/?competition=111&season=2026&round={rd}")
    assert int(data["selectedSeasonId"]) == 2026 and int(data["selectedRoundId"]) == rd
    fixtures = [g for g in data["fixtures"] if g["type"] == "Match"]
    assert all(g["matchState"] == "FullTime" for g in fixtures)
    return [g["matchCentreUrl"] for g in fixtures]

def box(path):
    assert re.fullmatch(r"/draw/nrl-premiership/2026/round-\d+/[a-z0-9-]+/", path)
    dest = target / (path.rstrip("/").split("/")[-2] + "_" + path.rstrip("/").split("/")[-1] + ".json")
    if dest.exists():
        return
    match = fetch("https://www.nrl.com" + path)["match"]
    assert int(match["competition"]["competitionId"]) == 111 and match["matchState"] == "FullTime"
    result = {key: match[key] for key in ["matchId", "roundNumber", "roundTitle", "startTime"]}
    result["source"] = path
    result["players"] = []
    fields = ["playerId", "allRunMetres", "tacklesMade", "tries", "lineBreaks", "tryAssists",
              "tackleBreaks", "offloads", "conversions", "penaltyGoals", "fantasyPointsTotal", "minutesPlayed"]
    for side in ["homeTeam", "awayTeam"]:
        for player in match["stats"]["players"][side]:
            result["players"].append({key: player.get(key) for key in fields})
    temp = dest.with_suffix(".partial")
    temp.write_text(json.dumps(result), encoding="utf-8")
    temp.replace(dest)

with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
    urls = [url for group in pool.map(round_urls, range(1, 28)) for url in group]
    assert len(urls) == len(set(urls)) == 204
    for i, _ in enumerate(pool.map(box, urls), 1):
        if i % 40 == 0:
            print("Verified match centres:", i, flush=True)
print("Fetched 204 matches", flush=True)
