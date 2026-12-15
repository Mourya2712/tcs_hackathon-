from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

from backend.models import NormalizedRecord, RiskThresholds, ValidationResult
from backend.prioritizer import SCORING_METHODOLOGY, clamp01, score_and_prioritize_alerts
from backend.validator import parse_and_validate_csv

CATEGORY_LABELS = {
    "machine": "Machine Risk",
    "material": "Material Risk",
    "quality": "Quality Risk",
    "workforce": "Workforce Risk",
    "delivery": "Delivery Risk",
}


def _fmt_ts(record: NormalizedRecord) -> str:
    if record.timestamp is not None:
        return record.timestamp.strftime("%Y-%m-%d %H:%M")
    if record.timestamp_raw:
        return record.timestamp_raw
    return f"row {record.row_number}"


def _is_increasing_trend(values: List[float], min_total_delta: float) -> Tuple[bool, float]:
    """Detect consistent upward deterioration across >=3 consecutive readings."""
    if len(values) < 3:
        return False, 0.0
    total_delta = values[-1] - values[0]
    if total_delta < min_total_delta:
        return False, total_delta
    step_deltas = [values[i + 1] - values[i] for i in range(len(values) - 1)]
    non_decreasing = all(d >= -0.15 for d in step_deltas)
    positive_steps = sum(1 for d in step_deltas if d > 0)
    return (non_decreasing and positive_steps >= len(step_deltas) - 1), total_delta


