import { AppIcon } from "./app-icon";

export function SignupFeedback({ message, error }: { message: string; error: boolean }) {
  const passwordTitle = "Choose a different password.";
  const passwordWarning = error && message.startsWith(passwordTitle);
  return (
    <div className="signup-feedback" data-warning={error} role="status" aria-live="polite" aria-atomic="true">
      {message && <>
        <AppIcon name={error ? "shield" : "info"} size={23} />
        <div>
          {passwordWarning && <strong>Choose a different password</strong>}
          {passwordWarning ? message.slice(passwordTitle.length).trim() : message}
        </div>
      </>}
    </div>
  );
}
