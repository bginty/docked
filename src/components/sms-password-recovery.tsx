"use client";
import { productName } from "../brand/customer-brand";
import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AppAuthField, AppAuthForm } from "./app-auth-forms";

export function SmsPasswordRecovery() {
  const router = useRouter();
  const [method, setMethod] = useState<"text" | "email">("text");
  const [sent, setSent] = useState(false), [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState(""), [phone, setPhone] = useState(""), [code, setCode] = useState("");
  const pending = useRef(false);
  async function send(action: "send" | "verify") {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/auth/sms-recovery", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, email, phone, ...(action === "verify" ? { code } : {}) }),
      });
      const result = await res.json();
      if (!res.ok) { setMessage(result.error); return; }
      if (action === "verify") { router.replace("/app/reset-password"); router.refresh(); return; }
      setCode(""); setSent(true);
      setMessage("If the details match your account, a six-digit code will arrive by text. It expires in five minutes.");
    } catch { setMessage(`${productName} couldn’t connect. Try again or use email.`); }
    finally { pending.current = false; setBusy(false); }
  }
  function submit(e: FormEvent) { e.preventDefault(); void send(sent ? "verify" : "send"); }
  return <>
    <fieldset className="recovery-method">
      <legend>How would you like to reset your password?</legend>
      {(["text", "email"] as const).map(value => <label key={value}>
        <input type="radio" name="recovery-method" disabled={busy} checked={method === value}
          onChange={() => { setMethod(value); setSent(false); setCode(""); setMessage(""); }} />
        {value === "text" ? "Text message" : "Email link"}
      </label>)}
    </fieldset>
    {method === "email" ? <AppAuthForm mode="recover" /> : <form className="app-auth-form" onSubmit={submit}>
      <AppAuthField label="Account email" type="email" autoComplete="email" name="email" autoCapitalize="none"
        value={email} onChange={e => setEmail(e.target.value)} required maxLength={254} readOnly={sent} />
      <AppAuthField label="Verified Australian mobile" type="tel" autoComplete="tel" name="phone"
        value={phone} onChange={e => setPhone(e.target.value)} required maxLength={40} readOnly={sent} />
      {sent && <AppAuthField label="Six-digit text code" inputMode="numeric" autoComplete="one-time-code"
        name="code" pattern="[0-9]{6}" minLength={6} maxLength={6} required autoFocus value={code} onChange={e => setCode(e.target.value)} />}
      <button className="button app-auth-submit" disabled={busy}>{busy ? "Please wait…" : sent ? "Verify code" : "Send text code"}</button>
      {sent && <><button type="button" disabled={busy} onClick={() => void send("send")}>Send another code</button>
        <button type="button" disabled={busy} onClick={() => { setSent(false); setCode(""); setMessage(""); }}>Change email or mobile</button></>}
      <p role="status" aria-live="polite">{message}</p>
    </form>}
  </>;
}
