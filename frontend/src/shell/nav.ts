import type { LucideIcon } from "lucide-react";
import { Bell, Boxes, ClipboardCheck, FileStack, LayoutDashboard, ListOrdered, ShieldCheck, Truck, Waypoints, Workflow } from "lucide-react";
import type { Screen } from "../lib/types";

export interface NavItem {
  path: string;
  label: string;
  icon: LucideIcon;
  /** Screen key the server lists in /api/me.screens (role-based visibility). */
  screen: Screen;
  /** shows a counter badge */
  badge?: "priority" | "approvals";
}
export interface NavSection {
  id: string;
  label: string;
  items: NavItem[];
}

/** Sidebar sections — How It Works is first. Items the effective role cannot open are hidden. */
export const NAV: NavSection[] = [
  { id: "overview", label: "Overview", items: [
    { path: "/how-it-works", label: "How It Works", icon: Workflow, screen: "how-it-works" },
    { path: "/dashboard", label: "Management Dashboard", icon: LayoutDashboard, screen: "dashboard" },
  ] },
  { id: "tenders", label: "Tenders", items: [
    { path: "/tenders", label: "Tenders", icon: FileStack, screen: "tenders" },
    { path: "/priority", label: "Priority Review", icon: ListOrdered, screen: "priority", badge: "priority" },
  ] },
  { id: "operations", label: "Operations", items: [
    { path: "/inventory", label: "Inventory Planning", icon: Boxes, screen: "inventory" },
    { path: "/fulfilment", label: "Fulfilment & Shipments", icon: Truck, screen: "fulfilment" },
    { path: "/approvals", label: "Approvals", icon: ClipboardCheck, screen: "approvals", badge: "approvals" },
    { path: "/notifications", label: "Notifications", icon: Bell, screen: "notifications" },
  ] },
  { id: "govern", label: "Govern", items: [
    { path: "/data-model", label: "Data Model (ER)", icon: Waypoints, screen: "data-model" },
    { path: "/admin", label: "Admin & Roles", icon: ShieldCheck, screen: "admin" },
  ] },
];

export const DEFAULT_ROUTE = "/how-it-works";

export function isActive(itemPath: string, pathname: string): boolean {
  return pathname === itemPath || pathname.startsWith(`${itemPath}/`);
}
