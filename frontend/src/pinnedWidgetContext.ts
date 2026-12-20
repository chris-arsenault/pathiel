import { createContext, useContext } from "react";

export type PinnedWidgetContextValue = {
  hasProvider: boolean;
  pinnedId: string | null;
  togglePin: (id: string) => void;
  unpin: () => void;
};

const NOOP = () => undefined;

export const PinnedWidgetContext = createContext<PinnedWidgetContextValue>({
  hasProvider: false,
  pinnedId: null,
  togglePin: NOOP,
  unpin: NOOP,
});

export function usePinnedWidget(): PinnedWidgetContextValue {
  return useContext(PinnedWidgetContext);
}
