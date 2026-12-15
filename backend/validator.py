from __future__ import annotations

import csv
import io
import math
from datetime import datetime
from typing import Dict, List, Optional, Tuple

from backend.models import NormalizedRecord, ValidationIssue, ValidationResult

CANONICAL_FIELDS = [
    "timestamp",
    "machine_id",
    "machine_temperature",
    "machine_vibration",
    "production_output",
    "planned_output",
    "defect_count",
    "available_material_qty",
    "required_material_qty",
    "available_workers",
    "required_workers",
    "production_order_id",
    "order_deadline",
]

FIELD_ALIASES: Dict[str, str] = {
    "timestamp": "timestamp",
    "time": "timestamp",
    "recorded_at": "timestamp",
    "datetime": "timestamp",
    "date_time": "timestamp",
    "machine_id": "machine_id",
    "machine": "machine_id",
    "equipment_id": "machine_id",
    "asset_id": "machine_id",
    "line_id": "machine_id",
    "machine_temperature": "machine_temperature",
    "temperature": "machine_temperature",
    "temp": "machine_temperature",
    "temp_c": "machine_temperature",
    "machine_temp": "machine_temperature",
    "machine_temp_c": "machine_temperature",
    "spindle_temp": "machine_temperature",
    "machine_vibration": "machine_vibration",
    "vibration": "machine_vibration",
    "vib": "machine_vibration",
    "vibration_mms": "machine_vibration",
    "vib_mms": "machine_vibration",
    "production_output": "production_output",
    "output": "production_output",
    "actual_output": "production_output",
    "units_produced": "production_output",
    "produced_qty": "production_output",
    "planned_output": "planned_output",
    "target_output": "planned_output",
    "planned_qty": "planned_output",
    "target_units": "planned_output",
    "defect_count": "defect_count",
    "defects": "defect_count",
    "rejected_units": "defect_count",
    "scrap_count": "defect_count",
    "defective_units": "defect_count",
    "available_material_qty": "available_material_qty",
    "available_material": "available_material_qty",
    "available_material_quantity": "available_material_qty",
    "material_available": "available_material_qty",
    "stock_qty": "available_material_qty",
    "inventory_qty": "available_material_qty",
    "required_material_qty": "required_material_qty",
    "required_material": "required_material_qty",
    "required_material_quantity": "required_material_qty",
    "material_required": "required_material_qty",
    "bom_qty": "required_material_qty",
    "available_workers": "available_workers",
    "workers_available": "available_workers",
    "staff_available": "available_workers",
    "actual_workers": "available_workers",
    "required_workers": "required_workers",
    "workers_required": "required_workers",
    "staff_required": "required_workers",
    "planned_workers": "required_workers",
    "production_order_id": "production_order_id",
    "order_id": "production_order_id",
    "work_order": "production_order_id",
    "job_id": "production_order_id",
    "batch_id": "production_order_id",
    "order_deadline": "order_deadline",
    "deadline": "order_deadline",
    "due_date": "order_deadline",
    "target_completion": "order_deadline",
}

MISSING_TOKENS = {"", "na", "n/a", "null", "none", "nan", "-", "--"}

DATETIME_FORMATS = (
    "%Y-%m-%dT%H:%M:%S",
    "%Y-%m-%dT%H:%M",
    "%Y-%m-%d %H:%M:%S",
    "%Y-%m-%d %H:%M",
    "%Y/%m/%d %H:%M:%S",
    "%Y/%m/%d %H:%M",
    "%Y-%m-%d",
    "%m/%d/%Y %H:%M",
    "%m/%d/%Y",
)


def _normalize_header(raw: str) -> str:
    cleaned = raw.strip().lstrip("\ufeff").lower()
    for ch in (" ", "-", "."):
        cleaned = cleaned.replace(ch, "_")
    while "__" in cleaned:
        cleaned = cleaned.replace("__", "_")
    return cleaned.strip("_")


def _is_missing(value: Optional[str]) -> bool:
    if value is None:
        return True
    return value.strip().lower() in MISSING_TOKENS


def _parse_datetime(raw: str) -> Optional[datetime]:
    val = raw.strip()
    if val.endswith("Z"):
        val = val[:-1]
    try:
        parsed = datetime.fromisoformat(val)
        return parsed.replace(tzinfo=None) if parsed.tzinfo else parsed
    except ValueError:
        pass
    for fmt in DATETIME_FORMATS:
        try:
            return datetime.strptime(val, fmt)
        except ValueError:
            continue
    return None


