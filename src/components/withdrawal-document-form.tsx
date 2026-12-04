"use client";
import { useRef, useState } from "react";
import type { FormEvent } from "react";

// Keep normal phone photos below the hosted request limit before sending them.
// The server independently checks and re-encodes every submitted image.
async function prepare(file: File) {
  if (!file.size || file.size > 20_000_000)
    throw Error("Choose a photo smaller than 20 MB.");
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(
      1,
      2200 / Math.max(img.naturalWidth, img.naturalHeight),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw Error();
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const result = await new Promise<Blob | null>((done) =>
      canvas.toBlob(done, "image/jpeg", 0.85),
    );
    if (!result || result.size > 1_850_000) throw Error();
    return result;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function WithdrawalDocumentForm({ days }: { days: number }) {
  const ticket = useRef("");
  const working = useRef(false);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [receipt, setReceipt] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (working.current) return;
    const form = event.currentTarget;
    working.current = true;
    setBusy(true);
    setMessage("");
    try {
      const data = new FormData(form);
      ticket.current ||= crypto.randomUUID();
      data.set("caseId", ticket.current);
      for (const field of ["identity", "bank"]) {
        const file = data.get(field);
        if (!(file instanceof File)) throw Error();
        try {
          data.set(field, await prepare(file), field + ".jpg");
        } catch {
          setMessage(
            "Choose a clear JPG or PNG photo or screenshot for each document. Crop the page so the details remain readable.",
          );
          return;
        }
      }
      const response = await fetch("/api/withdrawal-evidence", {
        method: "POST",
        body: data,
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok || !result.caseId) {
        setMessage(
          result.error ??
            "Could not confirm the upload. Reload to check your case.",
        );
        return;
      }
      form.reset();
      setReceipt(result.caseId);
    } catch {
      setMessage(
        "The upload could not be confirmed. Reload to check your case before retrying.",
      );
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  if (receipt)
    return (
      <div role="status">
        <h2>Documents received</h2>
        <p>
          Your case is ready for manual review. Keep this reference for support.
        </p>
        <p>{receipt}</p>
      </div>
    );
  return (
    <form onSubmit={submit} className="identity-form">
      <p>
        Use this form when you need a withdrawal review. Docked Support receives
        a private case link. An assigned reviewer checks your identity and bank
        ownership.
      </p>
      <label>
        Account holder’s full name
        <input
          name="holder"
          autoComplete="name"
          minLength={2}
          maxLength={120}
          required
        />
      </label>
      <label>
        BSB (6 digits)
        <input
          name="bsb"
          inputMode="numeric"
          pattern="[0-9]{6}"
          maxLength={6}
          required
        />
      </label>
      <label>
        Account number
        <input
          name="account"
          inputMode="numeric"
          pattern="[0-9]{5,10}"
          maxLength={10}
          autoComplete="off"
          required
        />
      </label>
      <label>
        Identity document
        <input
          name="identity"
          type="file"
          accept="image/jpeg,image/png"
          required
        />
      </label>
      <p>
        Choose a clear photo or screenshot of photo ID showing your name and
        date of birth. Cover the document number. Include proof of Australian
        residence on this image or your bank document.
      </p>
      <label>
        Proof of bank ownership
        <input name="bank" type="file" accept="image/jpeg,image/png" required />
      </label>
      <p>
        Use a bank-issued account confirmation or a screenshot of your statement
        showing the account holder, BSB and account number. Cover transactions,
        balances and unrelated details.
      </p>
      <p>
        Your submitted images stay available while your case is awaiting review.
        Docked removes the working images after a decision, or {days} days after
        you withdraw a submission. A dispute, fraud investigation or legal hold
        can require longer retention. Approved payment details and the review
        record are kept separately.{" "}
        <a href="/privacy" target="_blank" rel="noreferrer">
          Privacy notice
        </a>
      </p>
      <label>
        <input type="checkbox" name="consent" value="yes" required /> I
        authorise Docked to use these documents to check my identity and bank
        account for this withdrawal review.
      </label>
      <button className="button primary" type="submit" disabled={busy}>
        {busy ? "Submitting…" : "Submit documents to support"}
      </button>
      {message && <p role="alert">{message}</p>}
    </form>
  );
}
