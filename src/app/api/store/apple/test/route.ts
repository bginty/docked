import { appleReviewWindow } from "@/core/apple-review-window";
import { appleTestHttp } from "@/server/apple-test-http";
import { memberAppleReview } from "@/server/member-apple-review";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
function adapter(request: Request) {
  const config = appleReviewWindow(process.env);
  if (!config || new URL(request.url).origin !== config.origin)
    throw Error("Sandbox review unavailable");
  return appleTestHttp({ origin: config.origin, member: memberAppleReview });
}
function closed() {
  return Response.json(
    { error: "App Store Sandbox is unavailable." },
    { status: 403, headers: { "Cache-Control": "private, no-store" } },
  );
}
export async function GET(request: Request) {
  try {
    return await adapter(request).session();
  } catch {
    return closed();
  }
}
export async function POST(request: Request) {
  try {
    return await adapter(request).receipt(request);
  } catch {
    return closed();
  }
}
