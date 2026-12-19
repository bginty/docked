"use client";
import { dynastyDeckBrand, productName, productUpper } from "../brand/customer-brand";
import domains from "../../config/dynasty-deck-domains.json";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { friendPackVersion } from "@/core/referral-rewards";
import { referralHelp, type FriendDashboard } from "@/core/friend-dashboard";
import { finishedFoilPack } from "@/core/foil-pack-artwork";
import { sportDisplayName } from "@/core/customer-sports";
import type { PublicSport } from "@/core/public-customer";
import { FoilPackFace } from "./foil-pack-face";
import "./friend-invite.css";

export function FriendInvite({
  dashboard,
  sport,
}: {
  dashboard: FriendDashboard;
  sport: PublicSport;
}) {
  const [selected, setSelected] = useState(sport);
  const [copied, setCopied] = useState("");
  const [receipt, setReceipt] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(dashboard.sent);
  const [pending, setPending] = useState(dashboard.pending);
  const [origin, setOrigin] = useState("");
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    const { protocol, origin, hostname } = window.location;
    const installed = !/^https?:$/.test(protocol);
    const legacy = hostname === "docked.com.au" || hostname === "www.docked.com.au";
    setOrigin(
      dynastyDeckBrand && (legacy || installed)
        ? "https://" + domains.primary
        : installed ? "https://docked.com.au" : origin,
    );
    setCanShare(typeof navigator.share === "function");
  }, []);
  useEffect(() => {
    if (!receipt) return;
    let active = true,
      timer: ReturnType<typeof setTimeout>,
      attempts = 0;
    async function check() {
      if (!active) return;
      try {
        const response = await fetch(
          "/api/referrals/invitations?ticket=" + receipt,
          { cache: "no-store" },
        );
        const result = response.ok ? await response.json() : {};
        if (!active) return;
        if (Number.isInteger(result.sent)) setSent(result.sent);
        if (Number.isInteger(result.pending)) setPending(result.pending);
        if (result.status === "sent") {
          setNotice("Invitation sent.");
          setReceipt("");
          return;
        }
        if (result.status === "review") {
          setNotice(
            "Delivery couldn’t be confirmed. Contact support before sending again.",
          );
          setReceipt("");
          return;
        }
      } catch {
        /* A scheduled delivery can finish after this screen closes. */
      }
      if (active && ++attempts < 24)
        timer = setTimeout(check, Math.min(30000, 5000 * attempts));
    }
    timer = setTimeout(check, 3000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [receipt]);
  const code = dashboard.code;
  const link =
    origin && code
      ? origin +
        "/app/signup?" +
        new URLSearchParams({
          ref: code,
          campaign: friendPackVersion,
          sport: selected,
        })
      : "";
  const art = finishedFoilPack({
    sport: selected,
    count: 9,
    name: "Standard 9-card pack",
  })!;
  const eligible = dashboard.reason === "eligible" && !!code;
  const help =
    referralHelp[
      dashboard.reason === "eligible" ? "unavailable" : dashboard.reason
    ];
  async function shareInvite() {
    if (!link || !eligible) return;
    setCopied("");
    try {
      await navigator.share({
        title: "Join " + productName,
        text: "Join me for " + sportDisplayName(selected) + " on " + productName + ".",
        url: link,
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      setCopied("Sharing unavailable. Use Copy referral link instead.");
    }
  }
  async function copy(value: string, name: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(name + " copied.");
    } catch {
      setCopied(name === "Code" ? "Select the code above and copy it." : "Open View referral link and copy the link.");
    }
  }
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget,
      data = new FormData(form);
    setBusy(true);
    setNotice("");
    try {
      const r = await fetch("/api/referrals/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: String(data.get("email")).trim(),
          sport: selected,
          consent: data.has("permission"),
        }),
      });
      const result = await r.json();
      if (!r.ok) throw Error(result.error ?? "Please try again.");
      setReceipt(result.ticket);
      setNotice("Invitation requested. Delivery usually takes a few minutes.");
      form.reset();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="friend-page">
      <header>
        <h1>Refer a friend</h1>
        <p>{dashboard.customerOnly ? "Give a friend a pack." : "Give a pack. Get a pack."}</p>
      </header>
      <section className="friend-reward" aria-label="Referral reward">
        <div className="friend-packs">
          {(dashboard.customerOnly ? ["Your friend"] : ["Your friend", "You"]).map((label) => (
            <figure key={label}>
              <FoilPackFace asset={art} sizes="100px" />
              <figcaption>{label}</figcaption>
            </figure>
          ))}
        </div>
        <strong>{dashboard.customerOnly ? "One Standard 9-card pack for your friend" : "One Standard 9-card pack each"}</strong>
        <span>{sportDisplayName(selected)}</span>
      </section>
      <div className="friend-terms">
        <p>For eligible new members aged 18+ in NSW, VIC, QLD or TAS. Your friend uses your code or link at signup, chooses the sport and verifies their email and Australian mobile.</p>
        <p>{dashboard.customerOnly ? "Owner invitations reward your friend only." : "You each get a pack in the sport they choose."} <Link href="/rewards">Full eligibility</Link></p>
      </div>
      <section className="friend-panel">
        {eligible ? (
          <>
            <label htmlFor="friend-sport">Suggested sport</label>
            <select
              id="friend-sport"
              value={selected}
              onChange={(e) => setSelected(e.target.value as PublicSport)}
            >
              {(["afl", "nrl", "nfl"] as const).map((s) => (
                <option value={s} key={s}>
                  {sportDisplayName(s)}
                </option>
              ))}
            </select>
            <div className="referral-ticket">
              <div><h2>Your referral code</h2><output className="friend-code">{code}</output></div>
              <button onClick={() => copy(code!, "Code")}>Copy Code</button>
            </div>
            <details className="friend-link-detail">
              <summary>View referral link</summary>
              <label htmlFor="friend-url">Referral link</label>
              <input
                id="friend-url"
                readOnly
                value={link}
                onFocus={(e) => e.target.select()}
              />
            </details>
            <div className="friend-actions">
              <button
                disabled={!link}
                onClick={() => copy(link, "Referral link")}
              >
                Copy referral link
              </button>
            </div>
            {canShare && link && (
              <button type="button" onClick={shareInvite} className="friend-share">
                Share referral link
              </button>
            )}
            <span role="status">{copied}</span>
          </>
        ) : (
          <>
            <h2>Your referral code</h2>
            <p>{help[0]}</p>
            <Link href={help[2]}>{help[1]} →</Link>
          </>
        )}
      </section>
      {eligible && (
        <form className="friend-panel" onSubmit={send}>
          <h2>Invite by email</h2>
          <label htmlFor="friend-email">Friend’s email</label>
          <input
            id="friend-email"
            name="email"
            type="email"
            autoComplete="off"
            required
            maxLength={254}
          />
          <label className="friend-permission">
            <input required type="checkbox" name="permission" />
            My friend asked me to send them this {productUpper} invitation by email.
          </label>
          <button disabled={busy}>
            {busy ? "Sending…" : "Send invitation"}
          </button>
          <span role="status">{notice}</span>
        </form>
      )}
      {dashboard.reason !== "unavailable" && (
        <dl className="friend-counts">
          {[
            ["Invitations sent", sent],
            ["Pending referrals", pending],
            ["Rewards earned", dashboard.earned],
          ].map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <details>
        <summary>Where to find your reward</summary>
        <p>Eligible packs appear in My Packs after verification. Each new account and verified mobile can qualify once. For email invitations, sign up with the invited address.</p>
        <Link href="/rewards">Full eligibility</Link>
      </details>
      <details>
        <summary>Earlier rewards</summary>
        {!!dashboard.recent?.length && (
          <ul aria-label="Your latest referral packs">
            {dashboard.recent.map((pack, index) => (
              <li key={pack.at + "-" + index}>
                {sportDisplayName(pack.sport)} · Standard 9-card pack ·{" "}
                {new Intl.DateTimeFormat("en-AU", {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                  timeZone: "Australia/Sydney",
                }).format(new Date(pack.at))}
              </li>
            ))}
          </ul>
        )}
        <Link href="/profile/referrals?previous=1">
          View previous promotions and rewards →
        </Link>
      </details>
    </article>
  );
}
