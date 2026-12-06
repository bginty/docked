import "server-only";
import { headers } from "next/headers";
import { crmOwnerAllowed } from "@/core/crm-owner-access";
import { requireRole, sameOrigin, verifiedStaffToolOwner } from "./auth";

function delegated(headers: Pick<Headers, "get">) {
  return (
    process.env.DOCKED_HOSTED_PRODUCTION === "true" &&
    process.env.SITE_URL === "https://docked.com.au" &&
    Boolean(process.env.DOCKED_STAFF_TOOLS_OWNER_IDS) &&
    headers.get("origin") === "https://staff.docked.com.au" &&
    !headers.get("cookie") &&
    Boolean(headers.get("authorization")?.startsWith("Bearer "))
  );
}
export function commercialToolOrigin(request: Request) {
  return sameOrigin(request) || delegated(request.headers);
}
export async function commercialToolOwner() {
  if (!process.env.DOCKED_STAFF_TOOLS_OWNER_IDS) return requireRole(["owner"]);
  const h = await headers();
  if (!h.get("authorization")) return requireRole(["owner"]);
  if (!delegated(h)) throw Error("Role denied");
  const token = h.get("authorization")!.slice(7);
  if (!token || token.length > 8192) throw Error("Role denied");
  const who = await verifiedStaffToolOwner(token);
  if (
    !crmOwnerAllowed(process.env.DOCKED_STAFF_TOOLS_OWNER_IDS, who.user.id) ||
    h.get("x-docked-owner") !== who.user.id
  )
    throw Error("Role denied");
  return who;
}