def _detect_machine_risks(
    records: List[NormalizedRecord],
    thresholds: RiskThresholds,
) -> List[Dict[str, Any]]:
    by_machine: Dict[str, List[NormalizedRecord]] = {}
    for r in records:
        if r.machine_id and (r.machine_temperature is not None or r.machine_vibration is not None):
            by_machine.setdefault(r.machine_id, []).append(r)

    alerts: List[Dict[str, Any]] = []
    for machine_id, m_rows in sorted(by_machine.items()):
        temp_rows = [r for r in m_rows if r.machine_temperature is not None]
        vib_rows = [r for r in m_rows if r.machine_vibration is not None]

        temp_breaches = [
            r for r in temp_rows if r.machine_temperature > thresholds.max_temperature_c  # type: ignore[operator]
        ]
        vib_breaches = [
            r for r in vib_rows if r.machine_vibration > thresholds.max_vibration_mms  # type: ignore[operator]
        ]

        temp_vals = [float(r.machine_temperature) for r in temp_rows]  # type: ignore[arg-type]
        vib_vals = [float(r.machine_vibration) for r in vib_rows]  # type: ignore[arg-type]

        temp_trend, temp_delta = _is_increasing_trend(temp_vals, thresholds.temp_trend_min_delta_c)
        vib_trend, vib_delta = _is_increasing_trend(vib_vals, thresholds.vibration_trend_min_delta_mms)

        if not (temp_breaches or vib_breaches or temp_trend or vib_trend):
            continue

        latest_row = m_rows[-1]
        order_ids = sorted({r.production_order_id for r in m_rows if r.production_order_id})
        primary_order = order_ids[-1] if order_ids else None

        observations: List[str] = []
        limitations: List[str] = []
        recommendations: List[str] = []

        max_temp = max(temp_vals) if temp_vals else None
        max_vib = max(vib_vals) if vib_vals else None

        if temp_breaches and max_temp is not None:
            latest_t = temp_rows[-1].machine_temperature
            observations.append(
                f"Observed temperature breach on {machine_id}: {len(temp_breaches)} of {len(temp_rows)} "
                f"reading(s) exceeded {thresholds.max_temperature_c:.1f} °C (peak {max_temp:.1f} °C, "
                f"latest {latest_t:.1f} °C at {_fmt_ts(temp_rows[-1])})."
            )
        if temp_trend and temp_vals:
            observations.append(
                f"Upward temperature trend on {machine_id}: rose +{temp_delta:.1f} °C across "
                f"{len(temp_vals)} readings ({temp_vals[0]:.1f} °C → {temp_vals[-1]:.1f} °C)."
            )
        if vib_breaches and max_vib is not None:
            latest_v = vib_rows[-1].machine_vibration
            observations.append(
                f"Observed vibration breach on {machine_id}: {len(vib_breaches)} of {len(vib_rows)} "
                f"reading(s) exceeded {thresholds.max_vibration_mms:.1f} mm/s (peak {max_vib:.1f} mm/s, "
                f"latest {latest_v:.1f} mm/s at {_fmt_ts(vib_rows[-1])})."
            )
        if vib_trend and vib_vals:
            observations.append(
                f"Upward vibration trend on {machine_id}: rose +{vib_delta:.2f} mm/s across "
                f"{len(vib_vals)} readings ({vib_vals[0]:.2f} → {vib_vals[-1]:.2f} mm/s)."
            )

        has_breach = bool(temp_breaches or vib_breaches)
        has_trend = bool(temp_trend or vib_trend)
        if has_breach and has_trend:
            obs_class = "Observed threshold breach with deteriorating multi-reading trend"
        elif has_breach:
            obs_class = "Observed threshold breach (single or episodic reading)"
        else:
            obs_class = "Emerging upward trend (below hard threshold; early warning)"

        if len(m_rows) == 1:
            limitations.append(
                "Only 1 reading exists for this machine; a single abnormal reading does not confirm imminent machine failure or persistent degradation."
            )
        elif not has_breach:
            limitations.append(
                "Measurements remain below hard cutoff limits; alert reflects sustained upward drift rather than an active limit breach."
            )
        if not temp_rows:
            limitations.append("machine_temperature values are missing for this machine.")
        if not vib_rows:
            limitations.append("machine_vibration values are missing for this machine.")
        if any(r.timestamp is None for r in m_rows):
            limitations.append("One or more readings lack timestamps; trend ordering relied partially on CSV row order.")

        # Normalized scoring factors
        temp_sev = (
            clamp01((max_temp - thresholds.max_temperature_c) / 18.0 + 0.40)
            if temp_breaches and max_temp is not None
            else (clamp01(temp_delta / (thresholds.temp_trend_min_delta_c * 2.5)) * 0.55 if temp_trend else 0.0)
        )
        vib_sev = (
            clamp01((max_vib - thresholds.max_vibration_mms) / 3.0 + 0.40)
            if vib_breaches and max_vib is not None
            else (clamp01(vib_delta / (thresholds.vibration_trend_min_delta_mms * 2.5)) * 0.55 if vib_trend else 0.0)
        )
        severity = clamp01(max(temp_sev, vib_sev) + (0.15 if (temp_sev > 0 and vib_sev > 0) else 0.0))

        evidence_count = len(temp_breaches) + len(vib_breaches) + (2 if temp_trend else 0) + (2 if vib_trend else 0)
        both_metrics_corroborate = 0.25 if ((temp_breaches or temp_trend) and (vib_breaches or vib_trend)) else 0.0
        evidence = clamp01(0.30 + min(0.45, evidence_count * 0.09) + both_metrics_corroborate)

        impact = 0.65 if primary_order else 0.45
        if temp_breaches and vib_breaches:
            impact = clamp01(impact + 0.15)

        urgency = 0.85 if (has_breach and has_trend) else (0.65 if has_breach else 0.55)

        recommendations.append(
            f"Request a targeted inspection of {machine_id} by qualified maintenance personnel (check cooling, lubrication, spindle/bearing alignment, and sensor calibration)."
        )
        if primary_order:
            recommendations.append(
                f"Assess whether a suitable alternative machine is available to offload or split {primary_order} if readings continue climbing."
            )
        recommendations.append(
            f"Increase telemetry sampling frequency on {machine_id} and verify whether readings reflect sustained load or a transient sensor spike."
        )

        summary_parts = []
        if max_temp is not None and temp_breaches:
            summary_parts.append(f"temperature peaked at {max_temp:.1f} °C (limit {thresholds.max_temperature_c:.1f} °C)")
        elif temp_trend:
            summary_parts.append(f"temperature rose +{temp_delta:.1f} °C")
        if max_vib is not None and vib_breaches:
            summary_parts.append(f"vibration peaked at {max_vib:.1f} mm/s (limit {thresholds.max_vibration_mms:.1f} mm/s)")
        elif vib_trend:
            summary_parts.append(f"vibration rose +{vib_delta:.2f} mm/s")

        alerts.append(
            {
                "id": f"ALERT-MACHINE-{machine_id}",
                "risk_category": "machine",
                "category_label": CATEGORY_LABELS["machine"],
                "machine_id": machine_id,
                "production_order_id": primary_order,
                "title": f"{machine_id}: Abnormal thermal/vibration telemetry",
                "observation_classification": obs_class,
                "summary": f"Machine {machine_id} " + " and ".join(summary_parts) + ".",
                "supporting_observations": observations,
                "potential_consequences": [
                    f"Potential unscheduled downtime on {machine_id} if thermal or mechanical stress continues.",
                    "Increased dimensional drift or scrap risk if spindle/tooling tolerances degrade.",
                    *(
                        [f"Possible schedule delay to active production order {primary_order}."]
                        if primary_order
                        else []
                    ),
                ],
                "data_limitations": limitations
                or ["Telemetry alone cannot diagnose root mechanical cause without physical maintenance inspection."],
                "rule_based_recommendations": recommendations,
                "raw_factors": {
                    "severity": severity,
                    "evidence": evidence,
                    "impact": impact,
                    "urgency": urgency,
                    "severity_rationale": "Based on peak excess above configured temperature (°C) and vibration (mm/s) operating limits.",
                    "evidence_rationale": f"Corroborated across {len(m_rows)} reading(s)" + (" with dual thermal + vibration signals." if both_metrics_corroborate > 0 else "."),
                    "impact_rationale": f"Machine {machine_id} supports active production" + (f" ({primary_order})." if primary_order else "."),
                    "urgency_rationale": "Higher urgency assigned when limit breach coincides with an upward multi-reading trend.",
                },
            }
        )

    return alerts


