"""Deterministic synthetic source data for UC06 Tender Planning & Tracking (Stryker India GLO).

Every row is spelled out from the scenario specs below (no randomness at all), so the same 11 bronze tables are
produced on a laptop, in the setup job and in tests. Hard limit: at most 100 rows per table (asserted).

Source systems modelled (one bronze table each, as the business keeps them today):

| bronze table                         | source                                   | grain                     |
|--------------------------------------|------------------------------------------|---------------------------|
| bronze_base_tender_header            | Base Tender Data (Excel, Tender Ops)     | tender                    |
| bronze_base_tender_lines             | Base Tender Data — BOQ sheet             | tender x BOQ line (SKU)   |
| bronze_l1_bids                       | L1 Bids sheet (portal bid-opening sheet) | tender x bidder           |
| bronze_finalized_tender_priority     | Finalized Tender Priority sheet          | tender                    |
| bronze_demand_fulfilment_workbook    | Demand Team Fulfilment Workbook          | tender x SKU plan         |
| bronze_tender_fulfilment_tracker     | Summarized Tender Fulfilment Tracker     | tender                    |
| bronze_jde_f4101_item_master         | JDE F4101 Item Master                    | item                      |
| bronze_jde_f41021_item_location      | JDE F41021 Item Location (on hand)       | item x branch x loc x lot |
| bronze_jde_f4211_sales_order_detail  | JDE F4211 Sales Order Detail             | order line                |
| bronze_jde_f03b11_customer_ledger    | JDE F03B11 Customer Ledger (invoices)    | invoice pay item          |
| bronze_jde_f4215_shipment_header     | JDE F4215 Shipment Header                | shipment                  |

Planted scenarios (asserted in tests/data/test_generate.py):
  S1  AIIMS New Delhi (TND-2026-0001) — high-value strategic central-govt tender with a femoral-component shortage at
      the Gurugram DC while Bhiwandi holds surplus (transfer suggestion) and Max Saket (P3) competes for the same stock.
  S2  TNMSC (TND-2026-0002) — L1 lost to Meril by ~8.3 %; a reservation order still soft-commits 200 Gamma3 nails.
  S3  ESIC Faridabad (TND-2026-0005) — partially fulfilled: one line invoiced, one shipped but NOT invoiced, one
      backordered.
  S4  Army Hospital R&R (TND-2026-0004) — Safexpress shipment promised 28-Nov still in transit (delayed).
  S5  PGIMER Chandigarh (TND-2026-0003) — strategic spine tender whose priority decision is overdue → escalation
      (the review timestamps are seeded in Lakebase relative to install time; the SLA rules escalate it).
  S6  Safdarjung (TND-2026-0006) — legacy tracker claims 100 % supplied while JDE shows 20 shells backordered.
  S7  HITES central rate contract (TND-2026-0016) — legacy sheet says "Medium", the engine recommends P1.
  S8  AIIMS Rishikesh (TND-2026-0025) — Delhivery shipment has no carrier integration: JDE still says in transit,
      a manual "delivered" update awaits maker-checker approval.
"""
from __future__ import annotations

import datetime as dt
from dataclasses import dataclass, field

DATA_AS_OF = dt.date(2026, 12, 9)
KCOO = "00010"            # JDE company: Stryker India Pvt. Ltd. (synthetic)
MAX_ROWS = 100


def jde(d: dt.date | None) -> int:
    """JDE Julian date CYYDDD (C = century since 1900, YY year, DDD day of year); 0 = blank."""
    if d is None:
        return 0
    return (d.year - 1900) * 1000 + d.timetuple().tm_yday


def mcu(code: str) -> str:
    """JDE business units are right-justified in a 12-character field."""
    return code.rjust(12)


def D(s: str) -> dt.date:
    return dt.date.fromisoformat(s)


def excel_date(d: dt.date | None) -> str | None:
    """The Excel trackers store dates as text like 15-Nov-2026."""
    return d.strftime("%d-%b-%Y") if d else None


# ------------------------------------------------------------------------------------------------- reference data

BRANCHES = {
    "IN10": ("Gurugram Central DC", "Haryana", "North"),
    "IN20": ("Bhiwandi DC (Mumbai)", "Maharashtra", "West"),
    "IN30": ("Chennai Branch", "Tamil Nadu", "South"),
    "IN40": ("Kolkata Branch", "West Bengal", "East"),
    "IN50": ("Bengaluru Branch", "Karnataka", "South"),
    "IN60": ("Hyderabad Branch", "Telangana", "South"),
}

FRANCHISES = {
    "JR": "Joint Replacement", "TRAUMA": "Trauma & Extremities", "SPINE": "Spine", "NEURO": "Neurovascular",
    "ENDO": "Endoscopy", "MEDICAL": "Medical (Beds & Stretchers)", "INSTRUMENTS": "Instruments",
}

# (IMITM short item, IMLITM 2nd item / SKU, description, franchise, product line, list price INR, lot-controlled)
SKUS = [
    (610001, "6541-4-605", "Triathlon CR Femoral Component #5 Left", "JR", "Knee", 41500, True),
    (610002, "5521-B-500", "Triathlon Universal Tibial Baseplate #5", "JR", "Knee", 24800, True),
    (610003, "5532-G-512", "Triathlon X3 Tibial Insert CS #5 12mm", "JR", "Knee", 9400, True),
    (610004, "6721-0350", "Accolade II Femoral Stem #3 132 deg", "JR", "Hip", 58500, True),
    (610005, "502-11-52E", "Trident II Acetabular Shell 52mm", "JR", "Hip", 44000, True),
    (680001, "MAKO-TKA-SYS", "Mako SmartRobotics System - Total Knee", "JR", "Robotics", 35000000, False),
    (620001, "3135-0-380", "Gamma3 Trochanteric Nail 11x180mm 125 deg", "TRAUMA", "Nailing", 31800, True),
    (620002, "1825-1036S", "T2 Tibial Nail 10x360mm", "TRAUMA", "Nailing", 27800, True),
    (620003, "437510", "AxSOS 3 Ti Proximal Tibia Plate 7-hole", "TRAUMA", "Plating", 23600, True),
    (620004, "5605012", "VariAx 2 Distal Radius Plate", "TRAUMA", "Extremities", 18200, True),
    (630001, "48771010", "Mojave PL 3D Expandable Interbody 10mm", "SPINE", "Interbody", 182000, True),
    (630002, "48482545", "Everest Pedicle Screw 6.5x45mm", "SPINE", "Fixation", 13900, True),
    (640001, "SFD-4020", "Surpass Streamline Flow Diverter 4.0x20mm", "NEURO", "Neurovascular", 640000, True),
    (640002, "TGT360-3-6", "Target 360 Detachable Coil 3mm x 6cm", "NEURO", "Neurovascular", 47200, True),
    (650001, "1688-010-000", "1688 AIM 4K Camera Control Unit", "ENDO", "Visualization", 4780000, False),
    (650002, "0220-230-300", "L11 LED Light Source", "ENDO", "Visualization", 945000, False),
    (650003, "0475-100-000", "Crossfire 2 Arthroscopy Console", "ENDO", "Arthroscopy", 1765000, False),
    (660001, "3009-000-001", "ProCuity ICU Bed", "MEDICAL", "Beds", 705000, False),
    (660002, "1115-000-001", "Prime Series Stretcher", "MEDICAL", "Stretchers", 408000, False),
    (660003, "6506-000-001", "Power-PRO XT Powered Ambulance Cot", "MEDICAL", "EMS", 1220000, False),
    (670001, "7208-000-000", "System 8 Sagittal Saw", "INSTRUMENTS", "Power tools", 665000, False),
    (670002, "5400-050-000", "CORE 2 Console", "INSTRUMENTS", "Power tools", 505000, False),
]
SKU = {s[1]: s for s in SKUS}

CARRIERS = {340011: "Blue Dart", 340012: "Safexpress", 340013: "Gati", 340014: "TCI Express", 340015: "Delhivery",
            340016: "DTDC"}
CARRIER_ID = {v: k for k, v in CARRIERS.items()}

# ------------------------------------------------------------------------------------------------- tender specs


@dataclass
class SO:
    """One F4211 line. kind: shipped | open_soft (entered, soft committed) | open_hard (picked, hard committed) |
    backorder | reservation (S5 reservation order, soft committed)."""
    qty: int
    kind: str
    ship: str | None = None          # shipment key (shipped lines)
    invoiced: bool = True            # shipped lines: invoice raised?


