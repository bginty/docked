import { boundedCommunityBody } from "../core/community-social";
import release from "../../config/mobile-store-release.json";

type Environment = "Production" | "Sandbox";
const endpoint = {
  Production: "https://buy.itunes.apple.com/verifyReceipt",
  Sandbox: "https://sandbox.itunes.apple.com/verifyReceipt",
};
type Evidence = {
  status?: number;
  environment?: string;
  receipt?: { bundle_id?: string; app_item_id?: number; adam_id?: number };
};
type Dependencies = {
  appId: number;
  admit: (source: string) => Promise<boolean>;
  read: (environment: Environment, receipt: string) => Promise<Evidence>;
};

// Only iOS 15 uses Apple's legacy app receipt to identify the installation.
// Neither this result nor any purchase data in that receipt grants credits.
export async function readAppleInstallReceipt(
  environment: Environment,
  receipt: string,
) {
  const response = await fetch(endpoint[environment], {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      "receipt-data": receipt,
      "exclude-old-transactions": true,
    }),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(6500),
  });
  if (!response.ok) throw Error("App Store verification unavailable");
  const bytes = await boundedCommunityBody(response, 4 * 1024 * 1024);
  return JSON.parse(new TextDecoder().decode(bytes)) as Evidence;
}

export async function appleInstallEnvironmentRequest(
  req: Request,
  deps: Dependencies,
) {
  const headers = {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  const stop = (status: number) => new Response(null, { status, headers });
  if (
    req.method !== "POST" ||
    new URL(req.url).origin !== "https://docked.com.au" ||
    req.headers.has("cookie") ||
    req.headers.has("authorization") ||
    req.headers.has("origin")
  )
    return stop(403);
  if (
    req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    return stop(415);
  if (!Number.isSafeInteger(deps.appId) || deps.appId < 1) return stop(503);
  try {
    if (
      !(await deps.admit(
        req.headers.get("x-vercel-forwarded-for") ?? "unknown",
      ))
    )
      return stop(429);
  } catch {
    return stop(503);
  }
  let receipt: string;
  try {
    const data = JSON.parse(
      new TextDecoder().decode(await boundedCommunityBody(req, 1024 * 1024)),
    );
    if (
      !data ||
      Object.keys(data).length !== 1 ||
      typeof data.receiptData !== "string"
    )
      return stop(400);
    receipt = data.receiptData;
    if (
      receipt.length < 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(receipt) ||
      Buffer.from(receipt, "base64").toString("base64") !== receipt
    )
      return stop(400);
  } catch {
    return stop(400);
  }
  try {
    let environment: Environment = "Production";
    let evidence = await deps.read(environment, receipt);
    if (evidence.status === 21007) {
      environment = "Sandbox";
      evidence = await deps.read(environment, receipt);
    }
    if (evidence.status !== 0)
      return stop(
        [21002, 21005, 21009].includes(evidence.status ?? 0) ||
          (evidence.status !== undefined &&
            evidence.status >= 21100 &&
            evidence.status <= 21199)
          ? 503
          : 403,
      );
    if (
      evidence.environment !== environment ||
      evidence.receipt?.bundle_id !== release.appleBundleId
    )
      return stop(403);
    if (
      environment === "Production" &&
      (evidence.receipt.app_item_id ?? evidence.receipt.adam_id) !== deps.appId
    )
      return stop(403);
    return Response.json(
      { environment, bundleId: release.appleBundleId },
      { headers },
    );
  } catch {
    return stop(503);
  }
}