def _detect_material_risks(records: List[NormalizedRecord]) -> List[Dict[str, Any]]:
    grouped: Dict[str, List[NormalizedRecord]] = {}
    for r in records:
        if r.available_material_qty is not None and r.required_material_qty is not None:
            key = r.production_order_id or r.machine_id or f"ROW-{r.row_number}"
            grouped.setdefault(key, []).append(r)

    alerts: List[Dict[str, Any]] = []
    for entity_key, rows in sorted(grouped.items()):
        latest = rows[-1]
        avail = float(latest.available_material_qty)  # type: ignore[arg-type]
        req = float(latest.required_material_qty)  # type: ignore[arg-type]
        if avail >= req or req <= 0:
            continue

        shortfall = req - avail
        shortfall_pct = (shortfall / req) * 100.0
        order_id = latest.production_order_id
        machine_id = latest.machine_id

        severity = clamp01(0.35 + (shortfall_pct / 100.0) * 0.65)
        evidence = clamp01(0.65 + min(0.30, len(rows) * 0.05))
        impact = clamp01(0.55 + (shortfall_pct / 100.0) * 0.35)
        urgency = 0.85 if avail == 0 else (0.75 if shortfall_pct >= 25.0 else 0.55)

        limitations = [
            "Replenishment ETAs and in-transit purchase orders are not present in the dataset; physical stock count may differ."
        ]
        if latest.timestamp is None:
            limitations.append("Timestamp is missing for the material record; recency of inventory count is unverified.")

        target_label = order_id or machine_id or entity_key
        alerts.append(
            {
                "id": f"ALERT-MATERIAL-{entity_key}",
                "risk_category": "material",
                "category_label": CATEGORY_LABELS["material"],
                "machine_id": machine_id,
                "production_order_id": order_id,
                "title": f"{target_label}: Insufficient material inventory",
                "observation_classification": "Observed inventory deficit against production requirement",
                "summary": (
                    f"Available material ({avail:.1f}) is {shortfall:.1f} units ({shortfall_pct:.1f}%) "
                    f"below required quantity ({req:.1f}) as of {_fmt_ts(latest)}."
                ),
                "supporting_observations": [
                    f"Latest reading ({_fmt_ts(latest)}): available_material_qty = {avail:.1f}, required_material_qty = {req:.1f}.",
                    f"Net material deficit: {shortfall:.1f} units ({shortfall_pct:.1f}% shortfall).",
                ],
                "potential_consequences": [
                    f"Production stoppage or partial fulfillment on {target_label} once on-hand stock is consumed.",
                    "Idle machine/operator time and downstream schedule slippage.",
                ],
                "data_limitations": limitations,
                "rule_based_recommendations": [
                    f"Verify physical material availability for {target_label} in staging/warehouse and confirm replenishment lead time.",
                    "Review the production schedule to reprioritize orders with complete material kits if replenishment is delayed.",
                    "Check whether approved substitute stock or partial batch release is feasible.",
                ],
                "raw_factors": {
                    "severity": severity,
                    "evidence": evidence,
                    "impact": impact,
                    "urgency": urgency,
                    "severity_rationale": f"Material shortfall is {shortfall_pct:.1f}% of required quantity ({shortfall:.1f} units short).",
                    "evidence_rationale": "Direct comparison of observed available vs. required material quantities.",
                    "impact_rationale": f"Insufficient material directly caps output capacity for {target_label}.",
                    "urgency_rationale": "High urgency when buffer deficit exceeds 25% or available stock nears zero.",
                },
            }
        )

    return alerts


