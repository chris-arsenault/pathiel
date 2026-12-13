import { useCallback, useMemo, useState } from "react";
import { Code2, Play, RotateCcw } from "lucide-react";
import { WidgetFrame, type WidgetRuntimeError } from "./WidgetFrame";
import type { Document, WidgetData } from "./types";

function formatProps(value: Record<string, unknown> | null | undefined): string {
  return JSON.stringify(value ?? {}, null, 2);
}

function parsePropsJson(raw: string): { value?: Record<string, unknown>; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { value: {} };
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { error: "Props must be a JSON object." };
    }
    return { value: parsed as Record<string, unknown> };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Invalid JSON" };
  }
}

function InspectorPanes({
  propsText,
  parseError,
  embedSnippet,
  fallback,
  onChangeProps,
  onApply,
  onReset,
}: {
  propsText: string;
  parseError: string | null;
  embedSnippet: string;
  fallback?: string;
  onChangeProps: (next: string) => void;
  onApply: () => void;
  onReset: () => void;
}) {
  return (
    <div className="inspector-grid">
      <div className="inspector-pane">
        <div className="inspector-head">
          <h3>Preview props (JSON)</h3>
          <div className="inspector-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onApply}>
              <Play size={13} /> Apply props
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onReset}>
              <RotateCcw size={13} /> Defaults
            </button>
          </div>
        </div>
        <textarea
          className="code-area"
          rows={6}
          aria-label="Preview props JSON"
          value={propsText}
          onChange={(e) => onChangeProps(e.target.value)}
        />
        {parseError && <p className="field-error">{parseError}</p>}
      </div>

      <div className="inspector-pane">
        <div className="inspector-head">
          <h3>Embed in Markdown</h3>
        </div>
        <pre className="embed-snippet">{embedSnippet}</pre>
        {fallback && (
          <p className="hint">
            <strong>Fallback:</strong> {fallback}
          </p>
        )}
      </div>
    </div>
  );
}

export function WidgetInspector({ doc, data }: { doc: Document; data: WidgetData }) {
  const initialJson = useMemo(() => formatProps(data.default_props), [data.default_props]);
  const [propsText, setPropsText] = useState(initialJson);
  const [appliedProps, setAppliedProps] = useState<Record<string, unknown>>(
    () => data.default_props ?? {}
  );
  const [parseError, setParseError] = useState<string | null>(null);
  const [runtimeError, setRuntimeError] = useState<WidgetRuntimeError | null>(null);
  const [showSource, setShowSource] = useState(false);

  const applyProps = useCallback(() => {
    const parsed = parsePropsJson(propsText);
    if (parsed.error) {
      setParseError(parsed.error);
      return;
    }
    setParseError(null);
    setAppliedProps(parsed.value ?? {});
  }, [propsText]);

  const resetProps = useCallback(() => {
    setPropsText(initialJson);
    setParseError(null);
    setAppliedProps(data.default_props ?? {});
  }, [data.default_props, initialJson]);

  const embedSnippet = useMemo(() => {
    const payload =
      Object.keys(appliedProps).length > 0
        ? JSON.stringify({ id: doc.id, props: appliedProps }, null, 2)
        : doc.id;
    return `\`\`\`widget\n${payload}\n\`\`\``;
  }, [appliedProps, doc.id]);

  return (
    <section className="doc-section widget-inspector" aria-label="Widget preview and inspector">
      <WidgetFrame
        widgetId={doc.id}
        props={appliedProps}
        showLink={false}
        onRuntimeError={setRuntimeError}
      />
      {runtimeError && (
        <div className="banner banner-err" role="alert">
          <strong>Runtime diagnostic ({runtimeError.kind}):</strong> {runtimeError.message}
        </div>
      )}
      <InspectorPanes
        propsText={propsText}
        parseError={parseError}
        embedSnippet={embedSnippet}
        fallback={data.fallback}
        onChangeProps={setPropsText}
        onApply={applyProps}
        onReset={resetProps}
      />
      <div className="inspector-source">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => setShowSource((v) => !v)}
        >
          <Code2 size={14} /> {showSource ? "Hide TSX source" : "View TSX source"}
        </button>
        {showSource && <pre className="source-preview">{data.source}</pre>}
      </div>
    </section>
  );
}
