import { motion } from "framer-motion";
import { ExternalLink, Server } from "lucide-react";
import { Card } from "../../components/Card";
import { useApi } from "../../hooks/useApi";
import type { PlatformResources, ResourceGroup } from "../../lib/types";

/** Only groups with at least one usable item (label + value) survive; anything malformed is dropped. */
function usable(data: PlatformResources | null): ResourceGroup[] {
  const groups = data && Array.isArray(data.groups) ? data.groups : [];
  return groups
    .map((g) => ({ title: String(g?.title ?? ""), items: (Array.isArray(g?.items) ? g.items : []).filter((i) => i && i.label && i.value) }))
    .filter((g) => g.title && g.items.length > 0);
}

/**
 * "Where it runs": deep links to every workspace resource this deployment uses (GET /api/platform/resources, built by
 * the backend from the deployment's own env, so another workspace gets its own links). A failed or empty lookup
 * renders nothing — the page never breaks because of it.
 */
export function WhereItRuns() {
  const res = useApi<PlatformResources>("/platform/resources");
  const groups = usable(res.data);
  if (res.error || groups.length === 0) return null;
  return (
    <Card title="Where it runs" icon={<Server size={16} />} testId="where-it-runs" delay={6}
      subtitle="The workspace resources behind this deployment. Links open in a new tab; opening one uses your own permissions.">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {groups.map((g, gi) => (
          <motion.section key={g.title} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: "easeOut", delay: Math.min(gi, 6) * 0.05 }}
            className="rounded-lg border border-border/80 bg-background/30 p-3" aria-label={g.title} data-testid="resource-group">
            <h3 className="text-ui-xs font-bold uppercase tracking-wide text-muted-foreground">{g.title}</h3>
            <dl className="mt-2 space-y-1.5">
              {g.items.map((it) => (
                <div key={`${it.label}-${it.value}`} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5" data-testid="resource-item">
                  <dt className="text-ui-xs text-muted-foreground">{it.label}</dt>
                  <dd className="min-w-0 max-w-full text-right">
                    {it.url ? (
                      <a href={it.url} target="_blank" rel="noreferrer" data-testid="resource-link"
                        aria-label={`${it.label}: ${it.value} (opens in a new tab)`}
                        className="inline-flex max-w-full items-center gap-1 break-all font-mono text-ui-xs font-medium text-primary hover:underline">
                        {it.value}<ExternalLink size={11} className="shrink-0" aria-hidden />
                      </a>
                    ) : (
                      <span className="break-all font-mono text-ui-xs" data-testid="resource-value">{it.value}</span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </motion.section>
        ))}
      </div>
    </Card>
  );
}