def _parse_float(
    raw: Optional[str],
    field: str,
    row_num: int,
    issues: List[ValidationIssue],
    min_value: Optional[float] = None,
    max_value: Optional[float] = None,
) -> Tuple[Optional[float], bool]:
    if _is_missing(raw):
        return None, True
    assert raw is not None
    text = raw.strip().replace(",", "")
    try:
        num = float(text)
    except ValueError:
        issues.append(
            ValidationIssue(
                row_number=row_num,
                field=field,
                severity="error",
                message=f"Invalid numeric value '{raw.strip()}' for '{field}'.",
                raw_value=raw.strip(),
            )
        )
        return None, False
    if math.isnan(num) or math.isinf(num):
        issues.append(
            ValidationIssue(
                row_number=row_num,
                field=field,
                severity="error",
                message=f"Non-finite number '{raw.strip()}' for '{field}'.",
                raw_value=raw.strip(),
            )
        )
        return None, False
    if min_value is not None and num < min_value:
        issues.append(
            ValidationIssue(
                row_number=row_num,
                field=field,
                severity="error",
                message=f"Value {num} for '{field}' cannot be less than {min_value}.",
                raw_value=raw.strip(),
            )
        )
        return None, False
    if max_value is not None and num > max_value:
        issues.append(
            ValidationIssue(
                row_number=row_num,
                field=field,
                severity="error",
                message=f"Value {num} for '{field}' exceeds plausible bound {max_value}.",
                raw_value=raw.strip(),
            )
        )
        return None, False
    return num, True


def _parse_int(
    raw: Optional[str],
    field: str,
    row_num: int,
    issues: List[ValidationIssue],
    min_value: int = 0,
) -> Tuple[Optional[int], bool]:
    num, ok = _parse_float(raw, field, row_num, issues, min_value=float(min_value))
    if not ok or num is None:
        return None, ok
    if not num.is_integer():
        issues.append(
            ValidationIssue(
                row_number=row_num,
                field=field,
                severity="error",
                message=f"Expected whole integer count for '{field}', got {num}.",
                raw_value=raw.strip() if raw else None,
            )
        )
        return None, False
    return int(num), True


