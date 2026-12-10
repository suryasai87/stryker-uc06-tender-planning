import { AnimatePresence, motion } from "framer-motion";
import { Bell, BellRing, ChevronDown, ChevronRight, Mail, MessageSquare, RefreshCw, Timer, X } from "lucide-react";
import { ReactNode, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Card } from "../../components/Card";
import { Column, DataTable } from "../../components/DataTable";
import { FIELD, LABEL, WriteError } from "../../components/Dialog";
import { ROLE_LABEL } from "../../components/domain";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { KpiTile } from "../../components/KpiTile";
import { PageHeader } from "../../components/PageHeader";
import { SkeletonCard, SkeletonTiles } from "../../components/Skeleton";
import { StatusChip, Tone } from "../../components/StatusChip";
import { Button } from "../../components/ui";
import { useAppState } from "../../context/AppState";
import { useApi } from "../../hooks/useApi";
import { apiPost } from "../../lib/api";
import { ago, dateTime, qty } from "../../lib/format";
import type { NotificationsView, OutboxMessage, SlaPolicy, SweepResult } from "../../lib/types";

type Kind = OutboxMessage["kind"];
type MsgStatus = OutboxMessage["status"];
type Channel = OutboxMessage["channel"];

const KIND_LABEL: Record<Kind, string> = {
  REVIEW_REQUESTED: "Review requested", REMINDER: "Reminder", ESCALATION: "Escalation", DECISION_RECORDED: "Decision recorded",
  APPROVAL_REQUESTED: "Approval requested", APPROVAL_REMINDER: "Approval reminder", APPROVAL_ESCALATION: "Approval escalation", APPROVAL_DECIDED: "Approval decided",
};
const KIND_TONE: Record<Kind, Tone> = {
  REVIEW_REQUESTED: "info", REMINDER: "warning", ESCALATION: "danger", DECISION_RECORDED: "success",
  APPROVAL_REQUESTED: "info", APPROVAL_REMINDER: "warning", APPROVAL_ESCALATION: "danger", APPROVAL_DECIDED: "success",
};
const STATUS_TONE: Record<MsgStatus, Tone> = { PENDING: "info", SENT: "success", SIMULATED: "warning", FAILED: "danger" };
const KINDS = Object.keys(KIND_LABEL) as Kind[];
const STATUSES: MsgStatus[] = ["SIMULATED", "SENT", "FAILED", "PENDING"];
const CHANNELS: Channel[] = ["EMAIL", "TEAMS"];
const CHANNEL_LABEL: Record<Channel, string> = { EMAIL: "E-mail", TEAMS: "Microsoft Teams" };

function ChannelIcon({ channel, size = 13 }: { channel: Channel; size?: number }) {
  return channel === "TEAMS" ? <MessageSquare size={size} /> : <Mail size={size} />;
}