@dataclass
class Line:
    sku: str
    qty: int
    price: float
    branch: str                      # demand-team planned source branch
    so: list[SO] = field(default_factory=list)
    plan_status: str | None = None   # override of the workbook plan status
    eta: str | None = None           # import indent ETA for shortages
    boq_text: str | None = None


@dataclass
class Ship:
    carrier: str
    mode: str
    awb: str
    ship: str
    promised: str
    status: int                      # 10 created · 20 packed · 30 in transit · 40 at customer / GRN pending · 50 delivered (POD)
    delivered: str | None = None
    weight: float = 0.0


@dataclass
class Tender:
    tid: str
    buyer: str
    buyer_type_raw: str
    city: str
    state: str
    region: str
    an8: int
    portal: str
    ref: str
    title: str
    franchise: str
    strategic: bool
    strategic_reason: str | None
    publish: str
    bid_due: str
    stage: str
    contract: str
    delivery_days: int
    sales_owner: str
    ops_owner: str
    lines: list[Line]
    bids: list[tuple[str, float, int | None, str]] = field(default_factory=list)   # bidder, value factor vs Stryker, rank, tech
    legacy: tuple[str, str, str, str] | None = None     # (label, finalized_by, finalized_on, remarks)
    tracker_supplied: int | None = None                 # Excel tracker supplied qty override (drift scenarios)
    tracker_updated: str | None = None
    tracker_remarks: str | None = None
    po: tuple[str, str] | None = None                   # (PO number, PO date)
    order_no: int | None = None
    order_date: str | None = None
    required_by: str | None = None
    shipments: dict[str, Ship] = field(default_factory=dict)
    bid_open: str | None = None
    remarks: str | None = None
    order_type: str = "SO"


def done(qty: int, ship: str, invoiced: bool = True) -> SO:
    return SO(qty, "shipped", ship, invoiced)


