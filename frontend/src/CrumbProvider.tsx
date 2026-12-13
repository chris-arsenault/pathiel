import { useMemo, useState, type ReactNode } from "react";
import { CrumbContext, type Crumb } from "./crumbs";

export function CrumbProvider({ children }: { children: ReactNode }) {
  const [crumbs, set] = useState<Crumb[]>([]);
  const value = useMemo(() => ({ crumbs, set }), [crumbs]);
  return <CrumbContext value={value}>{children}</CrumbContext>;
}
