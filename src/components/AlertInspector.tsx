import { AlertTriangle, RefreshCw } from "lucide-react";
import type { AiExplanation, PriorityLevel, RiskAlert } from "../types";

interface AlertInspectorProps {
  alert: RiskAlert | null;
  allAlerts: RiskAlert[];
  onSelectAlert: (alertId: string) => void;
  aiExplanation: AiExplanation | null;
  aiLoading: boolean;
  aiError: string | null;
  onRequestAi: (forceRefresh?: boolean) => void;
}

const PRIORITY_STYLES: Record<PriorityLevel, string> = {
  Critical: "text-red-700 font-semibold",
  High: "text-amber-700 font-semibold",
  Medium: "text-slate-800 font-semibold",
  Low: "text-slate-600 font-medium",
};

export function AlertInspector({
  alert,
  allAlerts,
  onSelectAlert,
  aiExplanation,
  aiLoading,
  aiError,
  onRequestAi,
}: AlertInspectorProps) {
  if (!alert) {
    return (
      <div className="border border-slate-200 bg-white rounded-lg p-8 text-center space-y-2">
        <h3 className="text-base font-semibold text-slate-900">No Active Alerts Selected</h3>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          All assessed operational categories are currently within configured limits, or no alert is selected from the prioritized queue.
        </p>
      </div>
    );
  }

  const relatedAlerts = allAlerts.filter((a) => alert.related_alert_ids.includes(a.id));
  const b = alert.score_breakdown;

  return (
    <div className="border border-slate-200 bg-white rounded-lg divide-y divide-slate-200">
      {/* Header */}
      <div className="p-6 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className={PRIORITY_STYLES[alert.priority_level]}>
              {alert.priority_level} Priority
            </span>
            <span aria-hidden="true">·</span>
            <span>{alert.category_label}</span>
            {alert.machine_id && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-slate-700">{alert.machine_id}</span>
              </>
            )}
            {alert.production_order_id && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-slate-700">{alert.production_order_id}</span>
              </>
            )}
          </div>
          <div className="text-sm font-semibold font-mono tabular-nums text-slate-900">
            Triage Index: {alert.risk_score.toFixed(1)} / 100
          </div>
        </div>

        <h3 className="text-xl font-semibold text-slate-900">{alert.title}</h3>
        <p className="text-sm text-slate-700 leading-relaxed">{alert.summary}</p>
        <p className="text-xs text-slate-500">
          Classification: <span className="text-slate-700 font-medium">{alert.observation_classification}</span>
        </p>
      </div>

      {/* Cross-linked order risks */}
      {relatedAlerts.length > 0 && (
        <div className="px-6 py-4 bg-slate-50 space-y-2">
          <div className="text-xs font-semibold text-slate-900">
            Compounding Risks Affecting {alert.production_order_id ?? alert.machine_id}
          </div>
          <div className="flex flex-wrap gap-2">
            {relatedAlerts.map((rel) => (
              <button
                key={rel.id}
                type="button"
                onClick={() => onSelectAlert(rel.id)}
                className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md hover:border-slate-400 transition-colors text-left"
              >
                <span className={PRIORITY_STYLES[rel.priority_level]}>{rel.priority_level}</span>
                <span className="text-slate-400 mx-1.5">·</span>
                <span className="text-slate-800 font-medium">{rel.category_label}</span>
                <span className="text-slate-400 mx-1.5">·</span>
                <span className="font-mono tabular-nums text-slate-700">{rel.risk_score.toFixed(1)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Deterministic Risk Score Breakdown */}
      <div className="p-6 space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <h4 className="text-sm font-semibold text-slate-900">Transparent Priority Calculation</h4>
          <span className="text-xs font-mono text-slate-500">{b.formula}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[
            {
              label: "Severity (35%)",
              val: b.severity,
              rationale: b.rationales.severity,
            },
            {
              label: "Evidence Strength (25%)",
              val: b.evidence_strength,
              rationale: b.rationales.evidence_strength,
            },
            {
              label: "Operational Impact (25%)",
              val: b.operational_impact,
              rationale: b.rationales.operational_impact,
            },
            {
              label: "Urgency (15%)",
              val: b.urgency,
              rationale: b.rationales.urgency,
            },
          ].map((factor) => (
            <div key={factor.label} className="space-y-1">
              <div className="flex items-baseline justify-between text-xs">
                <span className="font-medium text-slate-800">{factor.label}</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {(factor.val * 100).toFixed(0)} / 100
                </span>
              </div>
              <div className="w-full h-1.5 bg-slate-100 rounded-sm overflow-hidden">
                <div
                  className="h-full bg-slate-800"
                  style={{ width: `${Math.min(100, Math.max(0, factor.val * 100))}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500 leading-snug">{factor.rationale}</p>
            </div>
          ))}
        </div>

        <p className="text-[11px] text-slate-500">{b.disclaimer}</p>
      </div>

      {/* Supporting Observations & Limitations */}
      <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-slate-900">Supporting Observations</h4>
          <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
            {alert.supporting_observations.map((obs, idx) => (
              <li key={idx} className="leading-relaxed">
                {obs}
              </li>
            ))}
          </ul>

          <h4 className="text-sm font-semibold text-slate-900 pt-3">Potential Operational Consequences</h4>
          <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
            {alert.potential_consequences.map((item, idx) => (
              <li key={idx} className="leading-relaxed">
                {item}
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-slate-900">Data Limitations & Scope</h4>
          <ul className="space-y-1.5 text-xs text-slate-600 list-disc pl-4">
            {alert.data_limitations.map((lim, idx) => (
              <li key={idx} className="leading-relaxed">
                {lim}
              </li>
            ))}
          </ul>

          <h4 className="text-sm font-semibold text-slate-900 pt-3">Rule-Based Recommended Actions</h4>
          <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
            {alert.rule_based_recommendations.map((rec, idx) => (
              <li key={idx} className="leading-relaxed">
                {rec}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* AI Explanation Section */}
      <div className="p-6 space-y-4 bg-slate-50/70">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-semibold text-slate-900">
              AI Operational Explanation &amp; Action Plan
            </h4>
            <p className="text-xs text-slate-500">
              Generated strictly from deterministic findings, sensor readings, and documented scoring rules.
            </p>
          </div>
          <button
            type="button"
            disabled={aiLoading}
            onClick={() => onRequestAi(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${aiLoading ? "animate-spin" : ""}`} />
            {aiLoading ? "Analyzing..." : aiExplanation ? "Regenerate Explanation" : "Generate AI Explanation"}
          </button>
        </div>

        {aiLoading && (
          <div className="space-y-2.5 py-2" aria-busy="true">
            <div className="h-4 bg-slate-200 rounded w-3/4 animate-pulse" />
            <div className="h-3 bg-slate-200 rounded w-full animate-pulse" />
            <div className="h-3 bg-slate-200 rounded w-5/6 animate-pulse" />
          </div>
        )}

        {!aiLoading && aiError && (
          <div className="p-4 border border-amber-200 bg-amber-50 rounded-md space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              AI Explanation Unavailable
            </div>
            <p className="text-xs text-amber-800 leading-relaxed">{aiError}</p>
            <p className="text-xs text-amber-800">
              Use the deterministic Supporting Observations and Rule-Based Recommended Actions above to proceed safely.
            </p>
          </div>
        )}

        {!aiLoading && !aiError && aiExplanation && (
          <div className="space-y-4">
            <div className="p-4 bg-white border border-slate-200 rounded-md space-y-1.5">
              <div className="text-xs font-semibold text-slate-900">Concise Issue Explanation</div>
              <p className="text-xs text-slate-700 leading-relaxed">
                {aiExplanation.concise_explanation}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 bg-white border border-slate-200 rounded-md space-y-1.5">
                <div className="text-xs font-semibold text-slate-900">Evidence Cited</div>
                <ul className="space-y-1 text-xs text-slate-700 list-disc pl-4">
                  {aiExplanation.supporting_evidence.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>

              <div className="p-4 bg-white border border-slate-200 rounded-md space-y-1.5">
                <div className="text-xs font-semibold text-slate-900">Possible Operational Consequences</div>
                <ul className="space-y-1 text-xs text-slate-700 list-disc pl-4">
                  {aiExplanation.operational_consequences.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>

              <div className="p-4 bg-white border border-slate-200 rounded-md space-y-1.5">
                <div className="text-xs font-semibold text-slate-900">Recommended Next Steps</div>
                <ul className="space-y-1 text-xs text-slate-700 list-disc pl-4">
                  {aiExplanation.recommended_next_steps.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>

              <div className="p-4 bg-white border border-slate-200 rounded-md space-y-1.5">
                <div className="text-xs font-semibold text-slate-900">Human Verification Needed</div>
                <ul className="space-y-1 text-xs text-slate-700 list-disc pl-4">
                  {aiExplanation.human_verification_needed.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="p-4 bg-white border border-slate-200 rounded-md space-y-1.5">
              <div className="text-xs font-semibold text-slate-900">Uncertainty &amp; Missing Data</div>
              <ul className="space-y-1 text-xs text-slate-600 list-disc pl-4">
                {aiExplanation.uncertainty_and_missing_data.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
