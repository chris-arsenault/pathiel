import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { VolvelleHandle, VolvelleTheme } from "volvelle/viewer";
import { fetchMediaBytes } from "./api";
import { PinnableEmbed } from "./PinnedWidgetDock";
import { useReadingDoc } from "./readingDocContext";
import {
  markVolvelleInteracted,
  notifyVolvelleFigureChanged,
  notifyVolvelleHandleReady,
  registerVolvelleInstance,
  type SuiteFigureTargetMeta,
} from "./volvelleCueBus";
import {
  parseVolvelleEmbed,
  validateVolvelleArtifact,
  type ResolvedVolvelleArtifact,
  type VolvelleEmbedConfig,
} from "./volvelleEmbedConfig";

const LazyVolvelleStage = lazy(() => import("./VolvelleViewerBundle"));

const DEFAULT_VOLVELLE_HEIGHT = 420;
const PNG_MAGIC = [137, 80, 78, 71, 13, 10, 26, 10];

function isPngBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < PNG_MAGIC.length) {
    return false;
  }
  return PNG_MAGIC.every((b, idx) => bytes[idx] === b);
}

async function decodeFetchedBytes(
  bytes: Uint8Array
): Promise<ResolvedVolvelleArtifact | { readonly error: string }> {
  if (isPngBytes(bytes)) {
    const { extractVolvelleDocumentFromPng } = await import("volvelle/viewer");
    const extracted = extractVolvelleDocumentFromPng(bytes);
    if (!extracted) {
      return { error: "Uploaded PNG does not contain an embedded Volvelle v1.0 document." };
    }
    return "figures" in extracted
      ? { kind: "suite", suite: extracted }
      : { kind: "document", document: extracted };
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return validateVolvelleArtifact(JSON.parse(text));
  } catch {
    return { error: "Uploaded Volvelle file is not valid UTF-8 JSON." };
  }
}

interface UrlArtifactState {
  readonly url: string;
  readonly artifact: ResolvedVolvelleArtifact | null;
  readonly error: string | null;
}

function useVolvelleArtifact(config: VolvelleEmbedConfig): {
  readonly artifact: ResolvedVolvelleArtifact | null;
  readonly error: string | null;
} {
  const inlineResult = useMemo(() => {
    if (config.source.kind !== "inline") {
      return null;
    }
    return validateVolvelleArtifact(config.source.rawObject);
  }, [config.source]);

  const targetUrl = config.source.kind === "url" ? config.source.url : "";
  const [loaded, setLoaded] = useState<UrlArtifactState>({
    url: "",
    artifact: null,
    error: null,
  });

  useEffect(() => {
    if (!targetUrl) {
      return undefined;
    }
    const controller = new AbortController();
    fetchMediaBytes(targetUrl, controller.signal)
      .then((bytes) => decodeFetchedBytes(bytes))
      .then((decoded) => {
        if (controller.signal.aborted) {
          return;
        }
        if ("error" in decoded) {
          setLoaded({ url: targetUrl, artifact: null, error: decoded.error });
        } else {
          setLoaded({ url: targetUrl, artifact: decoded, error: null });
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setLoaded({
            url: targetUrl,
            artifact: null,
            error: err instanceof Error ? err.message : "Could not load Volvelle visualization.",
          });
        }
      });
    return () => controller.abort();
  }, [targetUrl]);

  if (inlineResult !== null) {
    return "error" in inlineResult
      ? { artifact: null, error: inlineResult.error }
      : { artifact: inlineResult, error: null };
  }
  if (!targetUrl || loaded.url !== targetUrl) {
    return { artifact: null, error: null };
  }
  return { artifact: loaded.artifact, error: loaded.error };
}

function prefersSystemDark(attr: string | null): boolean {
  if (attr !== "auto" && attr !== "system") {
    return false;
  }
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  );
}

