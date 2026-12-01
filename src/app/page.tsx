import { environmentPresentation } from "@/server/presentation";
import { phoneDeliveryReady } from "@/core/public-phone";
import { PaidLaunchHome } from "@/components/paid-launch-home";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Docked Fantasy – AFL, NRL and NFL collectible cards",
  itunes: { appId: "6838915065" },
  alternates: { canonical: "/" },
};

export default async function Home() {
  // Same request-cached registration projection as signup; this controls a link,
  // while Auth and the database independently enforce admission.
  const environment = await environmentPresentation();
  const canRegister =
    environment.registrationAvailable &&
    environment.publicCustomer &&
    environment.commercialSurface &&
    process.env.DOCKED_COMMERCIAL_CHECKOUT === "true" &&
    phoneDeliveryReady();
  return <PaidLaunchHome canRegister={canRegister} />;
}
