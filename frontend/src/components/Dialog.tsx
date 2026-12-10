import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { ReactNode, useEffect, useId, useState } from "react";
import { ApiError } from "../lib/api";
import { Button } from "./ui";

/** Accessible modal: overlay, Escape closes, focus lands on the dialog. */
export function Dialog({ open, onClose, title, subtitle, children, footer, width = 560, testId = "dialog" }: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  testId?: string;
}) {
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[1500] grid place-items-center bg-black/55 p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
          <motion.div role="dialog" aria-modal="true" aria-labelledby={id} data-testid={testId}
            initial={{ opacity: 0, y: 12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8 }}
            transition={{ type: "spring", stiffness: 260, damping: 26 }}
            className="max-h-[90vh] w-full overflow-y-auto rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl" style={{ maxWidth: width }}>
            <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-3.5">
              <div className="min-w-0">
                <h2 id={id} className="text-ui-md font-bold">{title}</h2>
                {subtitle && <p className="mt-0.5 text-ui-xs text-muted-foreground">{subtitle}</p>}
              </div>
              <button type="button" onClick={onClose} className="rounded p-1 hover:bg-accent" aria-label="Close dialog"><X size={16} /></button>
            </div>
            <div className="space-y-3 px-5 py-4">{children}</div>
            {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export const FIELD = "w-full rounded-lg border border-border bg-background/60 px-3 py-2 text-ui-sm outline-none focus:border-ring focus:ring-1 focus:ring-ring";
export const LABEL = "block text-ui-xs font-semibold text-muted-foreground";

/** Inline error box for a failed write (shows status + server detail). */
export function WriteError({ error }: { error: unknown }) {
  if (!error) return null;
  const e = error instanceof ApiError ? error : null;
  const msg = e ? e.detail : error instanceof Error ? error.message : String(error);
  return (
    <div role="alert" data-testid="write-error" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-ui-xs text-destructive">
      {e && e.status ? <span className="font-mono font-bold">{e.status} · </span> : null}{msg}
    </div>
  );
}

/**
 * A dialog that collects a reason / comment and runs `onSubmit(text)`.
 * `required` enforces a minimum length client-side (the server validates again and answers 400).
 */
export function ReasonDialog({ open, onClose, title, subtitle, label = "Reason", placeholder, required = true, minLength = 10, confirmLabel = "Submit",
  variant = "primary", onSubmit, children, testId = "reason-dialog" }: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  label?: string;
  placeholder?: string;
  required?: boolean;
  minLength?: number;
  confirmLabel?: string;
  variant?: "primary" | "danger" | "cta";
  onSubmit: (text: string) => Promise<unknown>;
  children?: ReactNode;
  testId?: string;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => { if (open) { setText(""); setError(null); setBusy(false); } }, [open]);
  const tooShort = required && text.trim().length < minLength;
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSubmit(text.trim());
      onClose();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onClose={onClose} title={title} subtitle={subtitle} testId={testId}
      footer={<>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant={variant} onClick={submit} disabled={busy || tooShort} data-testid={`${testId}-submit`}>{busy ? "Saving…" : confirmLabel}</Button>
      </>}>
      {children}
      <label className="block space-y-1">
        <span className={LABEL}>{label}{required ? ` (required, min ${minLength} characters)` : " (optional)"}</span>
        <textarea name="reason" className={`${FIELD} min-h-[90px]`} value={text} placeholder={placeholder}
          onChange={(e) => setText(e.target.value)} data-testid={`${testId}-text`} />
      </label>
      <WriteError error={error} />
    </Dialog>
  );
}
