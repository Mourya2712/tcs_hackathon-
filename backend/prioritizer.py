from __future__ import annotations

from typing import Any, Dict, List

WEIGHTS = {
    "severity": 0.35,
    "evidence": 0.25,
    "impact": 0.25,
    "urgency": 0.15,
}

SCORING_METHODOLOGY = {
    "scale": "0–100 deterministic triage priority index",
    "formula": (
        "Risk Score = 100 × (0.35 × Severity + 0.25 × Evidence Strength + "
        "0.25 × Operational Impact + 0.15 × Urgency)"
    ),
    "weights": WEIGHTS,
    "priority_bands": [
        {"level": "Critical", "min_score": 75.0, "max_score": 100.0},
        {"level": "High", "min_score": 55.0, "max_score": 74.9},
        {"level": "Medium", "min_score": 35.0, "max_score": 54.9},
        {"level": "Low", "min_score": 0.0, "max_score": 34.9},
    ],
    "disclaimer": (
        "This risk score is a transparent, deterministic triage index derived from configured "
        "thresholds and observed operational deficits. It is NOT a statistically validated "
        "probability of equipment failure or delivery miss."
    ),
}


def clamp01(value: float) -> float:
    return max(0.0, min(1.0, float(value)))


def priority_from_score(score: float) -> str:
    if score >= 75.0:
        return "Critical"
    if score >= 55.0:
        return "High"
    if score >= 35.0:
        return "Medium"
    return "Low"


def score_and_prioritize_alerts(raw_alerts: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Compute normalized risk scores, cross-link order risks, and sort highest priority first."""
    # Count active risks per production_order_id for compounding impact & cross-linking
    order_alert_map: Dict[str, List[str]] = {}
    machine_alert_map: Dict[str, List[str]] = {}
    for alert in raw_alerts:
        order_id = alert.get("production_order_id")
        machine_id = alert.get("machine_id")
        if order_id:
            order_alert_map.setdefault(order_id, []).append(alert["id"])
        if machine_id:
            machine_alert_map.setdefault(machine_id, []).append(alert["id"])

    scored: List[Dict[str, Any]] = []
    for alert in raw_alerts:
        factors = alert["raw_factors"]
        sev = clamp01(factors["severity"])
        evi = clamp01(factors["evidence"])
        imp = clamp01(factors["impact"])
        urg = clamp01(factors["urgency"])

        order_id = alert.get("production_order_id")
        machine_id = alert.get("machine_id")

        related_ids = set()
        if order_id and order_id in order_alert_map:
            related_ids.update(order_alert_map[order_id])
        if machine_id and machine_id in machine_alert_map:
            related_ids.update(machine_alert_map[machine_id])
        related_ids.discard(alert["id"])

        # Compounding order pressure: if >=2 distinct alerts hit the same order, document and add bounded impact boost
        co_occurring_order_alerts = (
            max(0, len(order_alert_map.get(order_id, [])) - 1) if order_id else 0
        )
        compounding_boost = min(0.20, co_occurring_order_alerts * 0.06)
        adjusted_imp = clamp01(imp + compounding_boost)

        weighted_sum = (
            WEIGHTS["severity"] * sev
            + WEIGHTS["evidence"] * evi
            + WEIGHTS["impact"] * adjusted_imp
            + WEIGHTS["urgency"] * urg
        )
        risk_score = round(100.0 * weighted_sum, 1)
        priority_level = priority_from_score(risk_score)

        impact_note = factors.get("impact_rationale", "")
        if compounding_boost > 0 and order_id:
            impact_note = (
                f"{impact_note} Compounding factor: +{compounding_boost:.2f} normalized impact "
                f"because {co_occurring_order_alerts} additional risk(s) affect order {order_id}."
            ).strip()

        enriched = {
            "id": alert["id"],
            "risk_category": alert["risk_category"],
            "category_label": alert["category_label"],
            "priority_level": priority_level,
            "risk_score": risk_score,
            "machine_id": machine_id,
            "production_order_id": order_id,
            "title": alert["title"],
            "observation_classification": alert["observation_classification"],
            "summary": alert["summary"],
            "supporting_observations": alert["supporting_observations"],
            "potential_consequences": alert["potential_consequences"],
            "data_limitations": alert["data_limitations"],
            "rule_based_recommendations": alert["rule_based_recommendations"],
            "related_alert_ids": sorted(related_ids),
            "score_breakdown": {
                "severity": round(sev, 3),
                "evidence_strength": round(evi, 3),
                "operational_impact": round(adjusted_imp, 3),
                "urgency": round(urg, 3),
                "weights": WEIGHTS,
                "formula": SCORING_METHODOLOGY["formula"],
                "rationales": {
                    "severity": factors.get("severity_rationale", ""),
                    "evidence_strength": factors.get("evidence_rationale", ""),
                    "operational_impact": impact_note,
                    "urgency": factors.get("urgency_rationale", ""),
                },
                "disclaimer": SCORING_METHODOLOGY["disclaimer"],
            },
        }
        scored.append(enriched)

    scored.sort(key=lambda a: (-a["risk_score"], a["risk_category"], a["id"]))
    return scored
