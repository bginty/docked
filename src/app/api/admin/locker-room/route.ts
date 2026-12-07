import { z } from "zod";
import { companyAnnouncementText, messageText } from "@/core/locker-room";
import { requireRole, sameOrigin } from "@/server/auth";
import { db } from "@/server/db";
import { setCommunityClaims } from "@/server/community-social";
import { boundedCommunityBody } from "@/core/community-social";
const headers = { "Cache-Control": "private, no-store" };
const moderationInput = z.strictObject({
  report: z.uuid(),
  key: z.uuid(),
  action: z.enum([
    "dismiss",
    "remove",
    "warn",
    "mute",
    "suspend",
    "ban",
    "restore",
  ]),
  reason: z.string().trim().min(12).max(500),
  minutes: z.number().int().min(1).max(43200).nullable(),
});
const company = z.strictObject({ action: z.literal("announce"), key: z.uuid(), body: companyAnnouncementText, giveaway: z.literal(false).optional() });
const giveaway = z.strictObject({ action: z.literal("announce"), key: z.uuid(), body: messageText.pipe(z.string().min(1)), giveaway: z.literal(true) });
const input = z.union([moderationInput, company, giveaway]);
async function review(request?: Request) {
  if (process.env.DOCKED_LOCKER_ROOM !== "true")
    return new Response(null, { status: 404, headers });
  if (request && !sameOrigin(request))
    return new Response(null, { status: 403, headers });
  try {
    const who = await requireRole(["owner"]);
    const command = request
      ? input.parse(
          JSON.parse(
            new TextDecoder().decode(await boundedCommunityBody(request, 4 * 1024 * 1024)),
          ),
        )
      : null;
    const result = await db().begin(async (tx) => {
      await setCommunityClaims(tx, who);
      if (!command)
        return (await tx`select private.lounge_review() result`)[0].result;
      if (command.action === "announce") {
        if (command.giveaway) return (await tx`select private.lounge_community_notice(${command.key},${command.body},true) result`)[0].result;
        return (await tx`select private.publish_lounge_company(${command.key},${command.body}) result`)[0].result;
      }
      const c = command;
      return (
        await tx`select private.lounge_moderate(${c.report},${c.key},${c.action},${c.reason},${c.minutes}) result`
      )[0].result;
    });
    return Response.json(result, { headers });
  } catch (error) {
    if (error instanceof Error && error.message === "Request too large")
      return Response.json({ error: "This post exceeds the 4 MB request limit." }, { status: 413, headers });
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return Response.json({ error: "Check your text. Links, payment requests and embedded media are unavailable in the Lounge." }, { status: 400, headers });
    return Response.json(
      { error: "Owner review unavailable. Check MFA and the selected report." },
      { status: 403, headers },
    );
  }
}
export async function GET() {
  return review();
}
export async function POST(request: Request) {
  return review(request);
}
