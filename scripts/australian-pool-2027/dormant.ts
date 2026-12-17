import { z } from "zod";
import { rosterBatchCommand } from "../../src/core/commercial-player-roster";
import { teamColours } from "../../src/core/sport-team-colours";
import { preparePool } from "./prepare";
import manifest from "./pool.json";

// Operator-supplied, independently verified evidence. A spreadsheet cannot
// certify a provider identity, authorise sales or mark a position verified.
const evidence = z
  .object({
    sport: z.enum(["afl", "nrl"]),
    row: z.number().int().min(7),
    playerId: z.string().uuid(),
    name: z.string(),
    team: z.string(),
    provider: z.string().min(1),
    providerId: z.string().min(1),
    verifiedPositions: z.array(z.string()).min(1).max(2),
    officialUrl: z.string().url(),
    sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
    checkedAt: z.iso.datetime(),
    effectiveAt: z.iso.datetime(),
    license: z.string().min(1),
    verification: z.string().min(12),
  })
  .strict();

export function prepareDormantBatch(
  request: string,
  verified: z.infer<typeof evidence>[],
) {
  const rows = z.array(evidence).min(1).max(200).parse(verified);
  preparePool(
    rows.map(
      ({
        sport,
        row,
        name,
        team,
        playerId,
        verifiedPositions,
        officialUrl,
      }) => ({
        sport,
        row,
        name,
        team,
        playerId,
        verifiedPositions,
        officialUrl,
      }),
    ),
  );
  const providers = new Set<string>();
  const changes = rows.map((r) => {
    const sourceId = JSON.stringify([
      r.sport,
      r.provider.trim(),
      r.providerId.trim(),
    ]);
    if (providers.has(sourceId)) throw Error("Duplicate provider identity");
    providers.add(sourceId);
    // Same name, different AFL profiles. Keep the older St Kilda identity
    // protected and require the Sydney profile and draft record together.
    const sydneyDraftee =
      r.sport === "afl" &&
      r.row === 676 &&
      r.name === "Max King" &&
      r.team === "Sydney" &&
      r.provider === "afl-public-profile" &&
      r.providerId === "12441" &&
      r.officialUrl === "https://www.sydneyswans.com.au/news/1931489/2025-telstra-afl-draft-pick-49-max-king";
    if (
      manifest.players.some(
        (p) =>
          p.sport === r.sport &&
          p.name === r.name &&
          p.playerId &&
          p.playerId !== r.playerId &&
          !(sydneyDraftee && p.team === "St Kilda" &&
            p.playerId === "082f9e73-6441-4ab9-ad88-b195179a3b6e"),
      )
    )
      throw Error("Existing name requires separate canonical identity review");
    const palette = teamColours(r.sport, r.team)!;
    const source = { url: r.officialUrl, hash: r.sourceHash };
    return {
      playerId: r.playerId,
      sport: r.sport,
      expectedRevision: null,
      registration: "ACTIVE",
      availability: "UNKNOWN",
      currentClub: { id: palette.id, name: r.team },
      source: {
        ...source,
        observedAt: r.checkedAt,
        effectiveAt: r.effectiveAt,
      },
      aliases: [{ provider: r.provider, providerId: r.providerId }],
      candidate: {
        id: r.playerId,
        sport: r.sport,
        provider: r.provider,
        providerId: r.providerId,
        eligiblePositions: r.verifiedPositions,
        snapshot: {
          name: r.name,
          team: r.team,
          position: r.verifiedPositions[0],
          season: "2027",
          colour: palette.primary,
          accentColour: palette.accent,
          verifiedJerseyNumber: null,
          status: "active",
          synthetic: false,
        },
        source: {
          ...source,
          checkedAt: r.checkedAt,
          license: r.license,
          verification: r.verification,
          permanentIssuanceEligible: false,
        },
      },
      registerDefinitions: true,
    };
  });
  // Validate the envelope locally. Do not emit a confirmed command.
  const { changes: validated, reference } = rosterBatchCommand.parse({
    request,
    reference: "2027 master pool " + manifest.workbookSha256,
    changes,
    confirmed: true,
  });
  return { request, reference, changes: validated, confirmed: false };
}
