import { requireRole } from "@/server/auth";
import { topupTestEntry } from "@/server/topup-test-entry";

export const dynamic = "force-dynamic";
export function GET(request: Request) {
  return topupTestEntry(request, process.env, () => requireRole(["owner"]));
}
export { GET as POST };
