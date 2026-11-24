import assert from "node:assert/strict";
import test from "node:test";
import {
  VerificationException,
  VerificationStatus,
} from "@apple/app-store-server-library";
import { appleCommercialNotificationRequest } from "../../src/server/apple-commercial-notification-http";

const req = (
  body = JSON.stringify({ signedPayload: "synthetic.signed.value" }),
) =>
  new Request("https://example.test/api/store/apple/notifications", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
const notice = {
  id: "e32af877-fadb-4942-9410-1e98bdca7981",
  type: "TEST",
  transactionId: null,
  signedAt: Date.now(),
};
test("App Store push is verified, waits for durable enqueue and accepts a duplicate", async () => {
  for (const inserted of [true, false]) {
    const order: string[] = [];
    const response = await appleCommercialNotificationRequest(
      req(),
      async () => ({
        verify: async (jws) => {
          assert.equal(jws, "synthetic.signed.value");
          order.push("verified");
          return notice;
        },
        enqueue: async (n) => {
          assert.deepEqual(n, notice);
          order.push("persisted");
          return inserted;
        },
      }),
    );
    assert.equal(response.status, 204);
    assert.deepEqual(order, ["verified", "persisted"]);
  }
});
test("bad App Store push never queues; temporary Apple trust or storage errors remain retryable", async () => {
  for (const [error, status] of [
    [new Error("bad envelope"), 401],
    [new VerificationException(VerificationStatus.INVALID_ENVIRONMENT), 401],
    [
      new VerificationException(
        VerificationStatus.RETRYABLE_VERIFICATION_FAILURE,
      ),
      503,
    ],
  ] as const) {
    let called = false;
    const response = await appleCommercialNotificationRequest(
      req(),
      async () => ({
        verify: async () => {
          throw error;
        },
        enqueue: async () => {
          called = true;
        },
      }),
    );
    assert.equal(response.status, status);
    assert.equal(called, false);
  }
  const outage = await appleCommercialNotificationRequest(req(), async () => ({
    verify: async () => notice,
    enqueue: async () => {
      throw Error("DB offline");
    },
  }));
  assert.equal(outage.status, 503);
  const oversized = await appleCommercialNotificationRequest(
    req("x".repeat(67000)),
    async () => {
      throw Error();
    },
  );
  assert.equal(oversized.status, 400);
});
