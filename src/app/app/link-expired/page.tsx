import Link from "next/link";
export default function AppLinkExpired() {
  return (
    <div className="app-auth-state">
      <h1>We couldn’t confirm this link</h1>
      <p>
        Open the newest link in your email. If it has expired or was already
        used, you can request another below.
      </p>
      <Link className="button" href="/app/forgot-password">
        Request a reset link
      </Link>
      <Link className="app-auth-secondary" href="/app/check-email?type=verification&resend=1">
        Resend verification email
      </Link>
      <Link className="app-auth-secondary" href="/app/login">
        Back to login
      </Link>
    </div>
  );
}
