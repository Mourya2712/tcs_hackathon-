"""Optional standalone Python Flask API entrypoint for external Python-only hosting.

In the unified AI Studio runtime (port 3000), server.ts serves the React app and
invokes backend/cli.py directly. If Flask is installed in an external Python
environment, this module exposes matching REST endpoints.
"""

from __future__ import annotations

try:
    from flask import Flask, jsonify, request
except ImportError as exc:  # pragma: no cover
    raise SystemExit(
        "Flask is not installed in this environment. Use `tsx server.ts` or `python3 -m backend.cli`."
    ) from exc

from backend.models import RiskThresholds
from backend.risk_engine import analyze_csv
from backend.scenarios import get_scenario_csv, list_scenarios

app = Flask(__name__)


@app.after_request
def add_cors_headers(response):
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type"
    response.headers["Access-Control-Allow-Methods"] = "GET,POST,OPTIONS"
    return response


@app.get("/api/health")
def health():
    return jsonify({"status": "ok", "engine": "python-deterministic"})


@app.get("/api/scenarios")
def scenarios():
    return jsonify({"scenarios": list_scenarios()})


@app.post("/api/scenarios/<scenario_id>/analyze")
def analyze_scenario(scenario_id: str):
    body = request.get_json(silent=True) or {}
    try:
        csv_text = get_scenario_csv(scenario_id)
        thresholds = RiskThresholds.from_dict(body.get("thresholds"))
    except (KeyError, ValueError) as exc:
        return jsonify({"error": str(exc)}), 400
    result = analyze_csv(
        csv_text=csv_text,
        thresholds=thresholds,
        source_name=scenario_id,
        is_simulated=True,
    )
    return jsonify({"result": result, "csv": csv_text})


@app.post("/api/analyze")
def analyze():
    body = request.get_json(silent=True) or {}
    csv_text = body.get("csv", "")
    try:
        thresholds = RiskThresholds.from_dict(body.get("thresholds"))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    result = analyze_csv(
        csv_text=csv_text,
        thresholds=thresholds,
        source_name=str(body.get("source_name") or "uploaded_csv"),
        is_simulated=bool(body.get("is_simulated", False)),
    )
    return jsonify({"result": result})


if __name__ == "__main__":  # pragma: no cover
    app.run(host="0.0.0.0", port=5000, debug=False)
