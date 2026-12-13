import { useSearchParams } from "react-router-dom";
import { useCallback, useEffect, useRef, useState } from "react";

type LoadState<T> = {
  key: string;
  data: T | null;
  error: string | null;
};

export function useLoad<T>(loader: () => Promise<T>, depsKey: string) {
  const [revision, setRevision] = useState(0);
  const requestKey = `${depsKey}::${revision}`;
  const [state, setState] = useState<LoadState<T>>({
    key: "",
    data: null,
    error: null,
  });
  const loaderRef = useRef(loader);
  useEffect(() => {
    loaderRef.current = loader;
  });

  const reload = useCallback(() => setRevision((x) => x + 1), []);
  const setData = useCallback(
    (next: T) => {
      setState({ key: requestKey, data: next, error: null });
    },
    [requestKey]
  );

  useEffect(() => {
    let active = true;
    loaderRef
      .current()
      .then((value) => {
        if (active) {
          setState({ key: requestKey, data: value, error: null });
        }
      })
      .catch((err: unknown) => {
        if (active) {
          const message = err instanceof Error ? err.message : String(err);
          setState({ key: requestKey, data: null, error: message });
        }
      });
    return () => {
      active = false;
    };
  }, [requestKey]);

  // Reloading the same view keeps what is on screen (marked `refreshing`) instead of blanking it,
  // so saves and status changes never collapse the page or lose the reader's scroll position.
  const pending = state.key !== requestKey;
  const sameView = state.key.startsWith(`${depsKey}::`) && state.data !== null;
  const refreshing = pending && sameView;
  const loading = pending && !sameView;
  return {
    data: loading ? null : state.data,
    error: pending ? null : state.error,
    loading,
    refreshing,
    reload,
    setData,
  };
}

export function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async <T>(action: () => Promise<T>, onSuccess?: (result: T) => void) => {
    setPending(true);
    setError(null);
    try {
      const result = await action();
      onSuccess?.(result);
      return result;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
      return undefined;
    } finally {
      setPending(false);
    }
  }, []);

  return { run, pending, error };
}

/** An open/closed flag with stable handlers, for inline editors and disclosures. */
export function useToggle(initial = false) {
  const [on, setOn] = useState(initial);
  const open = useCallback(() => setOn(true), []);
  const close = useCallback(() => setOn(false), []);
  const toggle = useCallback(() => setOn((v) => !v), []);
  return { on, open, close, toggle };
}

/** Close an inline editor, then let the owner refresh. */
export function useCloseThen(close: () => void, then: () => void) {
  return useCallback(() => {
    close();
    then();
  }, [close, then]);
}

/** A stable setter for one query parameter; the default value removes it from the URL. */
export function useParamSetter(key: string, defaultValue = "") {
  const [, setParams] = useSearchParams();
  return useCallback(
    (value: string) =>
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        if (value && value !== defaultValue) {
          next.set(key, value);
        } else {
          next.delete(key);
        }
        return next;
      }),
    [key, defaultValue, setParams]
  );
}
