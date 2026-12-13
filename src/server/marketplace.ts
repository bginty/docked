import "server-only";
import { publishedAverages } from "./published-player-averages";
import { commercialSurfaceEnabled } from "../core/commercial-presentation";
import { memberCommercial } from "./member-commercial";
import { memberTestSource } from "./member-test-wallet";
import { setCommunityClaims } from "./community-social";
import { isFixtureSport } from "@/core/fixture-sports";
import {
  marketQuery,
  marketplaceView,
  type MarketContext,
} from "@/core/marketplace";
export async function memberMarketplace(
  params: URLSearchParams,
  input?: unknown,
) {
  const query = marketQuery.parse(Object.fromEntries(params));
  if (commercialSurfaceEnabled()) {
    const customer = await memberCommercial(
      input === undefined ? "read" : "mutation",
    );
    const result = input === undefined ? null : await customer.market(input);
    if (input === undefined && query.swapPage !== undefined && params.get("view") === "swap-cards")
      return { state: await customer.marketView.read(query, "swap-cards"), result };
    return { state: await customer.marketView.read(query), result };
  }
  const { s, hidden, trading, member, result, sql, who, fixtureSports } =
    await memberTestSource(input);
  if (isFixtureSport(query.sport) && !fixtureSports.includes(query.sport))
    throw Error("Sport test marketplace unavailable");
  const row = await sql.begin(async (tx) => {
    await setCommunityClaims(tx, who);
    const [value] =
      await tx`select credits_sandbox.market_context(${member}::uuid) context`;
    return value;
  });
  const context = row.context as MarketContext & {
    labels: { id: string; label: string }[];
  };
  context.hiddenCards = hidden;
  context.averages = publishedAverages(query.sport);
  const fixtureEnabled =
    process.env.DOCKED_TEST_MARKET_READ_ONLY !== "true" &&
    isFixtureSport(query.sport) &&
    fixtureSports.includes(query.sport);
  context.tradingEnabled = fixtureEnabled || trading.enabled;
  context.offersEnabled = false;
  const safeResult =
    result && typeof result === "object"
      ? Object.fromEntries(
          Object.entries(result).filter(([key]) => key !== "seller"),
        )
      : result;
  return {
    state: marketplaceView(s, member, context.labels, query, context),
    result: safeResult,
  };
}
