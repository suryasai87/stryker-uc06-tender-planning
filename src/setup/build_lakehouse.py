"""Build the UC06 medallion in Unity Catalog through the SQL warehouse (Statement Execution API only — no Spark).

    python src/setup/build_lakehouse.py --profile fevm-serverless-stable-bico5u \
        --catalog serverless_stable_bico5u_catalog --schema stryker_uc06_tender_planning --warehouse-id caa78c73ee203340

Runs identically on a laptop and as the bundle job task ``build_lakehouse`` (serverless, ``--root ${workspace.file_path}``).

1. ``CREATE SCHEMA IF NOT EXISTS`` with a comment.
2. Every table of ``app/backend/model/lakehouse.yml`` is (re)created with its table + column COMMENTs.
3. Bronze rows come from the deterministic generator (``src/synth/generate.py``); silver and gold are SQL below.
4. Row counts are checked (1..100 per table) and the planted scenarios are asserted; any failure raises.
"""
from __future__ import annotations

import argparse
import os
import sys
import time
from pathlib import Path


def _root(arg: str | None) -> Path:
    if arg:
        return Path(arg)
    return Path(globals().get("__file__", "src/setup/build_lakehouse.py")).resolve().parents[2]


# ----------------------------------------------------------------------------------------------------- SQL helpers

def jd(col: str) -> str:
    """JDE Julian CYYDDD -> DATE (0 / NULL -> NULL)."""
    return (f"CASE WHEN {col} IS NULL OR {col} = 0 THEN NULL ELSE date_add(make_date(1900 + CAST(floor({col} / 1000) AS INT), 1, 1), "
            f"CAST({col} % 1000 AS INT) - 1) END")


def xd(col: str) -> str:
    """Excel text date dd-MMM-yyyy -> DATE."""
    return f"to_date({col}, 'dd-MMM-yyyy')"


BRANCH_NAME = ("CASE {c} WHEN 'IN10' THEN 'Gurugram Central DC' WHEN 'IN20' THEN 'Bhiwandi DC (Mumbai)' "
               "WHEN 'IN30' THEN 'Chennai Branch' WHEN 'IN40' THEN 'Kolkata Branch' WHEN 'IN50' THEN 'Bengaluru Branch' "
               "WHEN 'IN60' THEN 'Hyderabad Branch' ELSE {c} END")
FRANCHISE_NAME = ("CASE {c} WHEN 'JR' THEN 'Joint Replacement' WHEN 'TRAUMA' THEN 'Trauma & Extremities' WHEN 'SPINE' THEN 'Spine' "
                  "WHEN 'NEURO' THEN 'Neurovascular' WHEN 'ENDO' THEN 'Endoscopy' WHEN 'MEDICAL' THEN 'Medical (Beds & Stretchers)' "
                  "WHEN 'INSTRUMENTS' THEN 'Instruments' ELSE {c} END")
PRE_AWARD = "('IDENTIFIED', 'BID_SUBMITTED', 'TECH_EVAL', 'FIN_EVAL')"
ACTIVE = "('AWARDED', 'IN_FULFILMENT')"


