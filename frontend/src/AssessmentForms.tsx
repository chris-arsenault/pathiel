import { type FormEvent } from "react";
import { operation } from "./api";
import { useAction } from "./hooks";
import { Segmented } from "./components";
import { DrawEditor } from "./DrawEditor";
import { ContentPicker } from "./ContentPicker";
import { EditorFooter, FieldGroup, IdentityFields, TextAreaField, TextField } from "./FormFields";
import {
  baseFields,
  carried,
  dataOf,
  envelope,
  submitLabel,
  useDraft,
  useEditorSave,
  useIdentity,
  type Saved,
} from "./formState";
import { slugify, type StudioIndex } from "./authoringIndex";
import { invalidateLibrary } from "./library";
import type { EditorProps } from "./DomainForms";
import type { AssessmentData, Document } from "./types";

const MODES = [
  {
    value: "diagnostic" as const,
    label: "Diagnostic",
    hint: "Checks what the learner already knows, so they can skip ahead.",
  },
  {
    value: "practice" as const,
    label: "Practice",
    hint: "Feedback after every answer; answers lock once checked.",
  },
  { value: "quiz" as const, label: "Quiz", hint: "Feedback after submitting; covers one topic." },
  {
    value: "test" as const,
    label: "Test",
    hint: "Feedback after submitting; covers several topics.",
  },
  {
    value: "review" as const,
    label: "Review",
    hint: "Revisits earlier material, with feedback after each answer.",
  },
];
const QUESTION_KINDS = ["question"];
const PATH_KINDS = ["path"];
const TOPIC_KINDS = ["topic"];

const BLANK_ASSESSMENT: AssessmentData = { type: "assessment", mode: "practice", questions: [] };

function initialAssessment(doc: Document | undefined) {
  const { mode, questions, draws = [], shuffle = false } = dataOf(doc, BLANK_ASSESSMENT);
  return { ...baseFields(doc), mode, questions, draws, shuffle };
}

export function AssessmentForm({ index, existing, onSaved }: EditorProps) {
  const doc = existing?.document;
  const { draft: d, field } = useDraft(() => initialAssessment(doc));
  const identity = useIdentity(index, existing, d.title);

  const save = useEditorSave(
    "save_assessment",
    () => ({
      ...envelope(identity, existing),
      ...carried(doc),
      title: d.title.trim(),
      mode: d.mode,
      summary: d.summary,
      questions: d.questions,
      draws: d.draws,
      shuffle: d.shuffle,
    }),
    onSaved
  );

  return (
    <form className="editor" onSubmit={save.submit}>
      <TextField label="Title" required value={d.title} onChange={field("title")} />
      <FieldGroup label="Kind" hint={MODES.find((m) => m.value === d.mode)?.hint}>
        <Segmented label="Kind" value={d.mode} options={MODES} onChange={field("mode")} />
      </FieldGroup>
      <TextField label="Summary" value={d.summary} onChange={field("summary")} />
      <ContentPicker
        label="Fixed questions"
        options={index.options}
        kinds={QUESTION_KINDS}
        value={d.questions}
        onChange={field("questions")}
        multiple
        placeholder="Always include these questions"
      />
      <DrawEditor
        studio={index}
        collection={existing?.collection ?? identity.collection}
        fixed={d.questions}
        draws={d.draws}
        onChange={field("draws")}
      />
      <label className="check">
        <input
          type="checkbox"
          checked={d.shuffle}
          onChange={(e) => field("shuffle")(e.target.checked)}
        />
        Shuffle all questions on each attempt
      </label>
      <IdentityFields identity={identity} index={index} />
      <EditorFooter
        label={submitLabel(existing, "Create assessment")}
        pending={save.pending}
        error={save.error}
      />
    </form>
  );
}

const SCOPES = [
  { value: "personal" as const, label: "Just for me" },
  { value: "canonical" as const, label: "Part of the path" },
];
const SCOPE_HINT = {
  personal: "Added to your own route; the shared path is unchanged.",
  canonical: "Changes the path for everyone who follows it.",
};

type BranchDraft = {
  path: string[];
  scope: "personal" | "canonical";
  title: string;
  description: string;
  from: string[];
  rejoin: string[];
  topics: string[];
};

function branchPayload(d: BranchDraft) {
  return {
    path_id: d.path[0],
    scope: d.scope,
    branch_id: slugify(d.title) || "branch",
    title: d.title.trim(),
    description: d.description,
    from_topic: d.from[0] ?? null,
    rejoin_topic: d.rejoin[0] ?? null,
    topics: d.topics,
    provider: "web",
  };
}

/** Topics on the chosen path's main route: where a branch can leave and rejoin. */
function routeOptions(index: StudioIndex, pathId: string | undefined) {
  const data = index.byId.get(pathId ?? "")?.document.data;
  const route = new Set(data?.type === "path" ? data.primary : []);
  return index.options.filter((o) => route.has(o.id));
}

function JoinPoints({
  options,
  from,
  rejoin,
  onFrom,
  onRejoin,
}: {
  options: StudioIndex["options"];
  from: string[];
  rejoin: string[];
  onFrom: (ids: string[]) => void;
  onRejoin: (ids: string[]) => void;
}) {
  return (
    <div className="field-row">
      <ContentPicker
        label="Leaves after"
        options={options}
        value={from}
        onChange={onFrom}
        placeholder="Topic on the main route"
      />
      <ContentPicker
        label="Rejoins at"
        options={options}
        value={rejoin}
        onChange={onRejoin}
        placeholder="Optional"
      />
    </div>
  );
}

/** Add a branch to a path: a side route that leaves after one topic and may rejoin later. */
export function BranchForm({
  index,
  initialPathId,
  onSaved,
}: {
  index: StudioIndex;
  initialPathId?: string;
  onSaved: (s: Saved) => void;
}) {
  const { draft: d, field } = useDraft<BranchDraft>(() => ({
    path: initialPathId ? [initialPathId] : [],
    scope: "personal",
    title: "",
    description: "",
    from: [],
    rejoin: [],
    topics: [],
  }));
  const action = useAction();
  const onRoute = routeOptions(index, d.path[0]);

  function submit(e: FormEvent) {
    e.preventDefault();
    action.run(
      () => operation("save_branch", branchPayload(d)),
      () => {
        invalidateLibrary();
        onSaved({ id: d.path[0], revision: 0 });
      }
    );
  }

  return (
    <form className="editor" onSubmit={submit}>
      <ContentPicker
        label="Path"
        options={index.options}
        kinds={PATH_KINDS}
        value={d.path}
        onChange={field("path")}
      />
      <FieldGroup label="Who sees it" hint={SCOPE_HINT[d.scope]}>
        <Segmented label="Who sees it" value={d.scope} options={SCOPES} onChange={field("scope")} />
      </FieldGroup>
      <TextField label="Title" required value={d.title} onChange={field("title")} />
      <TextAreaField
        label="When to take it"
        rows={2}
        value={d.description}
        onChange={field("description")}
      />
      <JoinPoints
        options={onRoute}
        from={d.from}
        rejoin={d.rejoin}
        onFrom={field("from")}
        onRejoin={field("rejoin")}
      />
      <ContentPicker
        label="Topics on the branch"
        options={index.options}
        kinds={TOPIC_KINDS}
        value={d.topics}
        onChange={field("topics")}
        multiple
        placeholder="Add in study order"
      />
      <EditorFooter label="Save branch" pending={action.pending} error={action.error} />
    </form>
  );
}
