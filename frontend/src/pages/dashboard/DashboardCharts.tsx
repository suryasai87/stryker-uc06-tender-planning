// Executive charts of the management dashboard (recharts + the shared chartTheme).
import { ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Tooltip, XAxis, YAxis } from "recharts";
import { AXIS, GRID, SERIES, TOOLTIP } from "../../components/chartTheme";
import { GOVT_SHORT, PRIORITY_COLOR, PRIORITY_LABEL } from "../../components/domain";
import { useElementWidth } from "../../hooks/useElementWidth";
import { inr, pctRaw, qty } from "../../lib/format";
import type { DashboardView, Priority, Stage } from "../../lib/types";
import type { StageGroup } from "../tenders/parts/tenderUi";

const STAGE_COLOR: Record<StageGroup, string> = { pipeline: "hsl(var(--info))", active: "hsl(var(--primary))", closed: "hsl(var(--muted-foreground))" };
const AXIS_INR = (v: number) => inr(v);
const LEGEND_STYLE = { fontSize: 11, color: "hsl(var(--muted-foreground))" } as const;

/** Chart frame: measured width, accessible name and a screen-reader summary of the numbers. */
function Figure({ label, summary, height, children, testId }: { label: string; summary: string; height: number; children: (width: number) => ReactNode; testId: string }) {
  const [ref, width] = useElementWidth<HTMLDivElement>(560);
  return (
    <figure ref={ref} className="m-0 w-full" aria-label={label} data-testid={testId} style={{ minHeight: height }}>
      {children(Math.max(260, Math.floor(width)))}
      <figcaption className="sr-only">{summary}</figcaption>
    </figure>
  );
}

export function StageValueChart({ data, groupOf }: { data: DashboardView["by_stage"]; groupOf: Record<Stage, StageGroup> }) {
  const rows = data.map((s) => ({ ...s, group: groupOf[s.stage] ?? "closed" }));
  const height = Math.max(200, rows.length * 30 + 30);
  const summary = rows.map((r) => `${r.label}: ${r.count} tenders, ${inr(r.value_inr)}`).join("; ");
  return (
    <Figure label="Tender value by stage" summary={summary} height={height} testId="chart-stage">
      {(w) => (
        <BarChart width={w} height={height} data={rows} layout="vertical" margin={{ top: 4, right: 32, bottom: 0, left: 4 }} accessibilityLayer>
          <CartesianGrid {...GRID} horizontal={false} vertical />
          <XAxis type="number" {...AXIS} tickFormatter={AXIS_INR} />
          <YAxis type="category" dataKey="label" {...AXIS} width={132} tick={{ ...AXIS.tick, fontSize: 10 }} />
          <Tooltip {...TOOLTIP} cursor={{ fill: "hsl(var(--muted) / 0.4)" }}
            formatter={(v, _n, item) => [`${inr(Number(v))} · ${(item?.payload as { count: number }).count} tenders`, "Value"]} />
          <Bar dataKey="value_inr" name="Value" radius={[0, 4, 4, 0]} barSize={16} isAnimationActive={false}>
            {rows.map((r) => <Cell key={r.stage} fill={STAGE_COLOR[r.group]} fillOpacity={r.stage === "LOST" || r.stage === "CANCELLED" ? 0.45 : 0.9} />)}
          </Bar>
        </BarChart>
      )}
    </Figure>
  );
}

export function GovtClassChart({ data }: { data: DashboardView["by_govt_class"] }) {
  const rows = data.map((g) => ({ ...g, short: GOVT_SHORT[g.govt_class] ?? g.label }));
  const height = Math.max(220, rows.length * 40 + 50);
  const summary = rows.map((r) => `${r.label}: ${inr(r.value_inr)} total, ${inr(r.awarded_value_inr)} awarded`).join("; ");
  return (
    <Figure label="Tender value by government class, total versus awarded" summary={summary} height={height} testId="chart-govt">
      {(w) => (
        <BarChart width={w} height={height} data={rows} layout="vertical" margin={{ top: 4, right: 32, bottom: 0, left: 4 }} barGap={2} accessibilityLayer>
          <CartesianGrid {...GRID} horizontal={false} vertical />
          <XAxis type="number" {...AXIS} tickFormatter={AXIS_INR} />
          <YAxis type="category" dataKey="short" {...AXIS} width={96} tick={{ ...AXIS.tick, fontSize: 10 }} />
          <Tooltip {...TOOLTIP} cursor={{ fill: "hsl(var(--muted) / 0.4)" }} formatter={(v, n) => [inr(Number(v)), n]}
            labelFormatter={(_l, p) => (p?.[0]?.payload as { label?: string } | undefined)?.label ?? ""} />
          <Legend wrapperStyle={LEGEND_STYLE} iconType="circle" iconSize={8} />
          <Bar dataKey="value_inr" name="All tenders" fill="hsl(var(--muted-foreground))" fillOpacity={0.4} radius={[0, 4, 4, 0]} barSize={12} isAnimationActive={false} />
          <Bar dataKey="awarded_value_inr" name="Awarded" fill={SERIES[0]} radius={[0, 4, 4, 0]} barSize={12} isAnimationActive={false} />
        </BarChart>
      )}
    </Figure>
  );
}

