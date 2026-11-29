import { appleReviewReleaseMarker } from "@/server/member-apple-review";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const headers = {
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex",
    "X-Content-Type-Options": "nosniff",
  };
  try {
    const marker = await appleReviewReleaseMarker(new URL(request.url).origin);
    return Response.json(marker, { headers });
  } catch {
    return new Response(null, { status: 404, headers });
  }
}
