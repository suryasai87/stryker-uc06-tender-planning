import { ArrowRight, History } from "lucide-react";
import { ago, dateTime, humanize } from "../lib/format";
import type { HistoryEntry } from "../lib/types";
import { EmptyState } from "./EmptyState";
import { StatusChip, Tone } from "./StatusChip";

const ACTION_TONE: Record<string, Tone> = {
  PRIORITY_RECOMMENDED: "info", PRIORITY_CONFIRMED: "success", PRIORITY_OVERRIDDEN: "violet", REMINDER_SENT: "warning",
  ESCALATED: "danger", MANUAL_UPDATE_REQUESTED: "info", MANUAL_UPDATE_APPROVED: "success", MANUAL_UPDATE_REJECTED: "danger",
  MANUAL_UPDATE_WITHDRAWN: "neutral", FIELD_UPDATED: "primary", NOTE_ADDED: "neutral", SLA_POLICY_CHANGED: "warning",
  ROLE_GRANTED: "success", ROLE_REVOKED: "danger", DEMO_RESET: "neutral",
};

/** Complete change history (who / when / old → new / reason), newest first. */
export function HistoryList({ items, empty = "No changes recorded yet.", max }: { items: HistoryEntry[]; empty?: string; max?: number }) {
  if (!items.length) return <EmptyState compact title="No history" message={empty} icon={<History size={18} />} />;
  const rows = max ? items.slice(0, max) : items;
  return (
    <ol className="space-y-2" data-testid="history-list">
      {rows.map((h) => (
        <li key={h.history_id} className="rounded-lg border border-border/70 bg-card/40 px-3 py-2" data-testid="history-row" data-action={h.action}>
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip status={h.action} tone={ACTION_TONE[h.action] ?? "neutral"} label={humanize(h.action)} />
            <span className="text-ui-xs font-semibold">{h.actor}</span>
            {h.actor_role && <span className="text-ui-2xs text-muted-foreground">as {humanize(h.actor_role)}</span>}
            <span className="ml-auto text-ui-2xs text-muted-foreground" title={dateTime(h.at)}>{ago(h.at)}</span>
          </div>
          {(h.field || h.old_value || h.new_value) && (
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-ui-xs">
              {h.field && <span className="font-mono text-muted-foreground">{h.field}</span>}
              {(h.old_value !== null || h.new_value !== null) && (
                <>
                  <span className="rounded bg-muted px-1.5 font-mono">{h.old_value ?? "∅"}</span>
                  <ArrowRight size={12} className="text-muted-foreground" />
                  <span className="rounded bg-primary/12 px-1.5 font-mono text-primary">{h.new_value ?? "∅"}</span>
                </>
              )}
              <span className="text-ui-2xs text-muted-foreground">{h.entity_type} {h.entity_key}</span>
            </div>
          )}
          {h.reason && <p className="mt-1 text-ui-xs leading-relaxed text-muted-foreground">“{h.reason}”</p>}
        </li>
      ))}
    </ol>
  );
}
