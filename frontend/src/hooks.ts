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

  const loading = state.key !== requestKey;
  return {
    data: loading ? null : state.data,
    error: loading ? null : state.error,
    loading,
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
