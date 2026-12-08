import { redirect } from "next/navigation";
import { identity } from "@/server/auth";
import { tradeAlertLink } from "@/core/trade-alert-link";

export const dynamic = "force-dynamic";

export default async function OpenTrade({
  searchParams,
}: {
  searchParams: Promise<{ offerRoom?: string; focus?: string }>;
}) {
  const { offerRoom, focus } = await searchParams;
  const entry = tradeAlertLink(offerRoom, focus);
  if (!entry) redirect("/notifications");
  const who = await identity();
  if (!who) redirect("/app/login?next=" + encodeURIComponent(entry));
  if (who.mfaRequired && who.aal !== "aal2")
    redirect("/mfa?next=" + encodeURIComponent(entry));
  if (who.postBetaOwner && !who.customerView) {
    return (
      <section className="app-panel">
        <h1>Trade message</h1>
        <form
          method="post"
          action={"/api/owner-view?mode=customer&" + entry.split("?")[1]}
        >
          <button className="button primary">Open in customer view</button>
        </form>
      </section>
    );
  }
  redirect(tradeAlertLink(offerRoom, focus, "market")!);
}
