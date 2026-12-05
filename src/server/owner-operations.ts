import "server-only";
import { readOwnerReferenceData } from "./owner-reference-data";
import { requireRole } from "./auth";
import { db } from "./db";
import { operationFilters, type Operations } from "../core/owner-operations";
import { ownerWalletSummary } from "../core/owner-wallet-summary";
import type { CreditsState } from "../core/credits-sandbox";
import { contextualCompetitionName } from "../core/competition-display";
export async function ownerOperations(
  input: Record<string, string | undefined>,
  includeCommercialSummary = false,
) {
  const who = await requireRole(["owner"]),
    filters = operationFilters(input);
  const beta = process.env.DOCKED_BETA_STAGING === "true";
  if ((beta && filters.scope === "live") || (!beta && filters.scope !== "live"))
    return { filters, data: null };
  const data = await db().begin(async (tx) => {
    // Admission checks take FOR SHARE locks; SQL READ ONLY would reject them.
    // Keep a consistent reporting snapshot without weakening live authorisation.
    await tx`set transaction isolation level repeatable read`;
    await tx`select set_config('request.jwt.claim.sub',${who.user.id},true),set_config('request.jwt.claims',${JSON.stringify({ sub: who.user.id, session_id: who.sessionId, aal: who.aal })},true)`;
    const [r] =
      await tx`select private.owner_command_centre(${filters.startAt}::timestamptz,${filters.endAt}::timestamptz,${filters.sport === "all" ? null : filters.sport},${filters.staff === "true"}) value`;
    if (!beta) {
      if (!includeCommercialSummary) return r.value as Operations;
      const summary = await tx
        .savepoint(async (nested) => {
          const [row] =
            await nested`select private.owner_commercial_summary(${filters.startAt}::timestamptz,${filters.endAt}::timestamptz) value`;
          return row.value;
        })
        .catch(() => undefined);
      const dailySignins = await tx
        .savepoint(
          (nested) => nested`
          select to_char(day, 'YYYY-MM-DD') as day, users::integer, signins::integer
          from private.owner_daily_signins(${filters.start}::date, ${filters.end}::date)
          order by day desc`,
        )
        .catch(() => undefined);
      return { ...r.value, publicSummary: summary, dailySignins } as Operations;
    }
    const [state] =
      await tx`select document from credits_sandbox.state where id`;
    const operations = {
      ...r.value,
      competitions: (r.value.competitions as Operations["competitions"]).map(
        (competition) => ({
          ...competition,
          name: contextualCompetitionName(
            competition.name,
            competition.display
              ? { ...competition.display, sport: competition.sport }
              : undefined,
          ),
        }),
      ),
      wallet: state
        ? ownerWalletSummary(
            state.document as CreditsState,
            Date.parse(r.value.generatedAt),
          )
        : null,
    } as Operations;
    return {
      ...operations,
      reference: await readOwnerReferenceData(
        tx,
        filters,
        state?.document ?? null,
        operations,
      ),
    };
  });
  return { filters, data: data as Operations };
}
