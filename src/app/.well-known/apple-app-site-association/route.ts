import release from "../../../../config/mobile-store-release.json";

export const dynamic = "force-dynamic";
export function GET() {
  // Use the application identifier prefix from the signed distribution profile.
  const prefix = process.env.DOCKED_APPLE_APP_ID_PREFIX ?? "";
  const details = /^[A-Z0-9]{10}$/.test(prefix)
    ? [
        {
          appIDs: [prefix + "." + release.appleBundleId],
          components: [{ "/": "/auth/verify" }],
        },
      ]
    : [];
  return Response.json(
    { applinks: { details } },
    {
      headers: {
        "Cache-Control": details.length ? "public, max-age=300" : "no-store",
      },
    },
  );
}
