import { commercialSurfaceEnabled } from "@/core/commercial-presentation";
import { memberCommercial } from "@/server/member-commercial";
import { workspaceWalletSummary } from "@/server/member-test-wallet";
import { withMemberReadTiming, type MeasureRead } from "@/server/member-read-timing";
export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };
export async function GET() {
  return withMemberReadTiming(readWallet);
}
async function readWallet(measure: MeasureRead) {
  try {
    if (commercialSurfaceEnabled()) {
      const member = await measure("admission", () => memberCommercial());
      return Response.json(
        {
          state: await measure("wallet", () => member.view.summary()),
        },
        { headers },
      );
    }
    return Response.json(await measure("wallet", workspaceWalletSummary), { headers });
  } catch {
    return Response.json(
      { error: "Wallet unavailable" },
      { status: 403, headers },
    );
  }
}
