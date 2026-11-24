import { ReleasePolicyPage } from "@/components/release-policy-page";
export const metadata = { title: "Privacy notice" };
export default async function Page({ searchParams }: PageProps<"/privacy">) {
  return (
    <ReleasePolicyPage
      id="privacy"
      apple={(await searchParams).store === "apple"}
    />
  );
}