TENDERS: list[Tender] = [
    # ---- S1: high-value strategic central-govt tender with a stock shortage
    Tender("TND-2026-0001", "AIIMS New Delhi", "Central Govt - Autonomous (AIIMS)", "New Delhi", "Delhi", "North", 110101,
           "CPPP", "2026_AIIMS_872341_1", "Mako robotic system and total knee implants (2-year rate contract)", "JR", True,
           "National apex institute - Mako reference site for North India",
           "2026-07-20", "2026-08-15", "IN_FULFILMENT", "RATE_CONTRACT_2Y", 75, "Rohit Malhotra", "Kavita Rao",
           [Line("MAKO-TKA-SYS", 1, 34500000, "IN10", [done(1, "A")]),
            Line("6541-4-605", 180, 41200, "IN10", [done(60, "B"), SO(120, "backorder")], plan_status="Stock awaited",
                 eta="2026-12-28", boq_text="Total knee femoral component CoCr cruciate-retaining size 5"),
            Line("5521-B-500", 180, 24600, "IN10", [done(60, "B"), SO(120, "open_hard")]),
            Line("5532-G-512", 180, 9300, "IN10", [done(60, "B"), SO(120, "open_hard")])],
           bids=[("Stryker India", 1.0, 1, "Y"), ("Zimmer Biomet India", 1.064, 2, "Y"), ("Smith+Nephew India", 1.118, 3, "Y")],
           legacy=("Critical", "Anil Mehta (BH Joint Replacement)", "2026-10-05", "Apex institute, Mako placement"),
           po=("AIIMS/PROC/2026/4471", "2026-10-06"), order_no=712401, order_date="2026-10-08", required_by="2026-12-20",
           shipments={"A": Ship("TCI Express", "ROAD", "TCI7781203", "2026-10-20", "2026-10-25", 50, "2026-10-24", 1450),
                      "B": Ship("Blue Dart", "AIR", "BD58201174", "2026-10-28", "2026-10-31", 50, "2026-10-30", 96)},
           bid_open="2026-09-02", remarks="Femoral #5 call-off 2 pending - stock at Gurugram insufficient"),
    # ---- S2: L1 lost; reservation order still holds soft commitments
    Tender("TND-2026-0002", "Tamil Nadu Medical Services Corporation (TNMSC)", "State Govt Corp", "Chennai", "Tamil Nadu",
           "South", 110102, "STATE_PORTAL", "TNMSC/ORTH/2026/118", "Intramedullary nails and locking plates for district hospitals",
           "TRAUMA", False, None, "2026-09-01", "2026-10-10", "LOST", "ONE_TIME", 60, "Senthil Kumar", "Divya Iyer",
           [Line("3135-0-380", 400, 31500, "IN30", [SO(200, "reservation")], plan_status="Reserved for bid"),
            Line("1825-1036S", 300, 27600, "IN30"),
            Line("437510", 200, 23800, "IN30")],
           bids=[("Meril Life Sciences", 0.923, 1, "Y"), ("Stryker India", 1.0, 2, "Y"), ("Sharma Orthopedic", 1.041, 3, "Y")],
           legacy=("High", "Suresh Pillai (BH Trauma)", "2026-10-02", "Large state volume"), order_no=712428,
           order_date="2026-10-10", bid_open="2026-11-26", order_type="S5",
           remarks="L1 lost on price - reservation order S5 still open"),
    # ---- S5: strategic spine tender, decision overdue -> escalation
    Tender("TND-2026-0003", "PGIMER Chandigarh", "Central Govt - Autonomous (INI)", "Chandigarh", "Chandigarh", "North",
           110103, "CPPP", "2026_PGIMR_880412_1", "Spinal fusion implants - expandable interbody cages and pedicle screws",
           "SPINE", True, "Apex referral institute - first expandable-cage tender in the North", "2026-09-15", "2026-10-20",
           "AWARDED", "ONE_TIME", 45, "Rohit Malhotra", "Kavita Rao",
           [Line("48771010", 60, 181000, "IN10", [SO(60, "backorder")], plan_status="Stock awaited", eta="2026-12-22"),
            Line("48482545", 480, 13800, "IN10", [SO(480, "open_soft")])],
           bids=[("Stryker India", 1.0, 1, "Y"), ("Medtronic India", 1.052, 2, "Y"), ("Globus Medical India", 1.097, 3, "Y")],
           po=("PGI/MM/2026/9917", "2026-12-01"), order_no=712455, order_date="2026-12-02", required_by="2027-01-15",
           bid_open="2026-11-18"),
    # ---- S4: shipment delayed
    Tender("TND-2026-0004", "Army Hospital (Research & Referral), Delhi Cantt", "Defence (AFMS)", "New Delhi", "Delhi",
           "North", 110104, "GEM", "GEM/2026/B/5873412", "4K endoscopy camera towers with LED light sources", "ENDO", True,
           "Defence apex hospital - AFMS standardisation on 4K", "2026-08-10", "2026-09-05", "IN_FULFILMENT", "ONE_TIME", 30,
           "Rohit Malhotra", "Kavita Rao",
           [Line("1688-010-000", 4, 4750000, "IN10", [done(4, "C")]),
            Line("0220-230-300", 4, 940000, "IN10", [done(4, "C")])],
           bids=[("Stryker India", 1.0, 1, "Y"), ("Karl Storz India", 1.071, 2, "Y"), ("Olympus Medical India", 1.093, 3, "N")],
           legacy=("High", "Vikram Sethi (BH Endoscopy)", "2026-10-28", "Defence standardisation"),
           po=("AHRR/EQPT/2026/221", "2026-10-30"), order_no=712430, order_date="2026-11-02", required_by="2026-11-29",
           shipments={"C": Ship("Safexpress", "ROAD", "SX44120987", "2026-11-20", "2026-11-28", 30, None, 410)},
           bid_open="2026-10-01"),
    # ---- S3: partially fulfilled with pending invoice
    Tender("TND-2026-0005", "ESIC Medical College & Hospital, Faridabad", "ESIC", "Faridabad", "Haryana", "North", 110105,
           "GEM", "GEM/2026/B/5790031", "Trauma implants - annual requirement", "TRAUMA", False, None, "2026-08-05",
           "2026-08-28", "IN_FULFILMENT", "RATE_CONTRACT_1Y", 45, "Neeraj Bansal", "Kavita Rao",
           [Line("3135-0-380", 120, 32000, "IN10", [done(120, "D")]),
            Line("1825-1036S", 80, 28000, "IN10", [done(80, "E", invoiced=False)]),
            Line("5605012", 60, 18100, "IN10", [SO(60, "backorder")], plan_status="Import indent raised", eta="2026-12-18")],
           bids=[("Stryker India", 1.0, 1, "Y"), ("Sharma Orthopedic", 1.032, 2, "Y")],
           legacy=("Medium", "Suresh Pillai (BH Trauma)", "2026-10-14", "ESIC annual RC"),
           po=("ESIC/FBD/2026/3302", "2026-10-15"), order_no=712436, order_date="2026-10-16", required_by="2026-11-30",
           shipments={"D": Ship("Gati", "ROAD", "GT90233411", "2026-11-05", "2026-11-09", 50, "2026-11-08", 180),
                      "E": Ship("Gati", "ROAD", "GT90240176", "2026-11-30", "2026-12-04", 50, "2026-12-03", 120)},
           bid_open="2026-09-20"),
    # ---- S6: legacy tracker drift
    Tender("TND-2026-0006", "Safdarjung Hospital (MoHFW), New Delhi", "Central Govt", "New Delhi", "Delhi", "North", 110106,
           "CPPP", "2026_MOHFW_861120_1", "Hip arthroplasty implants - femoral stems and acetabular shells", "JR", False, None,
           "2026-06-20", "2026-07-18", "IN_FULFILMENT", "ONE_TIME", 60, "Rohit Malhotra", "Kavita Rao",
           [Line("6721-0350", 100, 58000, "IN10", [done(100, "F")]),
            Line("502-11-52E", 100, 43500, "IN10", [done(80, "F"), SO(20, "backorder")], plan_status="Quality hold",
                 eta="2026-12-16")],
           bids=[("Stryker India", 1.0, 1, "Y"), ("Zimmer Biomet India", 1.046, 2, "Y")],
           legacy=("High", "Anil Mehta (BH Joint Replacement)", "2026-09-08", "Central hospital volume"),
           tracker_supplied=200, tracker_updated="2026-10-03", tracker_remarks="All supplied as per dispatch register",
           po=("SJH/ORTHO/2026/118", "2026-09-10"), order_no=712418, order_date="2026-09-12", required_by="2026-11-09",
           shipments={"F": Ship("TCI Express", "ROAD", "TCI7769011", "2026-10-01", "2026-10-05", 50, "2026-10-04", 260)},
           bid_open="2026-08-21"),
    # ---- private chain, manual dealer-consignment fulfilment
    Tender("TND-2026-0007", "Apollo Hospitals Enterprise, Chennai", "Pvt Hospital Chain", "Chennai", "Tamil Nadu", "South",
           110107, "PRIVATE_RFQ", "AHEL/CAPEX/2026/0419", "ICU beds and stretchers for the new critical-care tower", "MEDICAL",
           False, None, "2026-08-25", "2026-09-15", "IN_FULFILMENT", "ONE_TIME", 45, "Senthil Kumar", "Divya Iyer",
           [Line("3009-000-001", 40, 718000, "IN30", [done(30, "G"), SO(10, "open_soft")]),
            Line("1115-000-001", 15, 405000, "IN30", [done(10, "G"), SO(5, "open_soft")])],
           bids=[("Stryker India", 1.0, 1, "Y"), ("Hill-Rom (Baxter) India", 1.038, 2, "Y")],
           legacy=("Medium", "Meera Krishnan (BH Medical)", "2026-10-18", "Private capex"),
           tracker_supplied=50, tracker_updated="2026-12-04",
           tracker_remarks="10 beds delivered from authorised dealer consignment stock (not booked in JDE)",
           po=("AHEL/PO/2026/77120", "2026-10-20"), order_no=712441, order_date="2026-10-21", required_by="2026-12-05",
           shipments={"G": Ship("TCI Express", "ROAD", "TCI7790450", "2026-11-18", "2026-11-23", 50, "2026-11-22", 3900)},
           bid_open="2026-10-08"),
    Tender("TND-2026-0008", "Kerala Medical Services Corporation (KMSCL)", "State Govt Corp", "Thiruvananthapuram",
           "Kerala", "South", 110108, "STATE_PORTAL", "KMSCL/EQP/2026/0291", "Arthroscopy consoles for government medical colleges",
           "ENDO", False, None, "2026-10-20", "2026-11-25", "TECH_EVAL", "ONE_TIME", 60, "Senthil Kumar", "Divya Iyer",
           [Line("0475-100-000", 6, 1750000, "IN30")],
           bids=[("Stryker India", 1.0, None, "Y"), ("Arthrex India", 0.0, None, "Y"), ("Smith+Nephew India", 0.0, None, "PENDING")],
           legacy=("Medium", "Vikram Sethi (BH Endoscopy)", "2026-11-20", "State teaching hospitals")),
    Tender("TND-2026-0009", "Command Hospital (Southern Command), Pune", "Defence (AFMS)", "Pune", "Maharashtra", "West",
           110109, "GEM", "GEM/2026/B/5931177", "Powered ambulance cots and transport stretchers", "MEDICAL", False, None,
           "2026-09-20", "2026-10-15", "AWARDED", "ONE_TIME", 30, "Aditya Joshi", "Farah Shaikh",
           [Line("6506-000-001", 8, 1215000, "IN20", [SO(6, "open_soft"), SO(2, "backorder")], plan_status="Partially available",
                 eta="2027-01-10"),
            Line("1115-000-001", 10, 410000, "IN20", [SO(8, "open_soft"), SO(2, "backorder")], plan_status="Partially available")],
           bids=[("Stryker India", 1.0, 1, "Y"), ("Ferno India", 1.058, 2, "Y")],
           legacy=("High", "Meera Krishnan (BH Medical)", "2026-11-24", "Defence EMS fleet"),
           po=("CHSC/MED/2026/5512", "2026-11-25"), order_no=712452, order_date="2026-11-26", required_by="2026-12-26",
           bid_open="2026-11-10"),
    Tender("TND-2026-0010", "Rajasthan Medical Services Corporation (RMSCL)", "State Govt Corp", "Jaipur", "Rajasthan",
           "North", 110110, "STATE_PORTAL", "RMSCL/EQ/2026/1043", "ICU beds for district hospitals (phase 2)", "MEDICAL", False,
           None, "2026-08-01", "2026-09-05", "LOST", "ONE_TIME", 90, "Neeraj Bansal", "Kavita Rao",
           [Line("3009-000-001", 120, 690000, "IN10")],
           bids=[("Paramount Bed India", 0.884, 1, "Y"), ("Midmark India", 0.947, 2, "Y"), ("Stryker India", 1.0, 3, "Y")],
           legacy=("High", "Meera Krishnan (BH Medical)", "2026-09-01", "Large state capex"), bid_open="2026-10-14"),
    Tender("TND-2026-0011", "JIPMER Puducherry", "Central Govt - Autonomous (INI)", "Puducherry", "Puducherry", "South",
           110111, "CPPP", "2026_JIPMR_884060_1", "Neurovascular flow diverters and detachable coils", "NEURO", False, None,
           "2026-09-25", "2026-10-28", "AWARDED", "ONE_TIME", 30, "Senthil Kumar", "Divya Iyer",
           [Line("SFD-4020", 10, 638000, "IN30", [SO(4, "open_soft"), SO(6, "backorder")], plan_status="Partially available"),
            Line("TGT360-3-6", 60, 47000, "IN30", [SO(40, "open_soft"), SO(20, "backorder")], plan_status="Partially available")],
           bids=[("Stryker India", 1.0, 1, "Y"), ("MicroVention (Terumo) India", 1.044, 2, "Y"), ("Medtronic India", 1.061, 3, "Y")],
           po=("JIP/PUR/2026/6650", "2026-11-28"), order_no=712453, order_date="2026-11-29", required_by="2026-12-28",
           bid_open="2026-11-21"),
    Tender("TND-2026-0012", "Manipal Hospitals, Bengaluru", "Private", "Bengaluru", "Karnataka", "South", 110112,
           "PRIVATE_RFQ", "MHE/BME/2026/2210", "Orthopaedic power tools - sagittal saws and CORE consoles", "INSTRUMENTS", False,
           None, "2026-07-10", "2026-07-28", "COMPLETED", "ONE_TIME", 30, "Harish Gowda", "Divya Iyer",
           [Line("7208-000-000", 12, 660000, "IN50", [done(12, "H")]),
            Line("5400-050-000", 6, 505000, "IN50", [done(6, "H")])],
           bids=[("Stryker India", 1.0, 1, "Y"), ("De Soutter Medical", 1.072, 2, "Y")],
           legacy=("Low", "Rahul Verma (BH Instruments)", "2026-08-12", "Private, small"),
           po=("MHE/PO/2026/33017", "2026-08-15"), order_no=712405, order_date="2026-08-16", required_by="2026-09-14",
           shipments={"H": Ship("Blue Dart", "ROAD", "BD58109932", "2026-09-05", "2026-09-08", 50, "2026-09-07", 210)},
           bid_open="2026-08-05"),
    Tender("TND-2026-0013", "ESIC Model Hospital, Rajajinagar, Bengaluru", "ESIC", "Bengaluru", "Karnataka", "South", 110113,
           "GEM", "GEM/2026/B/5852208", "Total knee implants", "JR", False, None, "2026-08-20", "2026-09-12", "IN_FULFILMENT",
           "ONE_TIME", 45, "Harish Gowda", "Divya Iyer",
           [Line("6541-4-605", 40, 41000, "IN50", [done(25, "I"), SO(15, "open_soft")]),
            Line("5521-B-500", 40, 24500, "IN50", [done(25, "I"), SO(15, "open_soft")]),
            Line("5532-G-512", 40, 9300, "IN50", [done(25, "I"), SO(15, "open_soft")])],
           bids=[("Stryker India", 1.0, 1, "Y"), ("Meril Life Sciences", 1.026, 2, "Y")],
           legacy=("Medium", "Anil Mehta (BH Joint Replacement)", "2026-10-22", "ESIC volume"),
           po=("ESIC/BLR/2026/1180", "2026-10-25"), order_no=712443, order_date="2026-10-27", required_by="2026-12-09",
           shipments={"I": Ship("Blue Dart", "AIR", "BD58209301", "2026-11-25", "2026-11-28", 50, "2026-11-27", 40)},
           bid_open="2026-10-10"),
    Tender("TND-2026-0014", "Fortis Memorial Research Institute, Gurugram", "Pvt Hospital Chain", "Gurugram", "Haryana",
           "North", 110114, "PRIVATE_RFQ", "FMRI/SPN/2026/0087", "Spine implants - expandable cages and screws", "SPINE", False,
           None, "2026-10-25", "2026-11-10", "AWARDED", "ONE_TIME", 21, "Neeraj Bansal", "Kavita Rao",
           [Line("48771010", 10, 189000, "IN10", [SO(10, "backorder")], plan_status="Stock awaited", eta="2026-12-22"),
            Line("48482545", 80, 14200, "IN10", [SO(80, "open_soft")])],
           bids=[("Stryker India", 1.0, 1, "Y"), ("Globus Medical India", 1.035, 2, "Y")],
           legacy=("Medium", "Pooja Arora (BH Spine)", "2026-11-18", "Key private account"),
           po=("FMRI/PO/2026/9021", "2026-11-20"), order_no=712450, order_date="2026-11-20", required_by="2026-12-11",
           bid_open="2026-11-15"),
    Tender("TND-2026-0015", "Northern Railway Central Hospital, New Delhi", "PSU - Railways", "New Delhi", "Delhi", "North",
           110115, "GEM", "GEM/2026/B/5800264", "Trauma plates for railway hospitals", "TRAUMA", False, None, "2026-08-12",
           "2026-09-02", "IN_FULFILMENT", "ONE_TIME", 45, "Neeraj Bansal", "Kavita Rao",
           [Line("437510", 50, 23500, "IN10", [done(50, "J")]),
            Line("5605012", 40, 18000, "IN10", [done(20, "J"), SO(20, "backorder")], plan_status="Import indent raised",
                 eta="2026-12-18")],
           bids=[("Stryker India", 1.0, 1, "Y"), ("Auxein Medical", 1.029, 2, "Y")],
           legacy=("Medium", "Suresh Pillai (BH Trauma)", "2026-10-08", "PSU hospital"),
           po=("NRCH/STR/2026/0773", "2026-10-10"), order_no=712434, order_date="2026-10-12", required_by="2026-11-24",
           shipments={"J": Ship("Gati", "ROAD", "GT90211650", "2026-10-30", "2026-11-03", 50, "2026-11-02", 95)},
           bid_open="2026-09-25"),
    # ---- S7: legacy sheet "Medium" vs engine P1 (strategic central rate contract)
    Tender("TND-2026-0016", "HLL Infra Tech Services (HITES) for MoHFW", "Central Govt (procurement agency)", "Noida",
           "Uttar Pradesh", "North", 110116, "CPPP", "2026_HITES_890117_1",
           "Central rate contract - knee and hip implants for CGHS and central hospitals (3 years)", "JR", True,
           "National rate contract - sets the reference price for every central hospital", "2026-10-28", "2026-12-04",
           "BID_SUBMITTED", "RATE_CONTRACT_3Y", 30, "Rohit Malhotra", "Kavita Rao",
           [Line("6541-4-605", 600, 40800, "IN10", plan_status="Capacity check"),
            Line("5521-B-500", 600, 24300, "IN10", plan_status="Capacity check"),
            Line("5532-G-512", 600, 9200, "IN10", plan_status="Capacity check"),
            Line("6721-0350", 300, 57800, "IN10", plan_status="Capacity check"),
            Line("502-11-52E", 300, 43200, "IN10", plan_status="Capacity check")],
           bids=[("Stryker India", 1.0, None, "Y"), ("Zimmer Biomet India", 0.0, None, "Y"), ("Meril Life Sciences", 0.0, None, "Y")],
           legacy=("Medium", "Anil Mehta (BH Joint Replacement)", "2026-11-02", "Long-dated, price risk"),
           remarks="Financial bid opening 18-Dec-2026"),
    Tender("TND-2026-0017", "Bokaro General Hospital (SAIL)", "PSU", "Bokaro", "Jharkhand", "East", 110117, "GEM",
           "GEM/2026/B/5711093", "ICU beds", "MEDICAL", False, None, "2026-06-10", "2026-06-30", "COMPLETED", "ONE_TIME", 45,
           "Arindam Ghosh", "Sneha Banerjee",
           [Line("3009-000-001", 20, 695000, "IN40", [done(20, "K")])],
           bids=[("Stryker India", 1.0, 1, "Y"), ("Midmark India", 1.021, 2, "Y")],
           legacy=("Low", "Meera Krishnan (BH Medical)", "2026-07-15", "PSU, small"),
           po=("BGH/MM/2026/1150", "2026-07-20"), order_no=712402, order_date="2026-07-22", required_by="2026-09-03",
           shipments={"K": Ship("TCI Express", "ROAD", "TCI7701234", "2026-08-25", "2026-08-30", 50, "2026-08-29", 2600)},
           bid_open="2026-07-10"),
    Tender("TND-2026-0018", "AIIMS Bhubaneswar", "AIIMS (Autonomous)", "Bhubaneswar", "Odisha", "East", 110118, "CPPP",
           "2026_AIIMS_866502_1", "Trauma and extremities implants", "TRAUMA", False, None, "2026-07-01", "2026-07-30",
           "IN_FULFILMENT", "RATE_CONTRACT_1Y", 60, "Arindam Ghosh", "Sneha Banerjee",
           [Line("3135-0-380", 150, 31800, "IN40", [done(100, "L"), SO(50, "open_soft")]),
            Line("1825-1036S", 100, 27700, "IN40", [done(100, "L")]),
            Line("437510", 80, 23600, "IN40", [done(40, "M"), SO(40, "backorder")], plan_status="Partially available")],
           bids=[("Stryker India", 1.0, 1, "Y"), ("Meril Life Sciences", 1.019, 2, "Y"), ("Auxein Medical", 1.034, 3, "Y")],
           legacy=("High", "Suresh Pillai (BH Trauma)", "2026-09-28", "AIIMS - eastern reference"),
           tracker_supplied=200, tracker_updated="2026-11-18", tracker_remarks="Updated till 18-Nov dispatch",
           po=("AIIMS-BBS/PUR/2026/2004", "2026-10-01"), order_no=712425, order_date="2026-10-03", required_by="2026-11-30",
           shipments={"L": Ship("Safexpress", "ROAD", "SX44097720", "2026-10-22", "2026-10-27", 50, "2026-10-26", 240),
                      "M": Ship("Safexpress", "ROAD", "SX44113302", "2026-11-12", "2026-11-17", 50, "2026-11-16", 60)},
           bid_open="2026-09-10"),
    Tender("TND-2026-0019", "SSKM Hospital (IPGME&R), Kolkata", "State Govt Hospital", "Kolkata", "West Bengal", "East",
           110119, "STATE_PORTAL", "WBHFW/IPGMER/2026/552", "Spinal implants for the neurosurgery department", "SPINE", False,
           None, "2026-08-18", "2026-09-20", "LOST", "ONE_TIME", 45, "Arindam Ghosh", "Sneha Banerjee",
           [Line("48771010", 20, 184000, "IN40"), Line("48482545", 200, 14000, "IN40")],
           bids=[("Medtronic India", 0.951, 1, "Y"), ("Stryker India", 1.0, 2, "Y")],
           legacy=("Medium", "Pooja Arora (BH Spine)", "2026-09-15", "State teaching hospital"), bid_open="2026-10-30"),
    Tender("TND-2026-0020", "Telangana State Medical Services & Infrastructure Development Corporation (TSMSIDC)",
           "State Govt Corp", "Hyderabad", "Telangana", "South", 110120, "STATE_PORTAL", "TSMSIDC/EQP/2026/0815",
           "4K endoscopy towers for teaching hospitals", "ENDO", False, None, "2026-11-25", "2026-12-15", "IDENTIFIED",
           "ONE_TIME", 60, "Harish Gowda", "Divya Iyer",
           [Line("1688-010-000", 6, 4800000, "IN60", plan_status=None), Line("0220-230-300", 6, 950000, "IN60", plan_status=None)],
           remarks="Pre-bid meeting held 02-Dec; bid due 15-Dec"),
    Tender("TND-2026-0021", "INHS Asvini, Mumbai", "Defence (Navy)", "Mumbai", "Maharashtra", "West", 110121, "GEM",
           "GEM/2026/B/5960418", "Arthroscopy console and power tools", "ENDO", False, None, "2026-10-05", "2026-11-04",
           "FIN_EVAL", "ONE_TIME", 30, "Aditya Joshi", "Farah Shaikh",
           [Line("0475-100-000", 2, 1780000, "IN20"), Line("7208-000-000", 2, 670000, "IN20")],
           bids=[("Stryker India", 1.0, None, "Y"), ("Arthrex India", 0.0, None, "Y")],
           legacy=("Medium", "Vikram Sethi (BH Endoscopy)", "2026-11-03", "Navy hospital")),
    Tender("TND-2026-0022", "Dr. Ram Manohar Lohia Hospital, New Delhi", "Central Govt", "New Delhi", "Delhi", "North", 110122,
           "CPPP", "2026_MOHFW_871190_1", "Neurovascular flow diverters and coils", "NEURO", False, None, "2026-08-25",
           "2026-09-18", "IN_FULFILMENT", "ONE_TIME", 45, "Rohit Malhotra", "Kavita Rao",
           [Line("SFD-4020", 6, 642000, "IN10", [done(6, "N")]),
            Line("TGT360-3-6", 80, 47100, "IN10", [done(50, "O"), SO(30, "open_hard")])],
           bids=[("Stryker India", 1.0, 1, "Y"), ("Penumbra India", 1.037, 2, "Y")],
           legacy=("High", "Kiran Desai (BH Neurovascular)", "2026-10-09", "Central hospital neuro"),
           po=("RMLH/PUR/2026/4410", "2026-10-12"), order_no=712435, order_date="2026-10-13", required_by="2026-11-26",
           shipments={"N": Ship("Blue Dart", "AIR", "BD58150022", "2026-11-02", "2026-11-04", 50, "2026-11-04", 12),
                      "O": Ship("Blue Dart", "AIR", "BD58201920", "2026-11-28", "2026-12-01", 40, None, 25)},
           bid_open="2026-10-02"),
    Tender("TND-2026-0023", "Max Super Speciality Hospital, Saket", "Pvt Hospital Chain", "New Delhi", "Delhi", "North",
           110123, "PRIVATE_RFQ", "MAX/ORTHO/2026/1182", "Total knee implants for Mako cases", "JR", False, None, "2026-10-01",
           "2026-10-20", "IN_FULFILMENT", "ONE_TIME", 30, "Rohit Malhotra", "Kavita Rao",
           [Line("6541-4-605", 60, 41500, "IN10", [done(20, "P"), SO(40, "backorder")], plan_status="Stock awaited"),
            Line("5521-B-500", 60, 24800, "IN10", [done(20, "P"), SO(40, "open_soft")]),
            Line("5532-G-512", 60, 9400, "IN10", [done(20, "P"), SO(40, "open_soft")])],
           bids=[("Stryker India", 1.0, 1, "Y"), ("Smith+Nephew India", 1.024, 2, "Y")],
           legacy=("Medium", "Anil Mehta (BH Joint Replacement)", "2026-11-03", "Private Mako account"),
           po=("MAX/PO/2026/58811", "2026-11-05"), order_no=712446, order_date="2026-11-06", required_by="2026-12-06",
           shipments={"P": Ship("Blue Dart", "AIR", "BD58188740", "2026-11-20", "2026-11-22", 50, "2026-11-22", 30)},
           bid_open="2026-10-28"),
    Tender("TND-2026-0024", "Maharashtra Medical Goods Procurement Authority (MMGPA)", "State Govt Corp", "Mumbai",
           "Maharashtra", "West", 110124, "STATE_PORTAL", "MMGPA/ORTH/2026/0340", "Trauma implants for state hospitals",
           "TRAUMA", False, None, "2026-11-28", "2026-12-29", "IDENTIFIED", "RATE_CONTRACT_1Y", 60, "Aditya Joshi",
           "Farah Shaikh",
           [Line("3135-0-380", 500, 31000, "IN20"), Line("437510", 300, 23000, "IN20")],
           remarks="Corrigendum 1 issued 05-Dec"),
    # ---- S8: Delhivery shipment without carrier integration
    Tender("TND-2026-0025", "AIIMS Rishikesh", "Central Govt - Autonomous (AIIMS)", "Rishikesh", "Uttarakhand", "North",
           110125, "GEM", "GEM/2026/B/5841150", "ICU beds and stretchers for the trauma centre", "MEDICAL", False, None,
           "2026-08-15", "2026-09-10", "IN_FULFILMENT", "ONE_TIME", 45, "Neeraj Bansal", "Kavita Rao",
           [Line("3009-000-001", 25, 705000, "IN10", [done(25, "Q")]),
            Line("1115-000-001", 10, 409000, "IN10", [done(10, "R")])],
           bids=[("Stryker India", 1.0, 1, "Y"), ("Hill-Rom (Baxter) India", 1.051, 2, "Y")],
           legacy=("High", "Meera Krishnan (BH Medical)", "2026-10-24", "AIIMS trauma centre"),
           po=("AIIMS-RKS/2026/3391", "2026-10-28"), order_no=712444, order_date="2026-10-29", required_by="2026-12-12",
           shipments={"Q": Ship("Delhivery", "ROAD", "DLV1209988731", "2026-11-24", "2026-11-30", 30, None, 3250),
                      "R": Ship("TCI Express", "ROAD", "TCI7782955", "2026-11-10", "2026-11-14", 50, "2026-11-13", 900)},
           bid_open="2026-10-15"),
    Tender("TND-2026-0026", "Central Hospital Dhanbad (BCCL, Coal India)", "PSU", "Dhanbad", "Jharkhand", "East", 110126,
           "GEM", "GEM/2026/B/5977705", "Orthopaedic power tools", "INSTRUMENTS", False, None, "2026-11-01", "2026-11-28",
           "BID_SUBMITTED", "ONE_TIME", 30, "Arindam Ghosh", "Sneha Banerjee",
           [Line("7208-000-000", 4, 668000, "IN40"), Line("5400-050-000", 2, 508000, "IN40")],
           bids=[("Stryker India", 1.0, None, "Y"), ("De Soutter Medical", 0.0, None, "Y")]),
    Tender("TND-2026-0027", "Narayana Health, Bengaluru", "Private", "Bengaluru", "Karnataka", "South", 110127,
           "PRIVATE_RFQ", "NH/NEURO/2026/0611", "Detachable coils - annual requirement", "NEURO", False, None, "2026-11-10",
           "2026-11-30", "TECH_EVAL", "RATE_CONTRACT_1Y", 30, "Harish Gowda", "Divya Iyer",
           [Line("TGT360-3-6", 100, 46000, "IN50")],
           bids=[("Stryker India", 1.0, None, "Y"), ("MicroVention (Terumo) India", 0.0, None, "Y")]),
    Tender("TND-2026-0028", "Govt Medical College & Hospital, Chandigarh (GMCH-32)", "State Govt (UT) Hospital",
           "Chandigarh", "Chandigarh", "North", 110128, "STATE_PORTAL", "GMCH/PUR/2026/0921", "Hip implants", "JR", False,
           None, "2026-09-05", "2026-10-05", "CANCELLED", "ONE_TIME", 45, "Rohit Malhotra", "Kavita Rao",
           [Line("6721-0350", 50, 58200, "IN10"), Line("502-11-52E", 50, 43800, "IN10")],
           legacy=("Low", "Anil Mehta (BH Joint Replacement)", "2026-09-30", "Tender cancelled - retender expected"),
           remarks="Cancelled by buyer on 22-Oct - specification revision"),
    Tender("TND-2026-0029", "ESIC Medical College & Hospital, Joka, Kolkata", "ESIC", "Kolkata", "West Bengal", "East", 110129,
           "GEM", "GEM/2026/B/5702210", "Transport stretchers", "MEDICAL", False, None, "2026-06-01", "2026-06-22",
           "COMPLETED", "ONE_TIME", 30, "Arindam Ghosh", "Sneha Banerjee",
           [Line("1115-000-001", 12, 402000, "IN40", [done(12, "S")])],
           bids=[("Stryker India", 1.0, 1, "Y"), ("Ferno India", 1.044, 2, "Y")],
           legacy=("Low", "Meera Krishnan (BH Medical)", "2026-07-28", "ESIC small"),
           po=("ESIC-JOKA/2026/0818", "2026-08-01"), order_no=712403, order_date="2026-08-02", required_by="2026-08-31",
           shipments={"S": Ship("Gati", "ROAD", "GT90180042", "2026-08-28", "2026-09-01", 50, "2026-08-31", 1100)},
           bid_open="2026-07-12"),
    Tender("TND-2026-0030", "Andhra Pradesh Medical Services & Infrastructure Development Corporation (APMSIDC)",
           "State Govt Corp", "Mangalagiri", "Andhra Pradesh", "South", 110130, "STATE_PORTAL", "APMSIDC/NEU/2026/0207",
           "Flow diverters for state neuro centres", "NEURO", False, None, "2026-12-01", "2027-01-08", "IDENTIFIED",
           "ONE_TIME", 45, "Senthil Kumar", "Divya Iyer",
           [Line("SFD-4020", 12, 630000, "IN30")]),
]

