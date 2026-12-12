import type { NflMode } from "@/core/nfl-seven";
import { CustomerLightIcon } from "./app-icon";

export function TeamFormatSelector({
  mode,
  onChange,
  label,
}: {
  mode: NflMode;
  onChange: (mode: NflMode) => void;
  label: string;
}) {
  return (
    <div className="owned-sports team-format-selector" role="group" aria-label={label}>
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
    </div>
  );
}
