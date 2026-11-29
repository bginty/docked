import { appleCommercialRuntime } from "@/server/apple-commercial-runtime";
import { AppleCommercialReconciliation } from "@/server/apple-commercial-reconciliation";
import { googleScheduledReconciliationRequest } from "@/server/google-reconciliation-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(req: Request) {
  let attention = false;
  const response = await googleScheduledReconciliationRequest(req, {
    secret: process.env.CRON_SECRET ?? "",
    run: async () => {
      if (process.env.DOCKED_APPLE_COMMERCIAL_SERVICE !== "true")
        return { enabled: false };
      const health = await new AppleCommercialReconciliation(
        await appleCommercialRuntime(),
      ).run();
      attention = health.attentionRequired;
      if (attention)
        console.error(
          JSON.stringify({
            event: "apple-commercial-reconciliation",
            ...health,
          }),
        );
      return { enabled: true, ...health };
    },
  });
  return attention && response.ok
    ? new Response(response.body, { status: 503, headers: response.headers })
    : response;
}
