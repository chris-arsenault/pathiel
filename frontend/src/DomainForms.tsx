import { OutcomesEditor, ExclusionsEditor } from "./PathScopeEditor";
import { ContentPicker } from "./ContentPicker";
import { EditorFooter, IdentityFields, TextAreaField, TextField } from "./FormFields";
import {
  baseFields,
  carried,
  dataOf,
  envelope,
  submitLabel,
  useDraft,
  useEditorSave,
  useIdentity,
  type Identity,
  type Saved,
} from "./formState";
import { keepLinks, linkTargets, type IndexEntry, type StudioIndex } from "./authoringIndex";
import type { Document, PathData } from "./types";

export type EditorProps = {
  index: StudioIndex;
  existing: IndexEntry | null;
  onSaved: (s: Saved) => void;
};

const TOPIC_KINDS = ["topic"];
const ASSESSMENT_KINDS = ["assessment"];
const PATH_KINDS = ["path"];

export { KnowledgeForm } from "./KnowledgeForm";
export { ResourceForm } from "./ResourceForm";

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
    department: data.department ?? "",
    before: linkTargets(doc?.links, "prerequisite"),
    after: linkTargets(doc?.links, "progression"),
    related: linkTargets(doc?.links, "related"),
  };
}

type PathDraft = ReturnType<typeof initialPath>;

function pathPayload(d: PathDraft, identity: Identity, existing: IndexEntry | null) {
  return {
    ...envelope(identity, existing),
    ...carried(existing?.document),
    links: [
      ...keepLinks(existing?.document.links, ["prerequisite", "progression", "related"]),
      ...d.before.map((target_id) => ({ target_id, relation: "prerequisite" })),
      ...d.after.map((target_id) => ({ target_id, relation: "progression" })),
      ...d.related.map((target_id) => ({ target_id, relation: "related" })),
    ],
    title: d.title.trim(),
    summary: d.summary,
    goal: d.goal,
    primary: d.primary,
    branches: d.branches,
    assessments: d.assessments,
    outcomes: d.outcomes,
    exclusions: d.exclusions,
    authoring_emphasis: d.authoring_emphasis,
    department: d.department.trim(),
    body: d.body,
  };
}

const CONNECTIONS = [
  { name: "before", label: "Take first", hint: "Paths that lead into this one." },
  { name: "after", label: "Continue with", hint: "Paths that follow this one." },
  { name: "related", label: "Related paths", hint: "Companions with no set order." },
] as const;

/**
 * Where the path is listed: its department, and links to other paths. Paths that follow one
 * another are listed together in order.
 */
function PathPlacement({
  draft,
  field,
  options,
}: {
  draft: PathDraft;
  field: <K extends "department" | "before" | "after" | "related">(
    name: K
  ) => (value: PathDraft[K]) => void;
  options: StudioIndex["options"];
}) {
  return (
    <>
      <TextField
        label="Department"
        value={draft.department}
        onChange={field("department")}
        hint="The name the paths page lists this path under, such as Music. Give paths that belong together the same one."
      />
      {CONNECTIONS.map((c) => (
        <ContentPicker
          key={c.name}
          label={c.label}
          options={options}
          kinds={PATH_KINDS}
          value={draft[c.name]}
          onChange={field(c.name)}
          multiple
          placeholder={c.hint}
        />
      ))}
    </>
  );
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
      <PathPlacement draft={d} field={field} options={index.options} />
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
