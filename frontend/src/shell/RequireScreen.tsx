import { Lock } from "lucide-react";
import { ReactNode } from "react";
import { Link } from "react-router-dom";
import { EmptyState } from "../components/EmptyState";
import { ROLE_LABEL } from "../components/domain";
import { useAppState } from "../context/AppState";
import type { Screen } from "../lib/types";
import { PageSkeleton } from "./PageSkeleton";

/** Role-based screen gate (the server enforces every action again). */
export function RequireScreen({ screen, children }: { screen: Screen; children: ReactNode }) {
  const { me, meLoading, sees } = useAppState();
  if (!me && meLoading) return <PageSkeleton />;
  if (sees(screen)) return <>{children}</>;
  const roles = me?.roles.map((r) => ROLE_LABEL[r]).join(", ") || "no role (read-only viewer)";
  return (
    <div data-testid="screen-forbidden">
      <EmptyState icon={<Lock size={20} />} title="Not available for your role"
        message={`This screen is not part of the ${roles} workspace. Ask an admin to grant the role you need.`}
        action={<Link to="/how-it-works" className="text-ui-sm font-semibold text-primary hover:underline">Back to How It Works</Link>} />
    </div>
  );
}
