import styles from "./locker-room.module.css";

export function LoungeNotificationSwitch({ enabled, busy, unavailable, message, onToggle, label = "Notifications" }: {
  label?: string;
  enabled: boolean;
  busy?: boolean;
  unavailable?: boolean;
  message?: string;
  onToggle: () => void;
}) {
  return (
    <div className={styles.notificationRow}>
      <button type="button" role="switch" aria-label={label} aria-checked={enabled}
        disabled={busy || unavailable} onClick={onToggle}>
        <span>{label}</span>
        <span aria-hidden="true">{busy ? "Checking…" : unavailable ? "Unavailable" : enabled ? "On" : "Off"}</span>
        <span aria-hidden="true" className={styles.switchTrack} />
      </button>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
