import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { buildVoltafloraOpenUrl, fetchVoltafloraText } from "./api";
import { getConfig } from "./config";
import { enrichVoltafloraUrl, useReadingDoc } from "./readingDocContext";
import { parseVoltafloraEmbed, type VoltafloraEmbedConfig } from "./voltafloraEmbedConfig";

const LazyEmbeddedRack = lazy(() =>
  import("voltaflora/embed").then((mod) => ({ default: mod.EmbeddedRack }))
);

const DEFAULT_RACK_HEIGHT = 440;
const DEFAULT_INSPECT_RACK_HEIGHT = 560;

type TextLoadState = {
  seedbank: string;
  agentText: string | null;
  error: string | null;
};

function useSeedbankText(seedbank: string): Pick<TextLoadState, "agentText" | "error"> {
  const [loaded, setLoaded] = useState<TextLoadState>({
    seedbank: "",
    agentText: null,
    error: null,
  });

  useEffect(() => {
    const controller = new AbortController();
    fetchVoltafloraText(seedbank, controller.signal)
      .then((agentText) => {
        if (!controller.signal.aborted) setLoaded({ seedbank, agentText, error: null });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const error =
          err instanceof Error ? err.message : "Could not load Voltaflora Seedbank exercise.";
        setLoaded({ seedbank, agentText: null, error });
      });
    return () => controller.abort();
  }, [seedbank]);

  return loaded.seedbank === seedbank ? loaded : { agentText: null, error: null };
}

function resolveStageHeight(config: VoltafloraEmbedConfig): number {
  if (config.height !== undefined) return config.height;
  return (config.policy.inspect?.length ?? 0) > 0
    ? DEFAULT_INSPECT_RACK_HEIGHT
    : DEFAULT_RACK_HEIGHT;
}

function renderRackStageBody(
  config: VoltafloraEmbedConfig,
  agentText: string | null,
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
  if (agentText === null) {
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
        agentText={agentText}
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
  const { agentText, error } = useSeedbankText(config.seedbank);
  const openUrl = enrichVoltafloraUrl(buildVoltafloraOpenUrl(config.seedbank), docMeta);

  useLayoutEffect(() => {
    stageRef.current?.style.setProperty("--voltaflora-embed-height", `${height}px`);
  }, [height]);

  return (
    <div ref={stageRef} className="voltaflora-embed-stage">
      {renderRackStageBody(config, agentText, error, height, openUrl)}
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
