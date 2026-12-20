import { useCallback, useId, useMemo, useState, type ReactNode } from "react";
import { Pin, PinOff } from "lucide-react";
import { PinnedWidgetContext, usePinnedWidget } from "./pinnedWidgetContext";

export function PinnedWidgetProvider({
  className = "",
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const togglePin = useCallback((id: string) => {
    setPinnedId((cur) => (cur === id ? null : id));
  }, []);
  const unpin = useCallback(() => setPinnedId(null), []);
  const value = useMemo(
    () => ({ hasProvider: true, pinnedId, togglePin, unpin }),
    [pinnedId, togglePin, unpin]
  );
  const cls = [className, pinnedId ? "has-pinned-widget" : ""].filter(Boolean).join(" ");

  return (
    <PinnedWidgetContext.Provider value={value}>
      {className ? <div className={cls}>{children}</div> : children}
    </PinnedWidgetContext.Provider>
  );
}

/**
 * Keeps the child widget at the exact same React tree node whether inline or pinned to the right
 * pane, so running WebAudio sessions and sandboxed widget iframes never unmount or reload.
 */
export function PinnableEmbed({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const { hasProvider, pinnedId, togglePin, unpin } = usePinnedWidget();
  const isPinned = pinnedId === id;
  const handleToggle = useCallback(() => togglePin(id), [id, togglePin]);

  if (!hasProvider) {
    return <>{children}</>;
  }

  return (
    <div className={`pinnable-embed ${isPinned ? "has-pinned-stage" : ""}`}>
      {isPinned && (
        <div className="pinned-inline-placeholder">
          <span>
            Pinned to side · <strong>{label}</strong>
          </span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={unpin}>
            <PinOff size={13} aria-hidden="true" /> Unpin
          </button>
        </div>
      )}
      <div
        className={`pinnable-stage ${isPinned ? "is-pinned" : ""}`}
        data-testid={isPinned ? "pinned-widget-workbench" : undefined}
      >
        <div className="pinnable-bar">
          <strong className="truncate">{label}</strong>
          <button
            type="button"
            className={`btn btn-sm ${isPinned ? "btn-secondary" : "btn-ghost"}`}
            aria-pressed={isPinned}
            onClick={handleToggle}
          >
            {isPinned ? (
              <PinOff size={13} aria-hidden="true" />
            ) : (
              <Pin size={13} aria-hidden="true" />
            )}
            <span>{isPinned ? "Unpin" : "Pin to side"}</span>
          </button>
        </div>
        <div className="pinnable-body">{children}</div>
      </div>
    </div>
  );
}
