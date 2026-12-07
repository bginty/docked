import { scorePlayer } from "./scoring-v1";
import { nflPostgameWeights } from "./nfl-postgame-policy";
import { sevenRules } from "./nfl-seven";
import { rarityPoints, rarityRule } from "./card-rarity";
const rules = sevenRules();
export function gridironPlayerScore(
  position: string,
  raw: Record<string, unknown>,
  rarity: string,
) {
  const required = Object.fromEntries(
    Object.keys(nflPostgameWeights).map((key) => [key, raw[key]]),
  );
  const base = scorePlayer(rules, position, required).centipoints;
  return {
    base,
    points: rarityPoints(base, rarityRule(rarity).multiplierTenths),
  };
}
