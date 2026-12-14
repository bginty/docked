import { productName } from "../../brand/customer-brand";
import type { Metadata } from "next";
import { AppAuthShell } from "@/components/app-auth-shell";
export const metadata: Metadata = {
  title: `${productName} app`,
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";
export default function AppAccountLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <AppAuthShell customer>{children}</AppAuthShell>;
}