def _assess_category_availability(
    records: List[NormalizedRecord],
    detected_columns: List[str],
) -> Dict[str, Dict[str, Any]]:
    col_set = set(detected_columns)

    def _count(pred) -> int:
        return sum(1 for r in records if pred(r))

    machine_rows = _count(
        lambda r: r.machine_id is not None
        and (r.machine_temperature is not None or r.machine_vibration is not None)
    )
    material_rows = _count(
        lambda r: r.available_material_qty is not None and r.required_material_qty is not None
    )
    quality_rows = _count(
        lambda r: r.defect_count is not None
        and r.production_output is not None
        and r.production_output > 0
    )
    workforce_rows = _count(
        lambda r: r.available_workers is not None and r.required_workers is not None
    )
    delivery_rows = _count(
        lambda r: r.production_order_id is not None
        and r.order_deadline is not None
        and (r.production_output is not None or r.planned_output is not None)
    )

    availability: Dict[str, Dict[str, Any]] = {}

    # 1. Machine Risk
    if machine_rows > 0:
        availability["machine"] = {
            "available": True,
            "assessed_records": machine_rows,
            "reason": "Machine identifier and temperature/vibration readings are present.",
        }
    else:
        missing = []
        if "machine_id" not in col_set:
            missing.append("machine_id (needed to attribute readings to specific equipment)")
        if "machine_temperature" not in col_set and "machine_vibration" not in col_set:
            missing.append("machine_temperature or machine_vibration (needed to evaluate equipment condition)")
        availability["machine"] = {
            "available": False,
            "assessed_records": 0,
            "reason": (
                "Insufficient machine telemetry: missing " + "; ".join(missing)
                if missing
                else "No paired machine_id and temperature/vibration values found in valid rows."
            ),
        }

    # 2. Material Risk
    if material_rows > 0:
        availability["material"] = {
            "available": True,
            "assessed_records": material_rows,
            "reason": "Available and required material quantities are present.",
        }
    else:
        missing = [
            f
            for f in ("available_material_qty", "required_material_qty")
            if f not in col_set
        ]
        availability["material"] = {
            "available": False,
            "assessed_records": 0,
            "reason": (
                f"Cannot evaluate material sufficiency: missing column(s) {', '.join(missing)}."
                if missing
                else "No rows contain paired available_material_qty and required_material_qty values."
            ),
        }

    # 3. Quality Risk
    if quality_rows > 0:
        availability["quality"] = {
            "available": True,
            "assessed_records": quality_rows,
            "reason": "Defect count and positive production output readings are present.",
        }
    else:
        missing = [f for f in ("defect_count", "production_output") if f not in col_set]
        availability["quality"] = {
            "available": False,
            "assessed_records": 0,
            "reason": (
                f"Cannot compute defect rates: missing column(s) {', '.join(missing)}."
                if missing
                else "No rows contain paired defect_count and positive production_output values."
            ),
        }

    # 4. Workforce Risk
    if workforce_rows > 0:
        availability["workforce"] = {
            "available": True,
            "assessed_records": workforce_rows,
            "reason": "Available and required worker headcounts are present.",
        }
    else:
        missing = [f for f in ("available_workers", "required_workers") if f not in col_set]
        availability["workforce"] = {
            "available": False,
            "assessed_records": 0,
            "reason": (
                f"Cannot evaluate staffing shortfalls: missing column(s) {', '.join(missing)}."
                if missing
                else "No rows contain paired available_workers and required_workers values."
            ),
        }

    # 5. Delivery Risk
    if delivery_rows > 0:
        has_timestamp = any(r.timestamp is not None for r in records)
        availability["delivery"] = {
            "available": True,
            "assessed_records": delivery_rows,
            "reason": (
                "Order IDs, deadlines, timestamps, and output metrics are present."
                if has_timestamp
                else "Order IDs, deadlines, and output metrics are present (timestamps missing; deadline urgency uses current evaluation time)."
            ),
        }
    else:
        missing = []
        if "production_order_id" not in col_set:
            missing.append("production_order_id (needed to track order completion)")
        if "order_deadline" not in col_set:
            missing.append("order_deadline (needed to measure schedule buffer)")
        if "production_output" not in col_set and "planned_output" not in col_set:
            missing.append("production_output / planned_output (needed to check completion)")
        availability["delivery"] = {
            "available": False,
            "assessed_records": 0,
            "reason": (
                "Cannot assess schedule/delivery risk: missing " + "; ".join(missing)
                if missing
                else "No rows contain complete order ID, deadline, and output pairs."
            ),
        }

    return availability


