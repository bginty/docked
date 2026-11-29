import { ReleasePolicyPage } from "@/components/release-policy-page";
export const dynamic = "force-dynamic";
export const metadata = { title: "Privacy notice" };
export default async function Page({
  searchParams,
}: { searchParams: Promise<{ store?: string | string[] }> }) {
  return (
    <ReleasePolicyPage
      id="privacy"
      apple={(await searchParams).store === "apple"}
    />
  );
}
