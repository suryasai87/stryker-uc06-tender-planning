"""The ER data-model payload (``GET /api/data-model``) for the explorer (Architecture -> Domains -> Entities -> Columns).

Built from ``model/lakehouse.yml`` (bronze / silver / gold with their UC comments; ``serve: true`` tables also appear as
their Lakebase ``srv_*`` copies) and ``domain/schema.APP_TABLES`` (workflow tables). Every table sits in exactly one
business domain. Relationships are DECLARED logical foreign keys (a test validates every end against real tables and
columns) — never guessed at runtime. Table ids are ``<schema>.<table>``; the UC schema and the Postgres schema share a
name here, so Lakebase ids are prefixed ``lakebase:`` to stay unique.
"""
from __future__ import annotations

from typing import Any

from backend.core import catalog
from backend.core.config import get_settings
from backend.domain.schema import APP_TABLES

DOMAINS: list[dict[str, str]] = [
    {"key": "tender", "name": "Tenders & BOQ",
     "description": "Base Tender Data (header + BOQ lines) conformed into tenders and tender lines, plus notes."},
    {"key": "bids", "name": "Bids (L1)", "description": "The L1 Bids sheet: bidders, ranks, quoted totals, gap to L1."},
    {"key": "priority", "name": "Priority & decisions",
     "description": "Legacy Finalized Tender Priority sheet, engine recommendations and Business Head decisions."},
    {"key": "inventory", "name": "Inventory (JDE)",
     "description": "JDE F4101 items and F41021 on-hand by branch / location / lot, with the SKU x branch position."},
    {"key": "orders", "name": "Orders, invoices & shipments (JDE)",
     "description": "JDE F4211 sales orders, F03B11 invoices and F4215 shipments, joined into the order trace."},
    {"key": "fulfilment", "name": "Fulfilment & manual updates",
     "description": "Demand Team Fulfilment Workbook, Summarized Tracker, tender x SKU positions and maker-checker updates."},
    {"key": "notifications", "name": "SLA & notifications",
     "description": "SLA policies and the notification outbox (reminders, escalations, decisions)."},
    {"key": "governance", "name": "Governance & audit",
     "description": "Roles, role audit, the append-only change history and serving-refresh log."},
]
DOMAIN_NAME = {d["key"]: d["name"] for d in DOMAINS}

