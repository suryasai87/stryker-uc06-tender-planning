import { Compass } from "lucide-react";
import { Link } from "react-router-dom";
import { EmptyState } from "../components/EmptyState";

export default function NotFound() {
  return (
    <div data-testid="not-found">
      <EmptyState icon={<Compass size={20} />} title="Page not found" message="That address is not part of the Tender Planning & Tracking app."
        action={<Link to="/how-it-works" className="text-ui-sm font-semibold text-primary hover:underline">Go to How It Works</Link>} />
    </div>
  );
}
