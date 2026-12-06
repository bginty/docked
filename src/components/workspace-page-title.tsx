"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { useEnvironmentPresentation } from "./environment-context";
export function WorkspacePageTitle({ fallback }: { fallback: string }) {
  const path = usePathname(),
    query = useSearchParams();
  const { commercialSurface } = useEnvironmentPresentation();
  if (path.startsWith("/fantasy/test-wallet")) {
    if (query.get("view") === "packs") return "Packs";
    return commercialSurface ? "Wallet" : "Test Wallet";
  }
  if (path.startsWith("/fantasy/results")) return "Rankings";
  if (path.startsWith("/notifications")) return "Notifications";
  if (path.startsWith("/fantasy/announcements")) return "Announcements";
  return fallback;
}