# (from "<logical>.<table>.<col>", to, label) — logical schemas: uc (Unity Catalog) / lb (Lakebase)
RELATIONSHIPS: list[tuple[str, str, str]] = [
    ("uc.bronze_base_tender_lines.tender_id", "uc.bronze_base_tender_header.tender_id", "BOQ line of tender"),
    ("uc.bronze_base_tender_lines.item_number", "uc.bronze_jde_f4101_item_master.IMLITM", "SKU (2nd item no.)"),
    ("uc.bronze_l1_bids.tender_id", "uc.bronze_base_tender_header.tender_id", "bid on tender"),
    ("uc.bronze_finalized_tender_priority.tender_id", "uc.bronze_base_tender_header.tender_id", "legacy priority of"),
    ("uc.bronze_demand_fulfilment_workbook.tender_id", "uc.bronze_base_tender_header.tender_id", "plan for tender"),
    ("uc.bronze_demand_fulfilment_workbook.item_number", "uc.bronze_jde_f4101_item_master.IMLITM", "planned SKU"),
    ("uc.bronze_tender_fulfilment_tracker.tender_id", "uc.bronze_base_tender_header.tender_id", "tracker row of"),
    ("uc.bronze_jde_f41021_item_location.LIITM", "uc.bronze_jde_f4101_item_master.IMITM", "on hand of item"),
    ("uc.bronze_jde_f4211_sales_order_detail.SDITM", "uc.bronze_jde_f4101_item_master.IMITM", "ordered item"),
    ("uc.bronze_jde_f4211_sales_order_detail.SDVR01", "uc.bronze_base_tender_header.tender_id", "order for tender (SDVR01)"),
    ("uc.bronze_jde_f4211_sales_order_detail.SDSHPN", "uc.bronze_jde_f4215_shipment_header.XHSHPN", "shipped in"),
    ("uc.bronze_jde_f4211_sales_order_detail.SDDOC", "uc.bronze_jde_f03b11_customer_ledger.RPDOC", "invoiced on"),
    ("uc.silver_tender.tender_id", "uc.bronze_base_tender_header.tender_id", "conformed from"),
    ("uc.silver_tender_line.tender_id", "uc.silver_tender.tender_id", "line of tender"),
    ("uc.silver_tender_line.sku", "uc.silver_item.sku", "SKU"),
    ("uc.silver_bid.tender_id", "uc.silver_tender.tender_id", "bid on tender"),
    ("uc.silver_inventory.sku", "uc.silver_item.sku", "stock of SKU"),
    ("uc.silver_sales_order_line.tender_id", "uc.silver_tender.tender_id", "order for tender"),
    ("uc.silver_sales_order_line.sku", "uc.silver_item.sku", "ordered SKU"),
    ("uc.silver_sales_order_line.shipment_no", "uc.silver_shipment.shipment_no", "shipped in"),
    ("uc.silver_sales_order_line.invoice_no", "uc.silver_invoice.invoice_no", "invoiced on"),
    ("uc.silver_invoice.tender_id", "uc.silver_tender.tender_id", "invoice for tender"),
    ("uc.gold_tender_header.tender_id", "uc.silver_tender.tender_id", "header view of"),
    ("uc.gold_tender_sku_position.tender_id", "uc.gold_tender_header.tender_id", "position in tender"),
    ("uc.gold_tender_sku_position.sku", "uc.silver_item.sku", "position SKU"),
    ("uc.gold_sku_branch_inventory.sku", "uc.silver_item.sku", "inventory of SKU"),
    ("uc.gold_order_trace.tender_id", "uc.gold_tender_header.tender_id", "trace of tender"),
    ("uc.gold_order_trace.shipment_no", "uc.silver_shipment.shipment_no", "shipment"),
    ("uc.gold_tender_bids.tender_id", "uc.gold_tender_header.tender_id", "bid board of"),
    ("lb.srv_gold_tender_header.tender_id", "uc.gold_tender_header.tender_id", "serving copy (app refresh)"),
    ("lb.srv_gold_tender_sku_position.position_id", "uc.gold_tender_sku_position.position_id", "serving copy (app refresh)"),
    ("lb.srv_gold_sku_branch_inventory.sku", "uc.gold_sku_branch_inventory.sku", "serving copy (app refresh)"),
    ("lb.srv_gold_order_trace.trace_id", "uc.gold_order_trace.trace_id", "serving copy (app refresh)"),
    ("lb.srv_gold_tender_bids.bid_id", "uc.gold_tender_bids.bid_id", "serving copy (app refresh)"),
    ("lb.srv_silver_inventory.sku", "uc.silver_inventory.sku", "serving copy (app refresh)"),
    ("lb.priority_review.tender_id", "lb.srv_gold_tender_header.tender_id", "decision for tender"),
    ("lb.priority_recommendation.tender_id", "lb.priority_review.tender_id", "recommendation history"),
    ("lb.manual_update.tender_id", "lb.srv_gold_tender_header.tender_id", "update on tender"),
    ("lb.manual_update.entity_key", "lb.srv_gold_tender_sku_position.position_id", "position updated (POSITION)"),
    ("lb.change_history.tender_id", "lb.srv_gold_tender_header.tender_id", "history of tender"),
    ("lb.notification_outbox.tender_id", "lb.srv_gold_tender_header.tender_id", "notice about tender"),
    ("lb.tender_note.tender_id", "lb.srv_gold_tender_header.tender_id", "note on tender"),
    ("lb.role_audit.email", "lb.app_user_role.email", "audit of grant"),
]


def _ids() -> dict[str, str]:
    s = get_settings()
    return {"uc": s.schema, "lb": f"lakebase:{s.app_schema}"}


def _resolve(end: str) -> tuple[str, str]:
    logical, table, col = end.split(".", 2)
    return f"{_ids()[logical]}.{table}", col


def relationships() -> list[dict[str, Any]]:
    out = []
    for i, (f, t, label) in enumerate(RELATIONSHIPS, start=1):
        ft, fc = _resolve(f)
        tt, tc = _resolve(t)
        kind = "sync" if label.startswith("serving copy") else ("lakebase" if f.startswith("lb.") else "medallion")
        out.append({"id": f"rel-{i:02d}", "from": f"{ft}.{fc}", "to": f"{tt}.{tc}", "label": label, "from_table": ft,
                    "from_columns": [fc], "to_table": tt, "to_columns": [tc], "kind": kind, "enforced": False})
    return out


def _table(tid: str, name: str, schema: str, layer: str, store: str, full_name: str, comment: str, pk: list[str],
           cols: list[tuple[str, str, str]], domain: str, fks: dict[str, str]) -> dict[str, Any]:
    return {"id": tid, "name": name, "schema": schema, "layer": layer, "store": store, "full_name": full_name,
            "domain": DOMAIN_NAME[domain], "comment": comment, "primary_key": pk,
            "columns": [{"name": c, "type": t, "comment": cm, "pk": c in pk, "fk": fks.get(c)} for c, t, cm in cols]}


