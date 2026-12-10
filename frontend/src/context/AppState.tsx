import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useApi } from "../hooks/useApi";
import { VIEW_AS_KEY } from "../lib/api";
import type { Action, Me, Reference, Role, Screen } from "../lib/types";

export type Theme = "dark" | "light";

export interface AppState {
  theme: Theme;
  toggleTheme: () => void;
  /** Role an admin views the app as (demo walk-through of every persona); null = own roles. */
  viewAs: Role | null;
  setViewAs: (role: Role | null) => void;
  /** Bumps whenever the effective identity changes — add it to useApi deps of identity-dependent reads. */
  identityKey: string;
  me: Me | null;
  meLoading: boolean;
  reloadMe: () => void;
  reference: Reference | null;
  /** True when the effective identity may perform the action (server enforces it again). */
  can: (action: Action) => boolean;
  /** True when the effective identity may open the screen. */
  sees: (screen: Screen) => boolean;
}

const Ctx = createContext<AppState | null>(null);

const read = (k: string): string | null => {
  try { return localStorage.getItem(k); } catch { return null; }
};
const write = (k: string, v: string | null) => {
  try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ }
};

export const STORAGE = { theme: "tp-theme", viewAs: VIEW_AS_KEY, sidebar: "tp-sidebar-collapsed" } as const;

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => (read(STORAGE.theme) === "light" ? "light" : "dark"));
  const [viewAs, setViewAsState] = useState<Role | null>(() => read(STORAGE.viewAs) as Role | null);

  useEffect(() => {
    const el = document.documentElement;
    el.classList.toggle("dark", theme === "dark");
    el.classList.toggle("light", theme === "light");
    write(STORAGE.theme, theme);
  }, [theme]);

  const toggleTheme = useCallback(() => setTheme((t) => (t === "dark" ? "light" : "dark")), []);
  const setViewAs = useCallback((role: Role | null) => {
    write(STORAGE.viewAs, role);
    setViewAsState(role);
  }, []);
  const identityKey = viewAs ?? "self";

  const me = useApi<Me>("/me", [identityKey]);
  const reference = useApi<Reference>("/reference");

  // A persisted view-as the server no longer honours (the user is not an admin any more) is dropped. Only the admin
  // flag is checked: right after a switch the previous /me answer (without view_as) is still on screen.
  useEffect(() => {
    if (viewAs && me.data && !me.loading && !me.data.is_admin) setViewAs(null);
  }, [viewAs, me.data, me.loading, setViewAs]);

  const value = useMemo<AppState>(() => ({
    theme, toggleTheme, viewAs, setViewAs, identityKey,
    me: me.data, meLoading: me.loading, reloadMe: me.reload, reference: reference.data,
    can: (a: Action) => !!me.data?.actions.includes(a),
    sees: (s: Screen) => (me.data ? me.data.screens.includes(s) : s === "how-it-works"),
  }), [theme, toggleTheme, viewAs, setViewAs, identityKey, me.data, me.loading, me.reload, reference.data]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppState(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAppState must be used inside <AppStateProvider>");
  return v;
}
