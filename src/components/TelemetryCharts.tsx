import { useEffect, useState } from "react";
import type { MachineTelemetryPoint, OrderSummary, RiskThresholds } from "../types";

interface TelemetryChartsProps {
  machines: Record<string, MachineTelemetryPoint[]>;
  orders: OrderSummary[];
  thresholds: RiskThresholds;
  preferredMachineId?: string | null;
}

interface LineChartProps {
  title: string;
  unit: string;
  points: Array<{ label: string; value: number }>;
  threshold: number;
  thresholdLabel: string;
  strokeColor: string;
}

function ThresholdLineChart({
  title,
  unit,
  points,
  threshold,
  thresholdLabel,
  strokeColor,
}: LineChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (points.length === 0) {
    return (
      <div className="border border-slate-200 bg-white rounded-lg p-5">
        <div className="text-sm font-semibold text-slate-900">{title}</div>
        <p className="mt-2 text-xs text-slate-500">
          No valid measurements recorded for this metric in the selected machine dataset.
        </p>
      </div>
    );
  }

  const width = 520;
  const height = 210;
  const pad = { top: 20, right: 20, bottom: 32, left: 46 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const values = points.map((p) => p.value);
  const rawMin = Math.min(...values, threshold * 0.75);
  const rawMax = Math.max(...values, threshold * 1.1);
  const span = Math.max(1e-3, rawMax - rawMin);
  const yMin = Math.max(0, rawMin - span * 0.12);
  const yMax = rawMax + span * 0.12;

  const getX = (idx: number) =>
    points.length === 1 ? pad.left + innerW / 2 : pad.left + (idx / (points.length - 1)) * innerW;
  const getY = (val: number) => pad.top + innerH - ((val - yMin) / (yMax - yMin)) * innerH;

  const thresholdY = getY(threshold);
  const pathD = points
    .map((p, idx) => `${idx === 0 ? "M" : "L"} ${getX(idx).toFixed(1)} ${getY(p.value).toFixed(1)}`)
    .join(" ");

  const activePoint = hoveredIdx !== null ? points[hoveredIdx] : points[points.length - 1];
  const latestBreaches = activePoint.value > threshold;

  return (
    <div className="border border-slate-200 bg-white rounded-lg p-5">
      <div className="flex items-baseline justify-between gap-4 mb-3">
        <div>
          <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
          <p className="text-xs text-slate-500">
            Limit: <span className="font-mono tabular-nums">{threshold} {unit}</span>
          </p>
        </div>
        <div className="text-right">
          <div
            className={`text-sm font-semibold font-mono tabular-nums ${
              latestBreaches ? "text-red-700" : "text-slate-900"
            }`}
          >
            {activePoint.value.toFixed(1)} {unit}
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {hoveredIdx !== null ? `At ${activePoint.label}` : `Latest (${activePoint.label})`}
          </div>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto overflow-visible"
        role="img"
        aria-label={title}
      >
        {/* Horizontal grid ticks */}
        {[0, 0.5, 1].map((frac) => {
          const val = yMin + (yMax - yMin) * frac;
          const y = getY(val);
          return (
            <g key={frac}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y}
                y2={y}
                stroke="#E2E8F0"
                strokeWidth="1"
              />
              <text
                x={pad.left - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-500 text-[11px] font-mono"
              >
                {val.toFixed(1)}
              </text>
            </g>
          );
        })}

        {/* Threshold reference line */}
        <line
          x1={pad.left}
          x2={width - pad.right}
          y1={thresholdY}
          y2={thresholdY}
          stroke="#DC2626"
          strokeWidth="1.25"
          strokeDasharray="4 4"
        />
        <text
          x={width - pad.right}
          y={Math.max(pad.top + 10, thresholdY - 5)}
          textAnchor="end"
          className="fill-red-700 text-[10px] font-mono font-medium"
        >
          {thresholdLabel} ({threshold} {unit})
        </text>

        {/* Data path */}
        {points.length > 1 && (
          <path d={pathD} fill="none" stroke={strokeColor} strokeWidth="2.25" strokeLinejoin="round" />
        )}

        {/* Interactive points */}
        {points.map((p, idx) => {
          const cx = getX(idx);
          const cy = getY(p.value);
          const breaches = p.value > threshold;
          const isHovered = hoveredIdx === idx;
          return (
            <g key={`${p.label}-${idx}`}>
              <circle
                cx={cx}
                cy={cy}
                r={isHovered ? 6 : 4}
                fill={breaches ? "#DC2626" : strokeColor}
                stroke="#FFFFFF"
                strokeWidth="1.5"
              />
              <circle
                cx={cx}
                cy={cy}
                r="14"
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              />
              <text
                x={cx}
                y={height - 10}
                textAnchor="middle"
                className="fill-slate-500 text-[10px] font-mono"
              >
                {p.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function TelemetryCharts({
  machines,
  orders,
  thresholds,
  preferredMachineId,
}: TelemetryChartsProps) {
  const machineIds = Object.keys(machines);
  const [selectedMachine, setSelectedMachine] = useState<string>(machineIds[0] ?? "");

  useEffect(() => {
    if (preferredMachineId && machines[preferredMachineId]) {
      setSelectedMachine(preferredMachineId);
    } else if (machineIds.length > 0 && !machines[selectedMachine]) {
      setSelectedMachine(machineIds[0]);
    }
  }, [preferredMachineId, machines, machineIds, selectedMachine]);

  if (machineIds.length === 0 && orders.length === 0) {
    return null;
  }

  const activeSeries = machines[selectedMachine] ?? [];
  const tempPoints = activeSeries
    .filter((p): p is MachineTelemetryPoint & { machine_temperature: number } => p.machine_temperature !== null)
    .map((p) => ({ label: p.label, value: p.machine_temperature }));

  const vibPoints = activeSeries
    .filter((p): p is MachineTelemetryPoint & { machine_vibration: number } => p.machine_vibration !== null)
    .map((p) => ({ label: p.label, value: p.machine_vibration }));

  const defectPoints = activeSeries
    .filter((p): p is MachineTelemetryPoint & { defect_rate_pct: number } => p.defect_rate_pct !== null)
    .map((p) => ({ label: p.label, value: p.defect_rate_pct }));

  return (
    <section id="telemetry" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Operational Telemetry & Order Progress</h2>
          <p className="text-xs text-slate-500">
            Observed time-series measurements plotted directly from analyzed records against configured limits.
          </p>
        </div>

        {machineIds.length > 0 && (
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
            {machineIds.map((mId) => (
              <button
                key={mId}
                type="button"
                onClick={() => setSelectedMachine(mId)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 font-mono ${
                  selectedMachine === mId
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {mId}
              </button>
            ))}
          </div>
        )}
      </div>

      {machineIds.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {tempPoints.length > 0 && (
            <ThresholdLineChart
              title={`Machine Temperature — ${selectedMachine}`}
              unit="°C"
              points={tempPoints}
              threshold={thresholds.max_temperature_c}
              thresholdLabel="Max Temp"
              strokeColor="#0F172A"
            />
          )}
          {vibPoints.length > 0 && (
            <ThresholdLineChart
              title={`Machine Vibration — ${selectedMachine}`}
              unit="mm/s"
              points={vibPoints}
              threshold={thresholds.max_vibration_mms}
              thresholdLabel="Max Vibration"
              strokeColor="#1D4ED8"
            />
          )}
          {defectPoints.length > 0 && (
            <ThresholdLineChart
              title={`Defect Rate — ${selectedMachine}`}
              unit="%"
              points={defectPoints}
              threshold={thresholds.max_defect_rate_pct}
              thresholdLabel="Max Defect Rate"
              strokeColor="#B45309"
            />
          )}

          {orders.length > 0 && (
            <div className="border border-slate-200 bg-white rounded-lg p-5">
              <div className="mb-3">
                <h4 className="text-sm font-semibold text-slate-900">Production Order Completion</h4>
                <p className="text-xs text-slate-500">
                  Latest observed output vs. planned order quantity.
                </p>
              </div>
              <div className="space-y-4">
                {orders.map((ord) => {
                  const pct = ord.completion_pct ?? 0;
                  const boundedPct = Math.min(100, Math.max(0, pct));
                  return (
                    <div key={ord.production_order_id} className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <div className="font-medium text-slate-900 font-mono">
                          {ord.production_order_id}
                          {ord.machine_id ? (
                            <span className="text-slate-500 font-sans"> · {ord.machine_id}</span>
                          ) : null}
                        </div>
                        <div className="font-mono tabular-nums text-slate-700">
                          {ord.production_output ?? "—"} / {ord.planned_output ?? "—"} units (
                          {ord.completion_pct !== null ? `${ord.completion_pct.toFixed(1)}%` : "—"})
                        </div>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-sm overflow-hidden">
                        <div
                          className={`h-full transition-all duration-200 ${
                            pct < 70 ? "bg-amber-600" : "bg-slate-800"
                          }`}
                          style={{ width: `${boundedPct}%` }}
                        />
                      </div>
                      {ord.order_deadline && (
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          Deadline: {ord.order_deadline.replace("T", " ").slice(0, 16)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
