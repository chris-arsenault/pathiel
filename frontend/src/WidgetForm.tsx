import { useCallback, useState } from "react";
import { Check, Play } from "lucide-react";
import { operation } from "./api";
import { ContentPicker } from "./ContentPicker";
import { EditorFooter, IdentityFields, TextAreaField, TextField } from "./FormFields";
import {
  baseFields,
  dataOf,
  envelope,
  submitLabel,
  useDraft,
  useEditorSave,
  useIdentity,
} from "./formState";
import { keepLinks, linkTargets, splitList } from "./authoringIndex";
import type { EditorProps } from "./DomainForms";
import type { Document, WidgetCheckResult, WidgetData } from "./types";

const TARGET_KINDS = ["topic", "lesson", "concept", "term", "article", "worked_example"];

const DEFAULT_WIDGET_SOURCE = `import { useState } from "react";
import { Slider, Metric, MetricRow, Panel } from "@pathiel/widget";

export default function InteractiveWidget({ props }: { props?: { initial?: number } }) {
  const [value, setValue] = useState(props?.initial ?? 1);
  return (
    <Panel title="Interactive exploration">
      <Slider label="Parameter" min={0} max={5} step={0.1} value={value} onChange={setValue} />
      <MetricRow>
        <Metric label="Value" value={value.toFixed(2)} tone="ink" />
        <Metric label="Squared" value={(value * value).toFixed(2)} />
      </MetricRow>
    </Panel>
  );
}
`;

const BLANK_WIDGET: WidgetData = {
  type: "widget",
  runtime: "v1",
  source: DEFAULT_WIDGET_SOURCE,
  fallback: "",
};

function parseOptionalObject(raw: string, label: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const parsed: unknown = JSON.parse(trimmed);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${label} must be a JSON object`);
  }
  return parsed as Record<string, unknown>;
}

function initialWidget(doc: Document | undefined) {
  const data = dataOf(doc, BLANK_WIDGET);
  return {
    ...baseFields(doc),
    runtime: data.runtime || "v1",
    source: data.source || DEFAULT_WIDGET_SOURCE,
    defaultProps: data.default_props ? JSON.stringify(data.default_props, null, 2) : "",
    propsSchema: data.props_schema ? JSON.stringify(data.props_schema, null, 2) : "",
    fallback: data.fallback ?? "",
    related: linkTargets(doc?.links, "related"),
    rationale: "",
  };
}

function diagnosticLocation(line?: number, column?: number): string {
  if (!line) {
    return "";
  }
  const suffix = column ? `:${column}` : "";
  return ` (line ${line}${suffix})`;
}

function CompileStatus({ result }: { result: WidgetCheckResult }) {
  if (result.ok) {
    return (
      <div className="banner banner-ok" role="status">
        <Check size={15} /> Compiled for {result.runtime} ({result.byte_size ?? 0} bytes · imports:{" "}
        {(result.imports ?? []).join(", ") || "none"})
      </div>
    );
  }
  return (
    <div className="compile-diagnostics" role="alert">
      <strong>Compile check failed</strong>
      <ul>
        {result.diagnostics.map((diag, i) => (
          <li key={`${diag.code}-${i}`}>
            <code>{diag.code}</code>
            {diagnosticLocation(diag.line, diag.column)}: {diag.message}
          </li>
        ))}
      </ul>
    </div>
  );
}

type WidgetDraft = ReturnType<typeof initialWidget>;

function WidgetMetaFields({
  draft,
  field,
  options,
}: {
  draft: WidgetDraft;
  field: <K extends keyof WidgetDraft>(key: K) => (value: WidgetDraft[K]) => void;
  options: EditorProps["index"]["options"];
}) {
  return (
    <>
      <div className="field-row">
        <TextAreaField
          label="Default props (JSON)"
          rows={5}
          code
          value={draft.defaultProps}
          onChange={field("defaultProps")}
          hint="Optional JSON object merged with per-embed props."
        />
        <TextAreaField
          label="Props schema (JSON)"
          rows={5}
          code
          value={draft.propsSchema}
          onChange={field("propsSchema")}
          hint="Optional JSON schema documenting embed props for authors."
        />
      </div>
      <TextAreaField
        label="Readable fallback"
        rows={3}
        value={draft.fallback}
        onChange={field("fallback")}
        hint="Shown if the widget fails or hangs, or when a learner prefers a text summary."
      />
      <TextAreaField
        label="Authoring notes"
        rows={4}
        code
        value={draft.body}
        onChange={field("body")}
        hint="Optional Markdown usage guide shown on the widget page."
      />
      <ContentPicker
        label="Related topics or concepts"
        options={options}
        kinds={TARGET_KINDS}
        value={draft.related}
        onChange={field("related")}
        multiple
      />
      <TextField label="Tags" value={draft.tags} onChange={field("tags")} hint="Comma-separated." />
    </>
  );
}

function useWidgetCompileCheck(runtime: string, source: string) {
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<WidgetCheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async () => {
    setChecking(true);
    setError(null);
    try {
      const res = await operation<WidgetCheckResult>("check_widget", { runtime, source });
      setResult(res);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : "Compile check failed.");
    } finally {
      setChecking(false);
    }
  }, [runtime, source]);

  return { checking, result, error, run };
}

export function WidgetForm({ index, existing, onSaved }: EditorProps) {
  const doc = existing?.document;
  const { draft: d, field } = useDraft(() => initialWidget(doc));
  const identity = useIdentity(index, existing, d.title);
  const check = useWidgetCompileCheck(d.runtime, d.source);
  const others = index.options.filter((o) => o.id !== identity.id);

  const save = useEditorSave(
    "save_widget",
    () => ({
      ...envelope(identity, existing),
      title: d.title.trim(),
      summary: d.summary,
      body: d.body,
      runtime: d.runtime,
      source: d.source,
      default_props: parseOptionalObject(d.defaultProps, "Default props"),
      props_schema: parseOptionalObject(d.propsSchema, "Props schema"),
      fallback: d.fallback,
      tags: splitList(d.tags),
      links: [
        ...keepLinks(doc?.links, ["related"]),
        ...d.related.map((target_id) => ({ target_id, relation: "related" })),
      ],
      rationale: d.rationale.trim() || null,
    }),
    onSaved
  );

  return (
    <form className="editor" onSubmit={save.submit}>
      <TextField label="Title" required value={d.title} onChange={field("title")} />
      <TextField
        label="Summary"
        value={d.summary}
        onChange={field("summary")}
        hint="Short description shown in library search and widget headers."
      />
      <TextAreaField
        label="TSX Source (runtime v1)"
        required
        rows={16}
        code
        value={d.source}
        onChange={field("source")}
        hint='Allowed imports: "react" and "@pathiel/widget". Must export a default component.'
      />
      <div className="widget-check-row">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={check.checking}
          onClick={check.run}
        >
          <Play size={13} /> {check.checking ? "Checking…" : "Compile check"}
        </button>
        {check.error && <span className="field-error">{check.error}</span>}
      </div>
      {check.result && <CompileStatus result={check.result} />}
      <WidgetMetaFields draft={d} field={field} options={others} />
      <IdentityFields identity={identity} index={index} />
      <EditorFooter
        label={submitLabel(existing, "Create widget")}
        pending={save.pending}
        error={save.error}
        rationale={d.rationale}
        onRationale={field("rationale")}
      />
    </form>
  );
}
