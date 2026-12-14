import { OutcomesEditor, ExclusionsEditor } from "./PathScopeEditor";
import { ContentPicker } from "./ContentPicker";
import { EditorFooter, IdentityFields, SelectField, TextAreaField, TextField } from "./FormFields";
import {
  baseFields,
  carried,
  dataOf,
  envelope,
  submitLabel,
  useDraft,
  useEditorSave,
  useIdentity,
  optionsWith,
  type Identity,
  type Saved,
} from "./formState";
import {
  keepLinks,
  linkTargets,
  splitList,
  type IndexEntry,
  type StudioIndex,
} from "./authoringIndex";
import type { Document, PathData, ResourceData } from "./types";

export type EditorProps = {
  index: StudioIndex;
  existing: IndexEntry | null;
  onSaved: (s: Saved) => void;
};

const KNOWLEDGE_KINDS = [
  { value: "concept", label: "Concept (one idea or mechanism)" },
  { value: "lesson", label: "Lesson (structured instruction)" },
  { value: "worked_example", label: "Worked example (step-by-step solution)" },
  { value: "article", label: "Article (extended treatment)" },
  { value: "term", label: "Term (short definition)" },
] as const;
type KnowledgeKind = (typeof KNOWLEDGE_KINDS)[number]["value"];
const TOPIC_KINDS = ["topic"];
const ASSESSMENT_KINDS = ["assessment"];
const READING_KINDS = ["topic", "lesson", "concept", "term", "article", "worked_example"];

function LinkPickers({
  options,
  prereqs,
  related,
  onPrereqs,
  onRelated,
}: {
  options: StudioIndex["options"];
  prereqs: string[];
  related: string[];
  onPrereqs: (ids: string[]) => void;
  onRelated: (ids: string[]) => void;
}) {
  return (
    <>
      <ContentPicker
        label="Prerequisites"
        options={options}
        kinds={READING_KINDS}
        value={prereqs}
        onChange={onPrereqs}
        multiple
      />
      <ContentPicker
        label="Related"
        options={options}
        kinds={READING_KINDS}
        value={related}
        onChange={onRelated}
        multiple
      />
    </>
  );
}

function resolveKnowledgeKind(doc: Document | undefined, initialKind?: string): KnowledgeKind {
  const start = doc?.data.type ?? initialKind ?? "concept";
  return KNOWLEDGE_KINDS.find((k) => k.value === start)?.value ?? "concept";
}

function knowledgeTypeExtras(doc: Document | undefined) {
  if (!doc) {
    return { aliases: "", assessments: [] as string[] };
  }
  const aliases = doc.data.type === "term" ? doc.data.aliases.join(", ") : "";
  const assessments = doc.data.type === "lesson" ? (doc.data.assessments ?? []) : [];
  return { aliases, assessments };
}

function initialKnowledge(doc: Document | undefined, initialKind?: string) {
  return {
    ...baseFields(doc),
    kind: resolveKnowledgeKind(doc, initialKind),
    ...knowledgeTypeExtras(doc),
    prereqs: linkTargets(doc?.links, "prerequisite"),
    related: linkTargets(doc?.links, "related"),
    rationale: "",
  };
}

function KnowledgeKindExtras({
  kind,
  aliases,
  assessments,
  options,
  onAliases,
  onAssessments,
}: {
  kind: KnowledgeKind;
  aliases: string;
  assessments: string[];
  options: StudioIndex["options"];
  onAliases: (value: string) => void;
  onAssessments: (ids: string[]) => void;
}) {
  if (kind === "term") {
    return (
      <TextField label="Also called" value={aliases} onChange={onAliases} hint="Comma-separated." />
    );
  }
  if (kind === "lesson") {
    return (
      <ContentPicker
        label="Attached checks (assessments)"
        options={options}
        kinds={ASSESSMENT_KINDS}
        value={assessments}
        onChange={onAssessments}
        multiple
        placeholder="Optional assessments to launch before or after reading"
      />
    );
  }
  return null;
}

