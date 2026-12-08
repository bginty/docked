"use client";
import { useSearchParams } from "next/navigation";
import { isCustomerSport } from "@/core/customer-sports";
import { AppShell } from "@/components/app-shell";
import { HowToPlay } from "@/components/how-to-play";
import { useSport } from "@/components/sport-context";
import "@/components/how-to-play.css";

export default function MemberHowToPlayPage() {
  const { sport } = useSport();
  const requested = useSearchParams().get("sport");
  const selected = isCustomerSport(requested) ? requested : sport;
  return (
    <AppShell>
      <HowToPlay sport={isCustomerSport(selected) ? selected : "nfl"} />
    </AppShell>
  );
}
