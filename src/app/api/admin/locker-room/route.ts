import { z } from "zod";
import { messageText } from "@/core/locker-room";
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
const input=z.union([moderationInput,z.strictObject({action:z.literal("announce"),key:z.uuid(),body:messageText.pipe(z.string().min(1)),giveaway:z.boolean().optional()})]);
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
            new TextDecoder().decode(await boundedCommunityBody(request, 4000)),
          ),
        )
      : null;
    const result = await db().begin(async (tx) => {
      await setCommunityClaims(tx, who);
      if (!command)
        return (await tx`select private.lounge_review() result`)[0].result;
      if (command.action === "announce") {
        if (command.giveaway) return (await tx`select private.lounge_community_notice(${command.key},${command.body},true) result`)[0].result;
        return (await tx`select private.lounge_community_notice(${command.key},${command.body}) result`)[0].result;
      }
      const c = command;
      return (
        await tx`select private.lounge_moderate(${c.report},${c.key},${c.action},${c.reason},${c.minutes}) result`
      )[0].result;
    });
    return Response.json(result, { headers });
  } catch {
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