# Inventory spec: (sku, branch) -> lots [(lot, on_hand, lot_status, location, bin, last_receipt)] + extras.
# lot_status ' ' = approved; 'H' = quality hold. Non-tender commitments (other trade orders) are added on top of the
# commitments derived from the tender sales-order lines above.
INVENTORY: dict[tuple[str, str], dict] = {
    ("6541-4-605", "IN10"): {"lots": [("L24A101", 40, " ", "A-01-03", "P", "2026-12-05"), ("L24A117", 30, " ", "A-01-04", "S", "2026-12-05")], "other_hard": 20},
    ("6541-4-605", "IN20"): {"lots": [("L24B033", 50, " ", "B-02-11", "P", "2026-11-14")], "other_hard": 5},
    ("6541-4-605", "IN30"): {"lots": [("L24C150", 12, " ", "C-01-02", "P", "2026-10-30")]},
    ("6541-4-605", "IN50"): {"lots": [("L24C210", 18, " ", "E-01-01", "P", "2026-11-10")]},
    ("5521-B-500", "IN10"): {"lots": [("L24A140", 170, " ", "A-01-07", "P", "2026-11-28")]},
    ("5521-B-500", "IN50"): {"lots": [("L24C211", 20, " ", "E-01-02", "P", "2026-11-10")]},
    ("5532-G-512", "IN10"): {"lots": [("L24A162", 220, " ", "A-01-09", "P", "2026-11-28")]},
    ("5532-G-512", "IN50"): {"lots": [("L24C212", 25, " ", "E-01-03", "P", "2026-11-10")]},
    ("6721-0350", "IN10"): {"lots": [("L25H101", 35, " ", "A-03-01", "P", "2026-11-02")]},
    ("6721-0350", "IN20"): {"lots": [("L25H140", 20, " ", "B-03-04", "P", "2026-10-21")]},
    ("502-11-52E", "IN10"): {"lots": [("L25H007", 20, "H", "Q-00-01", "S", "2026-11-26"), ("L25H002", 6, " ", "A-03-05", "P", "2026-09-19")]},
    ("MAKO-TKA-SYS", "IN10"): {"lots": [("SN-MK-0412", 0, " ", "CAP-01", "P", "2026-10-02")]},
    ("3135-0-380", "IN30"): {"lots": [("L24T305", 380, " ", "C-02-01", "P", "2026-09-28")]},
    ("3135-0-380", "IN40"): {"lots": [("L24T322", 60, " ", "D-01-01", "P", "2026-10-30")]},
    ("3135-0-380", "IN10"): {"lots": [("L24T330", 40, " ", "A-04-02", "P", "2026-11-12")], "other_hard": 8},
    ("1825-1036S", "IN10"): {"lots": [("L24T410", 90, " ", "A-04-05", "P", "2026-11-12")]},
    ("1825-1036S", "IN40"): {"lots": [("L24T415", 30, " ", "D-01-03", "P", "2026-10-30")]},
    ("437510", "IN40"): {"lots": [("L24P051", 25, " ", "D-02-01", "P", "2026-11-20")]},
    ("437510", "IN10"): {"lots": [("L24P044", 60, " ", "A-05-01", "P", "2026-11-12")]},
    ("5605012", "IN10"): {"lots": [("L24P090", 0, " ", "A-05-04", "P", "2026-08-30")], "on_po": 100},
    ("5605012", "IN40"): {"lots": [("L24P093", 4, " ", "D-02-04", "P", "2026-09-15")]},
    ("48771010", "IN10"): {"lots": [("L25S011", 24, " ", "A-06-01", "P", "2026-12-04")], "other_hard": 4, "on_po": 50},
    ("48771010", "IN20"): {"lots": [("L25S015", 6, " ", "B-06-01", "P", "2026-11-22")]},
    ("48482545", "IN10"): {"lots": [("L25S102", 650, " ", "A-06-04", "P", "2026-11-30")]},
    ("SFD-4020", "IN10"): {"lots": [("L25N020", 8, " ", "A-07-01", "P", "2026-11-18")]},
    ("SFD-4020", "IN30"): {"lots": [("L25N022", 4, " ", "C-03-01", "P", "2026-11-25")]},
    ("TGT360-3-6", "IN10"): {"lots": [("L25N140", 120, " ", "A-07-03", "P", "2026-11-18")]},
    ("TGT360-3-6", "IN30"): {"lots": [("L25N141", 40, " ", "C-03-02", "P", "2026-11-25")]},
    ("1688-010-000", "IN10"): {"lots": [("SN-4K-2231", 2, " ", "CAP-02", "P", "2026-11-08")]},
    ("0220-230-300", "IN10"): {"lots": [("SN-L11-0918", 5, " ", "CAP-03", "P", "2026-11-08")]},
    ("0475-100-000", "IN20"): {"lots": [("SN-CF2-0310", 3, " ", "CAP-B1", "P", "2026-10-15")]},
    ("0475-100-000", "IN30"): {"lots": [("SN-CF2-0322", 2, " ", "CAP-C1", "P", "2026-10-22")]},
    ("3009-000-001", "IN30"): {"lots": [("SN-PC-7710", 12, " ", "BAY-C2", "P", "2026-11-05")]},
    ("3009-000-001", "IN10"): {"lots": [("SN-PC-7702", 6, " ", "BAY-A4", "P", "2026-11-01")]},
    ("1115-000-001", "IN20"): {"lots": [("SN-PR-5521", 8, " ", "BAY-B1", "P", "2026-11-12")]},
    ("1115-000-001", "IN30"): {"lots": [("SN-PR-5530", 6, " ", "BAY-C3", "P", "2026-11-05")]},
    ("1115-000-001", "IN40"): {"lots": [("SN-PR-5508", 4, " ", "BAY-D1", "P", "2026-09-20")]},
    ("6506-000-001", "IN20"): {"lots": [("SN-PPX-0219", 6, " ", "BAY-B2", "P", "2026-11-12")], "on_po": 4},
    ("7208-000-000", "IN50"): {"lots": [("SN-S8-1104", 4, " ", "CAP-E1", "P", "2026-10-12")]},
    ("7208-000-000", "IN10"): {"lots": [("SN-S8-1110", 3, " ", "CAP-A5", "P", "2026-10-12")]},
    ("5400-050-000", "IN50"): {"lots": [("SN-C2-0450", 2, " ", "CAP-E2", "P", "2026-10-12")]},
}


