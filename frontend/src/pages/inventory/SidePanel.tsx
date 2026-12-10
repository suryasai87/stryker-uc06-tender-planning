import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import { ReactNode, useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";

/** Right-side panel (modal): Escape or the backdrop closes it, focus moves in and returns to the opener. */
export function SidePanel({ open, onClose, title, subtitle, children, width = 720, testId = "side-panel" }: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  width?: number;
  testId?: string;
}) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const still = useReducedMotion();
  useEffect(() => {
    if (!open) return undefined;
    opener.current = document.activeElement;
    const t = setTimeout(() => {
      if (panel.current && !panel.current.contains(document.activeElement)) panel.current.focus();
    }, 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      document.removeEventListener("keydown", onKey);
      const o = opener.current as HTMLElement | null;
      if (o && typeof o.focus === "function") o.focus();
    };
  }, [open, onClose]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[1400] flex justify-end">
          <motion.div className="absolute inset-0 bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: still ? 0 : 0.2 }} onClick={onClose} aria-hidden />
          <motion.div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} data-testid={testId}
            initial={{ x: still ? 0 : width }} animate={{ x: 0 }} exit={{ x: still ? 0 : width }}
            transition={still ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 30 }}
            style={{ width: `min(100vw, ${width}px)` }} className="relative flex h-full flex-col border-l border-border bg-popover text-popover-foreground shadow-2xl outline-none">
            <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="min-w-0">
                <h2 id={titleId} className="break-words text-ui-lg font-bold">{title}</h2>
                {subtitle && <div className="mt-0.5 text-ui-sm text-muted-foreground">{subtitle}</div>}
              </div>
              <button type="button" onClick={onClose} aria-label="Close panel" className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground">
                <X size={16} aria-hidden />
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
