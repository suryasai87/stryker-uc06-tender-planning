// Test fixtures built from the shipped gold snapshot (app/backend/data/snapshot) — demo facts of CONTRACT.md §6.
import type { DashboardView } from "../../../lib/types";

export const DASHBOARD: DashboardView = {
  "kpis": {
    "pipeline_value_inr": 163028000.0,
    "awarded_value_inr": 244285000.0,
    "win_rate_pct": 85.7,
    "fulfilment_pct": 44.0,
    "fulfilment_value_pct": 61.4,
    "shortage_lines": 11,
    "short_qty": 259,
    "overdue_decisions": 4,
    "escalated_decisions": 1,
    "delayed_shipments": 3,
    "uninvoiced_lines": 1,
    "pending_approvals": 1,
    "active_tenders": 15
  },
  "by_stage": [
    {
      "stage": "IDENTIFIED",
      "label": "Identified",
      "count": 3,
      "value_inr": 64460000.0
    },
    {
      "stage": "BID_SUBMITTED",
      "label": "Bid submitted",
      "count": 2,
      "value_inr": 78568000.0
    },
    {
      "stage": "TECH_EVAL",
      "label": "Technical evaluation",
      "count": 2,
      "value_inr": 15100000.0
    },
    {
      "stage": "FIN_EVAL",
      "label": "Financial evaluation",
      "count": 1,
      "value_inr": 4900000.0
    },
    {
      "stage": "AWARDED",
      "label": "Awarded",
      "count": 4,
      "value_inr": 43530000.0
    },
    {
      "stage": "IN_FULFILMENT",
      "label": "In fulfilment",
      "count": 11,
      "value_inr": 171081000.0
    },
    {
      "stage": "COMPLETED",
      "label": "Completed",
      "count": 3,
      "value_inr": 29674000.0
    },
    {
      "stage": "LOST",
      "label": "Lost (L1)",
      "count": 3,
      "value_inr": 114920000.0
    },
    {
      "stage": "CANCELLED",
      "label": "Cancelled",
      "count": 1,
      "value_inr": 5100000.0
    }
  ],
  "by_govt_class": [
    {
      "govt_class": "CENTRAL_AUTONOMOUS",
      "label": "Central autonomous (AIIMS / INI)",
      "count": 5,
      "value_inr": 105845000.0,
      "awarded_value_inr": 105845000.0
    },
    {
      "govt_class": "CENTRAL_GOVT",
      "label": "Central government",
      "count": 3,
      "value_inr": 92650000.0,
      "awarded_value_inr": 17770000.0
    },
    {
      "govt_class": "DEFENCE",
      "label": "Defence (AFMS)",
      "count": 3,
      "value_inr": 41480000.0,
      "awarded_value_inr": 36580000.0
    },
    {
      "govt_class": "ESIC",
      "label": "ESIC",
      "count": 3,
      "value_inr": 14982000.0,
      "awarded_value_inr": 14982000.0
    },
    {
      "govt_class": "STATE_GOVT",
      "label": "State government",
      "count": 8,
      "value_inr": 194980000.0,
      "awarded_value_inr": 0
    },
    {
      "govt_class": "PSU",
      "label": "PSU",
      "count": 3,
      "value_inr": 19483000.0,
      "awarded_value_inr": 15795000.0
    },
    {
      "govt_class": "PRIVATE",
      "label": "Private",
      "count": 5,
      "value_inr": 57913000.0,
      "awarded_value_inr": 53313000.0
    }
  ],
  "priority_mix": [
    {
      "priority": "P1",
      "pending": 2,
      "decided": 3
    },
    {
      "priority": "P2",
      "pending": 3,
      "decided": 7
    },
    {
      "priority": "P3",
      "pending": 1,
      "decided": 7
    },
    {
      "priority": "P4",
      "pending": 2,
      "decided": 5
    }
  ],
  "fulfilment_by_tender": [
    {
      "tender_id": "TND-2026-0001",
      "buyer_name": "AIIMS New Delhi",
      "requested_qty": 541,
      "fulfilled_qty": 181,
      "fulfilment_pct": 33.5,
      "effective_priority": "P1"
    },
    {
      "tender_id": "TND-2026-0003",
      "buyer_name": "PGIMER Chandigarh",
      "requested_qty": 540,
      "fulfilled_qty": 0,
      "fulfilment_pct": 0.0,
      "effective_priority": "P1"
    },
    {
      "tender_id": "TND-2026-0004",
      "buyer_name": "Army Hospital (Research & Referral), Delhi Cantt",
      "requested_qty": 8,
      "fulfilled_qty": 8,
      "fulfilment_pct": 100.0,
      "effective_priority": "P1"
    },
    {
      "tender_id": "TND-2026-0005",
      "buyer_name": "ESIC Medical College & Hospital, Faridabad",
      "requested_qty": 260,
      "fulfilled_qty": 200,
      "fulfilment_pct": 76.9,
      "effective_priority": "P2"
    },
    {
      "tender_id": "TND-2026-0006",
      "buyer_name": "Safdarjung Hospital (MoHFW), New Delhi",
      "requested_qty": 200,
      "fulfilled_qty": 180,
      "fulfilment_pct": 90.0,
      "effective_priority": "P2"
    },
    {
      "tender_id": "TND-2026-0007",
      "buyer_name": "Apollo Hospitals Enterprise, Chennai",
      "requested_qty": 55,
      "fulfilled_qty": 50,
      "fulfilment_pct": 90.9,
      "effective_priority": "P3"
    },
    {
      "tender_id": "TND-2026-0009",
      "buyer_name": "Command Hospital (Southern Command), Pune",
      "requested_qty": 18,
      "fulfilled_qty": 0,
      "fulfilment_pct": 0.0,
      "effective_priority": "P2"
    },
    {
      "tender_id": "TND-2026-0011",
      "buyer_name": "JIPMER Puducherry",
      "requested_qty": 70,
      "fulfilled_qty": 0,
      "fulfilment_pct": 0.0,
      "effective_priority": "P2"
    },
    {
      "tender_id": "TND-2026-0013",
      "buyer_name": "ESIC Model Hospital, Rajajinagar, Bengaluru",
      "requested_qty": 120,
      "fulfilled_qty": 75,
      "fulfilment_pct": 62.5,
      "effective_priority": "P3"
    },
    {
      "tender_id": "TND-2026-0014",
      "buyer_name": "Fortis Memorial Research Institute, Gurugram",
      "requested_qty": 90,
      "fulfilled_qty": 0,
      "fulfilment_pct": 0.0,
      "effective_priority": "P3"
    },
    {
      "tender_id": "TND-2026-0015",
      "buyer_name": "Northern Railway Central Hospital, New Delhi",
      "requested_qty": 90,
      "fulfilled_qty": 70,
      "fulfilment_pct": 77.8,
      "effective_priority": "P3"
    },
    {
      "tender_id": "TND-2026-0018",
      "buyer_name": "AIIMS Bhubaneswar",
      "requested_qty": 330,
      "fulfilled_qty": 240,
      "fulfilment_pct": 72.7,
      "effective_priority": "P2"
    },
    {
      "tender_id": "TND-2026-0022",
      "buyer_name": "Dr. Ram Manohar Lohia Hospital, New Delhi",
      "requested_qty": 86,
      "fulfilled_qty": 56,
      "fulfilment_pct": 65.1,
      "effective_priority": "P2"
    },
    {
      "tender_id": "TND-2026-0023",
      "buyer_name": "Max Super Speciality Hospital, Saket",
      "requested_qty": 180,
      "fulfilled_qty": 60,
      "fulfilment_pct": 33.3,
      "effective_priority": "P4"
    },
    {
      "tender_id": "TND-2026-0025",
      "buyer_name": "AIIMS Rishikesh",
      "requested_qty": 35,
      "fulfilled_qty": 35,
      "fulfilment_pct": 100.0,
      "effective_priority": "P1"
    }
  ],
  "insights": [
    {
      "insight_id": "INS-SHORTAGE-TND-2026-0001-6541-4-605",
      "severity": "critical",
      "kind": "SHORTAGE",
      "title": "AIIMS New Delhi (P1) is 70 femoral #5 short at Gurugram",
      "detail": "Triathlon CR Femoral #5 Left: 120 pending, 50 free at IN10 after priority allocation; import ETA 28 Dec is after the 20 Dec required-by date.",
      "tender_id": "TND-2026-0001",
      "sku": "6541-4-605",
      "action_label": "Open tender",
      "link": "/tenders/TND-2026-0001",
      "metric": 70
    },
    {
      "insight_id": "INS-ESCALATED-TND-2026-0003",
      "severity": "critical",
      "kind": "ESCALATED_DECISION",
      "title": "PGIMER Chandigarh priority decision escalated",
      "detail": "Recommended P1 (strategic central autonomous) has waited 8 days for the Business Head; the 48 h escalation fired on 3 Dec.",
      "tender_id": "TND-2026-0003",
      "sku": null,
      "action_label": "Review priority",
      "link": "/priority",
      "metric": 180
    },
    {
      "insight_id": "INS-TRANSFER-6541-4-605-IN20-IN10",
      "severity": "high",
      "kind": "TRANSFER",
      "title": "Transfer 45 femoral #5 from Bhiwandi to Gurugram",
      "detail": "IN20 Bhiwandi DC holds 45 free units not needed by any tender; moving them closes most of the AIIMS New Delhi gap.",
      "tender_id": "TND-2026-0001",
      "sku": "6541-4-605",
      "action_label": "Plan transfer",
      "link": "/inventory?sku=6541-4-605",
      "metric": 45
    },
    {
      "insight_id": "INS-DELAYED-5033103",
      "severity": "high",
      "kind": "DELAYED_SHIPMENT",
      "title": "Army Hospital R&R shipment 11 days late",
      "detail": "Safexpress AWB SX44120987 promised 28 Nov is still in transit; 4K camera towers are invoiced but not delivered.",
      "tender_id": "TND-2026-0004",
      "sku": null,
      "action_label": "Trace order",
      "link": "/tenders/TND-2026-0004",
      "metric": 11
    },
    {
      "insight_id": "INS-RELEASE-TND-2026-0002",
      "severity": "high",
      "kind": "LOST_TENDER_RELEASE",
      "title": "Release 200 Gamma3 nails held for the lost TNMSC tender",
      "detail": "L1 went to Meril (+8.3 %), but reservation order 712428 still soft-commits 200 units at IN30 Chennai.",
      "tender_id": "TND-2026-0002",
      "sku": "3135-0-380",
      "action_label": "Open tender",
      "link": "/tenders/TND-2026-0002",
      "metric": 200
    },
    {
      "insight_id": "INS-INVOICE-712436-SO-2000",
      "severity": "medium",
      "kind": "INVOICE_PENDING",
      "title": "ESIC Faridabad line shipped 9 days ago, not invoiced",
      "detail": "T2 Tibial Nail 10x360mm: 80 units ship-confirmed 30 Nov with no invoice in F03B11.",
      "tender_id": "TND-2026-0005",
      "sku": "1825-1036S",
      "action_label": "Open trace",
      "link": "/fulfilment",
      "metric": 9
    },
    {
      "insight_id": "INS-DRIFT-TND-2026-0006",
      "severity": "medium",
      "kind": "TRACKER_DRIFT",
      "title": "Safdarjung legacy tracker says 100 %, JDE says 90 %",
      "detail": "The Summarized Tender Fulfilment Tracker is 10 pts ahead of shipments recorded in JDE.",
      "tender_id": "TND-2026-0006",
      "sku": null,
      "action_label": "Open tender",
      "link": "/tenders/TND-2026-0006",
      "metric": 10
    },
    {
      "insight_id": "INS-LEGACY-TND-2026-0016",
      "severity": "medium",
      "kind": "LEGACY_PRIORITY_MISMATCH",
      "title": "HITES rate contract: legacy sheet P3, engine P1",
      "detail": "Strategic central-government rate contract worth ₹7.49 Cr is ranked P3 in the Finalized Tender Priority sheet.",
      "tender_id": "TND-2026-0016",
      "sku": null,
      "action_label": "Open tender",
      "link": "/tenders/TND-2026-0016",
      "metric": null
    },
    {
      "insight_id": "INS-HOLD-TRIDENT-IN10",
      "severity": "medium",
      "kind": "QUALITY_HOLD",
      "title": "Trident shells on quality hold at Gurugram",
      "detail": "Held lots block stock needed for Safdarjung's remaining hip line.",
      "tender_id": "TND-2026-0006",
      "sku": null,
      "action_label": "View inventory",
      "link": "/inventory",
      "metric": null
    },
    {
      "insight_id": "INS-APPROVAL-MU-0002",
      "severity": "info",
      "kind": "APPROVAL_PENDING",
      "title": "MU-0002 awaits a checker",
      "detail": "Tender Ops asked to mark the AIIMS Rishikesh Delhivery shipment delivered (no carrier integration).",
      "tender_id": "TND-2026-0025",
      "sku": null,
      "action_label": "Review request",
      "link": "/approvals",
      "metric": null
    }
  ]
};
