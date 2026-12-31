import "volvelle/viewer.css";
import { useMemo } from "react";
import {
  VolvelleSuiteViewer,
  VolvelleViewer,
  type VolvelleHandle,
  type VolvelleTheme,
} from "volvelle/viewer";
import {
  resolveInitialReaderState,
  type ResolvedVolvelleArtifact,
  type VolvelleEmbedConfig,
} from "./volvelleEmbedConfig";

export interface VolvelleRenderedStageProps {
  readonly artifact: ResolvedVolvelleArtifact;
  readonly config: VolvelleEmbedConfig;
  readonly theme: VolvelleTheme;
  readonly activeFigureId: string | null;
  readonly onFigureChange: (figureId: string) => void;
  readonly onReady: (handle: VolvelleHandle | null) => void;
  readonly onInteract: () => void;
}

export default function VolvelleRenderedStage({
  artifact,
  config,
  theme,
  activeFigureId,
  onFigureChange,
  onReady,
  onInteract,
}: VolvelleRenderedStageProps) {
  const initialReaderState = useMemo(
    () => resolveInitialReaderState(artifact, config, activeFigureId) ?? undefined,
    [activeFigureId, artifact, config]
  );
  const defaultSceneId = config.scene ?? undefined;

  if (artifact.kind === "suite") {
    return (
      <VolvelleSuiteViewer
        suite={artifact.suite}
        theme={theme}
        activeFigureId={activeFigureId ?? undefined}
        defaultFigureId={config.figure ?? undefined}
        onFigureChange={onFigureChange}
        defaultSceneId={defaultSceneId}
        initialReaderState={initialReaderState}
        showNavigation={config.controls}
        onSceneChange={onInteract}
        onReaderStateChange={onInteract}
        onReady={onReady}
      />
    );
  }

  return (
    <VolvelleViewer
      document={artifact.document}
      theme={theme}
      defaultSceneId={defaultSceneId}
      initialReaderState={initialReaderState}
      showNavigation={config.controls}
      onSceneChange={onInteract}
      onReaderStateChange={onInteract}
      onReady={onReady}
    />
  );
}
