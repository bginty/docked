import { approvedPayoutBank } from "@/server/withdrawal-reviews";
import { productName } from "@/brand/customer-brand";

export const dynamic = "force-dynamic";
export async function GET(
  _request: Request,
  context: { params: Promise<{ request: string }> },
) {
  const headers = {
    "Cache-Control": "private, no-store",
    "Content-Type": "text/plain; charset=utf-8",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  };
  const id = (await context.params).request;
  try {
    const bank = await approvedPayoutBank(id);
    return new Response(
      [
        productName + " withdrawal " + id,
        bank.holder,
        "BSB " + bank.bsb,
        "Account " + bank.account,
      ].join("\n"),
      { headers },
    );
  } catch {
    return new Response("Payment details unavailable.", {
      status: 404,
      headers,
    });
  }
}
