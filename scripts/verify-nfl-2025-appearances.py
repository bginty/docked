"""Reconcile the 2025 nflverse inputs locally before building the public aggregates."""
import csv
import json
import sys
from collections import defaultdict
from pathlib import Path
import duckdb

directory = Path(sys.argv[1])
def read_csv(name):
    with (directory / name).open(encoding="utf-8-sig", newline="") as source:
        yield from csv.DictReader(source)

catalogue = json.loads((directory / "score-player-ids.json").read_text())
provider_ids = {row["upstream"] for row in catalogue}
assert len(provider_ids) == len(catalogue)
pfr = {r["gsis_id"]: r["pfr_id"] for r in read_csv("players.csv") if r["gsis_id"]}
stats = defaultdict(set)
for row in read_csv("stats_player_week_2025.csv"):
    if row["season_type"] == "REG":
        assert row["season"] == "2025"
        stats[row["player_id"]].add(row["game_id"])
regular_games = set.union(*stats.values())
assert len(regular_games) == 272
appearances = defaultdict(set)
games_seen = set()
for game, offense, defense in duckdb.connect().execute(
    "select nflverse_game_id, offense_players, defense_players from read_parquet(?)",
    [str(directory / "pbp_participation_2025.parquet")],
).fetchall():
    if game in regular_games:
        games_seen.add(game)
        for side in (offense, defense):
            for player in (side or "").split(";"):
                if player:
                    appearances[player].add(game)
assert games_seen == regular_games
# Independent QA. Published appearances come from FTN participation and nflverse scoring rows.
check = defaultdict(set)
for row in read_csv("snap_counts_2025.csv"):
    if row["game_type"] == "REG" and any(float(row[key]) > 0 for key in ("offense_snaps","defense_snaps","st_snaps")):
        check[row["pfr_player_id"]].add(row["game_id"])
verified = {}
for player in sorted(provider_ids):
    games = appearances[player] | stats[player]
    if games and games == check.get(pfr.get(player)):
        verified[player] = sorted(games)
(directory / "2025-appearances.private.json").write_text(json.dumps(verified))
print(f"{len(verified)} matched appearance histories in {len(regular_games)} games")
