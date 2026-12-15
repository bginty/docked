import { creditName, productName } from "../brand/customer-brand";
import { competitionNames } from "@/core/competition-display";
import Link from "next/link";
export function PackProducts() {
  return (
    <section className="fantasy-section" aria-label={`${productName} packs`}>
      <h2>{productName} packs</h2>
      <p>
        Standard and Premium test packs each contain nine American Football cards. Purchases
        use {creditName} only.
      </p>
      <p>
        Real-money purchases are unavailable. Free starter packs and existing
        entitlements keep their original terms.
      </p>
      <Link className="fantasy-button" href="/fantasy/test-wallet?view=packs">
        Explore test packs
      </Link>
      <p>
        Scoring follows each competition’s published rules. {competitionNames.SALARY_CAP} budgets
        are separate from your wallet.
      </p>
    </section>
  );
}
