import { createRoot } from "react-dom/client";
import { useCallback, useEffect, useState } from "react";
import PackOpening from "../../src/components/pack-opening";
import { CollectibleViewer } from "../../src/components/collectible-viewer";
import { PackResumeNotice } from "../../src/components/pack-resume-notice";
import type { AwardedCard, PackReceipt } from "../../src/core/pack-opening";
function Fixture() {
  const query = new URLSearchParams(location.search);
  const [receipt, setReceipt] = useState<PackReceipt | null>(null),
    [open, setOpen] = useState(false),
    [ready, setReady] = useState(false);
  const [selected, setSelected] = useState<AwardedCard | null>(null);
  useEffect(() => {
    void fetch("/receipt")
      .then((r) => r.json())
      .then((r) => {
        setReceipt(r);
        setReady(true);
      });
  }, []);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <h1>Isolated pack acceptance</h1>
      <button
        disabled={!ready}
        data-receipt={receipt?.id}
        onClick={() => setOpen(true)}
      >
        Open viewer
      </button>
      {receipt && (
        <PackResumeNotice
          member="isolated-test"
          packs={[
            {
              ...receipt,
              status: "OPENED",
              cardCount: receipt.cards.length,
              receipt,
            },
          ]}
          onResume={() => setOpen(true)}
        />
      )}
      {selected && (
        <CollectibleViewer card={selected} onClose={() => setSelected(null)} />
      )}
      {open && (
        <PackOpening
          preview={new URLSearchParams(location.search).get("cinema") !== "v3"}
          legacyRevealPreview={
            new URLSearchParams(location.search).get("cinema") !== "v3"
          }
          userId="isolated-test"
          name={receipt?.name ?? query.get("name") ?? "Docked pack"}
          sport={receipt?.cards[0]?.sport ?? query.get("sport") ?? undefined}
          cardCount={
            receipt?.cards.length ?? (Number(query.get("count")) || undefined)
          }
          packType={query.get("type") === "PREMIUM" ? "PREMIUM" : "STANDARD"}
          receipt={receipt}
          onClose={close}
          ownedIds={receipt?.cards.map((c) => c.id) ?? []}
          onViewCard={(card) => {
            setOpen(false);
            setSelected(card);
          }}
          openPack={async () => {
            const r = await fetch("/open-pack", { method: "POST" });
            if (!r.ok) throw Error("offline");
            const result = await r.json();
            setReceipt(result);
            return result;
          }}
        />
      )}
    </>
  );
}
createRoot(document.getElementById("fixture-root")!).render(<Fixture />);
