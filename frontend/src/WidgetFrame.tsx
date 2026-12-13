import { useCallback, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ExternalLink, FileText, RotateCcw } from "lucide-react";
import { itemHref, operation } from "./api";
import { useLoad } from "./hooks";
import { buildWidgetSrcdoc } from "./widgetSandboxDoc";
import { clampWidgetHeight } from "./widgetRuntime/protocol";
import {
  createSandboxToken,
  useWidgetBridge,
  type FrameStatus,
  type WidgetRuntimeError,
} from "./widgetBridge";
import type { WidgetBuild } from "./types";

export type { WidgetRuntimeError } from "./widgetBridge";

function recoveryHeading(kind: WidgetRuntimeError["kind"]): string {
  if (kind === "hang") {
    return "This interactive widget stopped responding.";
  }
  if (kind === "budget") {
    return "Execution limit reached — runaway loop stopped safely.";
  }
  return "This interactive widget encountered an error.";
}

function FallbackBox({ text }: { text: string }) {
  if (!text.trim()) {
    return null;
  }
  return (
    <div className="widget-fallback">
      <div className="widget-fallback-label">Readable fallback</div>
      <p>{text}</p>
    </div>
  );
}

function RecoveryCard({
  error,
  fallback,
  onReset,
}: {
  error: WidgetRuntimeError;
  fallback: string;
  onReset: () => void;
}) {
  return (
    <div className="widget-recovery" role="alert">
      <div className="widget-recovery-head">
        <AlertTriangle size={15} aria-hidden="true" />
        <span>{recoveryHeading(error.kind)}</span>
      </div>
      <p className="widget-recovery-msg">{error.message}</p>
      <div className="widget-recovery-actions">
        <button type="button" className="btn btn-secondary btn-sm" onClick={onReset}>
          <RotateCcw size={13} /> Reset widget
        </button>
      </div>
      <FallbackBox text={fallback} />
    </div>
  );
}

function WidgetHeader({
  build,
  showFallback,
  showLink,
  onToggleFallback,
  onReset,
}: {
  build: WidgetBuild;
  showFallback: boolean;
  showLink: boolean;
  onToggleFallback: () => void;
  onReset: () => void;
}) {
  return (
    <header className="widget-head">
      <div className="widget-head-title">
        <strong>{build.title}</strong>
        <span className="widget-meta">
          Interactive · {build.runtime} · r{build.revision}
        </span>
      </div>
      <div className="widget-head-actions">
        {build.fallback && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onToggleFallback}>
            <FileText size={13} /> {showFallback ? "Hide text" : "Text summary"}
          </button>
        )}
        <button type="button" className="btn btn-ghost btn-sm" onClick={onReset}>
          <RotateCcw size={13} /> Reset
        </button>
        {showLink && (
          <Link className="btn btn-ghost btn-sm" to={itemHref(build.id)}>
            Inspect <ExternalLink size={12} />
          </Link>
        )}
      </div>
    </header>
  );
}

function LoadFailure({ widgetId, error }: { widgetId?: string; error: string | null }) {
  return (
    <div className="widget-card widget-recovery" role="alert">
      <div className="widget-recovery-head">
        <AlertTriangle size={15} aria-hidden="true" />
        <span>Couldn’t load widget{widgetId ? ` (${widgetId})` : ""}.</span>
      </div>
      {error && <p className="widget-recovery-msg">{error}</p>}
    </div>
  );
}

function useWidgetBuildData(widgetId?: string, preloadedBuild?: WidgetBuild | null) {
  const key = preloadedBuild
    ? `widget-pre:${preloadedBuild.id}:${preloadedBuild.build_hash}`
    : `widget:${widgetId ?? ""}`;
  const loaded = useLoad(
    () =>
      preloadedBuild || !widgetId
        ? Promise.resolve(preloadedBuild ?? null)
        : operation<WidgetBuild>("get_widget_build", { id: widgetId }),
    key
  );
  return {
    loading: !preloadedBuild && loaded.loading,
    error: loaded.error,
    build: preloadedBuild ?? loaded.data,
  };
}

function WidgetStage({
  iframeRef,
  frameKey,
  title,
  srcdoc,
  height,
  fallback,
  showFallback,
}: {
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  frameKey: string;
  title: string;
  srcdoc: string;
  height: number;
  fallback: string;
  showFallback: boolean;
}) {
  return (
    <div className="widget-stage">
      <iframe
        key={frameKey}
        ref={iframeRef}
        className="widget-iframe"
        title={title}
        sandbox="allow-scripts"
        srcDoc={srcdoc}
        height={height}
        referrerPolicy="no-referrer"
      />
      {showFallback && <FallbackBox text={fallback} />}
    </div>
  );
}

