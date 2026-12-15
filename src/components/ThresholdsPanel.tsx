import { useState } from "react";
import { DEFAULT_THRESHOLDS, type RiskThresholds } from "../types";

interface ThresholdsPanelProps {
  thresholds: RiskThresholds;
  onApply: (next: RiskThresholds) => void;
  onClose: () => void;
  isBusy: boolean;
}

export function ThresholdsPanel({
  thresholds,
  onApply,
  onClose,
  isBusy,
}: ThresholdsPanelProps) {
  const [draft, setDraft] = useState<RiskThresholds>(thresholds);

  const updateField = (key: keyof RiskThresholds, value: string) => {
    const parsed = Number(value);
    setDraft((prev) => ({
      ...prev,
      [key]: Number.isFinite(parsed) ? parsed : prev[key],
    }));
  };

  return (
    <section
      aria-label="Configurable Risk Thresholds"
      className="border border-slate-200 bg-white rounded-lg p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Operating Limits & Detection Thresholds
          </h3>
          <p className="text-xs text-slate-500">
            Adjust deterministic Python detection thresholds and re-evaluate the active dataset.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              setDraft(DEFAULT_THRESHOLDS);
              onApply(DEFAULT_THRESHOLDS);
            }}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            Reset Defaults
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            Close
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700">Max Machine Temp (°C)</span>
          <input
            type="number"
            step="0.5"
            min="0"
            max="1000"
            value={draft.max_temperature_c}
            onChange={(e) => updateField("max_temperature_c", e.target.value)}
            className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-md bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700">Max Vibration (mm/s RMS)</span>
          <input
            type="number"
            step="0.1"
            min="0.1"
            max="100"
            value={draft.max_vibration_mms}
            onChange={(e) => updateField("max_vibration_mms", e.target.value)}
            className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-md bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700">Temp Trend Delta (°C)</span>
          <input
            type="number"
            step="0.5"
            min="0.5"
            max="200"
            value={draft.temp_trend_min_delta_c}
            onChange={(e) => updateField("temp_trend_min_delta_c", e.target.value)}
            className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-md bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700">Vibration Trend Delta (mm/s)</span>
          <input
            type="number"
            step="0.1"
            min="0.1"
            max="50"
            value={draft.vibration_trend_min_delta_mms}
            onChange={(e) => updateField("vibration_trend_min_delta_mms", e.target.value)}
            className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-md bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700">Max Defect Rate (%)</span>
          <input
            type="number"
            step="0.1"
            min="0.1"
            max="100"
            value={draft.max_defect_rate_pct}
            onChange={(e) => updateField("max_defect_rate_pct", e.target.value)}
            className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-md bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700">Defect Spike Multiplier (×)</span>
          <input
            type="number"
            step="0.05"
            min="1.05"
            max="20"
            value={draft.defect_baseline_multiplier}
            onChange={(e) => updateField("defect_baseline_multiplier", e.target.value)}
            className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-md bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700">Deadline Window (hours)</span>
          <input
            type="number"
            step="1"
            min="0.5"
            max="720"
            value={draft.deadline_warning_hours}
            onChange={(e) => updateField("deadline_warning_hours", e.target.value)}
            className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-md bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
          />
        </label>

        <div className="flex items-end">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onApply(draft)}
            className="w-full px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {isBusy ? "Analyzing..." : "Apply & Re-Analyze"}
          </button>
        </div>
      </div>
    </section>
  );
}
