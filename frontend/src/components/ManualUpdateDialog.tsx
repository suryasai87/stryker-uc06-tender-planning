import { useEffect, useMemo, useState } from "react";
import { useAppState } from "../context/AppState";
import { apiPost } from "../lib/api";
import type { ManualEntity, ManualField, ManualUpdate, ManualUpdateRequest } from "../lib/types";
import { Dialog, FIELD, LABEL, WriteError } from "./Dialog";
import { Button } from "./ui";

/**
 * Maker side of the maker-checker flow: request a controlled manual update for a field whose integration is
 * unavailable (fulfilled qty, planned branch, shipment status, delivered date, invoice number). The request goes to
 * the Approvals queue; nothing changes until a checker (Business Head / Planning, never the maker) approves it.
 */
export function ManualUpdateDialog({ open, onClose, entityType, entityKey, fields, currentValues, context, onCreated }: {
  open: boolean;
  onClose: () => void;
  entityType: ManualEntity;
  entityKey: string;
  /** Fields offered for this entity (filtered further by what the identity may request). */
  fields: ManualField[];
  /** Current system values per field (shown as "current"). */
  currentValues: Partial<Record<ManualField, string | number | null>>;
  /** One line describing the entity, e.g. "AIIMS New Delhi · line 2 · 6541-4-605". */
  context: string;
  onCreated?: (mu: ManualUpdate) => void;
}) {
  const { reference, me } = useAppState();
  const specs = useMemo(() => (reference?.manual_fields ?? []).filter((f) => f.entity_type === entityType && fields.includes(f.field)
    && (me?.manual_fields ?? []).includes(f.field)), [reference, me, entityType, fields]);
  const [field, setField] = useState<ManualField | "">("");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [evidence, setEvidence] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    if (open) {
      setField(specs[0]?.field ?? "");
      setValue(""); setReason(""); setEvidence(""); setError(null); setBusy(false);
    }
  }, [open, specs]);
  const spec = specs.find((s) => s.field === field);
  const current = field ? currentValues[field] : null;
  const valid = !!spec && value.trim() !== "" && reason.trim().length >= 10;

  const submit = async () => {
    if (!spec) return;
    setBusy(true);
    setError(null);
    try {
      const body: ManualUpdateRequest = { entity_type: entityType, entity_key: entityKey, field: spec.field, new_value: value.trim(), reason: reason.trim(), evidence_ref: evidence.trim() || null };
      const mu = await apiPost<ManualUpdate>("/approvals", body);
      onCreated?.(mu);
      onClose();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="Request a manual update" testId="manual-update-dialog"
      subtitle={<>{context} — goes to maker-checker approval; the system value stays until a checker approves.</>}
      footer={<>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="primary" onClick={submit} disabled={busy || !valid} data-testid="manual-update-submit">{busy ? "Submitting…" : "Submit for approval"}</Button>
      </>}>
      {!specs.length ? (
        <p className="text-ui-sm text-muted-foreground" data-testid="manual-update-none">Your role cannot request manual updates for this record.</p>
      ) : (
        <>
          <label className="block space-y-1">
            <span className={LABEL}>Field</span>
            <select name="field" className={FIELD} value={field} onChange={(e) => { setField(e.target.value as ManualField); setValue(""); }} data-testid="manual-update-field">
              {specs.map((s) => <option key={s.field} value={s.field}>{s.label}</option>)}
            </select>
            {spec && <span className="block text-ui-2xs text-muted-foreground">{spec.help}</span>}
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <span className={LABEL}>Current (system)</span>
              <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 font-mono text-ui-sm" data-testid="manual-update-current">{current ?? "—"}</div>
            </div>
            <label className="block space-y-1">
              <span className={LABEL}>New value</span>
              {spec?.input === "select" ? (
                <select name="new_value" className={FIELD} value={value} onChange={(e) => setValue(e.target.value)} data-testid="manual-update-value">
                  <option value="">Choose…</option>
                  {(spec.options ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              ) : (
                <input name="new_value" className={FIELD} type={spec?.input === "int" ? "number" : spec?.input === "date" ? "date" : "text"}
                  value={value} onChange={(e) => setValue(e.target.value)} data-testid="manual-update-value" />
              )}
            </label>
          </div>
          <label className="block space-y-1">
            <span className={LABEL}>Reason (required, min 10 characters)</span>
            <textarea name="reason" className={`${FIELD} min-h-[80px]`} value={reason} onChange={(e) => setReason(e.target.value)}
              placeholder="Why the system value is wrong and where the correct value comes from" data-testid="manual-update-reason" />
          </label>
          <label className="block space-y-1">
            <span className={LABEL}>Evidence reference (optional)</span>
            <input name="evidence_ref" className={FIELD} value={evidence} onChange={(e) => setEvidence(e.target.value)}
              placeholder="e.g. POD scan e-mailed by carrier, dealer delivery challan no." data-testid="manual-update-evidence" />
          </label>
        </>
      )}
      <WriteError error={error} />
    </Dialog>
  );
}
