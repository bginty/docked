import { z } from "zod";
import { sameOrigin } from "@/server/auth";
import {
  CommercialRateLimit,
  memberCommercial,
} from "@/server/member-commercial";
import { ConversationUnavailable } from "@/server/market-conversation";
import { conversationInput } from "@/core/market-conversation";
import { boundedCommunityBody } from "@/core/community-social";
import { withMemberReadTiming, type MeasureRead } from "@/server/member-read-timing";

const reply = (value: unknown, status = 200) =>
  Response.json(value, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
async function serve(req: Request, write: boolean, measure: MeasureRead = (_stage, work) => work()) {
  if (process.env.DOCKED_MARKET_CONVERSATIONS !== "true")
    return reply({ error: "Conversations unavailable." }, 404);
  if (write && !sameOrigin(req)) return reply({ error: "Origin denied." }, 403);
  try {
    const query = new URL(req.url).searchParams;
    const room = z
      .uuid()
      .optional()
      .parse(query.get("room") ?? undefined);
    const before = z
      .uuid()
      .optional()
      .parse(query.get("before") ?? undefined);
    const focus = z.uuid().optional().parse(query.get("focus") ?? undefined);
    const input = write
      ? conversationInput.parse(
          JSON.parse(
            new TextDecoder().decode(await boundedCommunityBody(req, 4096)),
          ),
        )
      : undefined;
    const member = await measure("admission", () => memberCommercial(write ? "mutation" : "read"));
    return reply({
      member: member.member,
      result: await measure("conversation", () => member.conversation(input, room, before, focus)),
    });
  } catch (e) {
    if (e instanceof z.ZodError || e instanceof SyntaxError)
      return reply({ error: "Check the message or offer details." }, 400);
    if (e instanceof CommercialRateLimit)
      return reply({ error: "Please try again shortly." }, 429);
    if (e instanceof ConversationUnavailable)
      return reply({ error: e.message }, 409);
    if (e instanceof Error && /Authentication required/.test(e.message))
      return reply({ error: "Sign in to view your messages." }, 401);
    return reply(
      {
        error:
          "This conversation is unavailable. Check your account and try again.",
      },
      403,
    );
  }
}
export const GET = (req: Request) => withMemberReadTiming(measure => serve(req, false, measure));
export const POST = (req: Request) => serve(req, true);
