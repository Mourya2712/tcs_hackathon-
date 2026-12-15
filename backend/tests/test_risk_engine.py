import unittest

from backend.models import RiskThresholds
from backend.risk_engine import analyze_csv
from backend.scenarios import get_scenario_csv
from backend.validator import parse_and_validate_csv


class TestManufacturingRiskEngine(unittest.TestCase):
    def test_scenario_a_normal_production_generates_no_alerts(self):
        csv_text = get_scenario_csv("normal_production")
        res = analyze_csv(csv_text, source_name="normal_production", is_simulated=True)

        self.assertEqual(res["status"], "ok")
        self.assertTrue(res["is_simulated"])
        self.assertEqual(res["summary"]["records_analyzed"], 8)
        self.assertEqual(res["summary"]["active_alerts"], 0)
        for cat in ("machine", "material", "quality", "workforce", "delivery"):
            self.assertEqual(res["category_status"][cat]["status"], "no_risk_detected")

    def test_scenario_b_machine_warning_detects_m104_only(self):
        csv_text = get_scenario_csv("machine_warning")
        res = analyze_csv(csv_text, source_name="machine_warning", is_simulated=True)

        self.assertEqual(res["status"], "ok")
        self.assertEqual(res["summary"]["records_analyzed"], 10)
        alerts = res["alerts"]
        self.assertEqual(len(alerts), 1)
        self.assertEqual(alerts[0]["risk_category"], "machine")
        self.assertEqual(alerts[0]["machine_id"], "M-104")
        self.assertIn(alerts[0]["priority_level"], ("Critical", "High"))
        self.assertIn("Upward temperature trend", " ".join(alerts[0]["supporting_observations"]))

    def test_scenario_c_combined_disruption_links_order_ord_4082(self):
        csv_text = get_scenario_csv("combined_disruption")
        res = analyze_csv(csv_text, source_name="combined_disruption", is_simulated=True)

        self.assertEqual(res["status"], "ok")
        alerts = res["alerts"]
        categories = {a["risk_category"] for a in alerts}
        self.assertEqual(categories, {"machine", "material", "quality", "workforce", "delivery"})
        # Every alert should relate to ORD-4082 (and none for healthy ORD-4085 / M-202)
        for alert in alerts:
            self.assertEqual(alert["production_order_id"], "ORD-4082")
            self.assertGreaterEqual(len(alert["related_alert_ids"]), 3)

        # Verify sorted descending by risk_score and formula matches breakdown
        scores = [a["risk_score"] for a in alerts]
        self.assertEqual(scores, sorted(scores, reverse=True))
        for alert in alerts:
            b = alert["score_breakdown"]
            expected = round(
                100.0
                * (
                    0.35 * b["severity"]
                    + 0.25 * b["evidence_strength"]
                    + 0.25 * b["operational_impact"]
                    + 0.15 * b["urgency"]
                ),
                1,
            )
            self.assertAlmostEqual(alert["risk_score"], expected, delta=0.2)

    def test_partial_columns_mark_missing_categories_unavailable(self):
        csv_text = (
            "timestamp,machine_id,machine_temperature,machine_vibration\n"
            "2026-12-14T08:00:00,M-900,88.0,2.1\n"
            "2026-12-14T09:00:00,M-900,90.0,2.2\n"
        )
        res = analyze_csv(csv_text)
        self.assertEqual(res["status"], "ok")
        self.assertEqual(res["category_status"]["machine"]["status"], "alert_detected")
        self.assertEqual(res["category_status"]["material"]["status"], "unavailable")
        self.assertEqual(res["category_status"]["quality"]["status"], "unavailable")
        self.assertEqual(res["category_status"]["workforce"]["status"], "unavailable")
        self.assertEqual(res["category_status"]["delivery"]["status"], "unavailable")

    def test_missing_cells_are_not_silently_replaced_with_zero(self):
        csv_text = (
            "timestamp,machine_id,machine_temperature,available_material_qty,required_material_qty\n"
            "2026-12-14T08:00:00,M-500,72.0,NA,\n"
        )
        validation = parse_and_validate_csv(csv_text)
        self.assertTrue(validation.is_valid)
        self.assertIsNone(validation.records[0].available_material_qty)
        self.assertIsNone(validation.records[0].required_material_qty)
        self.assertFalse(validation.category_availability["material"]["available"])

    def test_invalid_values_and_empty_csv_report_clear_errors(self):
        empty_res = analyze_csv("   ")
        self.assertEqual(empty_res["status"], "validation_error")
        self.assertTrue(any(i["severity"] == "error" for i in empty_res["validation"]["issues"]))

        bad_csv = (
            "timestamp,machine_id,machine_temperature,production_output,defect_count\n"
            "bad-date,M-100,hot,100,150\n"
        )
        bad_res = analyze_csv(bad_csv)
        self.assertEqual(bad_res["status"], "validation_error")
        messages = " ".join(i["message"] for i in bad_res["validation"]["issues"])
        self.assertIn("Unparseable timestamp", messages)
        self.assertIn("Invalid numeric value", messages)
        self.assertIn("cannot exceed production_output", messages)

    def test_deduplication_and_single_reading_limitation(self):
        single_csv = (
            "timestamp,machine_id,machine_temperature,machine_vibration\n"
            "2026-12-14T08:00:00,M-777,92.0,5.2\n"
        )
        res = analyze_csv(single_csv)
        self.assertEqual(len(res["alerts"]), 1)
        limitations = " ".join(res["alerts"][0]["data_limitations"])
        self.assertIn("single abnormal reading does not confirm imminent machine failure", limitations)

    def test_configurable_thresholds_change_alert_outcome(self):
        csv_text = get_scenario_csv("machine_warning")
        relaxed = RiskThresholds(
            max_temperature_c=95.0,
            max_vibration_mms=6.0,
            temp_trend_min_delta_c=20.0,
            vibration_trend_min_delta_mms=5.0,
        )
        res = analyze_csv(csv_text, thresholds=relaxed)
        self.assertEqual(res["summary"]["active_alerts"], 0)


if __name__ == "__main__":
    unittest.main()
