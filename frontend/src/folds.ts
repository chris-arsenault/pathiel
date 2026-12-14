import { useCallback, useEffect, useState, type SyntheticEvent } from "react";

/** What a reader opened or closed, kept for the visit so coming back to a page restores it. */
const chosen = new Map<string, string[]>();

/** Forget every choice, as a new visit would. */
export function forgetFolds(): void {
  chosen.clear();
}

function including(open: string[], id?: string | null): string[] {
  return id && !open.includes(id) ? [...open, id] : open;
}

type Folded = { open: string[]; byReader: boolean };

/**
 * Which members of a group of folds are open. An untouched group shows `initial()`, so it can
 * follow the reader's progress. Once they open or close something, their choice is what they
 * find when they return. `reveal` names a member that must be open now, such as a link target.
 */
export function useFolds(key: string, initial: () => string[], reveal?: string | null) {
  const [state, setState] = useState<Folded>(() => ({
    open: including(chosen.get(key) ?? initial(), reveal),
    byReader: chosen.has(key),
  }));
  const [revealed, setRevealed] = useState(reveal);
  if (reveal !== revealed) {
    setRevealed(reveal);
    setState({ ...state, open: including(state.open, reveal) });
  }
  useEffect(() => {
    if (state.byReader) {
      chosen.set(key, state.open);
    }
  }, [key, state]);
  const choose = useCallback((open: string[]) => setState({ open, byReader: true }), []);
  // Several folds can toggle before the next render, so each change starts from the latest set.
  const toggle = useCallback(
    (id: string, isOpen: boolean) =>
      setState((now) => {
        if (now.open.includes(id) === isOpen) {
          return now;
        }
        const open = isOpen ? [...now.open, id] : now.open.filter((o) => o !== id);
        return { open, byReader: true };
      }),
    []
  );
  return { open: state.open, toggle, choose };
}

export type Toggle = (id: string, open: boolean) => void;

/** The `onToggle` handler of one `<details>` member of a group. */
export function useToggled(id: string, toggle: Toggle) {
  return useCallback(
    (e: SyntheticEvent<HTMLDetailsElement>) => toggle(id, e.currentTarget.open),
    [id, toggle]
  );
}
