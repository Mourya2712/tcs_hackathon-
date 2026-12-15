import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Download, SlidersHorizontal, Upload } from "lucide-react";
import {
  analyzeCustomCsv,
  analyzeScenario,
  fetchScenarios,
  requestAlertExplanation,
} from "./api";
import { AlertInspector } from "./components/AlertInspector";
import { CsvUploadModal } from "./components/CsvUploadModal";
import { TelemetryCharts } from "./components/TelemetryCharts";
import { ThresholdsPanel } from "./components/ThresholdsPanel";
import {
  DEFAULT_THRESHOLDS,
  type AiExplanation,
  type AnalysisResult,
  type PriorityLevel,
  type RiskCategory,
  type RiskThresholds,
  type ScenarioDescriptor,
} from "./types";

const PRIORITY_TEXT: Record<PriorityLevel, string> = {
  Critical: "text-red-700 font-semibold",
  High: "text-amber-700 font-semibold",
  Medium: "text-slate-800 font-semibold",
  Low: "text-slate-600 font-medium",
};

const CATEGORY_ORDER: RiskCategory[] = [
  "machine",
  "material",
  "quality",
  "workforce",
  "delivery",
];

export default function App() {
  const [scenarios, setScenarios] = useState<ScenarioDescriptor[]>([]);
  const [activeMode, setActiveMode] = useState<string>("combined_disruption");
  const [customCsvState, setCustomCsvState] = useState<{ csv: string; sourceName: string } | null>(
    null
  );
  const [activeCsvText, setActiveCsvText] = useState<string>("");
  const [thresholds, setThresholds] = useState<RiskThresholds>(DEFAULT_THRESHOLDS);
  const [showThresholds, setShowThresholds] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);

  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [loadingAnalysis, setLoadingAnalysis] = useState<boolean>(true);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [alertFilter, setAlertFilter] = useState<"all" | "critical_high">("all");
  const [selectedAlertId, setSelectedAlertId] = useState<string | null>(null);

  const [aiCache, setAiCache] = useState<Record<string, AiExplanation>>({});
  const [aiLoadingKey, setAiLoadingKey] = useState<string | null>(null);
  const [aiErrorMap, setAiErrorMap] = useState<Record<string, string>>({});

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadScenario = useCallback(
    async (scenarioId: string, nextThresholds: RiskThresholds) => {
      setLoadingAnalysis(true);
      setAnalysisError(null);
      try {
        const { result, csv } = await analyzeScenario(scenarioId, nextThresholds);
        if (!mountedRef.current) return;
        setActiveMode(scenarioId);
        setActiveCsvText(csv);
        setAnalysis(result);
        setSelectedAlertId(result.alerts[0]?.id ?? null);
      } catch (err) {
        if (!mountedRef.current) return;
        setAnalysisError(err instanceof Error ? err.message : "Failed to run scenario analysis.");
      } finally {
        if (mountedRef.current) setLoadingAnalysis(false);
      }
    },
    []
  );

  const runCustomAnalysis = useCallback(
    async (csv: string, sourceName: string, nextThresholds: RiskThresholds) => {
      setLoadingAnalysis(true);
      setAnalysisError(null);
      try {
        const result = await analyzeCustomCsv({
          csv,
          sourceName,
          thresholds: nextThresholds,
        });
        if (!mountedRef.current) return;
        setCustomCsvState({ csv, sourceName });
        setActiveMode("custom_csv");
        setActiveCsvText(csv);
        setAnalysis(result);
        setSelectedAlertId(result.alerts[0]?.id ?? null);
      } catch (err) {
        if (!mountedRef.current) return;
        setAnalysisError(err instanceof Error ? err.message : "Failed to analyze CSV.");
      } finally {
        if (mountedRef.current) setLoadingAnalysis(false);
      }
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    fetchScenarios()
      .then((list) => {
        if (!cancelled) setScenarios(list);
      })
      .catch(() => {
        // Non-fatal; fallback labels handled cleanly
      });
    loadScenario("combined_disruption", DEFAULT_THRESHOLDS);
    return () => {
      cancelled = true;
    };
  }, [loadScenario]);

  const filteredAlerts = useMemo(() => {
    if (!analysis) return [];
    if (alertFilter === "critical_high") {
      return analysis.alerts.filter(
        (a) => a.priority_level === "Critical" || a.priority_level === "High"
      );
    }
    return analysis.alerts;
  }, [analysis, alertFilter]);

  const selectedAlert = useMemo(() => {
    if (!analysis || analysis.alerts.length === 0) return null;
    return (
      analysis.alerts.find((a) => a.id === selectedAlertId) ??
      filteredAlerts[0] ??
      analysis.alerts[0]
    );
  }, [analysis, filteredAlerts, selectedAlertId]);

  const currentCacheKey = useMemo(() => {
    if (!analysis || !selectedAlert) return null;
    return `${analysis.source_name}:${selectedAlert.id}:${JSON.stringify(analysis.thresholds)}`;
  }, [analysis, selectedAlert]);

  const triggerAiExplanation = useCallback(
    async (forceRefresh = false) => {
      if (!analysis || !selectedAlert || !currentCacheKey) return;
      if (!forceRefresh && (aiCache[currentCacheKey] || aiErrorMap[currentCacheKey])) {
        return;
      }

      setAiLoadingKey(currentCacheKey);
      setAiErrorMap((prev) => {
        const next = { ...prev };
        delete next[currentCacheKey];
        return next;
      });

      const relatedAlerts = analysis.alerts.filter((a) =>
        selectedAlert.related_alert_ids.includes(a.id)
      );

      try {
        const explanation = await requestAlertExplanation({
          alert: selectedAlert,
          relatedAlerts,
          records: analysis.records,
          thresholds: analysis.thresholds,
          scoringMethodology: analysis.scoring_methodology,
          isSimulated: analysis.is_simulated,
        });
        if (!mountedRef.current) return;
        setAiCache((prev) => ({ ...prev, [currentCacheKey]: explanation }));
      } catch (err) {
        if (!mountedRef.current) return;
        const msg = err instanceof Error ? err.message : "AI service unavailable.";
        setAiErrorMap((prev) => ({ ...prev, [currentCacheKey]: msg }));
      } finally {
        if (mountedRef.current) {
          setAiLoadingKey((prev) => (prev === currentCacheKey ? null : prev));
        }
      }
    },
    [analysis, selectedAlert, currentCacheKey, aiCache, aiErrorMap]
  );

  useEffect(() => {
    if (selectedAlert && currentCacheKey && !aiCache[currentCacheKey] && !aiErrorMap[currentCacheKey]) {
      triggerAiExplanation(false);
    }
  }, [selectedAlert, currentCacheKey, aiCache, aiErrorMap, triggerAiExplanation]);

  const handleApplyThresholds = (next: RiskThresholds) => {
    setThresholds(next);
    setAiCache({});
    setAiErrorMap({});
    if (activeMode === "custom_csv" && customCsvState) {
      runCustomAnalysis(customCsvState.csv, customCsvState.sourceName, next);
    } else {
      loadScenario(activeMode, next);
    }
  };

  const handleDownloadActiveCsv = () => {
    if (!activeCsvText) return;
    const blob = new Blob([activeCsvText], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${analysis?.source_name || "manufacturing_data"}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const activeScenarioMeta = scenarios.find((s) => s.id === activeMode);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar: 3-zone contract */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-[1320px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#overview"
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 font-display"
          >
            FactoryGuard AI
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a
              href="#overview"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Overview
            </a>
            <a
              href="#alerts"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Alerts
            </a>
            <a
              href="#telemetry"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Telemetry
            </a>
            <a
              href="#records"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Records
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setShowUploadModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload CSV
            </button>
          </div>
        </div>
      </header>

      <main id="overview" className="flex-1 max-w-[1320px] w-full mx-auto px-6 py-8 space-y-6">
        {/* Page Title & Workspace Toolbar */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Production Disruption Early Warning
            </h1>
            <p className="text-sm text-slate-600 max-w-2xl">
              Deterministic operational risk detection, transparent prioritization, and evidence-grounded action planning.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadActiveCsv}
              disabled={!activeCsvText}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Download Active CSV
            </button>
            <button
              type="button"
              onClick={() => setShowThresholds((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border rounded-md transition-colors whitespace-nowrap shrink-0 ${
                showThresholds
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Thresholds
            </button>
          </div>
        </div>

        {/* Scenario Selector Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 border border-slate-200 bg-white rounded-lg p-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
            {[
              { id: "normal_production", label: "Scenario A: Normal Production" },
              { id: "machine_warning", label: "Scenario B: Machine Warning" },
              { id: "combined_disruption", label: "Scenario C: Combined Disruption" },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={loadingAnalysis}
                onClick={() => loadScenario(item.id, thresholds)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  activeMode === item.id
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {item.label}
              </button>
            ))}
            {customCsvState && (
              <button
                type="button"
                disabled={loadingAnalysis}
                onClick={() =>
                  runCustomAnalysis(customCsvState.csv, customCsvState.sourceName, thresholds)
                }
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  activeMode === "custom_csv"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Uploaded: {customCsvState.sourceName}
              </button>
            )}
          </div>

          <div className="text-xs text-slate-500">
            {analysis?.is_simulated ? (
              <span className="font-medium text-amber-800">
                Simulated Demonstration Dataset
              </span>
            ) : (
              <span className="font-medium text-slate-700">
                Uploaded File: {analysis?.source_name ?? "Custom CSV"}
              </span>
            )}
          </div>
        </div>

        {/* Simulated Data Explicit Disclosure */}
        {analysis?.is_simulated && (
          <div className="border border-amber-200 bg-amber-50/70 rounded-lg px-5 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-amber-950 leading-relaxed">
              <span className="font-semibold">Simulated Demonstration Data:</span>{" "}
              {activeScenarioMeta?.description ??
                "All records in this scenario are deterministic simulated values for demonstration. Alerts are computed live by the Python risk engine."}
            </div>
            <span className="text-xs font-mono text-amber-900 whitespace-nowrap shrink-0">
              Source: {analysis.source_name}
            </span>
          </div>
        )}

        {/* Configurable Thresholds Drawer */}
        {showThresholds && (
          <ThresholdsPanel
            thresholds={thresholds}
            onApply={handleApplyThresholds}
            onClose={() => setShowThresholds(false)}
            isBusy={loadingAnalysis}
          />
        )}

        {/* API / Fatal Error Banner */}
        {analysisError && (
          <div className="border border-red-200 bg-red-50 rounded-lg p-4 flex items-start gap-3">
            <AlertCircle className="w-4 h-4 text-red-700 mt-0.5 shrink-0" />
            <div className="text-xs text-red-900 space-y-1">
              <div className="font-semibold">Analysis Error</div>
              <div>{analysisError}</div>
            </div>
          </div>
        )}

        {/* Validation Issues / Missing Field Report */}
        {analysis &&
          (analysis.status === "validation_error" || analysis.validation.issues.length > 0) && (
            <section
              aria-label="CSV Validation Report"
              className={`border rounded-lg p-5 space-y-3 ${
                analysis.status === "validation_error"
                  ? "border-red-200 bg-red-50/70"
                  : "border-amber-200 bg-amber-50/60"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                  className={`text-sm font-semibold ${
                    analysis.status === "validation_error" ? "text-red-900" : "text-amber-950"
                  }`}
                >
                  {analysis.status === "validation_error"
                    ? "CSV Validation Failed — Unable to Analyze Dataset"
                    : "Data Validation Notices"}
                </h2>
                <span className="text-xs font-mono tabular-nums text-slate-700">
                  {analysis.validation.valid_rows} valid / {analysis.validation.total_rows} total rows
                </span>
              </div>

              <ul className="space-y-1.5 text-xs">
                {analysis.validation.issues.map((issue, idx) => (
                  <li key={idx} className="text-slate-800 leading-relaxed">
                    <span
                      className={`font-semibold ${
                        issue.severity === "error" ? "text-red-800" : "text-amber-900"
                      }`}
                    >
                      {issue.severity === "error" ? "Error" : "Warning"}
                    </span>
                    {issue.row_number ? ` (Row ${issue.row_number})` : ""}
                    {issue.field ? ` · ${issue.field}` : ""}: {issue.message}
                  </li>
                ))}
              </ul>
            </section>
          )}

        {/* Main Operational Dashboard */}
        {analysis && analysis.status === "ok" && (
          <>
            {/* 4-Column KPI Summary Strip */}
            <section
              aria-label="Operational Summary Metrics"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-200 bg-white rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200"
            >
              <div className="p-5 space-y-1">
                <div className="text-xs font-medium text-slate-500">Records Analyzed</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {analysis.summary.records_analyzed}
                </div>
                <div className="text-xs text-slate-500 font-mono tabular-nums">
                  {analysis.summary.machines_observed} machine(s) · {analysis.summary.orders_observed} order(s)
                </div>
              </div>

              <div className="p-5 space-y-1">
                <div className="text-xs font-medium text-slate-500">Active Alerts</div>
                <div
                  className={`text-2xl font-bold font-mono tabular-nums ${
                    analysis.summary.active_alerts > 0 ? "text-slate-900" : "text-emerald-700"
                  }`}
                >
                  {analysis.summary.active_alerts}
                </div>
                <div className="text-xs text-slate-500 font-mono tabular-nums">
                  {analysis.summary.active_alerts > 0
                    ? `${analysis.summary.critical_count ?? 0} Critical · ${analysis.summary.high_count ?? 0} High · ${analysis.summary.medium_count ?? 0} Medium`
                    : "All assessed categories nominal"}
                </div>
              </div>

              <div className="p-5 space-y-1">
                <div className="text-xs font-medium text-slate-500">Critical &amp; High Priority</div>
                <div
                  className={`text-2xl font-bold font-mono tabular-nums ${
                    analysis.summary.critical_and_high_count > 0 ? "text-red-700" : "text-slate-900"
                  }`}
                >
                  {analysis.summary.critical_and_high_count}
                </div>
                <div className="text-xs text-slate-500 font-mono tabular-nums">
                  Peak triage index:{" "}
                  {analysis.summary.highest_risk_score
                    ? `${analysis.summary.highest_risk_score.toFixed(1)} / 100`
                    : "0.0 / 100"}
                </div>
              </div>

              <div className="p-5 space-y-1">
                <div className="text-xs font-medium text-slate-500">Risk Category Coverage</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {analysis.summary.categories_assessed} / {analysis.summary.categories_total}
                </div>
                <div className="text-xs text-slate-500">
                  {analysis.summary.categories_assessed < 5
                    ? `${5 - analysis.summary.categories_assessed} category(s) unavailable`
                    : "All 5 operational domains evaluated"}
                </div>
              </div>
            </section>

            {/* 5-Category Assessment Strip */}
            <section
              aria-label="Category Coverage and Status"
              className="grid grid-cols-1 md:grid-cols-5 border border-slate-200 bg-white rounded-lg divide-y md:divide-y-0 md:divide-x divide-slate-200"
            >
              {CATEGORY_ORDER.map((catKey) => {
                const cat = analysis.category_status[catKey];
                return (
                  <div key={catKey} className="p-4 space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">{cat.label}</span>
                      <span
                        className={`text-[11px] font-mono tabular-nums ${
                          cat.status === "alert_detected"
                            ? "text-red-700 font-semibold"
                            : cat.status === "unavailable"
                            ? "text-slate-500"
                            : "text-emerald-700 font-medium"
                        }`}
                      >
                        {cat.status === "alert_detected"
                          ? `${cat.alert_count} Alert(s)`
                          : cat.status === "unavailable"
                          ? "Unavailable"
                          : "Nominal"}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-snug">{cat.reason}</p>
                  </div>
                );
              })}
            </section>

            {/* Prioritized Alert Queue + Selected Alert Inspector */}
            <section id="alerts" className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left Column: Alert List */}
              <div className="lg:col-span-5 border border-slate-200 bg-white rounded-lg overflow-hidden">
                <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">Prioritized Risk Queue</h2>
                    <p className="text-xs text-slate-500">
                      Sorted by deterministic triage score (highest first).
                    </p>
                  </div>
                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
                    <button
                      type="button"
                      onClick={() => setAlertFilter("all")}
                      className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                        alertFilter === "all"
                          ? "bg-white text-slate-900 shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      All ({analysis.alerts.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setAlertFilter("critical_high")}
                      className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                        alertFilter === "critical_high"
                          ? "bg-white text-slate-900 shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      Critical &amp; High ({analysis.summary.critical_and_high_count})
                    </button>
                  </div>
                </div>

                {filteredAlerts.length === 0 ? (
                  <div className="p-8 text-center space-y-2">
                    <CheckCircle2 className="w-6 h-6 text-emerald-700 mx-auto" />
                    <div className="text-sm font-semibold text-slate-900">
                      No Risks Detected in Filtered View
                    </div>
                    <p className="text-xs text-slate-500">
                      {analysis.alerts.length === 0
                        ? "All assessed machines, materials, quality metrics, staffing counts, and order deadlines are operating within configured thresholds."
                        : "Switch filter to 'All' to inspect Medium or Low priority alerts."}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {filteredAlerts.map((alert) => {
                      const isSelected = selectedAlert?.id === alert.id;
                      return (
                        <button
                          key={alert.id}
                          type="button"
                          onClick={() => setSelectedAlertId(alert.id)}
                          className={`w-full text-left p-4 transition-colors space-y-1.5 ${
                            isSelected ? "bg-slate-100/80" : "bg-white hover:bg-slate-50"
                          }`}
                        >
                          <div className="flex items-baseline justify-between gap-3 text-xs">
                            <div className="flex items-center gap-2">
                              <span className={PRIORITY_TEXT[alert.priority_level]}>
                                {alert.priority_level}
                              </span>
                              <span className="text-slate-300" aria-hidden="true">
                                ·
                              </span>
                              <span className="text-slate-600 font-medium">
                                {alert.category_label}
                              </span>
                            </div>
                            <span className="font-mono tabular-nums font-semibold text-slate-900">
                              {alert.risk_score.toFixed(1)}
                            </span>
                          </div>

                          <div className="text-sm font-semibold text-slate-900">{alert.title}</div>
                          <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                            {alert.summary}
                          </p>

                          <div className="text-[11px] font-mono text-slate-500 flex flex-wrap items-center gap-2 pt-0.5">
                            {alert.machine_id && <span>Machine: {alert.machine_id}</span>}
                            {alert.machine_id && alert.production_order_id && (
                              <span aria-hidden="true">·</span>
                            )}
                            {alert.production_order_id && (
                              <span>Order: {alert.production_order_id}</span>
                            )}
                            {alert.related_alert_ids.length > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-amber-800 font-sans font-medium">
                                  +{alert.related_alert_ids.length} linked risk(s)
                                </span>
                              </>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right Column: Selected Alert Inspector */}
              <div className="lg:col-span-7">
                <AlertInspector
                  alert={selectedAlert}
                  allAlerts={analysis.alerts}
                  onSelectAlert={(id) => setSelectedAlertId(id)}
                  aiExplanation={currentCacheKey ? aiCache[currentCacheKey] ?? null : null}
                  aiLoading={Boolean(currentCacheKey && aiLoadingKey === currentCacheKey)}
                  aiError={currentCacheKey ? aiErrorMap[currentCacheKey] ?? null : null}
                  onRequestAi={triggerAiExplanation}
                />
              </div>
            </section>

            {/* Telemetry Charts */}
            <TelemetryCharts
              machines={analysis.telemetry.machines}
              orders={analysis.telemetry.orders}
              thresholds={analysis.thresholds}
              preferredMachineId={selectedAlert?.machine_id}
            />

            {/* Validated Records Data Grid */}
            <section id="records" className="border border-slate-200 bg-white rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Validated Operational Records
                  </h2>
                  <p className="text-xs text-slate-500">
                    Missing fields are explicitly rendered as — and are never replaced with fabricated values.
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {analysis.records.length} record(s)
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-medium">
                      <th className="py-2.5 px-3 whitespace-nowrap">Timestamp</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Machine</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Order</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Temp (°C)</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Vib (mm/s)</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Output / Plan</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Defects</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Mat (Avail/Req)</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Workers</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Deadline</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {analysis.records.map((rec) => {
                      const tempOver =
                        rec.machine_temperature !== null &&
                        rec.machine_temperature > analysis.thresholds.max_temperature_c;
                      const vibOver =
                        rec.machine_vibration !== null &&
                        rec.machine_vibration > analysis.thresholds.max_vibration_mms;
                      const matShort =
                        rec.available_material_qty !== null &&
                        rec.required_material_qty !== null &&
                        rec.available_material_qty < rec.required_material_qty;
                      const workerShort =
                        rec.available_workers !== null &&
                        rec.required_workers !== null &&
                        rec.available_workers < rec.required_workers;

                      return (
                        <tr key={rec.row_number} className="hover:bg-slate-50/70">
                          <td className="py-2 px-3 text-slate-700 whitespace-nowrap">
                            {rec.timestamp ? rec.timestamp.replace("T", " ").slice(0, 16) : "—"}
                          </td>
                          <td className="py-2 px-3 text-slate-900 font-medium whitespace-nowrap">
                            {rec.machine_id ?? "—"}
                          </td>
                          <td className="py-2 px-3 text-slate-700 whitespace-nowrap">
                            {rec.production_order_id ?? "—"}
                          </td>
                          <td
                            className={`py-2 px-3 text-right whitespace-nowrap ${
                              tempOver ? "text-red-700 font-semibold" : "text-slate-700"
                            }`}
                          >
                            {rec.machine_temperature !== null
                              ? rec.machine_temperature.toFixed(1)
                              : "—"}
                          </td>
                          <td
                            className={`py-2 px-3 text-right whitespace-nowrap ${
                              vibOver ? "text-red-700 font-semibold" : "text-slate-700"
                            }`}
                          >
                            {rec.machine_vibration !== null
                              ? rec.machine_vibration.toFixed(2)
                              : "—"}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-700 whitespace-nowrap">
                            {rec.production_output ?? "—"} / {rec.planned_output ?? "—"}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-700 whitespace-nowrap">
                            {rec.defect_count ?? "—"}
                          </td>
                          <td
                            className={`py-2 px-3 text-right whitespace-nowrap ${
                              matShort ? "text-red-700 font-semibold" : "text-slate-700"
                            }`}
                          >
                            {rec.available_material_qty ?? "—"} / {rec.required_material_qty ?? "—"}
                          </td>
                          <td
                            className={`py-2 px-3 text-right whitespace-nowrap ${
                              workerShort ? "text-red-700 font-semibold" : "text-slate-700"
                            }`}
                          >
                            {rec.available_workers ?? "—"} / {rec.required_workers ?? "—"}
                          </td>
                          <td className="py-2 px-3 text-slate-600 whitespace-nowrap">
                            {rec.order_deadline
                              ? rec.order_deadline.replace("T", " ").slice(0, 16)
                              : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-[1320px] mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>
            FactoryGuard AI · Deterministic Python risk detection paired with grounded AI explanations.
          </span>
          <span>
            Risk scores are transparent triage indices (0–100), not statistical failure probabilities.
          </span>
        </div>
      </footer>

      <CsvUploadModal
        isOpen={showUploadModal}
        onClose={() => setShowUploadModal(false)}
        onSubmitCsv={(csv, name) => runCustomAnalysis(csv, name, thresholds)}
        isBusy={loadingAnalysis}
      />
    </div>
  );
}