function ChannelCard({ channel, info, delay }: { channel: Channel; info: { configured: boolean; detail: string }; delay: number }) {
  return (
    <Card delay={delay} testId={`channel-${channel.toLowerCase()}`}>
      <div className="flex items-start gap-3">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${info.configured ? "bg-success/12 text-success" : "bg-warning/12 text-warning"}`}>
          <ChannelIcon channel={channel} size={17} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-ui-md font-bold">{CHANNEL_LABEL[channel]}</h2>
            <StatusChip status={info.configured ? "CONFIGURED" : "SIMULATED"} tone={info.configured ? "success" : "warning"}
              label={info.configured ? "Configured · sending" : "Simulated"} />
          </div>
          <p className="mt-1 text-ui-xs leading-relaxed text-muted-foreground" data-testid="channel-detail">{info.detail}</p>
          <p className="mt-1 text-ui-2xs text-muted-foreground">
            {channel === "EMAIL" ? "Every reminder, escalation and decision notice." : "Escalations only, posted to the escalation channel."}
          </p>
        </div>
      </div>
    </Card>
  );
}

function MessageRow({ m, index, open, onToggle }: { m: OutboxMessage; index: number; open: boolean; onToggle: () => void }) {
  const bodyId = `msg-body-${m.message_id}`;
  return (
    <motion.li initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: "easeOut", delay: Math.min(index, 10) * 0.03 }}
      className="rounded-lg border border-border/70 bg-card/40 px-3 py-2.5" data-testid="message-row" data-kind={m.kind} data-status={m.status} data-channel={m.channel}>
      <div className="flex flex-wrap items-center gap-2">
        <StatusChip status={m.kind} tone={KIND_TONE[m.kind]} label={KIND_LABEL[m.kind]} />
        <span className="inline-flex items-center gap-1 text-ui-2xs font-semibold text-muted-foreground"><ChannelIcon channel={m.channel} size={12} />{CHANNEL_LABEL[m.channel]}</span>
        <StatusChip status={m.status} tone={STATUS_TONE[m.status]} />
        {m.tender_id && <Link to={`/tenders/${m.tender_id}`} className="font-mono text-ui-xs font-semibold text-primary hover:underline" data-testid="tender-link">{m.tender_id}</Link>}
        <span className="ml-auto text-ui-2xs text-muted-foreground" title={dateTime(m.created_at)}>{ago(m.created_at)}</span>
      </div>
      <div className="mt-1.5 text-ui-sm font-semibold leading-snug" data-testid="message-subject">{m.subject}</div>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-ui-xs text-muted-foreground">
        <span>To <span className="font-mono text-foreground" data-testid="message-recipients">{m.recipients}</span>{m.recipient_role ? ` (${ROLE_LABEL[m.recipient_role]})` : ""}</span>
        <span>created {dateTime(m.created_at)}</span>
        {m.sent_at && <span>sent {dateTime(m.sent_at)}</span>}
        {m.attempts > 1 && <span className="font-mono">{m.attempts} attempts</span>}
      </div>
      {m.adapter_note && <p className="mt-1 text-ui-2xs italic text-warning" data-testid="adapter-note">{m.adapter_note}</p>}
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={bodyId} data-testid="toggle-body"
        className="mt-1.5 inline-flex items-center gap-1 text-ui-xs font-semibold text-primary hover:underline">
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}{open ? "Hide message" : "Show message"}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.pre key="body" id={bodyId} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.3, ease: "easeInOut" }} data-testid="message-body"
            className="mt-2 overflow-hidden whitespace-pre-wrap rounded-md border border-border/70 bg-background/60 p-2.5 font-mono text-ui-xs leading-relaxed">
            {m.body}
          </motion.pre>
        )}
      </AnimatePresence>
    </motion.li>
  );
}

function SweepLine({ sweep, label }: { sweep: SweepResult; label: string }) {
  return (
    <span>
      <span className="font-semibold">{label}</span> {dateTime(sweep.at)} ({ago(sweep.at)}) · evaluated <span className="font-mono">{qty(sweep.evaluated)}</span> ·
      reminders <span className="font-mono">{qty(sweep.reminders)}</span> · escalations <span className="font-mono">{qty(sweep.escalations)}</span> ·
      dispatched <span className="font-mono">{qty(sweep.dispatched)}</span>
    </span>
  );
}

const POLICY_COLUMNS: Column<SlaPolicy>[] = [
  { key: "label", header: "Policy", render: (p) => <span><span className="font-semibold">{p.label}</span> <span className="font-mono text-ui-2xs text-muted-foreground">{p.policy_key}</span></span> },
  { key: "reminder_after_hours", header: "Reminder after", align: "right", mono: true, render: (p) => `${qty(p.reminder_after_hours)} h` },
  { key: "escalate_after_hours", header: "Escalate after", align: "right", mono: true, render: (p) => `${qty(p.escalate_after_hours)} h` },
  { key: "escalate_to_role", header: "Escalate to", render: (p) => ROLE_LABEL[p.escalate_to_role] ?? p.escalate_to_role },
  { key: "updated_by", header: "Updated by" },
  { key: "updated_at", header: "Updated", format: "date" },
];

export default function Notifications() {
  const { can, identityKey } = useAppState();
  const api = useApi<NotificationsView>("/notifications", [identityKey]);
  const [kind, setKind] = useState<Kind | "">("");
  const [status, setStatus] = useState<MsgStatus | "">("");
  const [channel, setChannel] = useState<Channel | "">("");
  const [open, setOpen] = useState<Set<number>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [sweep, setSweep] = useState<SweepResult | null>(null);
  const [sweepError, setSweepError] = useState<unknown>(null);
  const canSweep = can("sla.sweep");
  const data = api.data;

  const messages = useMemo(() => {
    if (!data) return [];
    return data.messages
      .filter((m) => (!kind || m.kind === kind) && (!status || m.status === status) && (!channel || m.channel === channel))
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.message_id - a.message_id);
  }, [data, kind, status, channel]);

  const runSweep = async () => {
    setBusy(true);
    setSweepError(null);
    try {
      const r = await apiPost<SweepResult>("/notifications/sweep", {});
      setSweep(r);
      api.reload();
    } catch (e) {
      setSweepError(e);
    } finally {
      setBusy(false);
    }
  };
  const toggle = (id: number) => setOpen((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });
  const filtered = !!(kind || status || channel);

  let body: ReactNode;
  if (api.error && !data) {
    body = <ErrorState error={api.error} title="The notification outbox could not load" onRetry={api.reload} />;
  } else if (!data) {
    body = (
      <div className="space-y-4">
        <SkeletonTiles count={4} />
        <SkeletonCard lines={6} />
      </div>
    );
  } else {
    const c = data.counts;
    body = (
      <div className="space-y-5">
        <div className="grid gap-3 md:grid-cols-2">
          <ChannelCard channel="EMAIL" info={data.channels.email} delay={0} />
          <ChannelCard channel="TEAMS" info={data.channels.teams} delay={1} />
        </div>

        <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6" data-testid="notification-kpis">
          <KpiTile label="Messages" value={c.total} definition="Every outbox row: one per recipient channel per event." />
          <KpiTile label="Simulated" value={c.simulated} tone={c.simulated ? "warning" : "default"} definition="Recorded but not sent because the channel adapter is not configured." />
          <KpiTile label="Sent" value={c.sent} tone={c.sent ? "success" : "default"} definition="Delivered by a configured adapter (SMTP / Teams webhook)." />
          <KpiTile label="Failed" value={c.failed} tone={c.failed ? "danger" : "default"} definition="The adapter answered with an error; the row keeps the reason." />
          <KpiTile label="Reminders" value={c.reminders} definition="REMINDER and APPROVAL_REMINDER rows, written once per review cycle." />
          <KpiTile label="Escalations" value={c.escalations} tone={c.escalations ? "danger" : "default"} definition="ESCALATION and APPROVAL_ESCALATION rows, sent to the escalation role." />
        </div>

        <Card title="Outbox" icon={<Bell size={16} />} delay={2} testId="outbox"
          subtitle="Reminders, escalations and decision notices the SLA check and the workflows wrote. Each event is written once per cycle (dedupe key), so a re-run never spams."
          actions={
            <div className="flex flex-wrap items-end gap-2">
              <label className="space-y-0.5">
                <span className={LABEL}>Kind</span>
                <select name="kind" value={kind} onChange={(e) => setKind(e.target.value as Kind | "")} className={`${FIELD} py-1 text-ui-xs`} data-testid="filter-kind">
                  <option value="">All kinds</option>
                  {KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                </select>
              </label>
              <label className="space-y-0.5">
                <span className={LABEL}>Status</span>
                <select name="status" value={status} onChange={(e) => setStatus(e.target.value as MsgStatus | "")} className={`${FIELD} py-1 text-ui-xs`} data-testid="filter-status">
                  <option value="">All statuses</option>
                  {STATUSES.map((s) => <option key={s} value={s}>{s.charAt(0) + s.slice(1).toLowerCase()}</option>)}
                </select>
              </label>
              <label className="space-y-0.5">
                <span className={LABEL}>Channel</span>
                <select name="channel" value={channel} onChange={(e) => setChannel(e.target.value as Channel | "")} className={`${FIELD} py-1 text-ui-xs`} data-testid="filter-channel">
                  <option value="">All channels</option>
                  {CHANNELS.map((ch) => <option key={ch} value={ch}>{CHANNEL_LABEL[ch]}</option>)}
                </select>
              </label>
            </div>
          }>
          {messages.length === 0 ? (
            <EmptyState compact icon={<Bell size={18} />} title={filtered ? "No messages match" : "The outbox is empty"}
              message={filtered ? "Clear a filter to see more messages." : "Messages appear when a review is requested, a reminder or escalation is due, or a decision is recorded."} />
          ) : (
            <ul className={`space-y-2 transition-opacity ${api.loading ? "opacity-60" : ""}`} aria-busy={api.loading} data-testid="message-list">
              {messages.map((m, i) => <MessageRow key={m.message_id} m={m} index={i} open={open.has(m.message_id)} onToggle={() => toggle(m.message_id)} />)}
            </ul>
          )}
        </Card>

        <Card title="SLA policies" icon={<Timer size={16} />} delay={3} testId="policies"
          subtitle="Reminder and escalation thresholds the SLA check measures pending decisions and approvals against. Admins change them in Admin & Roles.">
          <DataTable columns={POLICY_COLUMNS} rows={data.policies} rowKey={(p) => p.policy_key} dense caption="SLA policies" testId="policy-table" maxHeight="none" />
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="Notifications" eyebrow="SLA reminders & escalations" icon={<BellRing size={18} />} meta={api}
        why="Every reminder, escalation and decision notice goes through one outbox, so nothing depends on someone remembering to chase a decision — and you can see exactly who was told what, when, and through which channel."
        actions={canSweep ? (
          <Button variant="primary" icon={<RefreshCw size={14} className={busy ? "animate-spin" : ""} />} onClick={runSweep} disabled={busy} data-testid="sweep-btn">
            {busy ? "Checking…" : "Run SLA check now"}
          </Button>
        ) : undefined} />

      <div className="mb-4 space-y-2">
        {data?.last_sweep && !sweep && (
          <p className="flex items-center gap-1.5 text-ui-xs text-muted-foreground" data-testid="last-sweep">
            <Timer size={13} /><SweepLine sweep={data.last_sweep} label="Last SLA check" />{" "}· runs every 5 minutes
          </p>
        )}
        {data && !data.last_sweep && !sweep && (
          <p className="text-ui-xs text-muted-foreground" data-testid="last-sweep">No SLA check has run yet — the background check runs every 5 minutes.</p>
        )}
        <AnimatePresence>
          {sweep && (
            <motion.div key={sweep.at} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.4, ease: "easeOut" }}
              role="status" data-testid="sweep-result" className="flex items-start gap-2 rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-ui-sm">
              <RefreshCw size={15} className="mt-0.5 shrink-0 text-success" />
              <div className="min-w-0 flex-1">
                <SweepLine sweep={sweep} label="SLA check finished" />
                <p className="mt-0.5 text-ui-xs text-muted-foreground">
                  {sweep.reminders + sweep.escalations > 0 ? "New reminders and escalations are in the outbox below." : "Nothing new was due — every reminder and escalation was already written for its cycle."}
                </p>
              </div>
              <button type="button" onClick={() => setSweep(null)} aria-label="Dismiss" className="rounded p-0.5 hover:bg-accent"><X size={14} /></button>
            </motion.div>
          )}
        </AnimatePresence>
        <WriteError error={sweepError} />
      </div>

      {body}
    </div>
  );
}
