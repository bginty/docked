import type { CompetitionMode } from "@/core/competition-display";
import { CustomerLightIcon } from "./app-icon";

export function TeamFormatSelector({
  mode,
  onChange,
  label,
  onCore,
}: {
  onCore?: () => void;
  mode: CompetitionMode;
  onChange: (mode: Exclude<CompetitionMode, "CORE_ONLY">) => void;
  label: string;
}) {
  return (
    <div className="owned-sports team-format-selector" role="group" aria-label={label} data-core={onCore ? true : undefined}>
      <button
        type="button"
        aria-pressed={mode === "SALARY_CAP"}
        onClick={() => onChange("SALARY_CAP")}
      >
        <CustomerLightIcon name="trophy" />Traditional
      </button>
      <button
        type="button"
        aria-pressed={mode === "OPEN"}
        onClick={() => onChange("OPEN")}
      >
        <CustomerLightIcon name="points" />All Star
      </button>
      {onCore && <button type="button" aria-pressed={mode === "CORE_ONLY"} onClick={onCore}>
        <CustomerLightIcon name="cards" />Core Only
      </button>}
    </div>
  );
}
