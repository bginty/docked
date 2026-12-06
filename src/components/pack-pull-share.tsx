"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import { isCustomerSport } from "@/core/customer-sports";
import { loungeCardHref, pendingLoungeCard, rememberLoungeCard } from "@/core/lounge-card-link";
import { rarityLabel } from "@/core/card-rarity";
import { FantasySheet } from "./fantasy-sheet";
import { useEnvironmentPresentation } from "./environment-context";
import type { AwardedCard } from "@/core/pack-opening";

// Preload code on intent, without rasterising nine images or touching inventory.
const loadPullPreview = () => import("./pack-pull-preview");

export function PackPullShare({
  card,
  prominent = false,
  owned = false,
  shareOwner,
  label = "Share",
  appearance = "secondary",
}: {
  card: AwardedCard;
  prominent?: boolean;
  owned?: boolean;
  shareOwner?: string;
  label?: "Share" | "Share My Pull";
  appearance?: "primary" | "secondary";
}) {
  const { loungeAvailable } = useEnvironmentPresentation();
  const [open, setOpen] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [requestId, setRequestId] = useState<string>();
  const [selected, setSelected] = useState<AwardedCard | null>(null);
  const [PullImagePreview, setPreview] = useState<
    (typeof import("./pack-pull-preview"))["default"] | null
  >(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const cancelled = useRef(false);
  const messageId = useId();

  async function openImage(cardToShare: AwardedCard) {
    if (pending.current || open) return;
    // Freeze the exact selection even if the reveal advances while code loads.
    setSelected(cardToShare);
    setError("");
    if (PullImagePreview) {
      setOpen(true);
      return;
    }
    pending.current = true;
    cancelled.current = false;
    setLoading(true);
    try {
      const preview = await loadPullPreview();
      setPreview(() => preview.default);
      if (!cancelled.current) setOpen(true);
    } catch {
      setError(
        "Sharing could not load. Check your connection and tap Share to try again.",
      );
    } finally {
      pending.current = false;
      setLoading(false);
    }
  }
  function preload() {
    void loadPullPreview().catch(() => {
      // Preloading is optional; a later explicit share can retry the download.
    });
  }
  if (!isCustomerSport(card.sport)) return null;
  const canPost = owned && loungeAvailable;
  return (
    <>
      <button
        type="button"
        className={
          prominent
            ? "pack-control pack-pull-trigger pack-pull-trigger-prominent"
            : `pack-control ${appearance} pack-pull-trigger`
        }
        onPointerEnter={canPost ? undefined : preload}
        onFocus={canPost ? undefined : preload}
        onClick={() => {
          if (canPost) {
            const saved = shareOwner ? pendingLoungeCard(shareOwner) : null;
            setRequestId(shareOwner ? (saved?.id === card.id ? saved.requestId : crypto.randomUUID()) : undefined);
            setSelected(card);
            setError("");
            setChoosing(true);
          } else void openImage(card);
        }}
        disabled={loading}
        aria-busy={loading}
        aria-describedby={error && !choosing ? messageId : undefined}
        aria-label={label === "Share My Pull" ? label : "Share " + card.name}
      >
        {label}
      </button>
      {error && !choosing && (
        <p id={messageId} role="alert">
          {error}
        </p>
      )}
      {choosing && !open && selected && isCustomerSport(selected.sport) && (
        <FantasySheet title={"Share " + selected.name} onClose={() => {
          cancelled.current = true;
          setChoosing(false);
        }}>
          <p>{rarityLabel(selected.tier)} · {selected.team}</p>
          <div className="card-share-options">
            <Link className="pack-control primary" prefetch={false} href={loungeCardHref(selected.id, selected.sport, undefined, requestId)}
              onAuxClick={event => {
                if (event.button === 1 && shareOwner && requestId && isCustomerSport(selected.sport))
                  rememberLoungeCard(shareOwner, selected.id, selected.sport, requestId);
              }}
              onClick={event => {
                if (shareOwner && requestId && !event.altKey && isCustomerSport(selected.sport))
                  rememberLoungeCard(shareOwner, selected.id, selected.sport, requestId);
              }}>
              Share to Locker Room
            </Link>
            <button className="pack-control secondary" type="button" disabled={loading}
              onClick={() => void openImage(selected)}>
              {loading ? "Preparing image…" : "Share or save image"}
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
        </FantasySheet>
      )}
      {open && selected && PullImagePreview && (
        <PullImagePreview
          card={selected}
          autoShare={!choosing}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
