from __future__ import annotations

from typing import Dict, List

SCENARIO_A_CSV = """timestamp,machine_id,machine_temperature,machine_vibration,production_output,planned_output,defect_count,available_material_qty,required_material_qty,available_workers,required_workers,production_order_id,order_deadline
2026-12-14T08:00:00,M-101,66.4,1.9,140,600,1,950,800,6,6,ORD-3101,2026-12-15T10:00:00
2026-12-14T09:00:00,M-101,67.8,2.0,295,600,3,820,650,6,6,ORD-3101,2026-12-15T10:00:00
2026-12-14T10:00:00,M-101,68.5,2.1,445,600,4,680,500,6,6,ORD-3101,2026-12-15T10:00:00
2026-12-14T11:00:00,M-101,69.1,2.1,560,600,5,540,400,6,6,ORD-3101,2026-12-15T10:00:00
2026-12-14T08:00:00,M-102,70.2,2.2,120,480,1,700,550,4,4,ORD-3102,2026-12-15T14:00:00
2026-12-14T09:00:00,M-102,71.0,2.3,245,480,2,590,450,4,4,ORD-3102,2026-12-15T14:00:00
2026-12-14T10:00:00,M-102,71.6,2.3,365,480,3,480,350,4,4,ORD-3102,2026-12-15T14:00:00
2026-12-14T11:00:00,M-102,71.8,2.4,450,480,4,390,260,4,4,ORD-3102,2026-12-15T14:00:00"""

SCENARIO_B_CSV = """timestamp,machine_id,machine_temperature,machine_vibration,production_output,planned_output,defect_count,available_material_qty,required_material_qty,available_workers,required_workers,production_order_id,order_deadline
2026-12-14T07:00:00,M-104,76.0,2.6,130,650,2,880,700,5,5,ORD-3204,2026-12-15T09:00:00
2026-12-14T08:00:00,M-104,79.4,3.2,260,650,4,760,580,5,5,ORD-3204,2026-12-15T09:00:00
2026-12-14T09:00:00,M-104,83.1,3.9,385,650,6,640,460,5,5,ORD-3204,2026-12-15T09:00:00
2026-12-14T10:00:00,M-104,86.8,4.7,505,650,8,520,340,5,5,ORD-3204,2026-12-15T09:00:00
2026-12-14T11:00:00,M-104,91.2,5.4,610,650,10,410,240,5,5,ORD-3204,2026-12-15T09:00:00
2026-12-14T07:00:00,M-102,69.8,2.0,120,500,1,750,600,4,4,ORD-3205,2026-12-15T12:00:00
2026-12-14T08:00:00,M-102,70.4,2.1,240,500,2,630,480,4,4,ORD-3205,2026-12-15T12:00:00
2026-12-14T09:00:00,M-102,70.9,2.1,360,500,4,510,360,4,4,ORD-3205,2026-12-15T12:00:00
2026-12-14T10:00:00,M-102,71.1,2.2,440,500,5,430,280,4,4,ORD-3205,2026-12-15T12:00:00
2026-12-14T11:00:00,M-102,71.3,2.2,480,500,5,390,240,4,4,ORD-3205,2026-12-15T12:00:00"""

SCENARIO_C_CSV = """timestamp,machine_id,machine_temperature,machine_vibration,production_output,planned_output,defect_count,available_material_qty,required_material_qty,available_workers,required_workers,production_order_id,order_deadline
2026-12-14T06:00:00,M-201,78.5,3.1,125,1000,2,690,650,5,6,ORD-4082,2026-12-14T15:00:00
2026-12-14T07:00:00,M-201,82.8,3.8,245,1000,5,590,650,4,6,ORD-4082,2026-12-14T15:00:00
2026-12-14T08:00:00,M-201,87.4,4.6,360,1000,14,510,650,4,6,ORD-4082,2026-12-14T15:00:00
2026-12-14T09:00:00,M-201,92.6,5.5,475,1000,26,460,650,4,6,ORD-4082,2026-12-14T15:00:00
2026-12-14T10:00:00,M-201,96.4,6.2,580,1000,38,420,650,4,6,ORD-4082,2026-12-14T15:00:00
2026-12-14T06:00:00,M-202,70.1,2.1,150,750,2,820,600,5,5,ORD-4085,2026-12-15T08:00:00
2026-12-14T07:00:00,M-202,70.8,2.1,305,750,4,710,500,5,5,ORD-4085,2026-12-15T08:00:00
2026-12-14T08:00:00,M-202,71.2,2.2,460,750,6,600,400,5,5,ORD-4085,2026-12-15T08:00:00
2026-12-14T09:00:00,M-202,71.4,2.2,610,750,7,490,300,5,5,ORD-4085,2026-12-15T08:00:00
2026-12-14T10:00:00,M-202,71.5,2.3,710,750,8,410,200,5,5,ORD-4085,2026-12-15T08:00:00"""

SCENARIOS: Dict[str, Dict[str, object]] = {
    "normal_production": {
        "id": "normal_production",
        "label": "Scenario A: Normal Production",
        "short_label": "Scenario A: Normal",
        "is_simulated": True,
        "description": (
            "Simulated baseline shift across M-101 (ORD-3101) and M-102 (ORD-3102). "
            "All sensor readings, material buffers, staffing counts, defect rates, and schedules remain within limits."
        ),
        "csv": SCENARIO_A_CSV,
    },
    "machine_warning": {
        "id": "machine_warning",
        "label": "Scenario B: Machine Warning",
        "short_label": "Scenario B: Machine",
        "is_simulated": True,
        "description": (
            "Simulated progressive thermal and vibration drift on CNC Spindle M-104 (ORD-3204), "
            "while M-102 (ORD-3205) stays nominal. Demonstrates early trend and threshold detection."
        ),
        "csv": SCENARIO_B_CSV,
    },
    "combined_disruption": {
        "id": "combined_disruption",
        "label": "Scenario C: Combined Production Disruption",
        "short_label": "Scenario C: Combined",
        "is_simulated": True,
        "description": (
            "Simulated multi-factor disruption converging on Order ORD-4082 (Line M-201): "
            "rising temperature and vibration, material shortfall, rising defects, operator deficit, and imminent deadline."
        ),
        "csv": SCENARIO_C_CSV,
    },
}


def list_scenarios() -> List[Dict[str, object]]:
    return [
        {
            "id": s["id"],
            "label": s["label"],
            "short_label": s["short_label"],
            "is_simulated": s["is_simulated"],
            "description": s["description"],
            "csv": s["csv"],
        }
        for s in SCENARIOS.values()
    ]


def get_scenario_csv(scenario_id: str) -> str:
    if scenario_id not in SCENARIOS:
        raise KeyError(f"Unknown scenario '{scenario_id}'.")
    return str(SCENARIOS[scenario_id]["csv"])
