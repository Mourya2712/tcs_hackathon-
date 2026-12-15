from __future__ import annotations

import json
import sys
from typing import Any, Dict

from backend.models import RiskThresholds
from backend.risk_engine import analyze_csv
from backend.scenarios import get_scenario_csv, list_scenarios


def handle_command(payload: Dict[str, Any]) -> Dict[str, Any]:
    action = payload.get("action")
    if action == "list_scenarios":
        return {"ok": True, "scenarios": list_scenarios()}

    if action == "analyze_scenario":
        scenario_id = payload.get("scenario_id")
        if not scenario_id:
            return {"ok": False, "error": "Missing 'scenario_id'."}
        try:
            csv_text = get_scenario_csv(str(scenario_id))
            thresholds = RiskThresholds.from_dict(payload.get("thresholds"))
        except (KeyError, ValueError) as exc:
            return {"ok": False, "error": str(exc)}
        result = analyze_csv(
            csv_text=csv_text,
            thresholds=thresholds,
            source_name=str(scenario_id),
            is_simulated=True,
        )
        return {"ok": True, "result": result, "csv": csv_text}

    if action == "analyze_csv":
        csv_text = payload.get("csv")
        if not isinstance(csv_text, str):
            return {"ok": False, "error": "Field 'csv' must be a string."}
        try:
            thresholds = RiskThresholds.from_dict(payload.get("thresholds"))
        except ValueError as exc:
            return {"ok": False, "error": str(exc)}
        result = analyze_csv(
            csv_text=csv_text,
            thresholds=thresholds,
            source_name=str(payload.get("source_name") or "uploaded_csv"),
            is_simulated=bool(payload.get("is_simulated", False)),
        )
        return {"ok": True, "result": result}

    return {"ok": False, "error": f"Unsupported action '{action}'."}


def main() -> None:
    raw = sys.stdin.read()
    try:
        payload = json.loads(raw) if raw.strip() else {}
    except json.JSONDecodeError as exc:
        print(json.dumps({"ok": False, "error": f"Invalid JSON payload: {exc}"}))
        sys.exit(1)

    response = handle_command(payload)
    print(json.dumps(response))


if __name__ == "__main__":
    main()
