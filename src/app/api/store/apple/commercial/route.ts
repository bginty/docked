import { z } from "zod";
import { boundedCommunityBody } from "@/core/community-social";
import { commercialAppleProducts } from "@/core/commercial-billing";
import { sameOrigin } from "@/server/auth";
import { appleAccountToken } from "@/server/apple-store-verification";
import { appleProductionVerifier } from "@/server/apple-commercial-runtime";
import {
  CommercialRateLimit,
  memberCommercial,
} from "@/server/member-commercial";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};
const denied = (e: unknown) =>
  e instanceof CommercialRateLimit
    ? Response.json(
        { error: "Please retry shortly." },
        { status: 429, headers: { ...headers, "Retry-After": "60" } },
      )
    : Response.json(
        {
          error:
            "Apple checkout is unavailable. Any unfinished purchase stays available for recovery.",
        },
        { status: 503, headers },
      );

async function access(mode: "read" | "mutation") {
  const verifier = appleProductionVerifier();
  const member = await memberCommercial(mode);
  const { ledger, authorize } = member.applePurchaseAccess();
  const accountBinding = appleAccountToken(
    member.member,
    process.env.DOCKED_APPLE_ACCOUNT_BINDING_SECRET ?? "",
  );
  return { verifier, ledger, authorize, member: member.member, accountBinding };
}
export async function GET() {
  try {
    const a = await access("read");
    const products = await a.ledger.checkout(a.member, a.authorize, "apple");
    if (!commercialAppleProducts.every(p => products.some(offer => offer.id === p.id)))
      throw Error("Incomplete Apple catalogue");
    return Response.json(
      {
        enabled: true,
        environment: "production",
        member: a.member,
        accountBinding: a.accountBinding,
        products,
      },
      { headers },
    );
  } catch (e) {
    return denied(e);
  }
}
export async function POST(req: Request) {
  if (
    !sameOrigin(req) ||
    !req.headers.get("content-type")?.startsWith("application/json")
  )
    return Response.json(
      { error: "Invalid request." },
      { status: 403, headers },
    );
  let token: string;
  try {
    const payload = JSON.parse(
      new TextDecoder().decode(await boundedCommunityBody(req, 18000)),
    );
    token = z
      .object({ token: z.string().min(1).max(16000) })
      .strict()
      .parse(payload).token;
  } catch {
    return Response.json(
      { error: "Invalid receipt." },
      { status: 400, headers },
    );
  }
  try {
    const a = await access("mutation");
    const r = await a.verifier.verify(token, a.accountBinding);
    const result = await a.ledger.accept(r, a.member, r.orderId!, a.authorize);
    return Response.json(
      {
        state: result.state,
        transactionId: r.orderId,
        accountBinding: a.accountBinding,
      },
      { headers },
    );
  } catch (e) {
    return denied(e);
  }
}