def silver_gold_sql(s: str) -> dict[str, str]:
    """SELECT statements (column order = the YAML column order) keyed by table. ``s`` = backticked catalog.schema."""
    return {
        "silver_tender": f"""
WITH b AS (
  SELECT *, CASE
      WHEN lower(buyer_type_raw) RLIKE 'aiims|autonomous|ini' THEN 'CENTRAL_AUTONOMOUS'
      WHEN lower(buyer_type_raw) RLIKE 'defence|afms|navy|army' THEN 'DEFENCE'
      WHEN lower(buyer_type_raw) RLIKE 'esic' THEN 'ESIC'
      WHEN lower(buyer_type_raw) RLIKE '^central' THEN 'CENTRAL_GOVT'
      WHEN lower(buyer_type_raw) RLIKE 'state' THEN 'STATE_GOVT'
      WHEN lower(buyer_type_raw) RLIKE 'psu|railway' THEN 'PSU'
      ELSE 'PRIVATE' END AS govt_class
  FROM {s}.bronze_base_tender_header)
SELECT tender_id, tender_ref_no, portal, buyer_name, govt_class, govt_class <> 'PRIVATE', strategic_flag = 'Y',
       strategic_reason, buyer_city, buyer_state, region, jde_an8, tender_title, franchise_code,
       {FRANCHISE_NAME.format(c='franchise_code')}, {xd('publish_date')}, {xd('bid_due_date')}, {xd('bid_open_date')},
       round(estimated_value_lakh * 100000, 0), round(emd_lakh * 100000, 0), contract_type, delivery_period_days,
       upper(trim(tender_stage)), po_number, {xd('po_date')}, {xd('required_by_date')}, sales_owner, tender_ops_owner, remarks
FROM b""",
        "silver_tender_line": f"""
SELECT l.tender_id, l.boq_line_no, l.item_number, i.IMITM, concat(i.IMDSC1, coalesce(i.IMDSC2, '')), i.IMSRP1,
       l.requested_qty, l.quoted_unit_price_inr, l.line_value_inr, {xd('l.required_by_date')},
       w.planned_source_branch, w.planned_qty, w.plan_status, {xd('w.import_indent_eta')}, w.demand_planner
FROM {s}.bronze_base_tender_lines l
LEFT JOIN {s}.bronze_jde_f4101_item_master i ON i.IMLITM = l.item_number
LEFT JOIN {s}.bronze_demand_fulfilment_workbook w ON w.tender_id = l.tender_id AND w.item_number = l.item_number""",
        "silver_bid": f"""
SELECT bid_id, tender_id, bidder_name, is_stryker = 'Y', quoted_total_inr,
       CASE WHEN rank_label IS NULL THEN NULL ELSE CAST(substr(rank_label, 2) AS INT) END, technically_qualified,
       {xd('bid_opened_on')}
FROM {s}.bronze_l1_bids""",
        "silver_item": f"""
SELECT IMLITM, IMITM, concat(IMDSC1, coalesce(IMDSC2, '')), IMSRP1, IMSRP2, IMUOM1, IMLOTS = '1', IMUPRC
FROM {s}.bronze_jde_f4101_item_master""",
        "silver_inventory": f"""
SELECT LILITM, trim(LIMCU), {BRANCH_NAME.format(c='trim(LIMCU)')}, LILOCN, LILOTN,
       CASE WHEN trim(coalesce(LILOTS, '')) = '' THEN 'APPROVED' ELSE 'HOLD' END,
       LIPQOH, LIHCOM, LIPCOM, LIPREQ, LIQTTR, LIQTIN,
       CASE WHEN trim(coalesce(LILOTS, '')) = '' THEN greatest(LIPQOH - LIHCOM - LIPCOM, 0) ELSE 0 END,
       {jd('LILRCJ')}, {jd('LIUPMJ')}
FROM {s}.bronze_jde_f41021_item_location""",
        "silver_sales_order_line": f"""
SELECT SDDOCO, SDDCTO, SDLNID, round(SDLNID / 1000.0, 3), SDVR01, trim(SDMCU), SDLITM, SDUORG, SDSOQS, SDSOBK, SDSOCN,
       CASE WHEN CAST(SDLTTR AS INT) < 560 THEN greatest(SDUORG - SDSOQS - SDSOBK - SDSOCN, 0) ELSE 0 END,
       SDUPRC, SDAEXP, {jd('SDTRDJ')}, {jd('SDPDDJ')}, {jd('SDADDJ')}, nullif(SDDOC, 0), {jd('SDIVD')}, SDLTTR, SDNXTR,
       CASE concat(SDLTTR, '/', SDNXTR)
         WHEN '520/540' THEN CASE WHEN SDDCTO = 'S5' THEN 'Reservation open (bid)' WHEN SDSOBK > 0 THEN 'Backordered'
                                  ELSE 'Entered - awaiting pick' END
         WHEN '540/560' THEN 'Picked - awaiting ship confirm'
         WHEN '560/580' THEN 'Ship confirmed - awaiting invoice'
         WHEN '580/620' THEN 'Invoiced - awaiting sales update'
         WHEN '620/999' THEN 'Closed'
         ELSE concat('Status ', SDLTTR, '/', SDNXTR) END,
       nullif(SDSHPN, 0)
FROM {s}.bronze_jde_f4211_sales_order_detail""",
        "silver_invoice": f"""
SELECT RPDOC, RPSDOC, RPVR01, RPAN8, {jd('RPDIVJ')}, {jd('RPDDJ')}, RPAG, RPAAP, CASE WHEN RPPST = 'P' THEN 'PAID' ELSE 'OPEN' END
FROM {s}.bronze_jde_f03b11_customer_ledger""",
        "silver_shipment": f"""
SELECT XHSHPN, XHDOCO, trim(XHMCU),
       CASE XHCARS WHEN 340011 THEN 'Blue Dart' WHEN 340012 THEN 'Safexpress' WHEN 340013 THEN 'Gati'
                   WHEN 340014 THEN 'TCI Express' WHEN 340015 THEN 'Delhivery' WHEN 340016 THEN 'DTDC'
                   ELSE CAST(XHCARS AS STRING) END,
       XHCARS NOT IN (340015, 340016), XHMOT, XHVR01, XHSSTS,
       CASE XHSSTS WHEN '10' THEN 'CREATED' WHEN '20' THEN 'PACKED' WHEN '30' THEN 'IN_TRANSIT'
                   WHEN '40' THEN 'AT_CUSTOMER_GRN_PENDING' WHEN '50' THEN 'DELIVERED' ELSE concat('STATUS_', XHSSTS) END,
       {jd('XHADDJ')}, {jd('XHPDDJ')}, {jd('XHDLDJ')}, XHWGTS
FROM {s}.bronze_jde_f4215_shipment_header""",
        "gold_order_trace": f"""
SELECT concat(o.order_no, '-', o.order_type, '-', o.line_id), o.tender_id, o.order_no, o.order_type, o.line_id, o.line_no,
       o.sku, it.description, o.branch, o.ordered_qty, o.shipped_qty, o.backordered_qty, o.committed_qty, o.extended_inr,
       o.order_date, o.promised_date, o.ship_date, o.invoice_no, o.invoice_date, inv.gross_inr, inv.open_inr, inv.pay_status,
       o.shipment_no, sh.carrier, sh.carrier_integrated, sh.awb_no, sh.status, sh.promised_delivery_date, sh.delivered_date,
       o.status_label,
       CASE WHEN o.order_type = 'S5' THEN 'RESERVATION_OPEN'
            WHEN o.backordered_qty > 0 THEN 'BACKORDERED'
            WHEN o.next_status = '540' THEN 'AWAITING_PICK'
            WHEN o.next_status = '560' THEN 'AWAITING_SHIPMENT'
            WHEN o.next_status = '580' THEN 'SHIPPED_NOT_INVOICED'
            WHEN o.next_status = '999' THEN 'CLOSED'
            WHEN sh.status = 'DELIVERED' THEN 'DELIVERED'
            ELSE 'INVOICED_IN_TRANSIT' END
FROM {s}.silver_sales_order_line o
LEFT JOIN {s}.silver_invoice inv ON inv.invoice_no = o.invoice_no
LEFT JOIN {s}.silver_shipment sh ON sh.shipment_no = o.shipment_no
LEFT JOIN {s}.silver_item it ON it.sku = o.sku""",
        "gold_tender_sku_position": f"""
WITH so AS (
  SELECT tender_id, sku, sum(CASE WHEN order_type <> 'S5' THEN ordered_qty ELSE 0 END) AS ordered,
         sum(shipped_qty) AS shipped, sum(backordered_qty) AS bo,
         sum(CASE WHEN order_type <> 'S5' THEN committed_qty ELSE 0 END) AS committed,
         concat_ws(', ', sort_array(collect_list(concat(order_no, '-', order_type, '-', line_id)))) AS so_refs,
         concat_ws(', ', sort_array(collect_set(CAST(invoice_no AS STRING)))) AS invoice_refs,
         concat_ws(', ', sort_array(collect_set(CAST(shipment_no AS STRING)))) AS shipment_refs
  FROM {s}.silver_sales_order_line GROUP BY tender_id, sku),
shp AS (
  SELECT o.tender_id, o.sku, min(CASE sh.status WHEN 'CREATED' THEN 1 WHEN 'PACKED' THEN 2 WHEN 'IN_TRANSIT' THEN 3
                                  WHEN 'AT_CUSTOMER_GRN_PENDING' THEN 4 WHEN 'DELIVERED' THEN 5 END) AS rk
  FROM {s}.silver_sales_order_line o JOIN {s}.silver_shipment sh ON sh.shipment_no = o.shipment_no
  GROUP BY o.tender_id, o.sku),
inv AS (SELECT sku, branch, sum(available) AS avail FROM {s}.silver_inventory GROUP BY sku, branch),
net AS (SELECT sku, sum(available) AS avail FROM {s}.silver_inventory GROUP BY sku),
base AS (
  SELECT concat(l.tender_id, ':', l.line_no) AS position_id, l.*, t.stage,
         coalesce(so.ordered, 0) AS ordered, coalesce(so.shipped, 0) AS shipped, coalesce(so.bo, 0) AS bo,
         coalesce(so.committed, 0) AS committed, so.so_refs, nullif(so.invoice_refs, '') AS invoice_refs,
         nullif(so.shipment_refs, '') AS shipment_refs, shp.rk,
         CASE WHEN t.stage IN {ACTIVE} THEN greatest(l.requested_qty - coalesce(so.shipped, 0), 0) ELSE 0 END AS pending
  FROM {s}.silver_tender_line l
  JOIN {s}.silver_tender t ON t.tender_id = l.tender_id
  LEFT JOIN so ON so.tender_id = l.tender_id AND so.sku = l.sku
  LEFT JOIN shp ON shp.tender_id = l.tender_id AND shp.sku = l.sku),
alt AS (
  SELECT b.position_id, i.branch, i.avail,
         row_number() OVER (PARTITION BY b.position_id ORDER BY i.avail DESC, i.branch) AS rn
  FROM base b JOIN inv i ON i.sku = b.sku AND i.branch <> coalesce(b.planned_branch, '') WHERE i.avail > 0)
SELECT b.position_id, b.tender_id, b.line_no, b.sku, b.sku_description, b.franchise_code, b.stage, b.requested_qty,
       b.ordered, b.shipped, b.bo, least(b.committed, b.pending), b.pending, greatest(b.pending - b.committed, 0),
       b.unit_price_inr, b.line_value_inr, b.required_by_date, b.planned_branch, b.plan_status, b.import_eta,
       coalesce(i.avail, 0), coalesce(n.avail, 0),
       CASE WHEN b.stage IN {ACTIVE} THEN greatest(greatest(b.pending - b.committed, 0) - coalesce(i.avail, 0), 0) ELSE 0 END,
       a.branch, a.avail, b.so_refs, b.invoice_refs, b.shipment_refs,
       CASE b.rk WHEN 1 THEN 'CREATED' WHEN 2 THEN 'PACKED' WHEN 3 THEN 'IN_TRANSIT' WHEN 4 THEN 'AT_CUSTOMER_GRN_PENDING'
                 WHEN 5 THEN 'DELIVERED' END,
       CASE WHEN b.stage = 'LOST' THEN 'CLOSED_LOST' WHEN b.stage = 'CANCELLED' THEN 'CANCELLED'
            WHEN b.stage IN {PRE_AWARD} THEN 'PIPELINE'
            WHEN b.stage = 'COMPLETED' OR b.pending = 0 THEN 'FULFILLED'
            WHEN b.shipped > 0 THEN 'PARTIAL' ELSE 'OPEN' END
FROM base b
LEFT JOIN inv i ON i.sku = b.sku AND i.branch = b.planned_branch
LEFT JOIN net n ON n.sku = b.sku
LEFT JOIN alt a ON a.position_id = b.position_id AND a.rn = 1""",
        "gold_sku_branch_inventory": f"""
WITH inv AS (
  SELECT sku, branch, sum(on_hand) AS on_hand, sum(hard_committed) AS hard, sum(soft_committed) AS soft,
         sum(available) AS avail, sum(CASE WHEN lot_status = 'HOLD' THEN on_hand ELSE 0 END) AS held,
         sum(on_po) AS on_po, count(*) AS lots
  FROM {s}.silver_inventory GROUP BY sku, branch),
dem AS (
  SELECT sku, planned_branch AS branch,
         sum(CASE WHEN stage IN {ACTIVE} THEN uncovered_qty ELSE 0 END) AS uncovered,
         sum(CASE WHEN stage IN {PRE_AWARD} THEN requested_qty ELSE 0 END) AS pipeline,
         sum(CASE WHEN stage = 'LOST' THEN requested_qty ELSE 0 END) AS lost_planned
  FROM {s}.gold_tender_sku_position WHERE planned_branch IS NOT NULL GROUP BY sku, planned_branch),
k AS (SELECT sku, branch FROM inv UNION SELECT sku, branch FROM dem),
x AS (
  SELECT k.sku, it.description, it.franchise_code, k.branch, {BRANCH_NAME.format(c='k.branch')} AS branch_name,
         coalesce(inv.on_hand, 0) AS on_hand, coalesce(inv.hard, 0) AS hard, coalesce(inv.soft, 0) AS soft,
         coalesce(inv.avail, 0) AS avail, coalesce(inv.held, 0) AS held, coalesce(inv.on_po, 0) AS on_po,
         coalesce(inv.lots, 0) AS lots, coalesce(dem.uncovered, 0) AS uncovered, coalesce(dem.pipeline, 0) AS pipeline,
         coalesce(dem.lost_planned, 0) AS lost_planned
  FROM k LEFT JOIN inv ON inv.sku = k.sku AND inv.branch = k.branch
  LEFT JOIN dem ON dem.sku = k.sku AND dem.branch = k.branch
  LEFT JOIN {s}.silver_item it ON it.sku = k.sku)
SELECT sku, description, franchise_code, branch, branch_name, on_hand, hard, soft, avail, held, on_po, lots, uncovered,
       pipeline, lost_planned, avail - uncovered,
       CASE WHEN avail - uncovered < 0 THEN 'SHORT'
            WHEN uncovered > 0 AND avail - uncovered < greatest(5, ceil(0.1 * uncovered)) THEN 'TIGHT'
            WHEN uncovered = 0 AND pipeline = 0 AND avail >= 10 THEN 'EXCESS'
            ELSE 'OK' END
FROM x""",
        "gold_tender_bids": f"""
WITH l1 AS (SELECT tender_id, max(CASE WHEN rank_no = 1 THEN quoted_total_inr END) AS l1v FROM {s}.silver_bid GROUP BY tender_id)
SELECT b.bid_id, b.tender_id, b.bidder_name, b.is_stryker, b.quoted_total_inr, b.rank_no, b.technically_qualified,
       b.bid_opened_on,
       CASE WHEN b.rank_no IS NOT NULL AND l1.l1v > 0 THEN round(100 * (b.quoted_total_inr - l1.l1v) / l1.l1v, 2) END
FROM {s}.silver_bid b LEFT JOIN l1 ON l1.tender_id = b.tender_id""",
        "gold_tender_header": f"""
WITH b AS (
  SELECT tender_id, count(*) AS bidders, max(CASE WHEN is_stryker THEN rank_no END) AS srank,
         max(CASE WHEN rank_no = 1 THEN bidder_name END) AS l1_bidder,
         max(CASE WHEN rank_no = 1 THEN quoted_total_inr END) AS l1v,
         max(CASE WHEN is_stryker THEN quoted_total_inr END) AS sv,
         max(CASE WHEN rank_no IS NOT NULL THEN 1 ELSE 0 END) AS opened
  FROM {s}.silver_bid GROUP BY tender_id),
p AS (
  SELECT tender_id, count(*) AS lines, sum(requested_qty) AS req, sum(fulfilled_qty) AS ful, sum(pending_qty) AS pend,
         sum(CASE WHEN shortage_qty > 0 THEN 1 ELSE 0 END) AS sl, sum(shortage_qty) AS sq
  FROM {s}.gold_tender_sku_position GROUP BY tender_id),
tr AS (
  SELECT tender_id, sum(CASE WHEN trace_status = 'SHIPPED_NOT_INVOICED' THEN 1 ELSE 0 END) AS uninv,
         count(DISTINCT CASE WHEN shipment_no IS NOT NULL AND coalesce(shipment_status, '') <> 'DELIVERED' THEN shipment_no END) AS open_ship
  FROM {s}.gold_order_trace GROUP BY tender_id),
iv AS (SELECT tender_id, sum(gross_inr) AS invoiced FROM {s}.silver_invoice GROUP BY tender_id),
pr AS (
  SELECT tender_id, finalized_priority, finalized_by, {xd('finalized_on')} AS finalized_on,
         CASE lower(finalized_priority) WHEN 'critical' THEN 'P1' WHEN 'high' THEN 'P2' WHEN 'medium' THEN 'P3' WHEN 'low' THEN 'P4' END AS pcode
  FROM {s}.bronze_finalized_tender_priority),
tk AS (SELECT tender_id, supply_pct FROM {s}.bronze_tender_fulfilment_tracker),
j AS (
  SELECT t.*, b.bidders, b.srank, b.l1_bidder, b.l1v, b.sv, b.opened, p.lines, p.req, p.ful, p.pend, p.sl, p.sq,
         tr.uninv, tr.open_ship, iv.invoiced, pr.finalized_priority, pr.finalized_by, pr.finalized_on, pr.pcode, tk.supply_pct,
         CASE WHEN p.req > 0 AND t.stage IN ('AWARDED', 'IN_FULFILMENT', 'COMPLETED') THEN round(100.0 * p.ful / p.req, 1) ELSE 0.0 END AS fpct
  FROM {s}.silver_tender t
  LEFT JOIN b ON b.tender_id = t.tender_id LEFT JOIN p ON p.tender_id = t.tender_id
  LEFT JOIN tr ON tr.tender_id = t.tender_id LEFT JOIN iv ON iv.tender_id = t.tender_id
  LEFT JOIN pr ON pr.tender_id = t.tender_id LEFT JOIN tk ON tk.tender_id = t.tender_id)
SELECT tender_id, tender_ref_no, portal, buyer_name, govt_class, is_government, is_strategic, strategic_reason, buyer_city,
       buyer_state, region, tender_title, franchise_code, franchise, stage, contract_type, publish_date, bid_due_date,
       bid_open_date, po_number, po_date, required_by_date, estimated_value_inr, coalesce(lines, 0), coalesce(req, 0),
       CASE WHEN bidders IS NULL THEN 'PRE_BID' WHEN opened = 0 THEN 'NOT_OPENED' WHEN srank = 1 THEN 'WON' ELSE 'LOST' END,
       srank, l1_bidder, l1v, sv,
       CASE WHEN opened = 1 AND l1v > 0 AND sv IS NOT NULL THEN round(100 * (sv - l1v) / l1v, 2) END,
       coalesce(bidders, 0), pcode, finalized_priority, finalized_by, finalized_on, coalesce(ful, 0), coalesce(pend, 0), fpct,
       coalesce(sl, 0), coalesce(sq, 0), coalesce(invoiced, 0.0), coalesce(uninv, 0), coalesce(open_ship, 0), supply_pct,
       CASE WHEN supply_pct IS NOT NULL THEN round(supply_pct - fpct, 1) END, sales_owner, tender_ops_owner, remarks
FROM j""",
    }


