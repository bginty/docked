import { competitionName, type CompetitionMode } from "@/core/competition-display";
import { CustomerLightIcon } from "./app-icon";

export function TeamFormatSelector({
  mode,
  onChange,
  label,
  onCore,
  labelledBy = "play-competition-label",
}: {
  labelledBy?: string | null;
  onCore?: () => void;
  mode: CompetitionMode;
  onChange: (mode: Exclude<CompetitionMode, "CORE_ONLY">) => void;
  label: string;
}) {
  return (
    <div
      className="owned-sports team-format-selector"
      role="group"
      aria-labelledby={labelledBy ?? undefined}
      aria-label={label}
      data-core={onCore ? true : undefined}
    >
      {onCore && (
        <button
          type="button"
          data-format="CORE_ONLY"
          aria-pressed={mode === "CORE_ONLY"}
          onClick={onCore}
        >
          <CustomerLightIcon name="cards" />{competitionName("CORE_ONLY")}
        </button>
      )}
      <button
        type="button"
        data-format="SALARY_CAP"
        aria-pressed={mode === "SALARY_CAP"}
        onClick={() => onChange("SALARY_CAP")}
      >
        <CustomerLightIcon name="trophy" />Traditional
      </button>
      <button
        type="button"
        data-format="OPEN"
        aria-pressed={mode === "OPEN"}
        onClick={() => onChange("OPEN")}
      >
        <CustomerLightIcon name="points" />All Star
      </button>
    </div>
  );
}
