export type RiskCategory = "machine" | "material" | "quality" | "workforce" | "delivery";

export type PriorityLevel = "Critical" | "High" | "Medium" | "Low";

export interface RiskThresholds {
  max_temperature_c: number;
  max_vibration_mms: number;
  temp_trend_min_delta_c: number;
  vibration_trend_min_delta_mms: number;
  max_defect_rate_pct: number;
  defect_baseline_multiplier: number;
  deadline_warning_hours: number;
}

export const DEFAULT_THRESHOLDS: RiskThresholds = {
  max_temperature_c: 85.0,
  max_vibration_mms: 4.5,
  temp_trend_min_delta_c: 6.0,
  vibration_trend_min_delta_mms: 1.2,
  max_defect_rate_pct: 3.0,
  defect_baseline_multiplier: 1.75,
  deadline_warning_hours: 12.0,
};

export interface ValidationIssue {
  row_number: number | null;
  field: string | null;
  severity: "error" | "warning";
  message: string;
  raw_value?: string | null;
}

export interface CategoryAvailabilityItem {
  available: boolean;
  assessed_records: number;
  reason: string;
}

export interface CategoryStatusItem {
  category: RiskCategory;
  label: string;
  status: "alert_detected" | "no_risk_detected" | "unavailable";
  alert_count: number;
  assessed_records?: number;
  reason: string;
}

export interface ScoreBreakdown {
  severity: number;
  evidence_strength: number;
  operational_impact: number;
  urgency: number;
  weights: {
    severity: number;
    evidence: number;
    impact: number;
    urgency: number;
  };
  formula: string;
  rationales: {
    severity: string;
    evidence_strength: string;
    operational_impact: string;
    urgency: string;
  };
  disclaimer: string;
}

export interface RiskAlert {
  id: string;
  risk_category: RiskCategory;
  category_label: string;
  priority_level: PriorityLevel;
  risk_score: number;
  machine_id: string | null;
  production_order_id: string | null;
  title: string;
  observation_classification: string;
  summary: string;
  supporting_observations: string[];
  potential_consequences: string[];
  data_limitations: string[];
  rule_based_recommendations: string[];
  related_alert_ids: string[];
  score_breakdown: ScoreBreakdown;
}

export interface NormalizedRecord {
  row_number: number;
  timestamp: string | null;
  machine_id: string | null;
  machine_temperature: number | null;
  machine_vibration: number | null;
  production_output: number | null;
  planned_output: number | null;
  defect_count: number | null;
  available_material_qty: number | null;
  required_material_qty: number | null;
  available_workers: number | null;
  required_workers: number | null;
  production_order_id: string | null;
  order_deadline: string | null;
}

export interface MachineTelemetryPoint {
  label: string;
  timestamp: string | null;
  machine_temperature: number | null;
  machine_vibration: number | null;
  defect_rate_pct: number | null;
  production_output: number | null;
  planned_output: number | null;
  production_order_id: string | null;
}

export interface OrderSummary {
  production_order_id: string;
  machine_id: string | null;
  production_output: number | null;
  planned_output: number | null;
  completion_pct: number | null;
  order_deadline: string | null;
}

export interface ScoringMethodology {
  scale: string;
  formula: string;
  weights: Record<string, number>;
  priority_bands: Array<{ level: string; min_score: number; max_score: number }>;
  disclaimer: string;
}

export interface AnalysisResult {
  status: "ok" | "validation_error";
  source_name: string;
  is_simulated: boolean;
  thresholds: RiskThresholds;
  scoring_methodology: ScoringMethodology;
  validation: {
    is_valid: boolean;
    total_rows: number;
    valid_rows: number;
    detected_columns: string[];
    unrecognized_columns: string[];
    missing_supported_columns: string[];
    issues: ValidationIssue[];
    category_availability: Record<RiskCategory, CategoryAvailabilityItem>;
  };
  summary: {
    records_analyzed: number;
    active_alerts: number;
    critical_and_high_count: number;
    critical_count?: number;
    high_count?: number;
    medium_count?: number;
    low_count?: number;
    machines_observed: number;
    orders_observed: number;
    categories_assessed: number;
    categories_total: number;
    highest_risk_score?: number;
  };
  category_status: Record<RiskCategory, CategoryStatusItem>;
  alerts: RiskAlert[];
  telemetry: {
    machines: Record<string, MachineTelemetryPoint[]>;
    orders: OrderSummary[];
  };
  records: NormalizedRecord[];
}

export interface ScenarioDescriptor {
  id: string;
  label: string;
  short_label: string;
  is_simulated: boolean;
  description: string;
  csv: string;
}

export interface AiExplanation {
  concise_explanation: string;
  supporting_evidence: string[];
  operational_consequences: string[];
  recommended_next_steps: string[];
  human_verification_needed: string[];
  uncertainty_and_missing_data: string[];
  model_used: string;
  validated_at: string;
}