export function KnowledgeForm({
  index,
  existing,
  onSaved,
  initialKind,
}: EditorProps & { initialKind?: string }) {
  const doc = existing?.document;
  const { draft: d, field } = useDraft(() => initialKnowledge(doc, initialKind));
  const identity = useIdentity(index, existing, d.title);
  const others = index.options.filter((o) => o.id !== identity.id);

  const save = useEditorSave(
    "save_knowledge",
    () => ({
      ...envelope(identity, existing),
      kind: d.kind,
      title: d.title.trim(),
      summary: d.summary,
      body: d.body,
      tags: splitList(d.tags),
      aliases: d.kind === "term" ? splitList(d.aliases) : [],
      ...(d.kind === "lesson" ? { assessments: d.assessments } : {}),
      links: [
        ...keepLinks(doc?.links, ["prerequisite", "related"]),
        ...d.prereqs.map((target_id) => ({ target_id, relation: "prerequisite" })),
        ...d.related.map((target_id) => ({ target_id, relation: "related" })),
      ],
      rationale: d.rationale.trim() || null,
    }),
    onSaved
  );

  return (
    <form className="editor" onSubmit={save.submit}>
      <TextField label="Title" required value={d.title} onChange={field("title")} />
      <SelectField label="Kind" value={d.kind} options={KNOWLEDGE_KINDS} onChange={field("kind")} />
      <TextField
        label="Summary"
        value={d.summary}
        onChange={field("summary")}
        hint="One sentence shown in lists and search."
      />
      <TextAreaField
        label="Text"
        rows={18}
        code
        value={d.body}
        onChange={field("body")}
        hint="Markdown with $math$, ```mermaid, ```widget, ```check, :::reveal Title ... ::: and [links](pathiel:id)."
      />
      <KnowledgeKindExtras
        kind={d.kind}
        aliases={d.aliases}
        assessments={d.assessments}
        options={others}
        onAliases={field("aliases")}
        onAssessments={field("assessments")}
      />
      <LinkPickers
        options={others}
        prereqs={d.prereqs}
        related={d.related}
        onPrereqs={field("prereqs")}
        onRelated={field("related")}
      />
      <TextField label="Tags" value={d.tags} onChange={field("tags")} hint="Comma-separated." />
      <IdentityFields identity={identity} index={index} />
      <EditorFooter
        label={submitLabel(existing, "Create")}
        pending={save.pending}
        error={save.error}
        rationale={d.rationale}
        onRationale={field("rationale")}
      />
    </form>
  );
}

const SOURCE_TYPES = [
  "paper",
  "book",
  "course",
  "lecture",
  "video",
  "article",
  "repository",
  "dataset",
];

const BLANK_RESOURCE: ResourceData = {
  type: "resource",
  url: "",
  resource_type: "paper",
  authors: [],
};

function initialResource(doc: Document | undefined) {
  const data = dataOf(doc, BLANK_RESOURCE);
  return {
    ...baseFields(doc),
    url: data.url,
    type: data.resource_type,
    authors: data.authors.join(", "),
    publication: data.publication ?? "",
  };
}

