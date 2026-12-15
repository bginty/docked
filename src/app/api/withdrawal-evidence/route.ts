import { productName } from "@/brand/customer-brand";
import { z } from "zod";
import { sameOrigin, requireIdentity } from "@/server/auth";
import { rateLimit } from "@/server/db";
import { bankInput } from "@/server/redemption-vault";
import { withdrawalImage } from "@/server/withdrawal-images";
import {
  submitWithdrawalEvidence,
  withdrawalIntakeStatus,
} from "@/server/withdrawal-reviews";
import { boundedCommunityBody } from "@/core/community-social";

export const runtime = "nodejs";
const limit = 4_000_000;
export async function POST(req: Request) {
  const headers = { "Cache-Control": "private, no-store", Vary: "Accept" };
  function reply(body: { error: string } | { caseId: string }, status: number) {
    const navigation = req.headers.get("accept")?.includes("text/html") === true;
    if (status >= 400)
      console.warn("withdrawal_upload_response", { status, navigation });
    if (!navigation)
      return Response.json(body, { status, headers });
    if ("caseId" in body)
      return new Response(null, {
        status: 303,
        headers: { ...headers, Location: "/profile/identity-verification" },
      });
    // Only fixed messages below enter the document. Never echo form values.
    return new Response(
      `<!doctype html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Document upload · ${productName}</title><style>html{color-scheme:dark;background:#0b1120;color:#eef5ff;font:1.1rem/1.55 system-ui}main{max-width:34rem;padding:2rem 1rem;margin:auto}a{color:#8bdbff}h1{line-height:1.15}</style></head><body><main><h1>Check your document submission</h1><p>${body.error}</p><p><a href="/profile/identity-verification">Return to withdrawal verification</a></p></main></body></html>`,
      {
        status,
        headers: {
          ...headers,
          "Content-Type": "text/html; charset=utf-8",
          "Referrer-Policy": "no-referrer",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy":
            "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
        },
      },
    );
  }
  if (!sameOrigin(req))
    return reply({ error: `Please reopen the form in ${productName}.` }, 403);
  const who = await requireIdentity().catch(() => null);
  if (!who) return reply({ error: "Please sign in again." }, 401);
  const status = await withdrawalIntakeStatus(who).catch(() => null);
  if (!status?.accepting)
    return reply(
      {
        error:
          "Document submissions are currently unavailable. Try again later.",
      },
      503,
    );
  const allowed = await rateLimit(
    "withdrawal-evidence:" + who.user.id,
    6,
    900,
  ).catch(() => null);
  if (allowed === null)
    return reply(
      { error: "Couldn’t start the upload. Please try again shortly." },
      503,
    );
  if (!allowed)
    return reply({ error: "Please wait before uploading again." }, 429);
  const type = req.headers.get("content-type") ?? "";
  if (!type.startsWith("multipart/form-data;"))
    return reply({ error: "Choose both document images." }, 415);
  if (Number(req.headers.get("content-length")) > limit)
    return reply({ error: "Please use smaller photos or screenshots." }, 413);
  let id: string,
    bank: ReturnType<typeof bankInput.parse>,
    photo: Buffer,
    proof: Buffer;
  try {
    const bytes = await boundedCommunityBody(req, limit);
    const form = await new Response(new Uint8Array(bytes), {
      headers: { "Content-Type": type },
    }).formData();
    if (form.get("consent") !== "yes") throw Error("consent");
    id = z.string().uuid().parse(form.get("caseId"));
    bank = bankInput.parse({
      holder: form.get("holder"),
      bsb: String(form.get("bsb") ?? "")
        .trim()
        .replace(/[ -]/g, ""),
      account: String(form.get("account") ?? "")
        .trim()
        .replace(/ /g, ""),
    });
    const identity = form.get("identity"),
      ownership = form.get("bank");
    if (!(identity instanceof File) || !(ownership instanceof File))
      throw Error("images");
    photo = await withdrawalImage(identity);
    proof = await withdrawalImage(ownership);
  } catch {
    return reply(
      {
        error:
          "Check the account details and choose a clear JPG or PNG for each document. For a PDF, take a screenshot of the relevant page.",
      },
      400,
    );
  }
  try {
    const caseId = await submitWithdrawalEvidence(who, id, bank, photo, proof);
    return reply({ caseId }, 200);
  } catch {
    return reply(
      {
        error:
          "Could not confirm your submission. Reload this page to check your case before retrying.",
      },
      503,
    );
  }
}
