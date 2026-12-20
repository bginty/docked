"use client";
import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import type { CustomerSport } from "@/core/customer-sports";
import {
  matchesSport,
  pinnedSports,
  quickSports,
  togglePin,
  type DirectorySport,
} from "@/core/sport-directory";
import { AppIcon } from "./app-icon";
import { FantasySheet } from "./fantasy-sheet";
import { useSport } from "./sport-context";

export function SportNavigation() {
  const { sport, change, directory, preferences, pin, syncNotice, notice, ready,
    capabilitiesReady, capabilitiesError, retryCapabilities } = useSport();
  return (
    <div className="workspace-sport-navigation">
      <SportPicker
        directory={directory}
        sport={sport}
        disabled={!ready || !capabilitiesReady}
        favourites={preferences?.favourites ?? null}
        recent={preferences?.recent ?? []}
        change={change}
        pin={pin}
        syncNotice={syncNotice}
      />
      {capabilitiesError && (
        <button type="button" onClick={retryCapabilities}>Retry loading sports</button>
      )}
      {(notice || syncNotice) && <p role="status" className="form-help">{notice || syncNotice}</p>}
    </div>
  );
}

type PickerProps = {
  directory: DirectorySport[];
  sport: string;
  disabled: boolean;
  favourites: CustomerSport[] | null;
  recent: CustomerSport[];
  change: (id: CustomerSport) => void;
  pin: (ids: CustomerSport[]) => void;
  syncNotice: string;
};

export function SportPicker(props: PickerProps) {
  const { directory, sport, favourites, recent, change, disabled } = props;
  const [open, setOpen] = useState(false);
  const ids = directory.map(entry => entry.id);
  const pinned = pinnedSports(ids, favourites);
  const quick = quickSports(ids, pinned, recent, sport);
  const tone = directory.find(entry => entry.id === sport)?.theme;
  return (
    <div className="sport-picker" data-selector-tone={tone}>
      <nav className="owned-sports sport-shortcuts" aria-label="Sport" aria-busy={disabled}>
        {quick.map(id => {
          const entry = directory.find(item => item.id === id)!;
          return (
            <button type="button" key={id} data-sport-option={id} title={entry.name}
              disabled={disabled} aria-pressed={sport === id} onClick={() => change(id)}>
              <AppIcon name={entry.icon} size={24} />
              {entry.short}
              {!pinned.includes(id) && (
                <svg aria-hidden="true" className="sport-suggestion" viewBox="0 0 16 16">
                  <circle cx="8" cy="8" r="6.4" /><path d="M8 4v4l3 1.5" />
                </svg>
              )}
            </button>
          );
        })}
        <button type="button" aria-haspopup="dialog" aria-expanded={open}
          disabled={disabled || !quick.length} onClick={() => setOpen(true)}>
          <AppIcon name="grid" size={22} />More
        </button>
      </nav>
      {open && <Directory {...props} pinned={pinned} quick={quick} close={() => setOpen(false)} />}
    </div>
  );
}

function DragHandle({ close }: { close: () => void }) {
  const start = useRef<number | null>(null);
  function drag(event: PointerEvent<HTMLSpanElement>) {
    if (start.current === null) return;
    const offset = Math.max(0, event.clientY - start.current);
    const sheet = event.currentTarget.closest("dialog");
    if (sheet) sheet.style.setProperty("--drag", offset + "px");
    if (event.type !== "pointermove") {
      sheet?.style.removeProperty("--drag");
      start.current = null;
      if (event.type === "pointerup" && offset > 65) close();
    }
  }
  return <span className="sport-handle" aria-hidden="true"
    onPointerDown={e => {
      start.current = e.clientY;
      e.currentTarget.setPointerCapture(e.pointerId);
    }}
    onPointerMove={drag} onPointerUp={drag} onPointerCancel={drag}
  />;
}

