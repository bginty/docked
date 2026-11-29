import { ReleasePolicyPage } from "@/components/release-policy-page";
export const dynamic = "force-dynamic";
export const metadata = { title: "Service and commercial release policy" };
export default function Page() {
  return <ReleasePolicyPage id="commercial-policy" />;
}
