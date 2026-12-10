// GET /api/admin fixture for the Admin & Roles tests.
import type { AdminView } from "../../../lib/types";
import { REFERENCE } from "../../how-it-works/__fixtures__/app";

const HOST = "https://fe-vm-hls-amer.cloud.databricks.com";

export const ADMIN_VIEW: AdminView = {
  grants: [
    { email: "anil.kapoor@stryker-demo.in", role: "BUSINESS_HEAD", granted_by: "priya.nair@stryker-demo.in", granted_at: "2026-12-01T09:30:00Z", reason: "Business Head for North and East government tenders" },
    { email: "rahul.mehta@stryker-demo.in", role: "PLANNING", granted_by: "priya.nair@stryker-demo.in", granted_at: "2026-12-01T09:32:00Z", reason: "Demand planning lead for Joint Replacement and Spine" },
    { email: "kavya.reddy@stryker-demo.in", role: "TENDER_OPS", granted_by: "priya.nair@stryker-demo.in", granted_at: "2026-12-01T09:35:00Z", reason: "Tender operations for central and defence portals" },
    { email: "arjun.singh@stryker-demo.in", role: "SALES", granted_by: "priya.nair@stryker-demo.in", granted_at: "2026-12-02T04:10:00Z", reason: "Key account manager for AIIMS and PGIMER" },
    { email: "meera.iyer@stryker-demo.in", role: "ADMIN", granted_by: "priya.nair@stryker-demo.in", granted_at: "2026-12-02T04:12:00Z", reason: "Second admin for the demo environment" },
  ],
  bootstrap_admins: [{ email: "priya.nair@stryker-demo.in", source: "deployer" }],
  audit: [
    { audit_id: 1, at: "2026-12-01T09:30:00Z", actor: "priya.nair@stryker-demo.in", action: "GRANT", email: "anil.kapoor@stryker-demo.in", role: "BUSINESS_HEAD", reason: "Business Head for North and East government tenders" },
    { audit_id: 2, at: "2026-12-01T09:32:00Z", actor: "priya.nair@stryker-demo.in", action: "GRANT", email: "rahul.mehta@stryker-demo.in", role: "PLANNING", reason: "Demand planning lead for Joint Replacement and Spine" },
    { audit_id: 3, at: "2026-12-01T09:40:00Z", actor: "priya.nair@stryker-demo.in", action: "GRANT", email: "rahul.mehta@stryker-demo.in", role: "BUSINESS_HEAD", reason: "Cover for the Business Head during the AIIMS bid week" },
    { audit_id: 4, at: "2026-12-03T11:05:00Z", actor: "priya.nair@stryker-demo.in", action: "REVOKE", email: "rahul.mehta@stryker-demo.in", role: "BUSINESS_HEAD", reason: "Cover ended; segregation of duties restored" },
  ],
  policies: REFERENCE.sla_policies,
  serving: {
    last_refresh: { refresh_id: 12, started_at: "2026-12-09T05:30:02Z", finished_at: "2026-12-09T05:30:09Z", status: "SUCCEEDED", source: "warehouse",
      rows: { srv_gold_tender_header: 30, srv_gold_tender_sku_position: 64, srv_gold_sku_branch_inventory: 51, srv_gold_order_trace: 61, srv_gold_tender_bids: 61, srv_silver_inventory: 43 },
      error: null, triggered_by: "STARTUP" },
    tables: [
      { table: "srv_gold_tender_header", rows: 30 }, { table: "srv_gold_tender_sku_position", rows: 64 }, { table: "srv_gold_sku_branch_inventory", rows: 51 },
      { table: "srv_gold_order_trace", rows: 61 }, { table: "srv_gold_tender_bids", rows: 61 }, { table: "srv_silver_inventory", rows: 43 },
    ],
  },
  job: {
    job_id: "684123907715542", name: "[stryker-uc06] lakehouse build", url: `${HOST}/jobs/684123907715542`,
    last_run: { run_id: 99120345, state: "TERMINATED", result_state: "SUCCESS", start_time: "2026-12-09T05:10:00Z", url: `${HOST}/jobs/684123907715542/runs/99120345` },
  },
};
