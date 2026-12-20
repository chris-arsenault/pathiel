import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ComponentBundle } from "voltaflora/embed";
import { buildVoltafloraOpenUrl, fetchVoltafloraBundle } from "./api";
import { getConfig } from "./config";
import { enrichVoltafloraUrl, useReadingDoc } from "./readingDocContext";
import { parseVoltafloraEmbed, type VoltafloraEmbedConfig } from "./voltafloraEmbedConfig";

const LazyEmbeddedRack = lazy(() =>
  import("voltaflora/embed").then((mod) => ({ default: mod.EmbeddedRack }))
);

const DEFAULT_RACK_HEIGHT = 440;
const DEFAULT_INSPECT_RACK_HEIGHT = 560;

type BundleLoadState = {
  key: string;
  bundle: ComponentBundle | null;
  error: string | null;
};

function useSeedbankBundle(config: VoltafloraEmbedConfig): {
  bundle: ComponentBundle | null;
  error: string | null;
} {
  const targetKey = `${config.seedbank}:${config.sha256 ?? "latest"}`;
  const [loaded, setLoaded] = useState<BundleLoadState>({ key: "", bundle: null, error: null });

  useEffect(() => {
    const controller = new AbortController();
    fetchVoltafloraBundle(config.seedbank, config.sha256, controller.signal)
      .then((bundle) => {
        if (!controller.signal.aborted) {
          setLoaded({ key: targetKey, bundle, error: null });
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setLoaded({
            key: targetKey,
            bundle: null,
            error:
              err instanceof Error ? err.message : "Could not load Voltaflora Seedbank exercise.",
          });
        }
      });
    return () => controller.abort();
  }, [config.seedbank, config.sha256, targetKey]);

  if (loaded.key !== targetKey) {
    return { bundle: null, error: null };
  }
  return { bundle: loaded.bundle, error: loaded.error };
}

function resolveStageHeight(config: VoltafloraEmbedConfig): number {
  if (config.height !== undefined) return config.height;
  return (config.policy.inspect?.length ?? 0) > 0
    ? DEFAULT_INSPECT_RACK_HEIGHT
    : DEFAULT_RACK_HEIGHT;
}

function renderRackStageBody(
  config: VoltafloraEmbedConfig,
  bundle: ComponentBundle | null,
  error: string | null,
  height: number,
  openUrl: string
) {
  if (error) {
    return (
      <div className="voltaflora-embed-placeholder voltaflora-embed-error" role="alert">
        {error}
      </div>
    );
  }
  if (!bundle) {
    return <div className="voltaflora-embed-placeholder muted">Loading synthesizer exercise…</div>;
  }
  const sampleBaseUrl = getConfig().voltafloraAppBaseUrl;
  return (
    <Suspense
      fallback={
        <div className="voltaflora-embed-placeholder muted">Loading synthesizer exercise…</div>
      }
    >
      <LazyEmbeddedRack
        bundle={bundle}
        componentSha256={config.sha256}
        policy={config.policy}
        height={height}
        title={config.title}
        openInVoltafloraUrl={openUrl}
        sampleBaseUrl={sampleBaseUrl}
      />
    </Suspense>
  );
}

function VoltafloraStage({ config }: { config: VoltafloraEmbedConfig }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const docMeta = useReadingDoc();
  const height = resolveStageHeight(config);
  const { bundle, error } = useSeedbankBundle(config);
  const openUrl = enrichVoltafloraUrl(
    buildVoltafloraOpenUrl(config.seedbank, config.sha256),
    docMeta
  );

  useLayoutEffect(() => {
    stageRef.current?.style.setProperty("--voltaflora-embed-height", `${height}px`);
  }, [height]);

  return (
    <div ref={stageRef} className="voltaflora-embed-stage">
      {renderRackStageBody(config, bundle, error, height, openUrl)}
    </div>
  );
}

export function VoltafloraEmbed({ raw }: { raw: string }) {
  const parsed = useMemo(() => parseVoltafloraEmbed(raw), [raw]);
  if ("error" in parsed) {
    return (
      <div className="widget-card widget-recovery" role="alert">
        {parsed.error}
      </div>
    );
  }
  if (parsed.caption) {
    return (
      <figure className="voltaflora-embed">
        <VoltafloraStage config={parsed} />
        <figcaption className="voltaflora-embed-caption">{parsed.caption}</figcaption>
      </figure>
    );
  }
  return (
    <div className="voltaflora-embed">
      <VoltafloraStage config={parsed} />
    </div>
  );
}
