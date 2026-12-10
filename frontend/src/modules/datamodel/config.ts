// Presentation defaults: Databricks products (badges + legend) and the swimlanes of the Tender Planning & Tracking
// data model — Unity Catalog bronze → silver → gold, then Lakebase (the srv_* serving copies the app refreshes from the
// warehouse, and the app's own workflow tables). A payload's schema comments override a lane's one-line meaning only
// when the schema holds that lane alone.
import type { ErLane, ErProduct } from "./types";

export const PRODUCTS: Record<string, ErProduct> = {
  "unity-catalog": { key: "unity-catalog", label: "Unity Catalog", role: "Governed tables, comments, permissions and lineage for every analytical layer" },
  "delta-lake": { key: "delta-lake", label: "Delta Lake", role: "Open table format of the medallion layers" },
  lakebase: { key: "lakebase", label: "Lakebase", role: "Managed Postgres: srv_* serving copies for millisecond reads and the app's workflow tables" },
  mlflow: { key: "mlflow", label: "MLflow", role: "Experiments and registered models in Unity Catalog" },
  genie: { key: "genie", label: "Genie", role: "Natural-language questions over governed tables" },
  "databricks-apps": { key: "databricks-apps", label: "Databricks Apps", role: "The app itself: reads governed data, writes only its own workflow tables" },
  databricks: { key: "databricks", label: "Databricks", role: "The platform boundary" },
};

/** Products the legend explains, in order. */
export const LEGEND_PRODUCTS = ["unity-catalog", "delta-lake", "lakebase", "databricks-apps"];

export const MEDALLION_LANES: ErLane[] = [
  { id: "bronze", title: "Bronze", tag: "source extracts", hue: 22, sat: 78, products: ["unity-catalog", "delta-lake"],
    meaning: "The five Excel trackers and the JDE E1 tables as delivered", storage: "Unity Catalog Delta tables" },
  { id: "silver", title: "Silver", tag: "conformed", hue: 214, sat: 22, products: ["unity-catalog", "delta-lake"],
    meaning: "Tenders, BOQ lines, SKUs, stock by lot, orders, invoices and shipments with clean keys and dates", storage: "Unity Catalog Delta tables" },
  { id: "gold", title: "Gold", tag: "decision", hue: 40, sat: 88, products: ["unity-catalog", "delta-lake"],
    meaning: "Tender header, tender × SKU positions, SKU × branch inventory, order trace and the bid board", storage: "Unity Catalog Delta tables" },
  { id: "lakebase_serving", title: "Lakebase serving", tag: "srv_* copies", hue: 190, sat: 62, products: ["lakebase"],
    meaning: "Copies of the gold tables and silver_inventory, refreshed from the warehouse, for millisecond reads", storage: "Lakebase Postgres · serving copies" },
  { id: "lakebase_app", title: "Lakebase workflow", tag: "system of record", hue: 160, sat: 58, products: ["lakebase"],
    meaning: "Priority reviews, manual updates, change history, notification outbox, SLA policies and roles", storage: "Lakebase Postgres · owned by the app" },
];

export const LANE_ORDER = MEDALLION_LANES.map((l) => l.id);

/** A lane for a layer the defaults do not know (kept neutral so it never looks like a status colour). */
export function fallbackLane(id: string): ErLane {
  return { id, title: id.charAt(0).toUpperCase() + id.slice(1).replace(/_/g, " "), tag: "layer", hue: 220, sat: 10, products: ["unity-catalog"],
    meaning: "", storage: "" };
}
