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
import { type IndexEntry, type StudioIndex } from "./authoringIndex";
import type { Document, PathData } from "./types";

export type EditorProps = {
  index: StudioIndex;
  existing: IndexEntry | null;
  onSaved: (s: Saved) => void;
};

const TOPIC_KINDS = ["topic"];
const ASSESSMENT_KINDS = ["assessment"];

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
