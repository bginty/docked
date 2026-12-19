import { dynastyDeckBrand, productName, supportMailto } from "../brand/customer-brand";
import type { ReactNode } from "react";
import Link from "next/link";
import { AdminIcon } from "./admin-icon";
import "./signup-panel.css";

export function SignupPanel({ children }: { children: ReactNode }) {
  return <SignupFrame welcome={false}>{children}</SignupFrame>;
}

export function WelcomeSignupPanel({ children, registration }: { children: ReactNode; registration?: "open" | "closed" }) {
  return <SignupFrame welcome registration={registration}>{children}</SignupFrame>;
}

function SignupFrame({ children, welcome, registration }: { children: ReactNode; welcome: boolean; registration?: "open" | "closed" }) {
  return (
    <div className={registration ? "signup-journey account-entry" : "signup-journey"}>
      {registration ? (
        <header className="entry-intro">
          <div><span>Fantasy sports · Australia</span><Link href="/app/login">Log in</Link></div>
          <h1>Join {productName}</h1>
          {registration === "open" && (
            <p>Eligible new members aged 18+ get <strong>15 free Core packs</strong> after verifying their email and Australian mobile.</p>
          )}
          <ol aria-label="Getting started" className="entry-steps">
            <li>Account</li><li>Eligibility</li><li>Verify</li>
          </ol>
        </header>
      ) : <p className="signup-tagline">Fantasy sports collectibles</p>}
      {welcome && !registration && (
        <header className="signup-intro">
          <h1>{dynastyDeckBrand ? <>Join <em>{productName}</em></> : <>Create your <em>{productName}</em> account</>}</h1>
          <ul aria-label={`What you can do on ${productName}`}>
            <li><AdminIcon name="cards" /><span>Collect<br />digital cards</span></li>
            <li><AdminIcon name="users" /><span>Build<br />your teams</span></li>
            <li><AdminIcon name="trophy" /><span>Compete in<br />fantasy sports</span></li>
          </ul>
        </header>
      )}
      <div className="signup-panel">
        {children}
        {welcome && (
          <footer className="signup-footer">
            <a href={supportMailto}><AdminIcon name="message" />Contact {productName} support</a>
            {!registration && <p>Already a member? <Link href="/app/login">Log in</Link></p>}
          </footer>
        )}
      </div>
    </div>
  );
}
