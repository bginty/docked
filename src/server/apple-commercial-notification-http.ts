import {
  VerificationException,
  VerificationStatus,
} from "@apple/app-store-server-library";
import { boundedCommunityBody } from "../core/community-social";
import type { AppleCommercialNotice } from "./apple-commercial-reconciliation";

type NotificationService = {
  verify(signed: string): Promise<AppleCommercialNotice>;
  enqueue(notice: AppleCommercialNotice): Promise<unknown>;
};
export async function appleCommercialNotificationRequest(
  req: Request,
  service: () => Promise<NotificationService>,
) {
  const headers = { "Cache-Control": "private, no-store" };
  const reply = (status: number) => new Response(null, { status, headers });
  if (
    req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    return reply(415);
  let signed: string;
  try {
    const body = JSON.parse(
      new TextDecoder().decode(await boundedCommunityBody(req, 66_000)),
    );
    if (
      typeof body?.signedPayload !== "string" ||
      !body.signedPayload ||
      body.signedPayload.length > 64000
    )
      throw Error();
    signed = body.signedPayload;
  } catch {
    return reply(400);
  }
  let deps: NotificationService;
  try {
    deps = await service();
  } catch {
    return reply(503);
  }
  let notice: AppleCommercialNotice;
  try {
    notice = await deps.verify(signed);
  } catch (error) {
    return reply(
      error instanceof VerificationException &&
        error.status === VerificationStatus.RETRYABLE_VERIFICATION_FAILURE
        ? 503
        : 401,
    );
  }
  try {
    await deps.enqueue(notice);
    return reply(204);
  } catch {
    return reply(503);
  }
}