# ------------------------------------------------------------------------------------------------- builders

def _value_lakh(t: Tender) -> float:
    return round(sum(l.qty * l.price for l in t.lines) / 1e5, 2)


def _emd_lakh(t: Tender) -> float:
    return round(min(_value_lakh(t) * 0.02, 50.0), 2)          # EMD ~2 % capped at 50 lakh


def tender_header_rows() -> list[dict]:
    rows = []
    for t in TENDERS:
        rows.append({
            "tender_id": t.tid, "tender_ref_no": t.ref, "portal": t.portal, "buyer_name": t.buyer,
            "buyer_type_raw": t.buyer_type_raw, "buyer_city": t.city, "buyer_state": t.state, "region": t.region,
            "jde_an8": t.an8, "tender_title": t.title, "franchise_code": t.franchise,
            "strategic_flag": "Y" if t.strategic else "N", "strategic_reason": t.strategic_reason,
            "publish_date": excel_date(D(t.publish)), "bid_due_date": excel_date(D(t.bid_due)),
            "bid_open_date": excel_date(D(t.bid_open)) if t.bid_open else None,
            "estimated_value_lakh": _value_lakh(t), "emd_lakh": _emd_lakh(t), "contract_type": t.contract,
            "delivery_period_days": t.delivery_days, "tender_stage": t.stage,
            "po_number": t.po[0] if t.po else None, "po_date": excel_date(D(t.po[1])) if t.po else None,
            "required_by_date": excel_date(D(t.required_by)) if t.required_by else None,
            "sales_owner": t.sales_owner, "tender_ops_owner": t.ops_owner, "remarks": t.remarks,
            "last_updated": excel_date(DATA_AS_OF),
        })
    return rows


