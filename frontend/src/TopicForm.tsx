import { CONCEPT_KINDS } from "./concepts";
import { SectionsEditor } from "./SectionsEditor";
import { useMemo } from "react";
import { Plus, X } from "lucide-react";
import { ContentPicker } from "./ContentPicker";
import { EditorFooter, IdentityFields, SelectField, TextAreaField, TextField } from "./FormFields";
import {
  baseFields,
  dataOf,
  envelope,
  submitLabel,
  useDraft,
  useEditorSave,
  useIdentity,
  optionsWith,
  usePicked,
  useRows,
} from "./formState";
import { keepLinks, linkTargets, splitList } from "./authoringIndex";
import { type EditorProps } from "./DomainForms";
import type { Document, Objective, ResourceUse, TopicData } from "./types";

const NO_CONCEPTS: string[] = [];
const DEPTHS = ["diagnostic", "core", "specialization", "practice"];
const MATERIAL_KINDS = ["lesson", "concept", "term", "article", "worked_example"];
const ASSESSMENT_KINDS = ["assessment"];
const PREREQUISITE_KINDS = ["topic", ...MATERIAL_KINDS];
const RESOURCE_KINDS = ["resource"];
const BLANK_SOURCE: ResourceUse = {
  resource_id: "",
  purpose: "",
  core: true,
  locator: null,
  start_seconds: null,
  end_seconds: null,
};

function toClock(seconds?: number | null): string {
  if (seconds == null) {
    return "";
  }
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function fromClock(text: string): number | null {
  const parts = text.trim().split(":").map(Number);
  if (!text.trim() || parts.some((n) => Number.isNaN(n))) {
    return null;
  }
  return parts.reduce((total, n) => total * 60 + n, 0);
}

function ObjectivesEditor({
  options,
  value,
  onChange,
}: {
  options: EditorProps["index"]["options"];
  value: Objective[];
  onChange: (v: Objective[]) => void;
}) {
  const update = (i: number, patch: Partial<Objective>) =>
    onChange(value.map((o, j) => (j === i ? { ...o, ...patch } : o)));
  const align = (i: number) => (ids: string[]) => update(i, { concept_ids: ids });
  return (
    <fieldset className="field list-editor">
      <legend className="field-label">Objectives</legend>
      {value.map((o, i) => (
        <div key={o.id} className="source-editor">
          <div className="list-editor-row">
            <span className="chip-index">{i + 1}</span>
            <input
              aria-label={`Objective ${i + 1}`}
              value={o.text}
              placeholder="What the learner can do"
              onChange={(e) => update(i, { text: e.target.value })}
            />
            <button
              type="button"
              className="icon-button"
              aria-label={`Remove objective ${i + 1}`}
              onClick={() => onChange(value.filter((_, j) => j !== i))}
            >
              <X size={14} />
            </button>
          </div>
          <ContentPicker
            label="Objective concepts"
            value={o.concept_ids ?? NO_CONCEPTS}
            kinds={CONCEPT_KINDS}
            multiple
            options={options}
            onChange={align(i)}
          />
        </div>
      ))}
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() => onChange([...value, { id: crypto.randomUUID(), text: "" }])}
      >
        <Plus size={14} /> Add objective
      </button>
    </fieldset>
  );
}

function SourceRow({
  use,
  index,
  options,
  update,
  remove,
}: {
  use: ResourceUse;
  index: number;
  options: EditorProps["index"]["options"];
  update: (i: number, patch: Partial<ResourceUse>) => void;
  remove: (i: number) => void;
}) {
  const picked = usePicked(use.resource_id);
  const set = useMemo(
    () => ({
      resource: (ids: string[]) => update(index, { resource_id: ids[0] ?? "" }),
      purpose: (purpose: string) => update(index, { purpose }),
      locator: (locator: string) => update(index, { locator }),
      start: (t: string) => update(index, { start_seconds: fromClock(t) }),
      end: (t: string) => update(index, { end_seconds: fromClock(t) }),
    }),
    [index, update]
  );
  return (
    <div className="source-editor">
      <ContentPicker
        label="Source"
        options={options}
        kinds={RESOURCE_KINDS}
        value={picked}
        onChange={set.resource}
      />
      <TextField label="Why read it" value={use.purpose} onChange={set.purpose} />
      <div className="field-row">
        <TextField
          label="Section"
          value={use.locator ?? ""}
          onChange={set.locator}
          placeholder="Chapter 3, §2…"
        />
        <TextField label="From (m:ss)" value={toClock(use.start_seconds)} onChange={set.start} />
        <TextField label="To (m:ss)" value={toClock(use.end_seconds)} onChange={set.end} />
      </div>
      <div className="source-editor-foot">
        <label className="check">
          <input
            type="checkbox"
            checked={use.core}
            onChange={(e) => update(index, { core: e.target.checked })}
          />
          Core reading
        </label>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => remove(index)}>
          Remove source
        </button>
      </div>
    </div>
  );
}

