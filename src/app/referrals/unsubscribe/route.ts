import { productUpper } from "@/brand/customer-brand";
import { db } from "@/server/db";
const tokenPattern = /^[a-f0-9]{64}$/;
const headers = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy":
    "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
};
function page(body: string, status = 200) {
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${productUpper} referral invitations</title><main><h1>${productUpper} referral invitations</h1>` +
      body +
      "</main></html>",
    { status, headers },
  );
}
export function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  if (!tokenPattern.test(token))
    return page("<p>This link is invalid.</p>", 400);
  return page(
    `<form method="post"><p>Stop future ${productUpper} referral invitations to this address.</p><button>Unsubscribe</button></form>`,
  );
}
export async function POST(req: Request) {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  if (!tokenPattern.test(token))
    return page("<p>This link is invalid.</p>", 400);
  await db()`select private.stop_friend_mail(${token})`;
  return page(
    "<p>Your request to stop referral invitations has been recorded.</p>",
  );
}
