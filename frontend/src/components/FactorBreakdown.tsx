import { motion } from "framer-motion";
import { Scale } from "lucide-react";
import type { PriorityFactor } from "../lib/types";
import { PriorityBadge } from "./domain";
import type { Priority } from "../lib/types";

/** Explainable priority score: one bar per factor (points / max) + the rules that fired. */
export function FactorBreakdown({ factors, score, priority, rules, engine }: {
  factors: PriorityFactor[];
  score: number;
  priority: Priority;
  rules: string[];
  engine?: string;
}) {
  return (
    <div data-testid="factor-breakdown" className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex items-center gap-1.5 text-ui-xs font-semibold uppercase tracking-wide text-muted-foreground"><Scale size={13} /> Recommended</span>
        <PriorityBadge priority={priority} long />
        <span className="font-mono text-ui-lg font-semibold" data-testid="factor-score">{score.toFixed(0)}<span className="text-ui-xs text-muted-foreground"> / 100</span></span>
        {engine && <span className="ml-auto font-mono text-ui-2xs text-muted-foreground">{engine}</span>}
      </div>
      <ul className="space-y-2">
        {factors.map((f, i) => {
          const w = f.max_points > 0 ? Math.min(100, (100 * f.points) / f.max_points) : 0;
          return (
            <li key={f.key} data-testid="factor-row" data-factor={f.key}>
              <div className="flex items-baseline justify-between gap-2 text-ui-xs">
                <span className="font-semibold">{f.label} <span className="font-normal text-muted-foreground">· {f.value}</span></span>
                <span className="font-mono tabular-nums">{f.points.toFixed(0)} / {f.max_points}</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                <motion.div className="h-full rounded-full bg-primary" initial={{ width: 0 }} animate={{ width: `${w}%` }}
                  transition={{ duration: 0.5, ease: "easeOut", delay: i * 0.05 }} />
              </div>
              <p className="mt-0.5 text-ui-2xs leading-snug text-muted-foreground">{f.explanation}</p>
            </li>
          );
        })}
      </ul>
      {rules.length > 0 && (
        <div className="rounded-lg border border-warning/35 bg-warning/8 px-3 py-2" data-testid="factor-rules">
          <div className="text-ui-2xs font-bold uppercase tracking-wide text-warning">Rules applied</div>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-ui-xs">{rules.map((r) => <li key={r}>{r}</li>)}</ul>
        </div>
      )}
    </div>
  );
}