function readDomTheme(contextTheme: "light" | "dark" | null): VolvelleTheme {
  if (contextTheme === "dark") {
    return "dark";
  }
  if (typeof document === "undefined") {
    return "light";
  }
  const root = document.documentElement;
  const attr = root.getAttribute("data-theme");
  if (attr === "dark" || attr === "light") {
    return attr;
  }
  const hasDarkClass =
    root.classList.contains("embed-lesson-dark") || root.classList.contains("dark");
  return hasDarkClass || prefersSystemDark(attr) ? "dark" : "light";
}

function usePathielTheme(): VolvelleTheme {
  const readingDoc = useReadingDoc();
  const contextTheme = readingDoc?.theme ?? null;
  const [theme, setTheme] = useState<VolvelleTheme>(() => readDomTheme(contextTheme));

  useEffect(() => {
    const sync = () => setTheme(readDomTheme(contextTheme));
    sync();
    if (typeof document === "undefined") {
      return undefined;
    }
    const observer = typeof MutationObserver !== "undefined" ? new MutationObserver(sync) : null;
    observer?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });
    const mql =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-color-scheme: dark)")
        : null;
    mql?.addEventListener?.("change", sync);
    return () => {
      observer?.disconnect();
      mql?.removeEventListener?.("change", sync);
    };
  }, [contextTheme]);

  return theme;
}

function collectArtifactRegistration(artifact: ResolvedVolvelleArtifact | null): {
  readonly docIds: readonly string[];
  readonly suiteFigures: readonly SuiteFigureTargetMeta[];
} {
  if (!artifact) {
    return { docIds: [], suiteFigures: [] };
  }
  if (artifact.kind === "document") {
    return { docIds: [artifact.document.id], suiteFigures: [] };
  }
  const ids = new Set<string>([artifact.suite.id]);
  const suiteFigures: SuiteFigureTargetMeta[] = [];
  for (const fig of artifact.suite.figures) {
    ids.add(fig.id);
    ids.add(fig.document.id);
    suiteFigures.push({
      figureId: fig.id,
      documentId: fig.document.id,
      sceneIds: fig.document.presentation.order,
    });
  }
  return { docIds: [...ids], suiteFigures };
}

function resolveActiveSuiteFigureId(
  artifact: ResolvedVolvelleArtifact | null,
  selectedFigureId: string | null,
  configuredFigure: string | null
): string | null {
  if (artifact?.kind !== "suite") {
    return null;
  }
  const figures = artifact.suite.figures;
  if (selectedFigureId && figures.some((f) => f.id === selectedFigureId)) {
    return selectedFigureId;
  }
  if (configuredFigure && figures.some((f) => f.id === configuredFigure)) {
    return configuredFigure;
  }
  return figures[0]?.id ?? null;
}

interface CueRegistrationController {
  readonly activeFigureId: string | null;
  readonly onReady: (handle: VolvelleHandle | null) => void;
  readonly onFigureChange: (nextFigureId: string) => void;
  readonly onInteract: () => void;
}

