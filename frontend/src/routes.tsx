import { lazy, ReactNode } from "react";
import { Navigate, RouteObject } from "react-router-dom";
import { RequireScreen } from "./shell/RequireScreen";
import { DEFAULT_ROUTE } from "./shell/nav";
import { Layout } from "./shell/Layout";
import type { Screen } from "./lib/types";

// Every page is a lazy chunk; Layout wraps each in an ErrorBoundary (reset on navigation) + Suspense.
const HowItWorks = lazy(() => import("./pages/how-it-works/HowItWorks"));
const Dashboard = lazy(() => import("./pages/dashboard/Dashboard"));
const Tenders = lazy(() => import("./pages/tenders/Tenders"));
const TenderDetail = lazy(() => import("./pages/tenders/TenderDetail"));
const PriorityReview = lazy(() => import("./pages/priority/PriorityReview"));
const Inventory = lazy(() => import("./pages/inventory/Inventory"));
const Fulfilment = lazy(() => import("./pages/fulfilment/Fulfilment"));
const Approvals = lazy(() => import("./pages/approvals/Approvals"));
const Notifications = lazy(() => import("./pages/notifications/Notifications"));
const DataModel = lazy(() => import("./pages/data-model/DataModel"));
const Admin = lazy(() => import("./pages/admin/Admin"));
const NotFound = lazy(() => import("./pages/NotFound"));

const gate = (screen: Screen, el: ReactNode) => <RequireScreen screen={screen}>{el}</RequireScreen>;

export const PAGE_ROUTES: RouteObject[] = [
  { index: true, element: <Navigate to={DEFAULT_ROUTE} replace /> },
  { path: "how-it-works", element: <HowItWorks /> },
  { path: "dashboard", element: gate("dashboard", <Dashboard />) },
  { path: "tenders", element: gate("tenders", <Tenders />) },
  { path: "tenders/:tenderId", element: gate("tenders", <TenderDetail />) },
  { path: "priority", element: gate("priority", <PriorityReview />) },
  { path: "inventory", element: gate("inventory", <Inventory />) },
  { path: "fulfilment", element: gate("fulfilment", <Fulfilment />) },
  { path: "approvals", element: gate("approvals", <Approvals />) },
  { path: "notifications", element: gate("notifications", <Notifications />) },
  { path: "data-model", element: gate("data-model", <DataModel />) },
  { path: "admin", element: gate("admin", <Admin />) },
  { path: "*", element: <NotFound /> },
];

export const ROUTES: RouteObject[] = [{ path: "/", element: <Layout />, children: PAGE_ROUTES }];
