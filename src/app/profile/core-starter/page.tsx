import { redirect } from "next/navigation";
import { packShopHref } from "@/core/pack-presentation";

// Account notifications use the existing /profile link allowlist.
export default function StarterPacks() {
  redirect(packShopHref(undefined, "mine"));
}
