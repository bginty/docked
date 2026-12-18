"use client";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { boundedFetch } from "@/core/bounded-request";
import { productName } from "@/brand/customer-brand";

// Keep normal phone photos below the hosted request limit before sending them.
// The server independently checks and re-encodes every submitted image.
async function prepare(file: File) {
  if (!file.size || file.size > 20_000_000)
    throw Error("Choose a photo smaller than 20 MB.");
  // The page permits local data images. A blob URL is blocked by its image policy.
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(Error());
    reader.onabort = reader.onerror = () => reject(Error());
    reader.readAsDataURL(file);
  });
  const img = new Image();
  img.src = url;
  await img.decode();
  if (Math.min(img.naturalWidth, img.naturalHeight) < 240)
    throw Error("Use an image at least 240 pixels on each side.");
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
  for (const quality of [0.85, 0.72, 0.6]) {
    const result = await new Promise<Blob | null>((done) =>
      canvas.toBlob(done, "image/jpeg", quality),
    );
    if (result && result.size <= 1_650_000) return result;
  }
  throw Error("Crop the image to the relevant page and try again.");
}

export function WithdrawalDocumentForm({
  days,
  caseId,
}: {
  days: number;
  caseId: string;
}) {
  const working = useRef(false);
  const [ready, setReady] = useState(false),
    [stage, setStage] = useState(""),
    [message, setMessage] = useState(""),
    [receipt, setReceipt] = useState("");
  useEffect(() => {
    setReady(true);
    function restore() {
      working.current = false;
      setStage("");
    }
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    if (working.current) {
      event.preventDefault();
      return;
    }
    const form = event.currentTarget;
    const data = new FormData(form);
    const holder = String(data.get("holder") ?? "").trim();
    const bsb = String(data.get("bsb") ?? "")
      .trim()
      .replace(/[ -]/g, "");
    const account = String(data.get("account") ?? "")
      .trim()
      .replace(/ /g, "");
    const checks: [string, boolean, string][] = [
      [
        "holder",
        holder.length >= 2 && holder.length <= 120,
        "Enter the account holder’s full name.",
      ],
      [
        "bsb",
        /^[0-9]{6}$/.test(bsb),
        "Enter a six-digit BSB. A hyphen or space is fine.",
      ],
      [
        "account",
        /^[0-9]{5,10}$/.test(account),
        "Enter an account number with 5 to 10 digits.",
      ],
      [
        "identity",
        Boolean((data.get("identity") as File | null)?.size),
        "Choose your identity document.",
      ],
      [
        "bank",
        Boolean((data.get("bank") as File | null)?.size),
        "Choose your proof of bank ownership.",
      ],
      [
        "consent",
        data.get("consent") === "yes",
        "Tick the authorisation box to submit your documents.",
      ],
    ];
    const missing = checks.find(([, valid]) => !valid);
    if (missing) {
      event.preventDefault();
      setMessage(missing[2]);
      const input = form.elements.namedItem(missing[0]) as HTMLInputElement;
      input.setCustomValidity(missing[2]);
      input.reportValidity();
      input.setCustomValidity("");
      return;
    }
    const identity = data.get("identity") as File;
    const bank = data.get("bank") as File;
    if (
      [identity, bank].every((file) =>
        ["image/jpeg", "image/png"].includes(file.type),
      ) &&
      identity.size + bank.size <= 3_500_000
    ) {
      // Normal form navigation supplies the receipt even in embedded browsers.
      working.current = true;
      setStage("Uploading documents…");
      setMessage("");
      return;
    }
    event.preventDefault();
    working.current = true;
    setStage("Preparing documents…");
    setMessage("");
    try {
      data.set("holder", holder);
      data.set("bsb", bsb);
      data.set("account", account);
      for (const field of ["identity", "bank"]) {
        const file = data.get(field);
        if (!(file instanceof File)) throw Error();
        try {
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            const timeout = new Promise<never>((_, reject) => {
              timer = setTimeout(
                () =>
                  reject(
                    Error(
                      "Preparing the photo took too long. Choose a smaller JPG or a screenshot.",
                    ),
                  ),
                20_000,
              );
            });
            data.set(
              field,
              await Promise.race([prepare(file), timeout]),
              field + ".jpg",
            );
          } finally {
            clearTimeout(timer);
          }
        } catch (error) {
          const hint =
            error instanceof Error && error.name === "Error" && error.message
              ? error.message
              : "Choose a clear JPG or PNG photo or screenshot.";
          setMessage(
            (field === "identity"
              ? "Identity document"
              : "Proof of bank ownership") +
              " — " +
              hint,
          );
          return;
        }
      }
      setStage("Uploading documents…");
      const response = await boundedFetch(
        "/api/withdrawal-evidence",
        {
          method: "POST",
          headers: { Accept: "application/json" },
          body: data,
          cache: "no-store",
        },
        90_000,
      );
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
      setStage("");
    }
  }
  if (receipt)
    return (
      <div role="status">
        <h2>Pending verification</h2>
        <p>
          Documents received. {productName} is reviewing your identity and bank
          account.
        </p>
        <p>{receipt}</p>
        <a href="/profile/identity-verification">Check verification status</a>
      </div>
    );
  return (
    <form
      onSubmit={submit}
      noValidate={ready}
      method="post"
      action="/api/withdrawal-evidence"
      encType="multipart/form-data"
      className="identity-form"
    >
      <input type="hidden" name="caseId" value={caseId} />
      <p>
        Use this form when you need a withdrawal review. {productName} Support receives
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
        <input name="bsb" inputMode="numeric" required />
      </label>
      <label>
        Account number
        <input name="account" inputMode="numeric" autoComplete="off" required />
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
        {productName} removes the working images after a decision, or {days} days after
        you withdraw a submission. A dispute, fraud investigation or legal hold
        can require longer retention. Approved payment details and the review
        record are kept separately.{" "}
        <a href="/privacy" target="_blank" rel="noreferrer">
          Privacy notice
        </a>
      </p>
      <label>
        <input type="checkbox" name="consent" value="yes" required /> I
        authorise {productName} to use these documents to check my identity and bank
        account for this withdrawal review.
      </label>
      {message && <p role="alert">{message}</p>}
      <noscript>
        Choose JPG or PNG images under 3.5 MB combined. A screenshot of each
        document works.
      </noscript>
      <button
        className="button primary"
        type="submit"
        disabled={Boolean(stage)}
        aria-live="polite"
      >
        {stage || "Submit documents to support"}
      </button>
    </form>
  );
}