def parse_and_validate_csv(csv_text: str) -> ValidationResult:
    """Parse and validate manufacturing CSV input without fabricating missing measurements."""
    if not csv_text or not csv_text.strip():
        return ValidationResult(
            is_valid=False,
            total_rows=0,
            valid_rows=0,
            detected_columns=[],
            unrecognized_columns=[],
            missing_supported_columns=list(CANONICAL_FIELDS),
            issues=[
                ValidationIssue(
                    row_number=None,
                    field=None,
                    severity="error",
                    message="Uploaded CSV content is empty. Provide a header row and at least one operational record.",
                )
            ],
            records=[],
            category_availability=_assess_category_availability([], []),
        )

    reader = csv.reader(io.StringIO(csv_text.strip()))
    rows = list(reader)
    if len(rows) < 2:
        return ValidationResult(
            is_valid=False,
            total_rows=0,
            valid_rows=0,
            detected_columns=[],
            unrecognized_columns=[],
            missing_supported_columns=list(CANONICAL_FIELDS),
            issues=[
                ValidationIssue(
                    row_number=1 if rows else None,
                    field=None,
                    severity="error",
                    message="CSV must include both a column header row and at least one data row.",
                )
            ],
            records=[],
            category_availability=_assess_category_availability([], []),
        )

    raw_headers = rows[0]
    header_mapping: Dict[int, str] = {}
    detected_columns: List[str] = []
    unrecognized_columns: List[str] = []
    issues: List[ValidationIssue] = []

    seen_canonical = set()
    for idx, raw_h in enumerate(raw_headers):
        norm = _normalize_header(raw_h)
        canonical = FIELD_ALIASES.get(norm)
        if canonical:
            if canonical in seen_canonical:
                issues.append(
                    ValidationIssue(
                        row_number=1,
                        field=canonical,
                        severity="warning",
                        message=f"Duplicate column mapping to '{canonical}' ('{raw_h.strip()}'). Later column ignored.",
                    )
                )
            else:
                seen_canonical.add(canonical)
                header_mapping[idx] = canonical
                detected_columns.append(canonical)
        elif raw_h.strip():
            unrecognized_columns.append(raw_h.strip())

    if unrecognized_columns:
        issues.append(
            ValidationIssue(
                row_number=1,
                field=None,
                severity="warning",
                message=(
                    f"Unrecognized column(s) ignored: {', '.join(unrecognized_columns)}. "
                    "Supported fields include timestamp, machine_id, machine_temperature, machine_vibration, "
                    "production_output, planned_output, defect_count, available_material_qty, "
                    "required_material_qty, available_workers, required_workers, production_order_id, order_deadline."
                ),
            )
        )

    missing_supported = [f for f in CANONICAL_FIELDS if f not in seen_canonical]

    if not detected_columns:
        issues.append(
            ValidationIssue(
                row_number=1,
                field=None,
                severity="error",
                message=(
                    "No recognized manufacturing operational columns were found in the CSV header. "
                    "Include fields such as timestamp, machine_id, machine_temperature, machine_vibration, "
                    "production_output, defect_count, available_material_qty, required_material_qty, "
                    "available_workers, required_workers, production_order_id, or order_deadline."
                ),
            )
        )
        return ValidationResult(
            is_valid=False,
            total_rows=len(rows) - 1,
            valid_rows=0,
            detected_columns=[],
            unrecognized_columns=unrecognized_columns,
            missing_supported_columns=missing_supported,
            issues=issues,
            records=[],
            category_availability=_assess_category_availability([], []),
        )

    # Helpful contextual guidance if sensor/order columns exist without identifier
    if (
        "machine_temperature" in seen_canonical or "machine_vibration" in seen_canonical
    ) and "machine_id" not in seen_canonical:
        issues.append(
            ValidationIssue(
                row_number=1,
                field="machine_id",
                severity="error",
                message="Field 'machine_id' is required alongside temperature/vibration readings so alerts can identify affected equipment and track per-machine trends.",
            )
        )

    if "order_deadline" in seen_canonical and "production_order_id" not in seen_canonical:
        issues.append(
            ValidationIssue(
                row_number=1,
                field="production_order_id",
                severity="error",
                message="Field 'production_order_id' is required when 'order_deadline' is provided so schedule status can be attributed to a specific order.",
            )
        )

    records: List[NormalizedRecord] = []
    data_rows = rows[1:]

    for offset, raw_row in enumerate(data_rows):
        row_num = offset + 2
        if not any(cell.strip() for cell in raw_row):
            continue

        if len(raw_row) != len(raw_headers):
            issues.append(
                ValidationIssue(
                    row_number=row_num,
                    field=None,
                    severity="warning",
                    message=f"Row {row_num} has {len(raw_row)} column(s), expected {len(raw_headers)}. Extra cells ignored; missing cells treated as absent.",
                )
            )

        row_map: Dict[str, Optional[str]] = {}
        for col_idx, canonical in header_mapping.items():
            row_map[canonical] = raw_row[col_idx] if col_idx < len(raw_row) else None

        row_has_error = False

        # Timestamp
        ts_raw = row_map.get("timestamp")
        ts_val: Optional[datetime] = None
        if not _is_missing(ts_raw):
            assert ts_raw is not None
            ts_val = _parse_datetime(ts_raw)
            if ts_val is None:
                issues.append(
                    ValidationIssue(
                        row_number=row_num,
                        field="timestamp",
                        severity="error",
                        message=f"Unparseable timestamp '{ts_raw.strip()}'. Use ISO-8601 (e.g. 2026-12-14T09:30:00) or YYYY-MM-DD HH:MM.",
                        raw_value=ts_raw.strip(),
                    )
                )
                row_has_error = True

        # Order deadline
        dl_raw = row_map.get("order_deadline")
        dl_val: Optional[datetime] = None
        if not _is_missing(dl_raw):
            assert dl_raw is not None
            dl_val = _parse_datetime(dl_raw)
            if dl_val is None:
                issues.append(
                    ValidationIssue(
                        row_number=row_num,
                        field="order_deadline",
                        severity="error",
                        message=f"Unparseable order_deadline '{dl_raw.strip()}'. Use ISO-8601 or YYYY-MM-DD HH:MM.",
                        raw_value=dl_raw.strip(),
                    )
                )
                row_has_error = True

        machine_id = None if _is_missing(row_map.get("machine_id")) else row_map["machine_id"].strip()  # type: ignore[union-attr]
        order_id = (
            None
            if _is_missing(row_map.get("production_order_id"))
            else row_map["production_order_id"].strip()  # type: ignore[union-attr]
        )

        temp, ok_t = _parse_float(
            row_map.get("machine_temperature"),
            "machine_temperature",
            row_num,
            issues,
            min_value=-50.0,
            max_value=1500.0,
        )
        vib, ok_v = _parse_float(
            row_map.get("machine_vibration"),
            "machine_vibration",
            row_num,
            issues,
            min_value=0.0,
            max_value=500.0,
        )
        prod_out, ok_po = _parse_float(
            row_map.get("production_output"),
            "production_output",
            row_num,
            issues,
            min_value=0.0,
        )
        plan_out, ok_pl = _parse_float(
            row_map.get("planned_output"),
            "planned_output",
            row_num,
            issues,
            min_value=0.0,
        )
        defects, ok_d = _parse_float(
            row_map.get("defect_count"),
            "defect_count",
            row_num,
            issues,
            min_value=0.0,
        )
        avail_mat, ok_am = _parse_float(
            row_map.get("available_material_qty"),
            "available_material_qty",
            row_num,
            issues,
            min_value=0.0,
        )
        req_mat, ok_rm = _parse_float(
            row_map.get("required_material_qty"),
            "required_material_qty",
            row_num,
            issues,
            min_value=0.0,
        )
        avail_w, ok_aw = _parse_int(
            row_map.get("available_workers"), "available_workers", row_num, issues, min_value=0
        )
        req_w, ok_rw = _parse_int(
            row_map.get("required_workers"), "required_workers", row_num, issues, min_value=0
        )

        if not all([ok_t, ok_v, ok_po, ok_pl, ok_d, ok_am, ok_rm, ok_aw, ok_rw]):
            row_has_error = True

        if defects is not None and prod_out is not None and defects > prod_out:
            issues.append(
                ValidationIssue(
                    row_number=row_num,
                    field="defect_count",
                    severity="error",
                    message=f"defect_count ({defects}) cannot exceed production_output ({prod_out}).",
                    raw_value=str(defects),
                )
            )
            row_has_error = True

        if not row_has_error:
            records.append(
                NormalizedRecord(
                    row_number=row_num,
                    timestamp=ts_val,
                    timestamp_raw=ts_raw.strip() if ts_raw and ts_raw.strip() else None,
                    machine_id=machine_id,
                    machine_temperature=temp,
                    machine_vibration=vib,
                    production_output=prod_out,
                    planned_output=plan_out,
                    defect_count=defects,
                    available_material_qty=avail_mat,
                    required_material_qty=req_mat,
                    available_workers=avail_w,
                    required_workers=req_w,
                    production_order_id=order_id,
                    order_deadline=dl_val,
                    order_deadline_raw=dl_raw.strip() if dl_raw and dl_raw.strip() else None,
                )
            )

    has_blocking_errors = any(i.severity == "error" for i in issues) and len(records) == 0
    if len(records) == 0 and not any(i.severity == "error" for i in issues):
        issues.append(
            ValidationIssue(
                row_number=None,
                field=None,
                severity="error",
                message="No non-empty data rows were found in the uploaded CSV.",
            )
        )
        has_blocking_errors = True

    # Sort chronologically when timestamps exist while preserving row order for tie-breaking
    records.sort(key=lambda r: (r.timestamp is None, r.timestamp or datetime.min, r.row_number))

    availability = _assess_category_availability(records, detected_columns)

    return ValidationResult(
        is_valid=not has_blocking_errors and len(records) > 0,
        total_rows=len([r for r in data_rows if any(c.strip() for c in r)]),
        valid_rows=len(records),
        detected_columns=detected_columns,
        unrecognized_columns=unrecognized_columns,
        missing_supported_columns=missing_supported,
        issues=issues,
        records=records,
        category_availability=availability,
    )
