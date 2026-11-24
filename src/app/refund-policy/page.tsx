import { ReleasePolicyPage } from "@/components/release-policy-page";
export const metadata = { title: "Purchases and refunds" };
export default async function Page({
  searchParams,
}: PageProps<"/refund-policy">) {
  return (
    <ReleasePolicyPage
      id="refund-policy"
      apple={(await searchParams).store === "apple"}
    />
  );
}
