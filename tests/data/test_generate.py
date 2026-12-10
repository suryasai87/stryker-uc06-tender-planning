"""The deterministic generator: row limits, model parity, JDE conventions and the planted scenarios in bronze."""
from __future__ import annotations

import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "src" / "synth"))
import generate as g  # noqa: E402

MODEL = yaml.safe_load((ROOT / "app/backend/model/lakehouse.yml").read_text())
DATA = g.generate()


def test_deterministic():
    assert g.generate() == DATA


def test_every_bronze_table_1_to_100_rows_and_matches_the_model():
    assert set(DATA) == set(MODEL["bronze"])
    for name, rows in DATA.items():
        assert 1 <= len(rows) <= 100, name
        assert set(rows[0]) == {c[0] for c in MODEL["bronze"][name]["columns"]}, name


def test_every_table_and_column_has_a_comment():
    for layer in ("bronze", "silver", "gold"):
        for name, t in MODEL[layer].items():
            assert t["comment"] and t["pk"] and t["domain"], name
            assert all(len(c) == 3 and c[2] for c in t["columns"]), name


def test_jde_conventions():
    f41021 = DATA["bronze_jde_f41021_item_location"]
    assert all(len(r["LIMCU"]) == 12 and r["LIMCU"].strip().startswith("IN") for r in f41021)   # right-justified MCU
    assert all(r["LIPQOH"] - r["LIHCOM"] - r["LIPCOM"] >= 0 for r in f41021)                   # commitments fit
    assert g.jde(g.D("2026-12-09")) == 126343                                                   # CYYDDD
    f4211 = DATA["bronze_jde_f4211_sales_order_detail"]
    assert {r["SDNXTR"] for r in f4211} <= {"540", "560", "580", "620", "999"}
    assert all(r["SDVR01"].startswith("TND-") for r in f4211)                                   # tender id in SDVR01


def test_planted_scenarios_exist_in_bronze():
    hdr = {r["tender_id"]: r for r in DATA["bronze_base_tender_header"]}
    assert hdr["TND-2026-0001"]["strategic_flag"] == "Y" and hdr["TND-2026-0001"]["estimated_value_lakh"] > 400
    bids = [b for b in DATA["bronze_l1_bids"] if b["tender_id"] == "TND-2026-0002"]
    assert next(b for b in bids if b["rank_label"] == "L1")["bidder_name"] == "Meril Life Sciences"
    so = DATA["bronze_jde_f4211_sales_order_detail"]
    assert any(r["SDVR01"] == "TND-2026-0002" and r["SDDCTO"] == "S5" for r in so)                         # S2 reservation
    assert any(r["SDVR01"] == "TND-2026-0005" and r["SDLTTR"] == "560" and r["SDDOC"] == 0 for r in so)     # S3
    shp = DATA["bronze_jde_f4215_shipment_header"]
    assert any(r["XHCARS"] == 340012 and r["XHSSTS"] == "30" and r["XHDLDJ"] == 0 for r in shp)            # S4
    trk = {r["tender_id"]: r for r in DATA["bronze_tender_fulfilment_tracker"]}
    assert trk["TND-2026-0006"]["supply_pct"] == 100.0                                                     # S6
    pr = {r["tender_id"]: r for r in DATA["bronze_finalized_tender_priority"]}
    assert pr["TND-2026-0016"]["finalized_priority"] == "Medium"                                           # S7
    assert any(r["XHCARS"] == 340015 for r in shp)                                                          # S8 Delhivery


def test_no_email_addresses_in_seeded_source_data():
    import json

    assert "@" not in json.dumps(DATA)
