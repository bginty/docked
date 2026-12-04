import { z } from "zod";
import { openWithdrawalEvidence } from "@/server/withdrawal-reviews";

export const dynamic = "force-dynamic";
const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ ticket: string; kind: string }> },
) {
  const { ticket, kind } = await params;
  const headers = {
    "Cache-Control": "private, no-store, max-age=0",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "X-Robots-Tag": "noindex, noarchive",
    "Content-Security-Policy":
      "default-src 'none'; img-src data:; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  };
  if (
    !z.string().uuid().safeParse(ticket).success ||
    (kind !== "identity" && kind !== "bank")
  )
    return new Response(null, { status: 404, headers });
  try {
    const doc = await openWithdrawalEvidence(ticket, kind);
    const title =
      kind === "identity" ? "Identity evidence" : "Bank ownership evidence";
    return new Response(
      `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{font-family:system-ui}img{max-width:100%;height:auto}</style><main><h1>${title}</h1><p>Submitted account holder: ${escape(doc.holder)}</p>${kind === "bank" ? `<p>BSB ${escape(doc.bsb!)} · Account ${escape(doc.account_number!)}</p>` : ""}<img alt="Submitted document for comparison" src="data:image/jpeg;base64,${Buffer.from(doc.image).toString("base64")}"></main></html>`,
      { headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } },
    );
  } catch {
    return new Response("Document unavailable for this session or case.", {
      status: 404,
      headers,
    });
  }
}