def tender_line_rows() -> list[dict]:
    rows = []
    for t in TENDERS:
        req = D(t.required_by) if t.required_by else D(t.bid_due) + dt.timedelta(days=t.delivery_days + 30)
        for i, l in enumerate(t.lines, start=1):
            s = SKU[l.sku]
            rows.append({
                "tender_id": t.tid, "boq_line_no": i, "item_number": l.sku,
                "boq_item_description": l.boq_text or s[2], "requested_qty": l.qty, "uom": "EA",
                "quoted_unit_price_inr": float(l.price), "line_value_inr": float(l.qty * l.price),
                "required_by_date": excel_date(req),
            })
    return rows


def bid_rows() -> list[dict]:
    rows = []
    n = 0
    for t in TENDERS:
        ours = sum(l.qty * l.price for l in t.lines)
        for bidder, factor, rank, tech in t.bids:
            n += 1
            value = round(ours * factor, -2) if factor else None
            rows.append({
                "bid_id": f"BID-{n:04d}", "tender_id": t.tid, "bidder_name": bidder,
                "is_stryker": "Y" if bidder == "Stryker India" else "N",
                "quoted_total_inr": value if (rank is not None or bidder == "Stryker India") else None,
                "rank_label": f"L{rank}" if rank else None, "technically_qualified": tech,
                "bid_opened_on": excel_date(D(t.bid_open)) if (t.bid_open and rank) else None,
                "source_sheet": "L1 Bids",
            })
    return rows


