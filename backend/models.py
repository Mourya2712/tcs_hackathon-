from __future__ import annotations

from dataclasses import dataclass, asdict
from datetime import datetime
from typing import Any, Dict, List, Optional


@dataclass
class RiskThresholds:
    """Configurable operating limits and detection rules with explicit units."""

    max_temperature_c: float = 85.0
    max_vibration_mms: float = 4.5
    temp_trend_min_delta_c: float = 6.0
    vibration_trend_min_delta_mms: float = 1.2
    max_defect_rate_pct: float = 3.0
    defect_baseline_multiplier: float = 1.75
    deadline_warning_hours: float = 12.0

    @classmethod
    def from_dict(cls, raw: Optional[Dict[str, Any]]) -> "RiskThresholds":
        if not raw:
            return cls()
        defaults = cls()

        def _num(key: str, default: float, min_val: float, max_val: float) -> float:
            val = raw.get(key, default)
            if val is None or val == "":
                return default
            try:
                parsed = float(val)
            except (TypeError, ValueError) as exc:
                raise ValueError(f"Threshold '{key}' must be a valid number, got {val!r}.") from exc
            if parsed < min_val or parsed > max_val:
                raise ValueError(
                    f"Threshold '{key}' must be between {min_val} and {max_val}, got {parsed}."
                )
            return parsed

        return cls(
            max_temperature_c=_num("max_temperature_c", defaults.max_temperature_c, 0.0, 1000.0),
            max_vibration_mms=_num("max_vibration_mms", defaults.max_vibration_mms, 0.1, 100.0),
            temp_trend_min_delta_c=_num(
                "temp_trend_min_delta_c", defaults.temp_trend_min_delta_c, 0.5, 200.0
            ),
            vibration_trend_min_delta_mms=_num(
                "vibration_trend_min_delta_mms", defaults.vibration_trend_min_delta_mms, 0.1, 50.0
            ),
            max_defect_rate_pct=_num("max_defect_rate_pct", defaults.max_defect_rate_pct, 0.1, 100.0),
            defect_baseline_multiplier=_num(
                "defect_baseline_multiplier", defaults.defect_baseline_multiplier, 1.05, 20.0
            ),
            deadline_warning_hours=_num(
                "deadline_warning_hours", defaults.deadline_warning_hours, 0.5, 720.0
            ),
        )

    def to_dict(self) -> Dict[str, float]:
        return asdict(self)


@dataclass
class NormalizedRecord:
    """Validated manufacturing operational record. Missing values stay None."""

    row_number: int
    timestamp: Optional[datetime]
    timestamp_raw: Optional[str]
    machine_id: Optional[str]
    machine_temperature: Optional[float]
    machine_vibration: Optional[float]
    production_output: Optional[float]
    planned_output: Optional[float]
    defect_count: Optional[float]
    available_material_qty: Optional[float]
    required_material_qty: Optional[float]
    available_workers: Optional[int]
    required_workers: Optional[int]
    production_order_id: Optional[str]
    order_deadline: Optional[datetime]
    order_deadline_raw: Optional[str]

    def to_dict(self) -> Dict[str, Any]:
        return {
            "row_number": self.row_number,
            "timestamp": self.timestamp.isoformat() if self.timestamp else self.timestamp_raw,
            "machine_id": self.machine_id,
            "machine_temperature": self.machine_temperature,
            "machine_vibration": self.machine_vibration,
            "production_output": self.production_output,
            "planned_output": self.planned_output,
            "defect_count": self.defect_count,
            "available_material_qty": self.available_material_qty,
            "required_material_qty": self.required_material_qty,
            "available_workers": self.available_workers,
            "required_workers": self.required_workers,
            "production_order_id": self.production_order_id,
            "order_deadline": (
                self.order_deadline.isoformat() if self.order_deadline else self.order_deadline_raw
            ),
        }


@dataclass
class ValidationIssue:
    row_number: Optional[int]
    field: Optional[str]
    severity: str  # "error" | "warning"
    message: str
    raw_value: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class ValidationResult:
    is_valid: bool
    total_rows: int
    valid_rows: int
    detected_columns: List[str]
    unrecognized_columns: List[str]
    missing_supported_columns: List[str]
    issues: List[ValidationIssue]
    records: List[NormalizedRecord]
    category_availability: Dict[str, Dict[str, Any]]

    def to_summary_dict(self) -> Dict[str, Any]:
        return {
            "is_valid": self.is_valid,
            "total_rows": self.total_rows,
            "valid_rows": self.valid_rows,
            "detected_columns": self.detected_columns,
            "unrecognized_columns": self.unrecognized_columns,
            "missing_supported_columns": self.missing_supported_columns,
            "issues": [issue.to_dict() for issue in self.issues],
            "category_availability": self.category_availability,
        }
