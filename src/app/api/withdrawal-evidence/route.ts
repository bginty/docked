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
const reply = (body: object, status: number) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export async function POST(req: Request) {
  if (!sameOrigin(req))
    return reply({ error: "Please reopen the form in Docked." }, 403);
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
  if (!(await rateLimit("withdrawal-evidence:" + who.user.id, 6, 900)))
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
      bsb: form.get("bsb"),
      account: form.get("account"),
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