function useVolvelleCueRegistration(
  instanceId: string,
  artifact: ResolvedVolvelleArtifact | null,
  configuredFigure: string | null,
  stageRef: React.RefObject<HTMLDivElement | null>
): CueRegistrationController {
  const handleRef = useRef<VolvelleHandle | null>(null);
  const [selectedFigureId, setSelectedFigureId] = useState<string | null>(configuredFigure);
  const { docIds, suiteFigures } = useMemo(() => collectArtifactRegistration(artifact), [artifact]);
  const activeFigureId = useMemo(
    () => resolveActiveSuiteFigureId(artifact, selectedFigureId, configuredFigure),
    [artifact, configuredFigure, selectedFigureId]
  );
  const activeFigureIdRef = useRef<string | null>(activeFigureId);

  useLayoutEffect(() => {
    activeFigureIdRef.current = activeFigureId;
  }, [activeFigureId]);

  useEffect(() => {
    if (docIds.length === 0) {
      return undefined;
    }
    return registerVolvelleInstance({
      instanceId,
      docIds,
      suiteFigures,
      getActiveFigureId: () => activeFigureIdRef.current,
      switchFigure: (nextFigureId: string) => {
        activeFigureIdRef.current = nextFigureId;
        setSelectedFigureId(nextFigureId);
      },
      getHandle: () => handleRef.current,
      getElement: () => stageRef.current,
      isPinned: () => Boolean(stageRef.current?.closest(".pinnable-stage.is-pinned")),
    });
  }, [docIds, instanceId, stageRef, suiteFigures]);

  const onReady = useCallback(
    (handle: VolvelleHandle | null) => {
      handleRef.current = handle;
      notifyVolvelleHandleReady(instanceId, handle);
    },
    [instanceId]
  );

  const onFigureChange = useCallback(
    (nextFigureId: string) => {
      activeFigureIdRef.current = nextFigureId;
      setSelectedFigureId(nextFigureId);
      markVolvelleInteracted(instanceId);
      notifyVolvelleFigureChanged(instanceId, nextFigureId);
    },
    [instanceId]
  );

  const onInteract = useCallback(() => {
    markVolvelleInteracted(instanceId);
  }, [instanceId]);

  return { activeFigureId, onReady, onFigureChange, onInteract };
}

function VolvelleStage({ config }: { readonly config: VolvelleEmbedConfig }) {
  const instanceId = useId();
  const stageRef = useRef<HTMLDivElement>(null);
  const height = config.height ?? DEFAULT_VOLVELLE_HEIGHT;
  const theme = usePathielTheme();
  const { artifact, error } = useVolvelleArtifact(config);
  const { activeFigureId, onReady, onFigureChange, onInteract } = useVolvelleCueRegistration(
    instanceId,
    artifact,
    config.figure,
    stageRef
  );

  useLayoutEffect(() => {
    stageRef.current?.style.setProperty("--volvelle-embed-height", `${height}px`);
  }, [height]);

  if (error) {
    return (
      <div ref={stageRef} className="volvelle-embed-stage">
        <div className="volvelle-embed-placeholder volvelle-embed-error" role="alert">
          {error}
        </div>
      </div>
    );
  }
  if (!artifact) {
    return (
      <div ref={stageRef} className="volvelle-embed-stage">
        <div className="volvelle-embed-placeholder muted">Loading visualization…</div>
      </div>
    );
  }

  return (
    <div
      ref={stageRef}
      className="volvelle-embed-stage"
      onPointerDown={onInteract}
      onFocusCapture={onInteract}
    >
      <Suspense
        fallback={<div className="volvelle-embed-placeholder muted">Loading visualization…</div>}
      >
        <LazyVolvelleStage
          artifact={artifact}
          config={config}
          theme={theme}
          activeFigureId={activeFigureId}
          onFigureChange={onFigureChange}
          onReady={onReady}
          onInteract={onInteract}
        />
      </Suspense>
    </div>
  );
}

export function VolvelleEmbed({ raw }: { readonly raw: string }) {
  const parsed = useMemo(() => parseVolvelleEmbed(raw), [raw]);
  if ("error" in parsed) {
    return (
      <div className="widget-card widget-recovery" role="alert">
        {parsed.error}
      </div>
    );
  }
  if (parsed.caption) {
    return (
      <figure className="volvelle-embed">
        <VolvelleStage config={parsed} />
        <figcaption className="volvelle-embed-caption">{parsed.caption}</figcaption>
      </figure>
    );
  }
  return (
    <div className="volvelle-embed">
      <VolvelleStage config={parsed} />
    </div>
  );
}

export function PinnableVolvelle({ raw }: { readonly raw: string }) {
  const parsed = useMemo(() => parseVolvelleEmbed(raw), [raw]);
  if ("error" in parsed) {
    return <VolvelleEmbed raw={raw} />;
  }
  const label = parsed.caption?.trim() || parsed.inlineLabel || "Interactive figure";
  return (
    <PinnableEmbed label={label}>
      <VolvelleEmbed raw={raw} />
    </PinnableEmbed>
  );
}