function useWidgetFrameState({
  build,
  embedProps,
  initialHeight,
  heartbeatMs,
  hangTimeoutMs,
  onRuntimeError,
}: {
  build: WidgetBuild;
  embedProps?: Record<string, unknown>;
  initialHeight: number;
  heartbeatMs: number;
  hangTimeoutMs: number;
  onRuntimeError?: (err: WidgetRuntimeError | null) => void;
}) {
  const [resetKey, setResetKey] = useState(0);
  const [token, setToken] = useState(createSandboxToken);
  const [status, setStatus] = useState<FrameStatus>("loading");
  const [height, setHeight] = useState(() => clampWidgetHeight(initialHeight));
  const [runtimeError, setRuntimeError] = useState<WidgetRuntimeError | null>(null);
  const [showFallback, setShowFallback] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const mergedProps = useMemo(
    () => ({ ...(build.default_props ?? {}), ...(embedProps ?? {}) }),
    [build.default_props, embedProps]
  );
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const srcdoc = useMemo(
    () => buildWidgetSrcdoc({ token, runtime: build.runtime, origin }),
    [build.runtime, origin, token]
  );
  const handleError = useCallback(
    (err: WidgetRuntimeError | null) => {
      setRuntimeError(err);
      onRuntimeError?.(err);
    },
    [onRuntimeError]
  );
  const handleReset = useCallback(() => {
    handleError(null);
    setStatus("loading");
    setShowFallback(false);
    setHeight(clampWidgetHeight(initialHeight));
    setToken(createSandboxToken());
    setResetKey((k) => k + 1);
  }, [handleError, initialHeight]);
  const toggleFallback = useCallback(() => setShowFallback((v) => !v), []);

  useWidgetBridge({
    iframeRef,
    token,
    build,
    mergedProps,
    resetKey,
    heartbeatMs,
    hangTimeoutMs,
    onStatus: setStatus,
    onHeight: setHeight,
    onError: handleError,
  });

  return {
    iframeRef,
    token,
    status,
    height,
    runtimeError,
    showFallback,
    srcdoc,
    handleReset,
    toggleFallback,
  };
}

function WidgetBody({
  build,
  embedProps,
  caption,
  initialHeight,
  showLink,
  heartbeatMs,
  hangTimeoutMs,
  onRuntimeError,
}: {
  build: WidgetBuild;
  embedProps?: Record<string, unknown>;
  caption?: string;
  initialHeight: number;
  showLink: boolean;
  heartbeatMs: number;
  hangTimeoutMs: number;
  onRuntimeError?: (err: WidgetRuntimeError | null) => void;
}) {
  const s = useWidgetFrameState({
    build,
    embedProps,
    initialHeight,
    heartbeatMs,
    hangTimeoutMs,
    onRuntimeError,
  });
  const failedError = s.status === "error" || s.status === "hung" ? s.runtimeError : null;
  return (
    <figure className="widget-card">
      <WidgetHeader
        build={build}
        showFallback={s.showFallback}
        showLink={showLink}
        onToggleFallback={s.toggleFallback}
        onReset={s.handleReset}
      />
      {failedError ? (
        <RecoveryCard error={failedError} fallback={build.fallback} onReset={s.handleReset} />
      ) : (
        <WidgetStage
          iframeRef={s.iframeRef}
          frameKey={`${build.id}:${build.build_hash}:${s.token}`}
          title={build.title}
          srcdoc={s.srcdoc}
          height={s.height}
          fallback={build.fallback}
          showFallback={s.showFallback}
        />
      )}
      {caption && <figcaption className="widget-caption">{caption}</figcaption>}
    </figure>
  );
}

export function WidgetFrame({
  widgetId,
  preloadedBuild,
  props: embedProps,
  caption,
  initialHeight = 320,
  showLink = true,
  heartbeatMs = 4000,
  hangTimeoutMs = 3000,
  onRuntimeError,
}: {
  widgetId?: string;
  preloadedBuild?: WidgetBuild | null;
  props?: Record<string, unknown>;
  caption?: string;
  initialHeight?: number;
  showLink?: boolean;
  heartbeatMs?: number;
  hangTimeoutMs?: number;
  onRuntimeError?: (err: WidgetRuntimeError | null) => void;
}) {
  const { loading, error, build } = useWidgetBuildData(widgetId, preloadedBuild);
  if (loading) {
    return <div className="widget-card widget-loading">Loading interactive widget…</div>;
  }
  if (!build) {
    return <LoadFailure widgetId={widgetId} error={error} />;
  }
  return (
    <WidgetBody
      build={build}
      embedProps={embedProps}
      caption={caption}
      initialHeight={initialHeight}
      showLink={showLink}
      heartbeatMs={heartbeatMs}
      hangTimeoutMs={hangTimeoutMs}
      onRuntimeError={onRuntimeError}
    />
  );
}