export function PriorityMixChart({ data }: { data: DashboardView["priority_mix"] }) {
  const summary = data.map((p) => `${p.priority}: ${p.pending} pending, ${p.decided} decided`).join("; ");
  return (
    <div className="space-y-2">
      <Figure label="Priority mix, pending versus decided" summary={summary} height={240} testId="chart-priority">
        {(w) => (
          <BarChart width={w} height={240} data={data} margin={{ top: 8, right: 8, bottom: 0, left: -8 }} accessibilityLayer>
            <CartesianGrid {...GRID} />
            <XAxis dataKey="priority" {...AXIS} />
            <YAxis {...AXIS} allowDecimals={false} />
            <Tooltip {...TOOLTIP} cursor={{ fill: "hsl(var(--muted) / 0.4)" }} formatter={(v, n) => [qty(Number(v)), n]}
              labelFormatter={(l) => PRIORITY_LABEL[l as Priority] ?? String(l)} />
            <Bar dataKey="decided" name="Decided" stackId="mix" isAnimationActive={false}>
              {data.map((p) => <Cell key={p.priority} fill={PRIORITY_COLOR[p.priority]} fillOpacity={0.9} />)}
            </Bar>
            <Bar dataKey="pending" name="Pending review" stackId="mix" radius={[4, 4, 0, 0]} isAnimationActive={false}>
              {data.map((p) => <Cell key={p.priority} fill={PRIORITY_COLOR[p.priority]} fillOpacity={0.18} stroke={PRIORITY_COLOR[p.priority]} strokeDasharray="4 3" />)}
            </Bar>
          </BarChart>
        )}
      </Figure>
      <div className="flex flex-wrap items-center gap-3 text-ui-2xs text-muted-foreground" aria-hidden>
        <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-muted-foreground" />Decided (solid)</span>
        <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm border border-dashed border-muted-foreground" />Pending review (dashed)</span>
        <span>· colour = priority</span>
      </div>
    </div>
  );
}

const RANK: Record<Priority, number> = { P1: 1, P2: 2, P3: 3, P4: 4 };

export function FulfilmentByTenderChart({ data, onOpen }: { data: DashboardView["fulfilment_by_tender"]; onOpen?: (tenderId: string) => void }) {
  const rows = [...data]
    .sort((a, b) => (RANK[a.effective_priority ?? "P4"] - RANK[b.effective_priority ?? "P4"]) || a.fulfilment_pct - b.fulfilment_pct)
    .map((r) => ({ ...r, name: r.buyer_name.length > 34 ? `${r.buyer_name.slice(0, 32)}…` : r.buyer_name }));
  const height = Math.max(160, rows.length * 26 + 36);
  const summary = rows.map((r) => `${r.buyer_name} (${r.effective_priority ?? "no priority"}): ${pctRaw(r.fulfilment_pct)}`).join("; ");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3 text-ui-2xs text-muted-foreground" aria-hidden>
        {(["P1", "P2", "P3", "P4"] as Priority[]).map((p) => (
          <span key={p} className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: PRIORITY_COLOR[p] }} />{PRIORITY_LABEL[p]}</span>
        ))}
        <span>· sorted by priority, then lowest fulfilment</span>
      </div>
      <Figure label="Fulfilment by tender, coloured by effective priority" summary={summary} height={height} testId="chart-fulfilment">
        {(w) => (
          <BarChart width={w} height={height} data={rows} layout="vertical" margin={{ top: 4, right: 40, bottom: 0, left: 8 }} accessibilityLayer>
            <CartesianGrid {...GRID} horizontal={false} vertical />
            <XAxis type="number" domain={[0, 100]} {...AXIS} tickFormatter={(v: number) => pctRaw(v, 0)} />
            <YAxis type="category" dataKey="name" {...AXIS} width={Math.min(240, Math.max(140, w * 0.3))} tick={{ ...AXIS.tick, fontSize: 10 }} />
            <Tooltip {...TOOLTIP} cursor={{ fill: "hsl(var(--muted) / 0.4)" }}
              formatter={(_v, _n, item) => {
                const r = item?.payload as (typeof rows)[number];
                return [`${pctRaw(r.fulfilment_pct)} · ${qty(r.fulfilled_qty)} of ${qty(r.requested_qty)} units`, `${r.tender_id} · ${r.effective_priority ?? "—"}`];
              }}
              labelFormatter={(_l, p) => (p?.[0]?.payload as { buyer_name?: string } | undefined)?.buyer_name ?? ""} />
            <Bar dataKey="fulfilment_pct" name="Fulfilment" radius={[0, 4, 4, 0]} isAnimationActive={false} barSize={14} minPointSize={3}
              onClick={(entry: unknown) => {
                const id = (entry as { payload?: { tender_id?: string }; tender_id?: string })?.payload?.tender_id ?? (entry as { tender_id?: string })?.tender_id;
                if (id && onOpen) onOpen(id);
              }}
              style={{ cursor: onOpen ? "pointer" : undefined }}>
              {rows.map((r) => <Cell key={r.tender_id} fill={r.effective_priority ? PRIORITY_COLOR[r.effective_priority] : "hsl(var(--muted-foreground))"} />)}
              <LabelList dataKey="fulfilment_pct" position="right" formatter={(v: unknown) => pctRaw(Number(v), 0)}
                style={{ fill: "hsl(var(--muted-foreground))", fontSize: 10, fontFamily: "DM Mono, ui-monospace, monospace" }} />
            </Bar>
          </BarChart>
        )}
      </Figure>
    </div>
  );
}

