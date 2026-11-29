import { ReleasePolicyPage } from "@/components/release-policy-page";
export const metadata = { title: "Purchases and refunds" };
export default async function Page({
  searchParams,
}: { searchParams: Promise<{ store?: string | string[] }> }) {
  return (
    <ReleasePolicyPage
      id="refund-policy"
      apple={(await searchParams).store === "apple"}
    />
  );
}
