import { boundedFetch } from "./bounded-request";

export type PushCapabilities = {
  available: boolean;
  publicKey: string | null;
  fcm?: boolean;
  apns?: boolean;
};

export async function readPushCapabilities(endpoint: string): Promise<PushCapabilities> {
  const response = await boundedFetch(endpoint, { cache: "no-store" });
  if (!response.ok) throw Error("Phone alerts could not be checked.");
  return response.json();
}

// The two Market switches share the same server-side admission and providers.
// Only overlap within this mounted Market screen. Subscription status is per topic.
export function createMarketCapabilitiesReader() {
  let pending: Promise<PushCapabilities> | undefined;
  return () => {
    pending ??= readPushCapabilities("/api/locker-room/push?topic=market-offer")
      .finally(() => { pending = undefined; });
    return pending;
  };
}
