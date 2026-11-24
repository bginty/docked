import { appleCommercialRuntime } from "@/server/apple-commercial-runtime";
import { AppleCommercialReconciliation } from "@/server/apple-commercial-reconciliation";
import { appleCommercialNotificationRequest } from "@/server/apple-commercial-notification-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  return appleCommercialNotificationRequest(req, async () => {
    const service = await appleCommercialRuntime();
    const queue = new AppleCommercialReconciliation(service);
    return {
      verify: (jws) => service.verifier.notification(jws),
      enqueue: (notice) => queue.enqueue(notice),
    };
  });
}