def priority_rows() -> list[dict]:
    rows = []
    for t in TENDERS:
        if t.legacy:
            label, by, on, why = t.legacy
            rows.append({"tender_id": t.tid, "finalized_priority": label, "finalized_by": by,
                         "finalized_on": excel_date(D(on)), "basis_remarks": why})
    return rows


def _shipped(l: Line) -> int:
    return sum(s.qty for s in l.so if s.kind == "shipped")


def workbook_rows() -> list[dict]:
    rows = []
    n = 0
    planners = {"North": "Neha Gupta", "South": "Arjun Reddy", "East": "Sneha Banerjee", "West": "Farah Shaikh"}
    for t in TENDERS:
        if t.stage in ("IDENTIFIED", "CANCELLED"):
            continue
        for l in t.lines:
            n += 1
            shipped = _shipped(l)
            if l.plan_status:
                status = l.plan_status
            elif t.stage in ("COMPLETED",) or shipped >= l.qty:
                status = "Dispatched"
            elif t.stage in ("LOST",):
                status = "Bid lost - release"
            elif t.stage in ("BID_SUBMITTED", "TECH_EVAL", "FIN_EVAL"):
                status = "Bid planning"
            else:
                status = "Allocated"
            rows.append({
                "workbook_row_id": f"WB-{n:03d}", "tender_id": t.tid, "item_number": l.sku, "requested_qty": l.qty,
                "planned_qty": l.qty if t.stage != "LOST" else l.qty,
                "planned_source_branch": l.branch, "planned_dispatch_date": excel_date(
                    D(t.required_by) - dt.timedelta(days=7)) if t.required_by else None,
                "plan_status": status, "import_indent_eta": excel_date(D(l.eta)) if l.eta else None,
                "demand_planner": planners[t.region],
                "remarks": "Tender lost - planned quantity to be released" if t.stage == "LOST" else None,
            })
    return rows


def tracker_rows() -> list[dict]:
    rows = []
    n = 0
    for t in TENDERS:
        if t.stage not in ("AWARDED", "IN_FULFILMENT", "COMPLETED"):
            continue
        n += 1
        req = sum(l.qty for l in t.lines)
        jde_shipped = sum(_shipped(l) for l in t.lines)
        supplied = t.tracker_supplied if t.tracker_supplied is not None else jde_shipped
        uninvoiced = any(not s.invoiced for l in t.lines for s in l.so if s.kind == "shipped")
        ship_dates = [D(sh.ship) for sh in t.shipments.values()]
        rows.append({
            "tracker_row_id": f"TRK-{n:03d}", "tender_id": t.tid, "total_requested_qty": req,
            "total_supplied_qty": supplied, "supply_pct": round(100.0 * supplied / req, 1) if req else 0.0,
            "last_dispatch_date": excel_date(max(ship_dates)) if ship_dates else None,
            "invoice_status": ("Pending" if not jde_shipped else "Partially invoiced" if uninvoiced else
                               "All invoiced" if supplied >= req else "Invoiced to date"),
            "tracker_remarks": t.tracker_remarks, "updated_by": t.ops_owner,
            "updated_on": excel_date(D(t.tracker_updated)) if t.tracker_updated else excel_date(
                max(ship_dates) if ship_dates else D(t.po[1]) if t.po else DATA_AS_OF),
        })
    return rows


def item_master_rows() -> list[dict]:
    return [{"IMITM": s[0], "IMLITM": s[1], "IMAITM": f"STK-{s[0]}", "IMDSC1": s[2][:30], "IMDSC2": s[2][30:60] or None,
             "IMSRP1": s[3], "IMSRP2": s[4].upper()[:3], "IMUOM1": "EA", "IMSTKT": "S", "IMGLPT": "IN30" if s[6] else "IN40",
             "IMLNTY": "S", "IMLOTS": "1" if s[6] else "0", "IMUPRC": float(s[5])} for s in SKUS]


def _so_lines() -> list[dict]:
    """Flatten every tender SO spec into F4211-shaped rows (also used for inventory commitments)."""
    out = []
    for t in TENDERS:
        if not t.order_no:
            continue
        for li, l in enumerate(t.lines, start=1):
            for si, s in enumerate(l.so):
                out.append({"t": t, "line": l, "boq": li, "so": s, "lnid": li * 1000 + si})
    return out


