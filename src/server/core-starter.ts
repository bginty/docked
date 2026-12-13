import "server-only";
import { after } from "next/server";

// Both verification and first profile setup can be the last eligibility step.
// Use the current member's normal reward session after the response, so waiting
// on 135 allocations can never block verification or roll back a new profile.
export function scheduleCoreStarter() {
  if (
    process.env.DOCKED_ROLLING_CORE_PACKS !== "true" ||
    process.env.DOCKED_COMMERCIAL_SERVICE !== "true"
  )
    return;
  after(async () => {
    try {
      const { memberCommercial } = await import("./member-commercial");
      const member = await memberCommercial("mutation");
      await member.rewardSession(async (tx, id) => {
        await tx`select commercial_billing.claim_core_starter(${id}::uuid,'all')
          where commercial_billing.core_starter_available(${id}::uuid)`;
      });
    } catch {
      // An incomplete profile can finish at setup. The pack shop also
      // retries eligible unissued bundles after interrupted requests.
      console.warn("core_starter_deferred");
    }
  });
}
