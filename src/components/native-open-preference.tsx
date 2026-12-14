import { productName } from "../brand/customer-brand";
import { redirect } from "next/navigation";
import { requireAccountIdentity } from "@/server/auth";
import { rateLimit } from "@/server/db";
import {
  appOpenTrackingStart,
  openPreference,
  setOpenPreference,
} from "@/server/native-app-opens";

async function savePreference(member: string, enabled: boolean) {
  "use server";
  let saved = false;
  try {
    const who = await requireAccountIdentity();
    if (
      appOpenTrackingStart() &&
      who.user.id === member &&
      typeof enabled === "boolean" &&
      (await rateLimit(`native-open-preference:${who.user.id}`, 10))
    ) {
      await setOpenPreference(who.user.id, enabled);
      saved = true;
    }
  } catch {
    /* Show a retry message and keep the stored preference. */
  }
  redirect("/dashboard?appOpens=" + (saved ? "saved" : "error") + "#app-opens");
}

export async function NativeOpenPreference({
  member,
  result,
}: {
  member: string;
  result?: string;
}) {
  if (!appOpenTrackingStart()) return null;
  const enabled = await openPreference(member)
    .then((choice) => choice === true)
    .catch(() => null);
  return (
    <section className="app-panel" id="app-opens">
      <h2>App usage sharing</h2>
      <p>
        Include my signed-in mobile app opens in {productName}’s total. The count
        stores the day of each open without my account or device ID.
      </p>
      {enabled === null ? (
        <p role="status">Preference unavailable. Reload to try again.</p>
      ) : (
        <form action={savePreference.bind(null, member, !enabled)}>
          <p>
            Sharing is <strong>{enabled ? "on" : "off"}</strong>.
          </p>
          <button type="submit" className="button secondary">
            {enabled
              ? "Turn off app usage sharing"
              : "Turn on app usage sharing"}
          </button>
        </form>
      )}
      {result === "error" && (
        <p role="alert">Couldn’t save your preference. Please try again.</p>
      )}
      {result === "saved" && <p role="status">Preference saved.</p>}
    </section>
  );
}