STATUS = {  # kind -> (last status, next status)
    "shipped_invoiced": (580, 620), "shipped_uninvoiced": (560, 580), "open_soft": (520, 540),
    "open_hard": (540, 560), "backorder": (520, 540), "reservation": (520, 540), "closed": (620, 999),
}


def sales_order_rows() -> list[dict]:
    rows = []
    for x in _so_lines():
        t, l, s = x["t"], x["line"], x["so"]
        sku = SKU[l.sku]
        shipped = s.qty if s.kind == "shipped" else 0
        bo = s.qty if s.kind == "backorder" else 0
        ship = t.shipments.get(s.ship) if s.ship else None
        if s.kind == "shipped":
            key = ("closed" if t.stage == "COMPLETED" else "shipped_invoiced") if s.invoiced else "shipped_uninvoiced"
        else:
            key = s.kind
        last, nxt = STATUS[key]
        inv_no = _invoice_no(t, s.ship) if (s.kind == "shipped" and s.invoiced) else 0
        order_date = D(t.order_date) if t.order_date else DATA_AS_OF
        promised = D(t.required_by) if t.required_by else order_date + dt.timedelta(days=t.delivery_days)
        rows.append({
            "SDKCOO": KCOO, "SDDOCO": t.order_no, "SDDCTO": t.order_type, "SDLNID": x["lnid"], "SDMCU": mcu(l.branch),
            "SDAN8": t.an8, "SDSHAN": t.an8, "SDITM": sku[0], "SDLITM": l.sku, "SDDSC1": sku[2][:30], "SDUOM": "EA",
            "SDUORG": s.qty, "SDSOQS": shipped, "SDSOBK": bo, "SDSOCN": 0, "SDUPRC": float(l.price),
            "SDAEXP": float(l.price * s.qty), "SDTRDJ": jde(order_date), "SDDRQJ": jde(promised),
            "SDPDDJ": jde(promised), "SDADDJ": jde(D(ship.ship)) if ship else 0,
            "SDIVD": jde(D(ship.ship)) if inv_no else 0, "SDDOC": inv_no, "SDDCT": "RI" if inv_no else None,
            "SDLTTR": str(last), "SDNXTR": str(nxt), "SDVR01": t.tid, "SDVR02": (t.po[0] if t.po else t.ref)[:25],
            "SDSHPN": _shipment_no(t, s.ship) if ship else 0, "SDLNTY": "S",
        })
    return rows


def _ship_keys() -> list[tuple[Tender, str]]:
    return [(t, k) for t in TENDERS for k in t.shipments]


def _shipment_no(t: Tender, key: str) -> int:
    return 5033100 + [x for x in range(len(_ship_keys()))][_ship_keys().index((t, key))] + 1


def _invoice_keys() -> list[tuple[Tender, str]]:
    keys = []
    for t, k in _ship_keys():
        lines = [s for l in t.lines for s in l.so if s.kind == "shipped" and s.ship == k]
        if any(s.invoiced for s in lines):
            keys.append((t, k))
    return keys


def _invoice_no(t: Tender, key: str | None) -> int:
    return 26110000 + _invoice_keys().index((t, key)) + 1


def invoice_rows() -> list[dict]:
    rows = []
    for t, k in _invoice_keys():
        ship = t.shipments[k]
        gross = sum(l.price * s.qty for l in t.lines for s in l.so if s.kind == "shipped" and s.ship == k and s.invoiced)
        inv_date = D(ship.ship)
        due = inv_date + dt.timedelta(days=45 if t.buyer_type_raw.startswith(("Pvt", "Private")) else 60)
        paid = (DATA_AS_OF - inv_date).days > 50
        rows.append({
            "RPKCO": KCOO, "RPDOC": _invoice_no(t, k), "RPDCT": "RI", "RPSFX": "001", "RPAN8": t.an8,
            "RPDIVJ": jde(inv_date), "RPDDJ": jde(due), "RPAG": float(gross), "RPAAP": 0.0 if paid else float(gross),
            "RPPST": "P" if paid else "A", "RPSDOC": t.order_no, "RPSDCT": t.order_type, "RPVR01": t.tid, "RPCRCD": "INR",
        })
    return rows


def shipment_rows() -> list[dict]:
    rows = []
    for t, k in _ship_keys():
        s = t.shipments[k]
        branch = t.lines[0].branch
        rows.append({
            "XHSHPN": _shipment_no(t, k), "XHMCU": mcu(branch), "XHAN8": t.an8, "XHSHAN": t.an8,
            "XHSSTS": str(s.status), "XHCARS": CARRIER_ID[s.carrier], "XHMOT": s.mode, "XHVR01": s.awb,
            "XHPPDJ": jde(D(s.ship)), "XHPDDJ": jde(D(s.promised)), "XHADDJ": jde(D(s.ship)),
            "XHDLDJ": jde(D(s.delivered)) if s.delivered else 0, "XHWGTS": float(s.weight), "XHWTUM": "KG",
            "XHDOCO": t.order_no,
        })
    return rows


def item_location_rows() -> list[dict]:
    # commitments from open tender SO lines (soft: entered/reservation, hard: picked)
    soft: dict[tuple[str, str], int] = {}
    hard: dict[tuple[str, str], int] = {}
    for x in _so_lines():
        key = (x["line"].sku, x["line"].branch)
        if x["so"].kind in ("open_soft", "reservation"):
            soft[key] = soft.get(key, 0) + x["so"].qty
        elif x["so"].kind == "open_hard":
            hard[key] = hard.get(key, 0) + x["so"].qty
    rows = []
    for (sku_code, branch), spec in INVENTORY.items():
        sku = SKU[sku_code]
        lots = spec["lots"]
        h_left = hard.get((sku_code, branch), 0) + spec.get("other_hard", 0)
        s_left = soft.get((sku_code, branch), 0)
        for i, (lot, qty, status, loc, pbin, rcpt) in enumerate(lots):
            # hard commitments sit on approved lots (lot level); soft commitments on the primary bin row
            take_h = min(h_left, qty) if status == " " else 0
            h_left -= take_h
            take_s = 0
            if pbin == "P" and status == " ":
                take_s = min(s_left, qty - take_h)
                s_left -= take_s
            rows.append({
                "LIITM": sku[0], "LILITM": sku_code, "LIMCU": mcu(branch), "LILOCN": loc, "LILOTN": lot,
                "LIPBIN": pbin, "LIGLPT": "IN30" if sku[6] else "IN40", "LILOTS": status, "LIPQOH": qty,
                "LIHCOM": take_h, "LIPCOM": take_s, "LIFCOM": 0, "LIQOWO": 0,
                "LIPREQ": spec.get("on_po", 0) if i == 0 else 0, "LIQTTR": 0, "LIQTIN": qty if status == "H" else 0,
                "LILRCJ": jde(D(rcpt)), "LIUPMJ": jde(DATA_AS_OF), "LITDAY": 61500, "LIUSER": "JDEINT",
            })
        if h_left or s_left:
            raise ValueError(f"inventory spec for {sku_code}@{branch} cannot hold its commitments "
                             f"(hard left {h_left}, soft left {s_left})")
    return rows


def generate() -> dict[str, list[dict]]:
    """All bronze tables (deterministic)."""
    out = {
        "bronze_base_tender_header": tender_header_rows(),
        "bronze_base_tender_lines": tender_line_rows(),
        "bronze_l1_bids": bid_rows(),
        "bronze_finalized_tender_priority": priority_rows(),
        "bronze_demand_fulfilment_workbook": workbook_rows(),
        "bronze_tender_fulfilment_tracker": tracker_rows(),
        "bronze_jde_f4101_item_master": item_master_rows(),
        "bronze_jde_f41021_item_location": item_location_rows(),
        "bronze_jde_f4211_sales_order_detail": sales_order_rows(),
        "bronze_jde_f03b11_customer_ledger": invoice_rows(),
        "bronze_jde_f4215_shipment_header": shipment_rows(),
    }
    for name, rows in out.items():
        if not 1 <= len(rows) <= MAX_ROWS:
            raise ValueError(f"{name} has {len(rows)} rows (allowed 1..{MAX_ROWS})")
    return out


if __name__ == "__main__":  # pragma: no cover
    for name, rows in generate().items():
        print(f"{name:42s} {len(rows):4d}")