function Directory({
  directory, sport, pinned, quick, change, pin, close, syncNotice, disabled,
}: PickerProps & { pinned: CustomerSport[]; quick: CustomerSport[]; close: () => void }) {
  const [query, setQuery] = useState("");
  const [replace, setReplace] = useState<CustomerSport | null>(null);
  const [announcement, announce] = useState("");
  const nextFocus = useRef<CustomerSport | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const candidate = directory.find(entry => entry.id === replace);
  const favourites = pinned.flatMap(id => directory.filter(item => item.id === id));
  const explore = directory.filter(item => !pinned.includes(item.id));
  const matches = (entry: DirectorySport) => matchesSport(entry, query);

  useLayoutEffect(() => {
    const id = nextFocus.current;
    if (!id) return;
    const target = candidate ? "[data-replace]" : '[data-pin="' + id + '"]';
    panel.current?.querySelector<HTMLButtonElement>(target)?.focus();
    nextFocus.current = null;
  });

  function toggle(entry: DirectorySport, remove?: CustomerSport) {
    nextFocus.current = entry.id;
    const updated = togglePin(pinned, entry.id, remove);
    if (!updated) {
      setReplace(entry.id);
      return;
    }
    pin(updated);
    setReplace(null);
    announce(entry.name + (updated.includes(entry.id) ? " added to favourites" : " removed from favourites"));
  }
  function row(entry: DirectorySport) {
    const active = sport === entry.id;
    const favourite = pinned.includes(entry.id);
    return (
      <div className="sport-row" data-current={active} key={entry.id}>
        <button type="button" className="sport-choice" aria-current={active || undefined}
          disabled={disabled} onClick={() => { change(entry.id); close(); }}>
          <AppIcon name={entry.icon} size={24} />
          <span>{entry.name}
            {!favourite && quick.includes(entry.id) && <small>Quick access</small>}
          </span>
          {active && <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m3 10 4.5 4.5L17 5"/></svg>}
        </button>
        <button type="button" className="sport-star" data-pin={entry.id}
          aria-label={entry.name + " favourite"} aria-pressed={favourite}
          disabled={disabled} onClick={() => toggle(entry)}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 2.5 15 8.6l6.8 1-4.9 4.8 1.2 6.8-6.1-3.3-6.1 3.3 1.2-6.8-4.9-4.8 6.8-1Z"/>
          </svg>
        </button>
        <svg className="sport-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg>
      </div>
    );
  }
  const any = directory.some(matches);
  return (
    <FantasySheet title="All sports" className="sport-directory" onClose={close}
      heading={<><DragHandle close={close} />All sports</>}>
      <div ref={panel} className="sport-directory-body">
        {candidate ? (
          <div className="sport-replace">
            <h3 id="sport-replace-question">Which favourite would you like to replace?</h3>
            <div role="group" aria-labelledby="sport-replace-question">
              {favourites.map(item => (
                <button type="button" key={item.id} data-replace={item.id}
                  onClick={() => toggle(candidate, item.id)}>
                  <AppIcon name={item.icon} size={24} />{item.name}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => {
              nextFocus.current = candidate.id;
              setReplace(null);
            }}>Cancel</button>
          </div>
        ) : (
          <>
            <label className="sport-search">
              <AppIcon name="search" />
              <input type="search" aria-label="Search sports" placeholder="Search sports"
                autoComplete="off" value={query} onChange={e => setQuery(e.target.value)} />
            </label>
            <div className="sport-list">
              {(!query || favourites.some(matches)) && (
                <section aria-label="Your favourites">
                  <h3>Your favourites</h3>
                  {favourites.filter(matches).map(row)}
                  {!favourites.length && <p>Tap a star to pin up to three sports.</p>}
                </section>
              )}
              {(!query || explore.some(matches)) && (
                <section aria-label="Explore sports">
                  <h3>Explore sports</h3>
                  {explore.filter(matches).map(row)}
                  {!explore.length && <p>All available sports are in your favourites.</p>}
                </section>
              )}
              {!any && <p role="status">No matching sports.</p>}
            </div>
          </>
        )}
        {syncNotice && <p role="status">{syncNotice}</p>}
        <span className="sport-announcement" role="status">{announcement}</span>
      </div>
    </FantasySheet>
  );
}
