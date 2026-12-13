import { createContext, useContext, useEffect } from "react";

export type Crumb = { label: string; to?: string };

export type CrumbState = { crumbs: Crumb[]; set: (next: Crumb[]) => void };

export const CrumbContext = createContext<CrumbState>({ crumbs: [], set: () => undefined });

export function useCrumbTrail(): Crumb[] {
  return useContext(CrumbContext).crumbs;
}

/** Declare the location shown in the top bar. Labels are titles, never identifiers. */
export function useCrumbs(...crumbs: (Crumb | null | false | undefined)[]) {
  const { set } = useContext(CrumbContext);
  const present = crumbs.filter((c): c is Crumb => Boolean(c));
  const key = JSON.stringify(present);
  useEffect(() => {
    set(JSON.parse(key) as Crumb[]);
  }, [key, set]);
}
