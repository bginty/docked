"use client";
import { signupChannel } from "@/core/founder-campaign";
import { productName, productUpper, supportMailto } from "../brand/customer-brand";
import Link from "next/link";
import {
  useEffect,
  useState,
  type FormEvent,
  type InputHTMLAttributes,
} from "react";
import { useRouter } from "next/navigation";
import { appSports } from "@/core/app-auth";
import { passwordHint, passwordMinimum, passwordPattern } from "@/core/member-password";
import { AdminIcon } from "./admin-icon";
import { AppIcon } from "./app-icon";
import { SignupFeedback } from "./signup-feedback";
import { MemberPasswordField } from "./member-password-field";
import { australianRegions } from "@/core/australian-region";
import { friendPackVersion, referralPeriod, type ReferralCampaign } from "@/core/referral-rewards";
import { useEnvironmentPresentation } from "./environment-context";
import {
  namedTesterNotice,
  type NamedTesterSetup,
} from "@/core/named-private-tester";

export function AppAuthField({
  label,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  if (props.type === "password" && ["password", "confirmPassword", "confirm"].includes(props.name ?? ""))
    return <MemberPasswordField label={label} {...props} />;
  return (
    <label className="app-auth-field">
      <span>{label}</span>
      <input {...props} />
    </label>
  );
}

const consentIcons: Record<string, string> = { age: "shield", terms: "file", privacy: "shield", marketing: "send" };
function Consent({
  name,
  children,
  required = false,
}: {
  name: string;
  children: React.ReactNode;
  required?: boolean;
}) {
  return (
    <label className="app-auth-check">
      <input type="checkbox" name={name} required={required} />
      {consentIcons[name] && <AdminIcon name={consentIcons[name]} />}
      <span>{children}</span>
    </label>
  );
}

export function AppAuthForm({
  mode,
  customerSetup = false,
  next,
  namedTester = null,
  referralCode,
  referralCampaign,
  friendPacks = false,
  referralSport = "afl",
  referralToken, invalidInvitation = false,
}: {
  mode: "login" | "signup" | "recover" | "reset" | "resend" | "complete";
  customerSetup?: boolean;
  next?: string;
  namedTester?: NamedTesterSetup | null;
  referralCode?: string;
  referralCampaign?: ReferralCampaign;
  friendPacks?: boolean;
  referralSport?: "afl" | "nfl" | "nrl";
  referralToken?: string;
  invalidInvitation?: boolean;
}) {
  const [invite, setInvite] = useState(referralCode ?? "");
  const [referralRegion,setReferralRegion] = useState("");
  const [checked,setChecked] = useState({code:"",message:""});
  const [skipInvitation,setSkipInvitation] = useState(false);
  const [mobileBrowser,setMobileBrowser] = useState(false);
  useEffect(()=>{
    setMobileBrowser(/Android|iPhone|iPad/i.test(navigator.userAgent) &&
      !/DockedIOS|; wv\)/i.test(navigator.userAgent) &&
      !(window as Window & {Capacitor?:{isNativePlatform?:()=>boolean}}).Capacitor?.isNativePlatform?.());
  },[]);
  useEffect(()=>{
    const code=invite.trim().toUpperCase();
    if(!friendPacks || !code) return;
    const ctrl=new AbortController();
    const timer=setTimeout(async ()=>{
      try {
        const r=await fetch("/api/referrals/validate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code,region:referralRegion}),signal:ctrl.signal});
        const result=await r.json();
        if(!ctrl.signal.aborted) setChecked({code,message:r.ok ? result.valid ? "Referral applied. Eligible members receive their pack after email and mobile verification." : "Code unavailable. Check your code and state, or clear the code to continue." : "We’ll check your code when you sign up."});
      } catch { if(!ctrl.signal.aborted) setChecked({code,message:"We’ll check your code when you sign up."}); }
    },350);
    return ()=>{clearTimeout(timer);ctrl.abort()};
  },[friendPacks,invite,referralRegion]);
  const router = useRouter();
  const environment = useEnvironmentPresentation();
  const unavailable =
    environment.reviewOnly ||
    (environment.production &&
      (!environment.accountConfigured ||
        (mode === "signup" && !environment.registrationAvailable) ||
        (["recover", "resend", "complete"].includes(mode) &&
          !environment.emailAvailable)));
  const setup = mode === "signup" || mode === "complete";
  const [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const [messageIsError, setMessageIsError] = useState(false);
  const [invited, setInvited] = useState(false);
  useEffect(() => setReady(true), []);
  const password = ["login", "signup", "reset"].includes(mode);
  const label = {
    login: "Log in",
    signup: "Create account",
    recover: "Send reset link",
    reset: "Update password",
    resend: "Resend verification email",
    complete: "Complete account setup",
  }[mode];
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || busy || unavailable) return;
    setMessageIsError(false);
    const form = event.currentTarget;
    const data = new FormData(form);
    const body: Record<string, unknown> = {
      ...Object.fromEntries(data),
      action: mode,
      app: true,
      ...(mode === "login" && next ? { next } : {}),
    };
    for (const field of form.querySelectorAll<HTMLInputElement>(
      "input[type=checkbox]",
    ))
      body[field.name] = field.checked;
    if (
      (mode === "signup" || mode === "reset") &&
      body.password !== body.confirmPassword
    ) {
      setMessageIsError(true);
      setMessage("Enter the same password in both fields.");
      form.querySelector<HTMLInputElement>("[name=confirmPassword]")?.focus();
      return;
    }
    if (mode === "signup" && body.analytics === true && navigator.doNotTrack !== "1") {
      const platform = (window as Window & { Capacitor?: { getPlatform?: () => string } }).Capacitor?.getPlatform?.();
      body.signupPlatform = platform === "ios" ? "iOS" : platform === "android" ? "Android" : "Web";
      body.signupSource = signupChannel(new URLSearchParams(location.search));
    }
    if (!invited || !environment.invitationAllowed || environment.production)
      delete body.invitationCode;
    if (typeof body.referralCode !== "string" || !body.referralCode.trim()) delete body.referralCode;
    else if (friendPacks) {
      body.referralCampaign = friendPackVersion;
      body.referralMethod = referralCode && invite.trim().toUpperCase()===referralCode.toUpperCase() ? "link" : "code";
      if(referralToken && !skipInvitation) body.referralToken = referralToken;
    }
    else if (referralCampaign) body.referralCampaign = referralCampaign.version;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(
        mode === "complete" ? "/api/auth/invitation-setup" : "/api/auth",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      const result = await response.json();
      if (!response.ok || result.error) {
        setMessageIsError(true);
        setMessage(
          result.error ??
            "We couldn’t finish this step. Try again or contact support.",
        );
        return;
      }
      if (result.redirect) {
        router.replace(result.redirect);
        router.refresh();
      } else if (["signup", "recover", "resend"].includes(mode))
        router.replace(
          `/app/check-email?type=${mode === "recover" ? "recovery" : "verification"}`,
        );
      else setMessage(result.message ?? "Saved.");
    } catch {
      setMessageIsError(true);
      setMessage(`${productName} cannot connect right now. Reconnect and try again.`);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="app-auth-form"
      method="post"
      action={mode === "complete" ? "/api/auth/invitation-setup" : "/api/auth"}
      onSubmit={submit}
      data-api-ready={String(ready)}
    >
      {setup && (
        <>
          <AppAuthField
            label="Username"
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            minLength={3}
            maxLength={24}
            pattern="[A-Za-z][A-Za-z0-9_]{2,23}"
            title="3–24 letters, numbers or underscores; start with a letter"
            aria-describedby="signup-name-help"
            required
          />
          <p className="app-auth-hint" id="signup-name-help">
            Use 3–24 letters, numbers or underscores. Start with a letter.
          </p>
        </>
      )}
      {mode !== "reset" && mode !== "complete" && (
        <AppAuthField
          label="Email"
          name="email"
          type="email"
          autoComplete={mode === "login" ? "username" : "email"}
          autoCapitalize="none"
          spellCheck={false}
          inputMode="email"
          maxLength={254}
          required
        />
      )}
      {password && (
        <AppAuthField
          label="Password"
          name="password"
          type="password"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          minLength={mode === "login" ? undefined : passwordMinimum}
          pattern={mode === "login" ? undefined : passwordPattern}
          title={mode === "login" ? undefined : passwordHint}
          maxLength={128}
          required
        />
      )}
      {(mode === "signup" || mode === "reset") && (
        <>
          <AppAuthField
            label="Confirm password"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            minLength={passwordMinimum}
            maxLength={128}
            required
          />
        </>
      )}
      {mode === "signup" && friendPacks && (
        <>
          {invalidInvitation && !skipInvitation && <p role="alert">This email invitation is unavailable. Enter a valid referral code or continue without one.</p>}
          <AppAuthField label="Referral code (optional)" name="referralCode" value={invite}
            readOnly={!!referralToken && !skipInvitation} onChange={event => setInvite(event.target.value)} maxLength={64} autoComplete="off" spellCheck={false} />
          {referralToken && !skipInvitation && <><small>Register with the address that received this invitation.</small><button type="button" onClick={()=>{setSkipInvitation(true);setInvite("")}}>Remove invitation</button></>}
          {invite.trim() && checked.code===invite.trim().toUpperCase() && <small role="status">{checked.message}</small>}
          {mobileBrowser && !skipInvitation && referralCode && checked.code===invite.trim().toUpperCase() && invite===referralCode &&
            <a href={"docked://app/signup?"+(referralToken ? new URLSearchParams({invite:referralToken}) : new URLSearchParams({ref:referralCode,campaign:friendPackVersion,sport:referralSport}))}>Continue in the {productUpper} app</a>}
          {invite.trim() && <label className="app-auth-field">
            <span>Sport for your free pack</span>
            <select name="referralSport" defaultValue={referralSport}>
              <option value="afl">Aussie Rules</option><option value="nrl">Rugby League</option><option value="nfl">American Football</option>
            </select>
            <small>You get one Standard 9-card pack after you verify your email and Australian mobile and meet the <Link href="/rewards">eligibility requirements</Link>.</small>
          </label>}
        </>
      )}
      {mode === "signup" && referralCode !== undefined && referralCampaign && (
        <>
          <AppAuthField
            label="Referral code (optional)"
            name="referralCode"
            defaultValue={referralCode}
            pattern="[0-9A-Fa-f]{16}"
            maxLength={16}
            autoComplete="off"
            spellCheck={false}
            title="Enter the 16-character code from your friend"
          />
          <p className="app-auth-hint">
            Both members must be adults in {referralCampaign.states.join(", ")}.
            Your friend earns one free spin when you verify your new account’s
            email and eligible Australian mobile. Each verified number can
            qualify once. No purchase is required. Each spin wins a Standard
            pack: five of the nine slots award one card, three award three
            cards, and one awards nine cards.{" "}
            Entry period runs from {referralPeriod(referralCampaign)} and closes early at {referralCampaign.limit.toLocaleString("en-AU")} eligible referrals.{" "}
            <Link href={referralCampaign.rulesPath}>Dated promotion rules</Link> ·{" "}
            <Link href="/rewards">Dates, eligibility and privacy</Link>
          </p>
        </>
      )}
      {setup && (
        <>
          {mode === "complete" && environment.liveBeta && (
            <>
              {!customerSetup && (
                <AppAuthField
                  label="Private beta admission code"
                  name="betaAdmissionCode"
                  type="password"
                  autoComplete="off"
                  pattern="[a-f0-9]{64}"
                  minLength={64}
                  maxLength={64}
                  required
                />
              )}
              <Consent name="betaRules" required>
                I accept the{" "}
                <Link href="/beta-policies" target="_blank">
                  free beta participation, community and fantasy competition
                  rules
                </Link>
                .
              </Consent>
            </>
          )}
          {mode === "signup" && environment.publicCustomer && (
            <h2 className="entry-section">Eligibility</h2>
          )}
          <div className="app-auth-region">
            <AppAuthField
              label="Country"
              name="country"
              placeholder="AU"
              defaultValue={
                namedTester?.country ??
                (customerSetup || environment.publicCustomer ? "AU" : undefined)
              }
              readOnly={
                !!namedTester || customerSetup || environment.publicCustomer
              }
              autoComplete="country"
              pattern="[A-Z]{2}"
              maxLength={2}
              required
            />
            {namedTester ? (
              <AppAuthField
                label="State"
                name="state"
                value="CA"
                readOnly
                autoComplete="address-level1"
              />
            ) : environment.liveBeta || environment.publicCustomer ? (
              <label className="app-auth-field">
                <span>State</span>
                <select
                  name="state"
                  autoComplete="address-level1"
                  onChange={event=>setReferralRegion(event.target.value)}
                  defaultValue=""
                  required
                >
                  <option value="" disabled>
                    Select
                  </option>
                  {australianRegions.map(([code]) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <AppAuthField
                label="State"
                name="state"
                placeholder="VIC"
                onChange={event=>setReferralRegion(event.target.value)}
                autoComplete="address-level1"
                maxLength={50}
                required
              />
            )}
          </div>
          {namedTester && (
            <section aria-label="Your private testing invitation">
              <h2>Your private testing invitation</h2>
              {namedTesterNotice.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
              <input
                type="hidden"
                name="namedTesterVersion"
                value={namedTester.version}
              />
              <Consent name="namedTesterRules" required>
                I accept this personal private testing exception.
              </Consent>
            </section>
          )}
          <Consent name="age" required>
            I am 18 or older and meet the legal age for my region.
          </Consent>
          <Consent name="terms" required>
            I accept the{" "}
            <Link
              href={environment.liveBeta ? "/beta-policies#terms" : "/terms"}
              target="_blank"
            >
              Terms
            </Link>
            .
          </Consent>
          <Consent name="privacy" required>
            I accept the{" "}
            <Link
              href={
                environment.liveBeta ? "/beta-policies#privacy" : "/privacy"
              }
              target="_blank"
            >
              Privacy Policy
            </Link>
            .
          </Consent>
          {!customerSetup && (
            <Consent name="marketing">
              Send me {productName} marketing updates (optional). I can unsubscribe at any time.
            </Consent>
          )}
          {!environment.production && environment.invitationAllowed && (
            <label className="app-auth-check">
              <input
                type="checkbox"
                checked={invited}
                onChange={(e) => setInvited(e.target.checked)}
              />
              <span>I have a Preview invitation</span>
            </label>
          )}
          {!environment.production &&
            environment.invitationAllowed &&
            invited && (
              <>
                <AppAuthField
                  label="Private invitation code"
                  name="invitationCode"
                  autoComplete="off"
                  spellCheck={false}
                  autoCapitalize="none"
                  required
                />
                <p className="app-auth-hint">
                  Your invitation confirms test access, not email ownership. No
                  email is sent. Keep the code private.
                </p>
              </>
            )}
        </>
      )}
      {mode === "login" && (
        <Link className="app-auth-secondary" href="/app/forgot-password">
          Forgot password?
        </Link>
      )}
      {unavailable && (
        <p className="app-auth-hint" role="status">
          {mode === "signup"
            ? (environment.reason ?? "Public registration is not open yet.")
            : !environment.accountConfigured
              ? "Account services are unavailable."
              : "Account email is not enabled. No message will be sent."}
        </p>
      )}
      <button
        className="button app-auth-submit"
        disabled={!ready || busy || unavailable}
      >
        {busy ? "Please wait…" : label}{setup && <AppIcon name="arrow" size={19} />}
      </button>
      {setup ? <SignupFeedback message={message} error={messageIsError} /> : (
        <p className="app-auth-message" role="status" aria-live="polite">{message}</p>
      )}
      {mode === "login" && !unavailable && environment.emailAvailable && (
        <Link className="app-auth-secondary" href="/app/check-email?type=verification&resend=1">
          Resend verification email
        </Link>
      )}
      {message && mode === "complete" && (
        <a href={supportMailto}>Contact {productName} support</a>
      )}
      <noscript>
        Enable JavaScript to securely use your {productName} account.
      </noscript>
    </form>
  );
}

export type AppOnboardingPreferences = {
  sports: string[];
  interests: "edges" | "community" | "both";
  officialEdges: boolean;
  followedMembers: boolean;
  replies: boolean;
  timezone: string;
  country: string;
  state: string;
  username: string;
};
export function AppOnboardingForm({
  essentialsOnly = false,
  legalRequired,
  usernameRequired,
  minimumAge,
  preferences,
  endpoint = "/api/member",
  completionPath = "/fantasy/play",
  termsHref = "/terms",
}: {
  essentialsOnly?: boolean;
  legalRequired: boolean;
  usernameRequired: boolean;
  minimumAge: number | null;
  preferences: AppOnboardingPreferences;
  endpoint?: "/api/member" | "/api/auth/public-member-setup";
  completionPath?: "/fantasy/play" | "/app/onboarding/public";
  termsHref?: "/terms" | "/commercial-policy";
}) {
  const router = useRouter();
  const {
    production,
    fantasyPreview: previewOnly,
    fantasyProduction,
  } = useEnvironmentPresentation();
  const fantasyPreview = true;
  void previewOnly;
  void fantasyProduction;
  const essentialsRequired = legalRequired || usernameRequired;
  const lastStep = essentialsOnly ? 0 : 3;
  const [step, setStep] = useState(
      essentialsOnly || essentialsRequired ? 0 : 1,
    ),
    [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const [username, setUsername] = useState(preferences.username);
  const [sports, setSports] = useState(preferences.sports),
    [interests, setInterests] = useState(preferences.interests);
  const [notices, setNotices] = useState({
    officialEdges: false,
    followedMembers: preferences.followedMembers,
    replies: preferences.replies,
  });
  const [legal, setLegal] = useState({
    country: preferences.country,
    state: preferences.state,
    age: false,
    terms: false,
    privacy: false,
  });
  useEffect(() => setReady(true), []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || busy) return;
    if (step < lastStep) {
      setStep(step + 1);
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "app_onboarding",
          ...(essentialsOnly ? { savePreferences: false } : {}),
          sports,
          interests,
          ...notices,
          timezone:
            Intl.DateTimeFormat().resolvedOptions().timeZone ||
            preferences.timezone,
          ...(usernameRequired ? { username } : {}),
          ...(legalRequired ? legal : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok || result.error) {
        setMessage(result.error ?? "Unable to save your account setup.");
        return;
      }
      router.replace(
        result.redirect === "/app/owner-setup"
          ? "/app/owner-setup"
          : completionPath,
      );
      router.refresh();
    } catch {
      setMessage(
        "Connection interrupted. Your changes have not been confirmed. Please retry.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      onSubmit={submit}
      className="app-auth-form app-onboarding"
      method="post"
      action={endpoint}
      data-api-ready={String(ready)}
    >
      <p className="app-auth-step">
        {step === 0 ? "Before you enter" : `Step ${step} of 3`}
      </p>
      <h1>
        {
          [
            essentialsRequired ? "A few essentials" : "Finish account setup",
            "Choose what you follow",
            "What interests you?",
            "Stay in the conversation",
          ][step]
        }
      </h1>
      {step === 0 && (
        <>
          {usernameRequired && (
            <AppAuthField
              label="Public username"
              name="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              minLength={3}
              maxLength={24}
              pattern="[A-Za-z][A-Za-z0-9_]{2,23}"
              title="3–24 letters, numbers or underscores; start with a letter"
              required
            />
          )}
          {legalRequired && (
            <>
              <p className="app-auth-hint">
                {production
                  ? "Your account does not grant access to features restricted in your region."
                  : "Preview access is for invited adults. It is not public regional approval."}
              </p>
              <div className="app-auth-region">
                <AppAuthField
                  label="Country"
                  value={legal.country}
                  onChange={(e) =>
                    setLegal({ ...legal, country: e.target.value.toUpperCase() })
                  }
                  pattern="[A-Z]{2}"
                  maxLength={2}
                  autoComplete="country"
                  required
                />
                <AppAuthField
                  label="State"
                  value={legal.state}
                  onChange={(e) => setLegal({ ...legal, state: e.target.value })}
                  maxLength={50}
                  autoComplete="address-level1"
                  required
                />
              </div>
              {(
                [
                  [
                    "age",
                    `I am ${minimumAge ?? 18} or older and meet the legal age for my region.`,
                  ],
                  [
                    "terms",
                    <>
                      I accept the{" "}
                      <Link href={termsHref} target="_blank">
                        Terms
                      </Link>
                      .
                    </>,
                  ],
                  [
                    "privacy",
                    <>
                      I accept the{" "}
                      <Link href="/privacy" target="_blank">
                        Privacy Policy
                      </Link>
                      .
                    </>,
                  ],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="app-auth-check">
                  <input
                    type="checkbox"
                    required
                    checked={legal[key]}
                    onChange={(e) =>
                      setLegal({ ...legal, [key]: e.target.checked })
                    }
                  />
                  <AdminIcon name={consentIcons[key]} />
                  <span>{label}</span>
                </label>
              ))}
            </>
          )}
        </>
      )}
      {step === 1 && (
        <>
          <p className="app-auth-hint">
            Choose your sports. You can change your preferences later. Available
            competitions follow each sport’s eligibility rules.
          </p>
          <div className="app-sport-options">
            {appSports.map(([value, label]) => (
              <label
                key={value}
                className="app-choice"
                data-selected={sports.includes(value)}
              >
                <input
                  type="checkbox"
                  checked={sports.includes(value)}
                  onChange={(e) =>
                    setSports(
                      e.target.checked
                        ? [...sports, value]
                        : sports.filter((v) => v !== value),
                    )
                  }
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </>
      )}
      {step === 2 && (
        <>
          <p className="app-auth-hint">
            You can explore everything. This only personalises your preferences.
          </p>
          {(
            [
              ["edges", "Fantasy cards"],
              ["community", "Community"],
              ["both", "Both"],
            ] as const
          ).map(([value, label]) => (
            <label
              key={value}
              className="app-choice"
              data-selected={value === interests}
            >
              <input
                name="interests"
                type="radio"
                checked={value === interests}
                onChange={() => setInterests(value)}
              />
              <span>
                {fantasyPreview && value === "edges"
                  ? "Fantasy competitions"
                  : label}
              </span>
            </label>
          ))}
        </>
      )}
      {step === 3 && (
        <>
          <p className="app-auth-hint">
            Choose the updates you want. You can change these later.
          </p>
          {(
            [
              ["followedMembers", "People I follow"],
              ["replies", "Replies & comments"],
            ] as const
          ).map(([key, label]) => (
            <label
              className="app-choice"
              key={key}
              data-selected={notices[key]}
            >
              <input
                type="checkbox"
                checked={notices[key]}
                onChange={(e) =>
                  setNotices({ ...notices, [key]: e.target.checked })
                }
              />
              <span>{label}</span>
            </label>
          ))}
          <p className="app-auth-hint">
            In-app preferences only. Android push is not configured, so no
            device permission is requested.
          </p>
        </>
      )}
      <div className="app-onboarding-actions">
        {step > (essentialsRequired ? 0 : 1) && (
          <button
            className="button ghost"
            type="button"
            onClick={() => setStep(step - 1)}
          >
            Back
          </button>
        )}
        <button className="button" disabled={!ready || busy}>
          {busy ? "Saving…" : step === lastStep ? `Enter ${productName}` : "Continue"}
        </button>
      </div>
      {step > 0 && step < 3 && (
        <button
          className="app-auth-skip"
          type="button"
          onClick={() => setStep(step + 1)}
        >
          Skip this step
        </button>
      )}
      <p role="status" className="app-auth-message">
        {message}
      </p>
    </form>
  );
}
