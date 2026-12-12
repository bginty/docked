"use client";
import {
  competitionName,
  competitionSubtitle,
} from "@/core/competition-display";
export function CompetitionSwitch({
  mode,
  onChange,
  className = "standings-segments",
  salaryLabel,
  disabled = false,
  onCore,
}: {
  onCore?: () => void;
  mode: string;
  onChange: (mode: "SALARY_CAP" | "OPEN") => void;
  className?: string;
  salaryLabel?: string;
  disabled?: boolean;
}) {
  return (
    <nav className={`${className} competition-switch`} aria-label="Competition" data-core={onCore ? true : undefined}>
      {onCore && (
        <button type="button" aria-pressed={mode === "CORE_ONLY"} disabled={disabled} onClick={onCore}>
          {competitionName("CORE_ONLY")}<small>{competitionSubtitle("CORE_ONLY")}</small>
        </button>
      )}
      {(["SALARY_CAP", "OPEN"] as const).map((m) => (
        <button
          type="button"
          key={m}
          aria-pressed={mode === m}
          disabled={disabled}
          onClick={() => onChange(m)}
        >
          {competitionName(m)}
          <small>
            {m === "SALARY_CAP" && salaryLabel !== undefined
              ? salaryLabel
              : competitionSubtitle(m)}
          </small>
        </button>
      ))}
    </nav>
  );
}
