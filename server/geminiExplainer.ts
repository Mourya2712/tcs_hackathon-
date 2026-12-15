import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

export interface ValidatedAiExplanation {
  concise_explanation: string;
  supporting_evidence: string[];
  operational_consequences: string[];
  recommended_next_steps: string[];
  human_verification_needed: string[];
  uncertainty_and_missing_data: string[];
  model_used: string;
  validated_at: string;
}

export interface ExplainRequestPayload {
  alert: Record<string, unknown>;
  relatedAlerts?: Record<string, unknown>[];
  records?: Record<string, unknown>[];
  thresholds?: Record<string, unknown>;
  scoringMethodology?: Record<string, unknown>;
  isSimulated?: boolean;
}

export type ExplainResult =
  | { ok: true; explanation: ValidatedAiExplanation }
  | { ok: false; statusCode: number; error: string };

const EXPLANATION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    concise_explanation: {
      type: Type.STRING,
      description:
        "2-4 sentences explaining the detected issue while clearly distinguishing observed facts from hypotheses.",
    },
    supporting_evidence: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "Specific observed timestamps, machine/order IDs, measurements, and threshold comparisons from the input.",
    },
    operational_consequences: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "Practical potential operational impacts grounded in the observed data.",
    },
    recommended_next_steps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "Concrete, role-appropriate corrective actions relevant to the detected risk.",
    },
    human_verification_needed: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "Physical checks, inventory confirmations, or schedule checks that a human operator or engineer should verify.",
    },
    uncertainty_and_missing_data: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "Explicit gaps, missing fields, single-reading limits, or unconfirmed hypotheses.",
    },
  },
  required: [
    "concise_explanation",
    "supporting_evidence",
    "operational_consequences",
    "recommended_next_steps",
    "human_verification_needed",
    "uncertainty_and_missing_data",
  ],
};

function normalizeStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter((item) => item.length > 0);
}

function validateAiPayload(raw: unknown): Omit<ValidatedAiExplanation, "model_used" | "validated_at"> | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;

  const concise = typeof obj.concise_explanation === "string" ? obj.concise_explanation.trim() : "";
  const supporting = normalizeStringArray(obj.supporting_evidence);
  const consequences = normalizeStringArray(obj.operational_consequences);
  const nextSteps = normalizeStringArray(obj.recommended_next_steps);
  const verification = normalizeStringArray(obj.human_verification_needed);
  const uncertainty = normalizeStringArray(obj.uncertainty_and_missing_data);

  if (
    concise.length < 20 ||
    supporting.length === 0 ||
    consequences.length === 0 ||
    nextSteps.length === 0 ||
    verification.length === 0 ||
    uncertainty.length === 0
  ) {
    return null;
  }

  return {
    concise_explanation: concise,
    supporting_evidence: supporting.slice(0, 6),
    operational_consequences: consequences.slice(0, 5),
    recommended_next_steps: nextSteps.slice(0, 6),
    human_verification_needed: verification.slice(0, 5),
    uncertainty_and_missing_data: uncertainty.slice(0, 5),
  };
}

export async function generateAlertExplanation(
  payload: ExplainRequestPayload
): Promise<ExplainResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return {
      ok: false,
      statusCode: 503,
      error:
        "GEMINI_API_KEY is not configured in server secrets. Rule-based findings and recommendations remain available.",
    };
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
      timeout: 45000,
    },
  });

  const alertMachine = payload.alert.machine_id;
  const alertOrder = payload.alert.production_order_id;
  const filteredRecords = (payload.records ?? [])
    .filter((r) => {
      if (alertMachine && r.machine_id === alertMachine) return true;
      if (alertOrder && r.production_order_id === alertOrder) return true;
      return !alertMachine && !alertOrder;
    })
    .slice(-10);

  const systemInstruction = [
    "You are a senior manufacturing reliability analyst assisting plant supervisors.",
    "Strictly base every factual statement on the deterministic risk engine findings, input records, configured thresholds, and scoring rules provided in the prompt.",
    "NEVER invent sensor readings, inventory quantities, machine limits, order deadlines, staffing numbers, or confirmed mechanical root causes.",
    "Always distinguish observed facts (e.g., 'Observed temperature reached 91.2 °C') from hypotheses or potential disruptions (e.g., 'May indicate cooling degradation or bearing friction, pending physical inspection').",
    "Never claim a machine will definitely fail solely from abnormal telemetry, and never present the triage risk score as a statistical failure probability.",
    "Keep each bullet concise (1-2 sentences) and specific to the detected risk category.",
  ].join(" ");

  const compactRelated = (payload.relatedAlerts ?? []).map((a) => ({
    id: a.id,
    risk_category: a.risk_category,
    priority_level: a.priority_level,
    risk_score: a.risk_score,
    summary: a.summary,
  }));

  const promptPayload = {
    data_origin: payload.isSimulated ? "SIMULATED_DEMONSTRATION_DATA" : "USER_UPLOADED_CSV",
    selected_alert: payload.alert,
    related_alerts_on_same_entity: compactRelated,
    relevant_operational_records: filteredRecords,
    configured_thresholds: payload.thresholds ?? {},
    scoring_formula: (payload.scoringMethodology as Record<string, unknown> | undefined)?.formula ?? "",
  };

  const modelName = "gemini-4-hydrogen";
  const maxAttempts = 2;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents:
          "Analyze this deterministic manufacturing risk finding and produce a grounded operational explanation and action plan.\n\n" +
          JSON.stringify(promptPayload),
        config: {
          systemInstruction,
          responseMimeType: "application/json",
          responseSchema: EXPLANATION_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const rawText = (response.text ?? "").trim();
      if (!rawText) {
        return {
          ok: false,
          statusCode: 502,
          error: "AI provider returned an empty response.",
        };
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        return {
          ok: false,
          statusCode: 502,
          error: "AI response failed JSON validation and could not be displayed.",
        };
      }

      const validated = validateAiPayload(parsed);
      if (!validated) {
        return {
          ok: false,
          statusCode: 502,
          error:
            "AI response did not pass completeness validation (missing required explanation or verification sections).",
        };
      }

      return {
        ok: true,
        explanation: {
          ...validated,
          model_used: modelName,
          validated_at: new Date().toISOString(),
        },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const isTransient =
        message.includes("503") ||
        message.includes("UNAVAILABLE") ||
        message.includes("DEADLINE_EXCEEDED");
      if (isTransient && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 1200));
        continue;
      }
      return {
        ok: false,
        statusCode: 502,
        error: `AI explanation request failed: ${message}`,
      };
    }
  }

  return {
    ok: false,
    statusCode: 502,
    error: "AI explanation request failed after retry.",
  };
}
