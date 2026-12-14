import { dynastyDeckPreview, productName } from "../brand/customer-brand";
import type { ReactNode } from "react";
import Link from "next/link";
import { AdminIcon } from "./admin-icon";
import "./signup-panel.css";

export function SignupPanel({ children }: { children: ReactNode }) {
  return <SignupFrame welcome={false}>{children}</SignupFrame>;
}

export function WelcomeSignupPanel({ children }: { children: ReactNode }) {
  return <SignupFrame welcome>{children}</SignupFrame>;
}

function SignupFrame({ children, welcome }: { children: ReactNode; welcome: boolean }) {
  return (
    <div className="signup-journey">
      <p className="signup-tagline">Fantasy sports collectibles</p>
      {welcome && (
        <header className="signup-intro">
          <h1>{dynastyDeckPreview ? <>Join <em>{productName}</em></> : <>Create your <em>{productName}</em> account</>}</h1>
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
            <a href="mailto:support@docked.com.au"><AdminIcon name="message" />Contact {productName} support</a>
            <p>Already a member? <Link href="/app/login">Log in</Link></p>
          </footer>
        )}
      </div>
    </div>
  );
}