export function ResourceForm({ index, existing, onSaved }: EditorProps) {
  const doc = existing?.document;
  const { draft: d, field } = useDraft(() => initialResource(doc));
  const identity = useIdentity(index, existing, d.title);

  const save = useEditorSave(
    "save_resource",
    () => ({
      ...envelope(identity, existing),
      ...carried(doc),
      title: d.title.trim(),
      url: d.url.trim(),
      resource_type: d.type,
      authors: splitList(d.authors),
      publication: d.publication.trim() || null,
      summary: d.summary,
    }),
    onSaved
  );

  return (
    <form className="editor" onSubmit={save.submit}>
      <TextField label="Title" required value={d.title} onChange={field("title")} />
      <TextField
        label="Link"
        type="url"
        required
        value={d.url}
        onChange={field("url")}
        hint="YouTube links play inline on topic pages."
      />
      <div className="field-row">
        <SelectField
          label="Type"
          value={d.type}
          options={optionsWith(SOURCE_TYPES, d.type)}
          onChange={field("type")}
        />
        <TextField
          label="Published in"
          value={d.publication}
          onChange={field("publication")}
          placeholder="Venue, year"
        />
      </div>
      <TextField
        label="Authors"
        value={d.authors}
        onChange={field("authors")}
        hint="Comma-separated."
      />
      <TextAreaField label="Summary" rows={3} value={d.summary} onChange={field("summary")} />
      <IdentityFields identity={identity} index={index} />
      <EditorFooter
        label={submitLabel(existing, "Add source")}
        pending={save.pending}
        error={save.error}
      />
    </form>
  );
}

const BLANK_PATH: PathData = { type: "path", goal: "", primary: [], branches: [] };

function initialPath(doc: Document | undefined) {
  const data = dataOf(doc, BLANK_PATH);
  return {
    ...baseFields(doc),
    ...data,
    assessments: data.assessments ?? [],
    outcomes: data.outcomes ?? [],
    exclusions: data.exclusions ?? [],
    authoring_emphasis: data.authoring_emphasis ?? "",
  };
}

function pathPayload(
  d: ReturnType<typeof initialPath>,
  identity: Identity,
  existing: IndexEntry | null
) {
  return {
    ...envelope(identity, existing),
    ...carried(existing?.document),
    title: d.title.trim(),
    summary: d.summary,
    goal: d.goal,
    primary: d.primary,
    branches: d.branches,
    assessments: d.assessments,
    outcomes: d.outcomes,
    exclusions: d.exclusions,
    authoring_emphasis: d.authoring_emphasis,
    body: d.body,
  };
}

export function PathForm({ index, existing, onSaved }: EditorProps) {
  const doc = existing?.document;
  const { draft: d, field } = useDraft(() => initialPath(doc));
  const identity = useIdentity(index, existing, d.title);
  const branchCount = d.branches.length;

  const save = useEditorSave("save_path", () => pathPayload(d, identity, existing), onSaved);

  return (
    <form className="editor" onSubmit={save.submit}>
      <TextField label="Title" required value={d.title} onChange={field("title")} />
      <TextField
        label="Summary"
        value={d.summary}
        onChange={field("summary")}
        hint="Who the path is for, in one sentence."
      />
      <TextAreaField
        label="Goal"
        required
        rows={3}
        value={d.goal}
        onChange={field("goal")}
        hint="What the learner can do at the end."
      />
      <OutcomesEditor value={d.outcomes} onChange={field("outcomes")} />
      <ContentPicker
        label="Main route"
        options={index.options}
        kinds={TOPIC_KINDS}
        value={d.primary}
        onChange={field("primary")}
        multiple
        placeholder="Add topics in study order"
      />
      {branchCount > 0 && (
        <p className="hint">
          {branchCount === 1 ? "1 branch is" : `${branchCount} branches are`} kept as they are. Add
          branches from the path page.
        </p>
      )}
      <ContentPicker
        label="Path assessments"
        options={index.options}
        kinds={ASSESSMENT_KINDS}
        value={d.assessments}
        onChange={field("assessments")}
        multiple
      />
      <ExclusionsEditor path={d} options={index.options} onChange={field("exclusions")} />
      <TextAreaField
        label="Authoring emphasis"
        hint="Markdown for authors only."
        code
        value={d.authoring_emphasis}
        onChange={field("authoring_emphasis")}
      />
      <TextAreaField
        label="About this path"
        rows={6}
        code
        value={d.body}
        onChange={field("body")}
      />
      <IdentityFields identity={identity} index={index} />
      <EditorFooter
        label={submitLabel(existing, "Create path")}
        pending={save.pending}
        error={save.error}
      />
    </form>
  );
}
