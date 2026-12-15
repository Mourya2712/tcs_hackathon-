import type {
  AiExplanation,
  AnalysisResult,
  RiskAlert,
  RiskThresholds,
  ScenarioDescriptor,
  ScoringMethodology,
  NormalizedRecord,
} from "./types";

export async function fetchHealth(): Promise<{ status: string; aiConfigured: boolean }> {
  const res = await fetch("/api/health");
  if (!res.ok) {
    throw new Error("Backend API health check failed.");
  }
  return res.json();
}

export async function fetchScenarios(): Promise<ScenarioDescriptor[]> {
  const res = await fetch("/api/scenarios");
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Unable to load demonstration scenarios.");
  }
  return data.scenarios;
}

export async function analyzeScenario(
  scenarioId: string,
  thresholds?: RiskThresholds
): Promise<{ result: AnalysisResult; csv: string }> {
  const res = await fetch(`/api/scenarios/${encodeURIComponent(scenarioId)}/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ thresholds }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Scenario analysis failed.");
  }
  return data;
}

export async function analyzeCustomCsv(params: {
  csv: string;
  sourceName: string;
  thresholds?: RiskThresholds;
}): Promise<AnalysisResult> {
  const res = await fetch("/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      csv: params.csv,
      source_name: params.sourceName,
      thresholds: params.thresholds,
      is_simulated: false,
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "CSV analysis request failed.");
  }
  return data.result;
}

export async function requestAlertExplanation(params: {
  alert: RiskAlert;
  relatedAlerts: RiskAlert[];
  records: NormalizedRecord[];
  thresholds: RiskThresholds;
  scoringMethodology: ScoringMethodology;
  isSimulated: boolean;
}): Promise<AiExplanation> {
  const res = await fetch("/api/explain", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || "AI explanation service unavailable.");
  }
  return data.explanation;
}
