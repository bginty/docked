import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";

export type AppleStoreSession =
  | { enabled: false }
  | {
      enabled: true;
      environment: "test" | "production";
      member: string;
      accountBinding: string;
      sandboxBalance?: number;
    };
export type AppleStoreProduct = {
  id: string;
  name: string;
  price: string;
  currency: "AUD";
  credits: number;
};

export type AppleStoreBridge = {
  capabilities(): Promise<AppleStoreSession>;
  products(): Promise<{ products: AppleStoreProduct[] }>;
  purchase(input: {
    productId: string;
    accountBinding: string;
  }): Promise<{ state: "verified" | "pending" | "cancelled" }>;
  reconcile(): Promise<{ checked: boolean }>;
  addListener(
    event: "purchaseSettled",
    callback: () => void,
  ): Promise<PluginListenerHandle>;
};
export const appleStoreBilling =
  registerPlugin<AppleStoreBridge>("DockedAppleBilling");

export async function purchaseDisplayedAppleOffer(
  bridge: Pick<AppleStoreBridge, "capabilities" | "products" | "purchase">,
  displayed: Extract<AppleStoreSession, { enabled: true }>,
  item: AppleStoreProduct,
  onCheckout?: () => void,
) {
  const current = await bridge.capabilities();
  if (
    !current.enabled ||
    current.member !== displayed.member ||
    current.accountBinding !== displayed.accountBinding ||
    current.environment !== displayed.environment
  )
    throw Error("Your purchase session changed.");
  const matches = (await bridge.products()).products.filter(
    (p) => p.id === item.id,
  );
  if (
    matches.length !== 1 ||
    !item.price ||
    matches[0].currency !== "AUD" ||
    matches[0].price !== item.price ||
    matches[0].credits !== item.credits
  )
    throw Error(
      "The App Store offer changed. Refresh prices before purchasing.",
    );
  onCheckout?.();
  return bridge.purchase({
    productId: item.id,
    accountBinding: current.accountBinding,
  });
}