function SourcesEditor({
  value,
  options,
  onChange,
}: {
  value: ResourceUse[];
  options: EditorProps["index"]["options"];
  onChange: (v: ResourceUse[]) => void;
}) {
  const rows = useRows(value, onChange);
  return (
    <fieldset className="field list-editor">
      <legend className="field-label">Sources</legend>
      {value.map((u, i) => (
        <SourceRow
          // Rows have no identity of their own; position is the key.
          key={i}
          use={u}
          index={i}
          options={options}
          update={rows.update}
          remove={rows.remove}
        />
      ))}
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() => onChange([...value, BLANK_SOURCE])}
      >
        <Plus size={14} /> Add source
      </button>
    </fieldset>
  );
}

const BLANK_TOPIC: TopicData = {
  type: "topic",
  objectives: [],
  materials: [],
  resources: [],
  assessments: [],
  depth: "core",
};

function initialTopic(doc: Document | undefined) {
  const data = dataOf(doc, BLANK_TOPIC);
  return {
    ...baseFields(doc),
    depth: data.depth || "core",
    objectives: data.objectives,
    sections: data.sections ?? [],
    materials: data.materials,
    sources: data.resources,
    assessments: data.assessments,
    prereqs: linkTargets(doc?.links, "prerequisite"),
    rationale: "",
  };
}

type TopicDraft = ReturnType<typeof initialTopic>;

/** What a topic gathers: readings in order, sources, checks and prerequisites. */
function TopicContents({
  draft: d,
  field,
  index,
  others,
}: {
  draft: TopicDraft;
  field: <K extends keyof TopicDraft>(key: K) => (value: TopicDraft[K]) => void;
  index: EditorProps["index"];
  others: EditorProps["index"]["options"];
}) {
  return (
    <>
      <ContentPicker
        label={d.sections.length ? "Additional study materials" : "Study materials"}
        options={others}
        kinds={MATERIAL_KINDS}
        value={d.materials}
        onChange={field("materials")}
        multiple
        placeholder="Add in study order"
      />
      <SourcesEditor value={d.sources} options={index.options} onChange={field("sources")} />
      <ContentPicker
        label="Assessments"
        options={others}
        kinds={ASSESSMENT_KINDS}
        value={d.assessments}
        onChange={field("assessments")}
        multiple
      />
      <ContentPicker
        label="Prerequisites"
        options={others}
        kinds={PREREQUISITE_KINDS}
        value={d.prereqs}
        onChange={field("prereqs")}
        multiple
      />
    </>
  );
}

export function TopicForm({ index, existing, onSaved }: EditorProps) {
  const doc = existing?.document;
  const { draft: d, field } = useDraft(() => initialTopic(doc));
  const identity = useIdentity(index, existing, d.title);
  const others = index.options.filter((o) => o.id !== identity.id);

  const save = useEditorSave(
    "save_topic",
    () => ({
      ...envelope(identity, existing),
      title: d.title.trim(),
      summary: d.summary,
      depth: d.depth,
      body: d.body,
      objectives: d.objectives.filter((o) => o.text.trim()),
      sections: d.sections,
      materials: d.materials,
      resources: d.sources.filter((s) => s.resource_id),
      assessments: d.assessments,
      prerequisites: d.prereqs,
      links: keepLinks(doc?.links, ["prerequisite"]),
      tags: splitList(d.tags),
      rationale: d.rationale.trim() || null,
    }),
    onSaved
  );

  return (
    <form className="editor" onSubmit={save.submit}>
      <TextField label="Title" required value={d.title} onChange={field("title")} />
      <div className="field-row">
        <TextField label="Summary" value={d.summary} onChange={field("summary")} />
        <SelectField
          label="Depth"
          value={d.depth}
          options={optionsWith(DEPTHS, d.depth)}
          onChange={field("depth")}
        />
      </div>
      <ObjectivesEditor options={others} value={d.objectives} onChange={field("objectives")} />
      <TextAreaField
        label="Introduction"
        rows={8}
        code
        value={d.body}
        onChange={field("body")}
        hint="Markdown. Shown above the study materials."
      />
      <SectionsEditor
        value={d.sections}
        objectives={d.objectives}
        options={others}
        onChange={field("sections")}
      />
      <TopicContents draft={d} field={field} index={index} others={others} />
      <TextField label="Tags" value={d.tags} onChange={field("tags")} hint="Comma-separated." />
      <IdentityFields identity={identity} index={index} />
      <EditorFooter
        label={submitLabel(existing, "Create topic")}
        pending={save.pending}
        error={save.error}
        rationale={d.rationale}
        onRationale={field("rationale")}
      />
    </form>
  );
}