# order matters: gold_order_trace and gold_tender_sku_position feed the others
BUILD_ORDER = ["silver_tender", "silver_tender_line", "silver_bid", "silver_item", "silver_inventory",
               "silver_sales_order_line", "silver_invoice", "silver_shipment", "gold_order_trace",
               "gold_tender_sku_position", "gold_sku_branch_inventory", "gold_tender_bids", "gold_tender_header"]


def lit(v) -> str:
    """Spark SQL literal. Strings escape with backslashes (doubling a quote silently drops it in Spark)."""
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, (int, float)):
        return repr(v)
    text = str(v).replace("\\", "\\\\").replace("'", "\\'")
    return f"'{text}'"


def comment(text: str) -> str:
    return lit(text or "")


# ----------------------------------------------------------------------------------------------------- runner

class Sql:
    def __init__(self, profile: str | None, warehouse_id: str) -> None:
        from databricks.sdk import WorkspaceClient

        self.w = WorkspaceClient(profile=profile) if profile else WorkspaceClient()
        self.wid = warehouse_id

    def run(self, statement: str) -> list[list]:
        from databricks.sdk.service.sql import ExecuteStatementRequestOnWaitTimeout, StatementState

        r = self.w.statement_execution.execute_statement(warehouse_id=self.wid, statement=statement, wait_timeout="50s",
                                                         on_wait_timeout=ExecuteStatementRequestOnWaitTimeout.CONTINUE)
        deadline = time.time() + 600
        while r.status.state in (StatementState.PENDING, StatementState.RUNNING):
            if time.time() > deadline:
                raise RuntimeError("statement timed out")
            time.sleep(1.0)
            r = self.w.statement_execution.get_statement(r.statement_id)
        if r.status.state != StatementState.SUCCEEDED:
            msg = r.status.error.message if r.status.error else r.status.state
            raise RuntimeError(f"SQL failed: {msg}\n--- statement ---\n{statement[:1500]}")
        return (r.result.data_array if r.result and r.result.data_array else [])


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--profile", default=os.environ.get("TP_PROFILE"))
    ap.add_argument("--catalog", required=True)
    ap.add_argument("--schema", required=True)
    ap.add_argument("--warehouse-id", required=True)
    ap.add_argument("--root", default=None)
    ap.add_argument("--mode", default="install")
    a = ap.parse_args(argv)
    root = _root(a.root)
    sys.path.insert(0, str(root / "src" / "synth"))
    import yaml
    from generate import generate  # noqa: E402

    model = yaml.safe_load((root / "app" / "backend" / "model" / "lakehouse.yml").read_text())
    s = f"`{a.catalog}`.`{a.schema}`"
    sql = Sql(a.profile, a.warehouse_id)
    t0 = time.time()
    sql.run(f"CREATE SCHEMA IF NOT EXISTS {s} COMMENT "
            + comment("UC06 Tender Planning & Tracking (Stryker India GLO) - synthetic medallion: bronze source extracts "
                      "(Excel trackers + JDE F4101/F41021/F4211/F03B11/F4215), silver conformed, gold app views. "
                      "Owned by app stryker-uc06-tender-planning."))
    specs = {**model["bronze"], **model["silver"], **model["gold"]}

    def create(name: str) -> None:
        t = specs[name]
        cols = ",\n  ".join(f"`{c[0]}` {c[1]} COMMENT {comment(c[2])}" for c in t["columns"])
        sql.run(f"CREATE OR REPLACE TABLE {s}.`{name}` (\n  {cols}\n) COMMENT {comment(t['comment'])}")

    rows = generate()
    for name, data in rows.items():
        create(name)
        cols = [c[0] for c in specs[name]["columns"]]
        missing = set(cols) ^ set(data[0].keys())
        if missing:
            raise RuntimeError(f"{name}: generator columns differ from the model: {sorted(missing)}")
        values = ",\n".join("(" + ", ".join(lit(r[c]) for c in cols) + ")" for r in data)
        sql.run(f"INSERT INTO {s}.`{name}` (`{'`, `'.join(cols)}`) VALUES\n{values}")
        print(f"bronze  {name:42s} {len(data):4d} rows", flush=True)

    stmts = silver_gold_sql(s)
    for name in BUILD_ORDER:
        create(name)
        cols = [c[0] for c in specs[name]["columns"]]
        sql.run(f"INSERT INTO {s}.`{name}` (`{'`, `'.join(cols)}`)\n{stmts[name]}")
        print(f"{name.split('_')[0]:7s} {name:42s} built", flush=True)

    # row-count gate (1..100 per table)
    union = " UNION ALL ".join(f"SELECT '{n}' AS t, count(*) AS n FROM {s}.`{n}`" for n in specs)
    bad = []
    for t, n in sql.run(union):
        if not 1 <= int(n) <= 100:
            bad.append(f"{t}={n}")
    if bad:
        raise RuntimeError(f"row-count gate failed: {bad}")

    # planted-scenario gate
    checks = {
        "S1 AIIMS femoral shortage at IN10": f"SELECT count(*) FROM {s}.gold_tender_sku_position WHERE tender_id='TND-2026-0001' AND sku='6541-4-605' AND shortage_qty > 0 AND best_alt_branch='IN20'",
        "S2 TNMSC lost with reservation": f"SELECT count(*) FROM {s}.gold_tender_header h JOIN {s}.gold_order_trace o ON o.tender_id=h.tender_id WHERE h.tender_id='TND-2026-0002' AND h.l1_status='LOST' AND o.trace_status='RESERVATION_OPEN'",
        "S3 ESIC shipped-not-invoiced": f"SELECT count(*) FROM {s}.gold_order_trace WHERE tender_id='TND-2026-0005' AND trace_status='SHIPPED_NOT_INVOICED'",
        "S4 Army shipment in transit past promise": f"SELECT count(*) FROM {s}.gold_order_trace WHERE tender_id='TND-2026-0004' AND shipment_status='IN_TRANSIT' AND promised_delivery_date < DATE'2026-12-09'",
        "S6 Safdarjung tracker drift": f"SELECT count(*) FROM {s}.gold_tender_header WHERE tender_id='TND-2026-0006' AND tracker_drift_pts >= 10",
        "S7 HITES legacy P3 strategic": f"SELECT count(*) FROM {s}.gold_tender_header WHERE tender_id='TND-2026-0016' AND legacy_priority='P3' AND is_strategic AND is_government",
        "S8 Rishikesh Delhivery not integrated": f"SELECT count(*) FROM {s}.gold_order_trace WHERE tender_id='TND-2026-0025' AND carrier='Delhivery' AND NOT carrier_integrated",
    }
    for label, q in checks.items():
        n = int(sql.run(q)[0][0])
        if n < 1:
            raise RuntimeError(f"scenario gate failed: {label}")
        print(f"scenario OK  {label}")
    print(f"lakehouse built in {time.time() - t0:.0f}s: {len(specs)} tables in {a.catalog}.{a.schema}")
    return 0


if __name__ == "__main__":
    rc = main()
    if rc:
        sys.exit(rc)
