import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Compass, LocateFixed, RotateCcw, RefreshCw } from "lucide-react";
import {
  endVolvelleHighlightPreview,
  isVolvelleHighlightPinned,
  parseVolvelleCueTarget,
  previewVolvelleHighlight,
  subscribeVolvelleCueBus,
  triggerVolvelleCue,
  type VolvelleCueAction,
} from "./volvelleCueBus";

function cueTitle(action: VolvelleCueAction | null): string {
  if (!action) {
    return "Volvelle visualization cue";
  }
  if (action.kind === "highlight") {
    return "Highlight mark in Volvelle figure (click to pin)";
  }
  if (action.kind === "scene") {
    return `Jump Volvelle figure to scene '${action.sceneId}'`;
  }
  if (action.kind === "reset") {
    return "Reset Volvelle experiment";
  }
  return "Sync Volvelle state from live data";
}

function CueIcon({ action }: { readonly action: VolvelleCueAction | null }) {
  if (action?.kind === "scene") {
    return <Compass size={13} aria-hidden="true" />;
  }
  if (action?.kind === "reset") {
    return <RotateCcw size={13} aria-hidden="true" />;
  }
  if (action?.kind === "sync") {
    return <RefreshCw size={13} aria-hidden="true" />;
  }
  return <LocateFixed size={13} aria-hidden="true" />;
}

export function VolvelleCueLink({
  target,
  children,
}: {
  readonly target: string;
  readonly children: ReactNode;
}) {
  const action = useMemo(() => parseVolvelleCueTarget(target), [target]);
  const [, setBusTick] = useState(0);

  useEffect(() => {
    return subscribeVolvelleCueBus(() => {
      setBusTick((n) => n + 1);
    });
  }, []);

  const pinned =
    action?.kind === "highlight" ? isVolvelleHighlightPinned(action.docId, action.markIds) : false;

  const onEnter = useCallback(() => {
    if (action?.kind === "highlight") {
      previewVolvelleHighlight(action.docId, action.markIds);
    }
  }, [action]);

  const onLeave = useCallback(() => {
    if (action?.kind === "highlight") {
      endVolvelleHighlightPreview(action.docId);
    }
  }, [action]);

  const onClick = useCallback(() => {
    if (action) {
      triggerVolvelleCue(action);
    }
  }, [action]);

  return (
    <button
      type="button"
      className={pinned ? "vv-cue-btn is-pinned" : "vv-cue-btn"}
      data-vv-target={target}
      data-vv-kind={action?.kind ?? "unknown"}
      aria-pressed={action?.kind === "highlight" ? pinned : undefined}
      title={cueTitle(action)}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      onFocus={onEnter}
      onBlur={onLeave}
      onClick={onClick}
    >
      <CueIcon action={action} />
      <span>{children}</span>
    </button>
  );
}