def tables() -> list[dict[str, Any]]:
    s = get_settings()
    ids = _ids()
    fks: dict[str, dict[str, str]] = {}
    for r in relationships():
        fks.setdefault(r["from_table"], {})[r["from_columns"][0]] = r["to"]
    out: list[dict[str, Any]] = []
    for name, spec in catalog.tables().items():
        tid = f"{ids['uc']}.{name}"
        cols = [(c, t, spec.comments.get(c, "")) for c, t in spec.columns.items()]
        out.append(_table(tid, name, s.schema, spec.layer, "uc", f"{s.catalog or '<catalog>'}.{s.schema}.{name}",
                          spec.comment, list(spec.pk), cols, spec.domain or "tender", fks.get(tid, {})))
        if spec.serve:
            sid = f"{ids['lb']}.srv_{name}"
            out.append(_table(sid, f"srv_{name}", s.app_schema, "lakebase_serving", "lakebase",
                              f"{s.app_schema}.srv_{name}", f"Lakebase serving copy of {name}, refreshed by the app from "
                              f"the warehouse - the first read tier. {spec.comment}", list(spec.pk), cols,
                              spec.domain or "tender", fks.get(sid, {})))
    for name, doc in APP_TABLES.items():
        tid = f"{ids['lb']}.{name}"
        out.append(_table(tid, name, s.app_schema, "lakebase_app", "lakebase", f"{s.app_schema}.{name}", doc["comment"],
                          list(doc["pk"]), [tuple(c) for c in doc["columns"]], doc["domain"], fks.get(tid, {})))
    return out


def architecture() -> dict[str, Any]:
    s = get_settings()
    nodes = [
        {"id": "excel", "label": "Excel trackers (Tender Ops, Demand, BH)", "kind": "external", "lane": "outside",
         "sublabel": "Base Tender Data, L1 Bids, Finalized Priority, Fulfilment Workbook, Summarized Tracker - referenced, never copied back"},
        {"id": "jde", "label": "JDE E1 (ERP)", "kind": "external", "lane": "outside",
         "sublabel": "F4101 · F41021 on hand · F4211 SO · F03B11 invoices · F4215 shipments - read-only extracts"},
        {"id": "portals", "label": "GeM / CPPP / state portals", "kind": "external", "lane": "outside",
         "sublabel": "tender references and bid-opening statements"},
        {"id": "uc_bronze", "label": "Bronze", "kind": "uc", "lane": "bronze",
         "sublabel": f"{s.catalog or '<catalog>'}.{s.schema} · 11 raw extracts (synthetic)"},
        {"id": "uc_silver", "label": "Silver", "kind": "uc", "lane": "silver", "sublabel": "conformed tenders, JDE decoded"},
        {"id": "uc_gold", "label": "Gold", "kind": "uc", "lane": "gold",
         "sublabel": "tender header, tender x SKU position, SKU x branch inventory, order trace, bid board"},
        {"id": "lb_serving", "label": "Lakebase serving (srv_*)", "kind": "lakebase", "lane": "lakebase",
         "sublabel": f"{s.app_schema} · copies refreshed by the app"},
        {"id": "lb_app", "label": "Lakebase workflow tables", "kind": "lakebase", "lane": "lakebase",
         "sublabel": "priority reviews, manual updates, change history, outbox, roles"},
        {"id": "app", "label": "Tender Planning & Tracking app", "kind": "app", "lane": "app",
         "sublabel": "FastAPI + React · priority engine · allocation · SLA rules"},
        {"id": "notify", "label": "Email / Teams adapters", "kind": "app", "lane": "app",
         "sublabel": "SMTP + Adaptive Card webhook; SIMULATED when not configured"},
    ]
    edges = [
        {"from": "excel", "to": "uc_bronze", "label": "sheet extracts"},
        {"from": "jde", "to": "uc_bronze", "label": "table extracts"},
        {"from": "portals", "to": "uc_bronze", "label": "tender refs, L1 statements"},
        {"from": "uc_bronze", "to": "uc_silver", "label": "conform + decode"},
        {"from": "uc_silver", "to": "uc_gold", "label": "positions, trace, inventory"},
        {"from": "uc_gold", "to": "lb_serving", "label": "app refresh (warehouse -> Lakebase)"},
        {"from": "lb_serving", "to": "app", "label": "read tier 1"},
        {"from": "uc_gold", "to": "app", "label": "read tier 2 (SQL warehouse)"},
        {"from": "app", "to": "lb_app", "label": "governed writes (one transaction)"},
        {"from": "app", "to": "notify", "label": "outbox dispatch"},
    ]
    return {"nodes": nodes, "edges": edges}


def payload() -> dict[str, Any]:
    ts = tables()
    s = get_settings()
    domains = [{"name": d["name"], "description": d["description"], "tables": [t["id"] for t in ts if t["domain"] == d["name"]]}
               for d in DOMAINS]
    schemas = [
        {"name": s.schema, "full_name": f"{s.catalog or '<catalog>'}.{s.schema}", "store": "uc",
         "comment": "Unity Catalog medallion (bronze -> silver -> gold), synthetic and deterministic"},
        {"name": f"lakebase:{s.app_schema}", "full_name": s.app_schema, "store": "lakebase", "layer": "lakebase_app",
         "comment": "Lakebase Postgres schema created and owned by the app service principal"},
    ]
    return {"schemas": schemas, "tables": ts, "domains": domains, "relationships": relationships(),
            "primary_keys": {t["id"]: t["primary_key"] for t in ts}, "architecture": architecture()}
