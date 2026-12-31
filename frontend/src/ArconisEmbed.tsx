import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { fetchMediaBytes } from "./api";
import { PinnableEmbed } from "./PinnedWidgetDock";
import { parseArconisEmbed, type ArconisEmbedConfig } from "./markdownBlocks";

const LazyArconisViewer = lazy(() =>
  import("arconis/viewer").then((mod) => ({ default: mod.ArconisViewer }))
);

const DEFAULT_ARCONIS_HEIGHT = 360;

type UrlLoadState = {
  url: string;
  bytes: Uint8Array | null;
  error: string | null;
};

function useDiagramSource(config: ArconisEmbedConfig): {
  source: string | Uint8Array | null;
  error: string | null;
} {
  const targetUrl = config.url ?? "";
  const [loaded, setLoaded] = useState<UrlLoadState>({ url: "", bytes: null, error: null });

  useEffect(() => {
    if (!targetUrl) {
      return undefined;
    }
    const controller = new AbortController();
    fetchMediaBytes(targetUrl, controller.signal)
      .then((bytes) => {
        if (!controller.signal.aborted) {
          setLoaded({ url: targetUrl, bytes, error: null });
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setLoaded({
            url: targetUrl,
            bytes: null,
            error: err instanceof Error ? err.message : "Could not load diagram.",
          });
        }
      });
    return () => controller.abort();
  }, [targetUrl]);

  if (config.source !== undefined) {
    return { source: config.source, error: null };
  }
  if (!targetUrl || loaded.url !== targetUrl) {
    return { source: null, error: null };
  }
  return { source: loaded.bytes, error: loaded.error };
}

function renderStageBody(
  config: ArconisEmbedConfig,
  source: string | Uint8Array | null,
  error: string | null,
  height: number
) {
  if (error) {
    return (
      <div className="arconis-embed-placeholder arconis-embed-error" role="alert">
        {error}
      </div>
    );
  }
  if (!source) {
    return <div className="arconis-embed-placeholder muted">Loading diagram…</div>;
  }
  return (
    <Suspense fallback={<div className="arconis-embed-placeholder muted">Loading diagram…</div>}>
      <LazyArconisViewer
        source={source}
        height={height}
        focus={config.focus}
        title={config.caption}
        showGrid={config.grid}
      />
    </Suspense>
  );
}

function ArconisStage({ config }: { config: ArconisEmbedConfig }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const height = config.height ?? DEFAULT_ARCONIS_HEIGHT;
  const { source, error } = useDiagramSource(config);

  useLayoutEffect(() => {
    stageRef.current?.style.setProperty("--arconis-embed-height", `${height}px`);
  }, [height]);

  return (
    <div ref={stageRef} className="arconis-embed-stage">
      {renderStageBody(config, source, error, height)}
    </div>
  );
}

export function ArconisEmbed({ raw }: { raw: string }) {
  const parsed = useMemo(() => parseArconisEmbed(raw), [raw]);
  if ("error" in parsed) {
    return (
      <div className="widget-card widget-recovery" role="alert">
        {parsed.error}
      </div>
    );
  }
  if (parsed.caption) {
    return (
      <figure className="arconis-embed">
        <ArconisStage config={parsed} />
        <figcaption className="arconis-embed-caption">{parsed.caption}</figcaption>
      </figure>
    );
  }
  return (
    <div className="arconis-embed">
      <ArconisStage config={parsed} />
    </div>
  );
}

export function PinnableArconis({ raw }: { raw: string }) {
  const parsed = useMemo(() => parseArconisEmbed(raw), [raw]);
  if ("error" in parsed) {
    return <ArconisEmbed raw={raw} />;
  }
  const label = parsed.caption?.trim() || parsed.focus?.trim() || "Diagram";
  return (
    <PinnableEmbed label={label}>
      <ArconisEmbed raw={raw} />
    </PinnableEmbed>
  );
}