def _detect_quality_risks(
    records: List[NormalizedRecord],
    thresholds: RiskThresholds,
) -> List[Dict[str, Any]]:
    grouped: Dict[str, List[NormalizedRecord]] = {}
    for r in records:
        if r.defect_count is not None and r.production_output is not None and r.production_output > 0:
            key = r.machine_id or r.production_order_id or "PLANT"
            grouped.setdefault(key, []).append(r)

    alerts: List[Dict[str, Any]] = []
    for entity_key, rows in sorted(grouped.items()):
        rates = [
            (float(r.defect_count) / float(r.production_output)) * 100.0  # type: ignore[arg-type]
            for r in rows
        ]
        latest = rows[-1]
        latest_rate = rates[-1]
        peak_rate = max(rates)

        # Baseline: earliest reading (or first half average when >=4 rows)
        baseline_rate: Optional[float] = None
        baseline_spike = False
        if len(rates) >= 2:
            split = max(1, len(rates) // 2)
            baseline_rate = sum(rates[:split]) / split
            if baseline_rate > 0:
                ratio = latest_rate / baseline_rate
                baseline_spike = (
                    ratio >= thresholds.defect_baseline_multiplier
                    and (latest_rate - baseline_rate) >= 1.5
                )
            elif latest_rate >= thresholds.max_defect_rate_pct:
                baseline_spike = True

        threshold_breach = latest_rate > thresholds.max_defect_rate_pct or peak_rate > thresholds.max_defect_rate_pct
        if not (threshold_breach or baseline_spike):
            continue

        order_ids = sorted({r.production_order_id for r in rows if r.production_order_id})
        primary_order = order_ids[-1] if order_ids else None
        machine_id = latest.machine_id

        observations = [
            f"Latest defect rate on {entity_key}: {latest_rate:.2f}% ({int(latest.defect_count or 0)} defects / "
            f"{int(latest.production_output or 0)} units at {_fmt_ts(latest)} vs. {thresholds.max_defect_rate_pct:.1f}% limit)."
        ]
        if baseline_rate is not None and baseline_spike:
            observations.append(
                f"Defect rate increased from early baseline {baseline_rate:.2f}% to {latest_rate:.2f}% "
                f"({(latest_rate / baseline_rate):.2f}× baseline)."
                if baseline_rate > 0
                else f"Defect rate rose from 0.00% baseline to {latest_rate:.2f}%."
            )

        limitations = [
            "Dataset does not record defect failure modes (e.g., dimensional vs. surface defects) or rework recoverability."
        ]
        if len(rows) < 3:
            limitations.append("Fewer than 3 quality readings available; baseline trend stability is limited.")

        rate_ratio = max(latest_rate, peak_rate) / max(0.5, thresholds.max_defect_rate_pct)
        severity = clamp01(0.30 + (rate_ratio - 1.0) * 0.45 + (0.20 if baseline_spike else 0.0))
        evidence = clamp01(0.45 + min(0.35, len(rows) * 0.07) + (0.20 if (threshold_breach and baseline_spike) else 0.0))
        impact = 0.65 if primary_order else 0.50
        urgency = 0.80 if (threshold_breach and baseline_spike) else 0.60

        alerts.append(
            {
                "id": f"ALERT-QUALITY-{entity_key}",
                "risk_category": "quality",
                "category_label": CATEGORY_LABELS["quality"],
                "machine_id": machine_id,
                "production_order_id": primary_order,
                "title": f"{entity_key}: Elevated defect rate ({latest_rate:.2f}%)",
                "observation_classification": (
                    "Observed quality threshold breach and baseline spike"
                    if (threshold_breach and baseline_spike)
                    else ("Observed quality threshold breach" if threshold_breach else "Observed spike above baseline")
                ),
                "summary": (
                    f"Defect rate on {entity_key} reached {latest_rate:.2f}% "
                    f"(configured limit {thresholds.max_defect_rate_pct:.1f}%)."
                ),
                "supporting_observations": observations,
                "potential_consequences": [
                    "Higher scrap and rework cost, reducing net good output.",
                    *(
                        [f"Risk of short-shipping or delaying order {primary_order} after quality hold/rework."]
                        if primary_order
                        else []
                    ),
                ],
                "data_limitations": limitations,
                "rule_based_recommendations": [
                    f"Perform an immediate first-piece / in-process quality inspection on {entity_key} and quarantine suspect units.",
                    "Correlate recent defect rise with machine temperature, vibration, or raw material batch changes.",
                    "Review tooling wear and calibration offsets before continuing full-rate production.",
                ],
                "raw_factors": {
                    "severity": severity,
                    "evidence": evidence,
                    "impact": impact,
                    "urgency": urgency,
                    "severity_rationale": f"Observed defect rate ({latest_rate:.2f}%) vs. {thresholds.max_defect_rate_pct:.1f}% threshold.",
                    "evidence_rationale": f"Computed across {len(rows)} quality record(s)" + (" with baseline escalation." if baseline_spike else "."),
                    "impact_rationale": f"Scrap/rework reduces effective yield on {entity_key}.",
                    "urgency_rationale": "Elevated urgency when defect rate climbs rapidly above baseline.",
                },
            }
        )

    return alerts


def _detect_workforce_risks(records: List[NormalizedRecord]) -> List[Dict[str, Any]]:
    grouped: Dict[str, List[NormalizedRecord]] = {}
    for r in records:
        if r.available_workers is not None and r.required_workers is not None:
            key = r.production_order_id or r.machine_id or f"ROW-{r.row_number}"
            grouped.setdefault(key, []).append(r)

    alerts: List[Dict[str, Any]] = []
    for entity_key, rows in sorted(grouped.items()):
        latest = rows[-1]
        avail = int(latest.available_workers)  # type: ignore[arg-type]
        req = int(latest.required_workers)  # type: ignore[arg-type]
        if avail >= req or req <= 0:
            continue

        deficit = req - avail
        deficit_pct = (deficit / req) * 100.0
        order_id = latest.production_order_id
        machine_id = latest.machine_id

        severity = clamp01(0.30 + (deficit_pct / 100.0) * 0.70)
        evidence = clamp01(0.65 + min(0.30, len(rows) * 0.05))
        impact = clamp01(0.50 + (deficit_pct / 100.0) * 0.35)
        urgency = 0.90 if avail == 0 else (0.70 if deficit_pct >= 30.0 else 0.50)

        target_label = order_id or machine_id or entity_key
        alerts.append(
            {
                "id": f"ALERT-WORKFORCE-{entity_key}",
                "risk_category": "workforce",
                "category_label": CATEGORY_LABELS["workforce"],
                "machine_id": machine_id,
                "production_order_id": order_id,
                "title": f"{target_label}: Operator staffing shortfall ({avail}/{req})",
                "observation_classification": "Observed headcount deficit against required staffing",
                "summary": (
                    f"{avail} of {req} required workers available on {target_label} "
                    f"({deficit} operator(s) short, {deficit_pct:.1f}% gap)."
                ),
                "supporting_observations": [
                    f"Latest record ({_fmt_ts(latest)}): available_workers = {avail}, required_workers = {req}.",
                    f"Shortfall: {deficit} worker(s) ({deficit_pct:.1f}% below requirement).",
                ],
                "potential_consequences": [
                    "Reduced throughput, extended cycle times, or inability to staff quality/safety checkpoints.",
                    f"Increased risk of missed shift targets on {target_label}.",
                ],
                "data_limitations": [
                    "Operator skill certifications, cross-training eligibility, and overtime availability are not captured in the CSV."
                ],
                "rule_based_recommendations": [
                    f"Review shift roster to reassign qualified cross-trained operators to {target_label}.",
                    "Adjust line cadence or prioritize critical operations until full staffing is restored.",
                    "Confirm with shift supervisor whether safety/quality coverage requirements are still met.",
                ],
                "raw_factors": {
                    "severity": severity,
                    "evidence": evidence,
                    "impact": impact,
                    "urgency": urgency,
                    "severity_rationale": f"Staffing gap is {deficit} of {req} required operators ({deficit_pct:.1f}%).",
                    "evidence_rationale": "Direct headcount comparison from latest operational record.",
                    "impact_rationale": f"Understaffing constrains line execution for {target_label}.",
                    "urgency_rationale": "Immediate shift coverage constraint.",
                },
            }
        )

    return alerts


def _detect_delivery_risks(
    records: List[NormalizedRecord],
    thresholds: RiskThresholds,
) -> List[Dict[str, Any]]:
    timestamps = [r.timestamp for r in records if r.timestamp is not None]
    ref_time = max(timestamps) if timestamps else datetime.now()
    used_system_clock = len(timestamps) == 0

    by_order: Dict[str, List[NormalizedRecord]] = {}
    for r in records:
        if r.production_order_id and r.order_deadline is not None:
            by_order.setdefault(r.production_order_id, []).append(r)

    alerts: List[Dict[str, Any]] = []
    for order_id, rows in sorted(by_order.items()):
        latest = rows[-1]
        deadline = latest.order_deadline
        assert deadline is not None

        output_rows = [r for r in rows if r.production_output is not None]
        planned_rows = [r for r in rows if r.planned_output is not None and r.planned_output > 0]
        if not output_rows or not planned_rows:
            continue

        latest_output = float(output_rows[-1].production_output)  # type: ignore[arg-type]
        planned_qty = float(planned_rows[-1].planned_output)  # type: ignore[arg-type]
        if latest_output >= planned_qty:
            continue

        remaining_units = planned_qty - latest_output
        completion_pct = (latest_output / planned_qty) * 100.0
        hours_remaining = (deadline - ref_time).total_seconds() / 3600.0

        if hours_remaining > thresholds.deadline_warning_hours:
            continue

        machine_ids = sorted({r.machine_id for r in rows if r.machine_id})
        primary_machine = machine_ids[-1] if machine_ids else None

        overdue = hours_remaining <= 0
        severity = clamp01(
            (0.65 if overdue else 0.35) + (1.0 - completion_pct / 100.0) * 0.45
        )
        evidence = 0.85 if not used_system_clock else 0.65
        impact = clamp01(0.55 + (remaining_units / planned_qty) * 0.40)
        if overdue:
            urgency = 1.0
        else:
            urgency = clamp01(1.0 - (hours_remaining / max(1.0, thresholds.deadline_warning_hours)) * 0.55)

        time_desc = (
            f"OVERDUE by {abs(hours_remaining):.1f} hour(s)"
            if overdue
            else f"{hours_remaining:.1f} hour(s) remaining until deadline"
        )

        limitations = [
            "Assumes production_output represents cumulative completed units toward planned_output for this order."
        ]
        if used_system_clock:
            limitations.append(
                "Dataset lacks timestamp values; time-to-deadline was computed relative to evaluation server time."
            )

        alerts.append(
            {
                "id": f"ALERT-DELIVERY-{order_id}",
                "risk_category": "delivery",
                "category_label": CATEGORY_LABELS["delivery"],
                "machine_id": primary_machine,
                "production_order_id": order_id,
                "title": f"{order_id}: Deadline at risk ({completion_pct:.1f}% complete)",
                "observation_classification": (
                    "Observed overdue incomplete order" if overdue else "Observed incomplete order within deadline warning window"
                ),
                "summary": (
                    f"Order {order_id} is {completion_pct:.1f}% complete ({latest_output:.0f}/{planned_qty:.0f} units, "
                    f"{remaining_units:.0f} remaining) with {time_desc}."
                ),
                "supporting_observations": [
                    f"Order {order_id} output: {latest_output:.0f} of {planned_qty:.0f} planned units ({remaining_units:.0f} units remaining).",
                    f"Order deadline: {deadline.strftime('%Y-%m-%d %H:%M')} ({time_desc}; warning window {thresholds.deadline_warning_hours:.1f}h).",
                ],
                "potential_consequences": [
                    f"Missed customer or downstream handoff deadline for {order_id}.",
                    "Expediting costs or downstream assembly starvation if schedule recovery is not initiated.",
                ],
                "data_limitations": limitations,
                "rule_based_recommendations": [
                    f"Escalate potential delivery delay on {order_id} to the production planner and responsible operations manager.",
                    "Review the production schedule to evaluate overtime, batch splitting, or routing remaining units to an available parallel machine.",
                    "Verify whether upstream machine, material, or staffing constraints are blocking throughput on this order.",
                ],
                "raw_factors": {
                    "severity": severity,
                    "evidence": evidence,
                    "impact": impact,
                    "urgency": urgency,
                    "severity_rationale": f"Order is {100.0 - completion_pct:.1f}% incomplete ({remaining_units:.0f} units remaining).",
                    "evidence_rationale": "Measured from order output vs. planned output and deadline timestamp.",
                    "impact_rationale": f"Direct customer/schedule delivery impact on {order_id}.",
                    "urgency_rationale": f"{time_desc} relative to {thresholds.deadline_warning_hours:.1f}h warning threshold.",
                },
            }
        )

    return alerts


def _build_telemetry_series(records: List[NormalizedRecord]) -> Dict[str, Any]:
    """Extract clean, real (never fabricated) telemetry series for dashboard charts."""
    machines: Dict[str, List[Dict[str, Any]]] = {}
    for r in records:
        if not r.machine_id:
            continue
        if (
            r.machine_temperature is None
            and r.machine_vibration is None
            and r.defect_count is None
            and r.production_output is None
        ):
            continue
        defect_rate = None
        if r.defect_count is not None and r.production_output is not None and r.production_output > 0:
            defect_rate = round((r.defect_count / r.production_output) * 100.0, 2)
        machines.setdefault(r.machine_id, []).append(
            {
                "label": r.timestamp.strftime("%H:%M") if r.timestamp else f"Row {r.row_number}",
                "timestamp": r.timestamp.isoformat() if r.timestamp else r.timestamp_raw,
                "machine_temperature": r.machine_temperature,
                "machine_vibration": r.machine_vibration,
                "defect_rate_pct": defect_rate,
                "production_output": r.production_output,
                "planned_output": r.planned_output,
                "production_order_id": r.production_order_id,
            }
        )

    orders: Dict[str, Dict[str, Any]] = {}
    for r in records:
        if not r.production_order_id:
            continue
        entry = orders.setdefault(
            r.production_order_id,
            {
                "production_order_id": r.production_order_id,
                "machine_id": r.machine_id,
                "production_output": None,
                "planned_output": None,
                "completion_pct": None,
                "order_deadline": r.order_deadline.isoformat() if r.order_deadline else r.order_deadline_raw,
            },
        )
        if r.machine_id:
            entry["machine_id"] = r.machine_id
        if r.production_output is not None:
            entry["production_output"] = r.production_output
        if r.planned_output is not None:
            entry["planned_output"] = r.planned_output
        if entry["production_output"] is not None and entry["planned_output"]:
            entry["completion_pct"] = round(
                (float(entry["production_output"]) / float(entry["planned_output"])) * 100.0, 1
            )

    return {
        "machines": machines,
        "orders": list(orders.values()),
    }


def analyze_csv(
    csv_text: str,
    thresholds: Optional[RiskThresholds] = None,
    source_name: str = "uploaded_csv",
    is_simulated: bool = False,
) -> Dict[str, Any]:
    """Run validation, deterministic risk detection, and transparent prioritization."""
    active_thresholds = thresholds or RiskThresholds()
    validation: ValidationResult = parse_and_validate_csv(csv_text)

    if not validation.is_valid:
        return {
            "status": "validation_error",
            "source_name": source_name,
            "is_simulated": is_simulated,
            "thresholds": active_thresholds.to_dict(),
            "scoring_methodology": SCORING_METHODOLOGY,
            "validation": validation.to_summary_dict(),
            "summary": {
                "records_analyzed": 0,
                "active_alerts": 0,
                "critical_and_high_count": 0,
                "machines_observed": 0,
                "orders_observed": 0,
                "categories_assessed": 0,
                "categories_total": 5,
            },
            "category_status": {
                cat: {
                    "category": cat,
                    "label": CATEGORY_LABELS[cat],
                    "status": "unavailable",
                    "alert_count": 0,
                    "reason": info["reason"],
                }
                for cat, info in validation.category_availability.items()
            },
            "alerts": [],
            "telemetry": {"machines": {}, "orders": []},
            "records": [],
        }

    records = validation.records
    raw_alerts: List[Dict[str, Any]] = []
    avail = validation.category_availability

    if avail["machine"]["available"]:
        raw_alerts.extend(_detect_machine_risks(records, active_thresholds))
    if avail["material"]["available"]:
        raw_alerts.extend(_detect_material_risks(records))
    if avail["quality"]["available"]:
        raw_alerts.extend(_detect_quality_risks(records, active_thresholds))
    if avail["workforce"]["available"]:
        raw_alerts.extend(_detect_workforce_risks(records))
    if avail["delivery"]["available"]:
        raw_alerts.extend(_detect_delivery_risks(records, active_thresholds))

    alerts = score_and_prioritize_alerts(raw_alerts)

    category_status: Dict[str, Dict[str, Any]] = {}
    for cat in ("machine", "material", "quality", "workforce", "delivery"):
        cat_info = avail[cat]
        cat_alerts = [a for a in alerts if a["risk_category"] == cat]
        if not cat_info["available"]:
            status = "unavailable"
        elif cat_alerts:
            status = "alert_detected"
        else:
            status = "no_risk_detected"

        category_status[cat] = {
            "category": cat,
            "label": CATEGORY_LABELS[cat],
            "status": status,
            "alert_count": len(cat_alerts),
            "assessed_records": cat_info["assessed_records"],
            "reason": cat_info["reason"],
        }

    machines_observed = len({r.machine_id for r in records if r.machine_id})
    orders_observed = len({r.production_order_id for r in records if r.production_order_id})
    crit_high = sum(1 for a in alerts if a["priority_level"] in ("Critical", "High"))
    assessed_cats = sum(1 for c in category_status.values() if c["status"] != "unavailable")

    return {
        "status": "ok",
        "source_name": source_name,
        "is_simulated": is_simulated,
        "thresholds": active_thresholds.to_dict(),
        "scoring_methodology": SCORING_METHODOLOGY,
        "validation": validation.to_summary_dict(),
        "summary": {
            "records_analyzed": len(records),
            "active_alerts": len(alerts),
            "critical_and_high_count": crit_high,
            "critical_count": sum(1 for a in alerts if a["priority_level"] == "Critical"),
            "high_count": sum(1 for a in alerts if a["priority_level"] == "High"),
            "medium_count": sum(1 for a in alerts if a["priority_level"] == "Medium"),
            "low_count": sum(1 for a in alerts if a["priority_level"] == "Low"),
            "machines_observed": machines_observed,
            "orders_observed": orders_observed,
            "categories_assessed": assessed_cats,
            "categories_total": 5,
            "highest_risk_score": alerts[0]["risk_score"] if alerts else 0.0,
        },
        "category_status": category_status,
        "alerts": alerts,
        "telemetry": _build_telemetry_series(records),
        "records": [r.to_dict() for r in records],
    }
