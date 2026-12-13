import { useMemo } from "react";
import { Plus, X } from "lucide-react";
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
  usePicked,
  useRows,
} from "./formState";
import type { EditorProps } from "./DomainForms";
import { DIMENSION_LABEL } from "./library";
import type {
  AnswerKey,
  Choice,
  Criterion,
  Dimension,
  Document,
  QuestionData,
  QuestionKind,
  Target,
} from "./types";

const FORMATS: { value: QuestionKind; label: string }[] = [
  { value: "single_choice", label: "Choose one" },
  { value: "multiple_choice", label: "Choose all that apply" },
  { value: "short_answer", label: "Short answer (exact match)" },
  { value: "explanation", label: "Explanation" },
  { value: "mathematical", label: "Derivation" },
  { value: "scenario", label: "Scenario" },
  { value: "practical", label: "Practical exercise" },
];
const DIMENSIONS = Object.entries(DIMENSION_LABEL)
  .filter(([value]) => value !== "general")
  .map(([value, label]) => ({
    value: value as Dimension,
    label,
  }));
const TARGET_KINDS = ["topic", "concept", "term", "lesson", "article", "worked_example"];

type Mode = "choices" | "exact" | "rubric";
function modeOf(k: QuestionKind): Mode {
  if (k === "single_choice" || k === "multiple_choice") {
    return "choices";
  }
  return k === "short_answer" ? "exact" : "rubric";
}

function toggled(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

const nextChoiceId = (choices: Choice[]) =>
  "abcdefghijklmnopqrstuvwxyz".split("").find((c) => !choices.some((x) => x.id === c)) ??
  `c${choices.length + 1}`;

function ChoicesEditor({
  multi,
  choices,
  correct,
  onChoices,
  onCorrect,
}: {
  multi: boolean;
  choices: Choice[];
  correct: string[];
  onChoices: (c: Choice[]) => void;
  onCorrect: (ids: string[]) => void;
}) {
  const toggle = (id: string) => onCorrect(multi ? toggled(correct, id) : [id]);
  return (
    <fieldset className="field list-editor">
      <legend className="field-label">Choices · mark the correct {multi ? "ones" : "one"}</legend>
      {choices.map((c, i) => (
        <div key={c.id} className="list-editor-row">
          <input
            type={multi ? "checkbox" : "radio"}
            name="correct-choice"
            aria-label={`Choice ${i + 1} is correct`}
            checked={correct.includes(c.id)}
            onChange={() => toggle(c.id)}
          />
          <input
            aria-label={`Choice ${i + 1}`}
            value={c.text}
            onChange={(e) =>
              onChoices(choices.map((x) => (x.id === c.id ? { ...x, text: e.target.value } : x)))
            }
          />
          <button
            type="button"
            className="icon-button"
            aria-label={`Remove choice ${i + 1}`}
            onClick={() => onChoices(choices.filter((x) => x.id !== c.id))}
          >
            <X size={14} />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() => onChoices([...choices, { id: nextChoiceId(choices), text: "" }])}
      >
        <Plus size={14} /> Add choice
      </button>
    </fieldset>
  );
}

function RubricEditor({
  criteria,
  onChange,
}: {
  criteria: Criterion[];
  onChange: (c: Criterion[]) => void;
}) {
  const update = (i: number, patch: Partial<Criterion>) =>
    onChange(criteria.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  return (
    <fieldset className="field list-editor">
      <legend className="field-label">What a strong answer covers</legend>
      {criteria.map((c, i) => (
        <div key={c.id} className="list-editor-row">
          <input
            aria-label={`Criterion ${i + 1}`}
            value={c.description}
            onChange={(e) => update(i, { description: e.target.value })}
          />
          <input
            className="narrow"
            type="number"
            min="0"
            step="0.5"
            aria-label={`Weight of criterion ${i + 1}`}
            value={c.weight}
            onChange={(e) => update(i, { weight: Number(e.target.value) })}
          />
          <button
            type="button"
            className="icon-button"
            aria-label={`Remove criterion ${i + 1}`}
            onClick={() => onChange(criteria.filter((_, j) => j !== i))}
          >
            <X size={14} />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() =>
          onChange([...criteria, { id: `c${Date.now().toString(36)}`, description: "", weight: 1 }])
        }
      >
        <Plus size={14} /> Add criterion
      </button>
    </fieldset>
  );
}

/** "The topic as a whole" plus each objective of the chosen topic. */
function useObjectiveOptions(studio: EditorProps["index"], itemId: string) {
  const data = studio.byId.get(itemId)?.document.data;
  return useMemo(() => {
    if (data?.type !== "topic" || data.objectives.length === 0) {
      return [];
    }
    return [
      { value: "", label: "The topic as a whole" },
      ...data.objectives.map((o) => ({ value: o.id, label: o.text })),
    ];
  }, [data]);
}

function TargetRow({
  target: t,
  index: i,
  studio,
  update,
  remove,
}: {
  target: Target;
  index: number;
  studio: EditorProps["index"];
  update: (i: number, patch: Partial<Target>) => void;
  remove: (i: number) => void;
}) {
  const picked = usePicked(t.item_id);
  const objectives = useObjectiveOptions(studio, t.item_id);
  const set = useMemo(
    () => ({
      item: (ids: string[]) => update(i, { item_id: ids[0] ?? "", objective_id: null }),
      objective: (v: string) => update(i, { objective_id: v || null }),
      dimension: (dimension: Dimension) => update(i, { dimension }),
    }),
    [i, update]
  );
  return (
    <div className="target-row">
      <ContentPicker
        label="Item"
        options={studio.options}
        kinds={TARGET_KINDS}
        value={picked}
        onChange={set.item}
      />
      {objectives.length > 0 && (
        <SelectField
          label="Objective"
          value={t.objective_id ?? ""}
          options={objectives}
          onChange={set.objective}
        />
      )}
      <SelectField
        label="Skill"
        value={t.dimension}
        options={DIMENSIONS}
        onChange={set.dimension}
      />
      <button
        type="button"
        className="icon-button"
        aria-label={`Remove target ${i + 1}`}
        onClick={() => remove(i)}
      >
        <X size={14} />
      </button>
    </div>
  );
}

function TargetsEditor({
  index,
  targets,
  onChange,
}: {
  index: EditorProps["index"];
  targets: Target[];
  onChange: (t: Target[]) => void;
}) {
  const rows = useRows(targets, onChange);
  return (
    <fieldset className="field list-editor">
      <legend className="field-label">Evidence goes to</legend>
      {targets.map((t, i) => (
        <TargetRow
          // Targets have no identity of their own; position is the key.
          key={i}
          target={t}
          index={i}
          studio={index}
          update={rows.update}
          remove={rows.remove}
        />
      ))}
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() =>
          onChange([...targets, { item_id: "", objective_id: null, dimension: "explanation" }])
        }
      >
        <Plus size={14} /> Add target
      </button>
    </fieldset>
  );
}

type QuestionDraft = ReturnType<typeof initialQuestion>;

function buildAnswer(d: QuestionDraft): AnswerKey {
  const mode = modeOf(d.kind);
  if (mode === "choices") {
    return { type: "choices", ids: d.correct };
  }
  if (mode === "exact") {
    return { type: "exact", accepted: splitLines(d.accepted) };
  }
  return {
    type: "rubric",
    criteria: d.criteria.filter((c) => c.description.trim()),
    model_answer: d.model,
  };
}

function splitLines(text: string): string[] {
  return text
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
}

const BLANK_QUESTION: QuestionData = {
  type: "question",
  question_kind: "explanation",
  choices: [],
  targets: [],
};

/** Answer-key fields for each format; only the current format's are saved. */
function initialKey(key: AnswerKey | undefined) {
  return {
    correct: key?.type === "choices" ? key.ids : [],
    accepted: key?.type === "exact" ? key.accepted.join("\n") : "",
    criteria: key?.type === "rubric" ? key.criteria : [],
    model: key?.type === "rubric" ? key.model_answer : "",
  };
}

function initialQuestion(doc: Document | undefined) {
  const data = dataOf(doc, BLANK_QUESTION);
  return {
    ...baseFields(doc),
    kind: data.question_kind,
    choices: data.choices,
    explanation: data.explanation ?? "",
    targets: data.targets,
    ...initialKey(data.answer),
  };
}

type Field = <K extends keyof QuestionDraft>(key: K) => (value: QuestionDraft[K]) => void;

/** The answer key editor that fits the chosen format. */
function AnswerFields({ draft: d, field }: { draft: QuestionDraft; field: Field }) {
  const mode = modeOf(d.kind);
  if (mode === "choices") {
    return (
      <ChoicesEditor
        multi={d.kind === "multiple_choice"}
        choices={d.choices}
        correct={d.correct}
        onChoices={field("choices")}
        onCorrect={field("correct")}
      />
    );
  }
  if (mode === "exact") {
    return (
      <TextAreaField
        label="Accepted answers"
        rows={3}
        value={d.accepted}
        onChange={field("accepted")}
        hint="One per line. Matching ignores case and surrounding spaces."
      />
    );
  }
  return (
    <>
      <RubricEditor criteria={d.criteria} onChange={field("criteria")} />
      <TextAreaField label="Model answer" rows={6} code value={d.model} onChange={field("model")} />
    </>
  );
}

export function QuestionForm({ index, existing, onSaved }: EditorProps) {
  const doc = existing?.document;
  const { draft: d, field } = useDraft(() => initialQuestion(doc));
  const identity = useIdentity(index, existing, d.title);

  const save = useEditorSave(
    "save_question",
    () => ({
      ...envelope(identity, existing),
      ...carried(doc),
      title: d.title.trim(),
      question_kind: d.kind,
      prompt: d.body,
      choices: modeOf(d.kind) === "choices" ? d.choices : [],
      answer: buildAnswer(d),
      explanation: d.explanation,
      targets: d.targets.filter((t) => t.item_id),
    }),
    onSaved
  );

  return (
    <form className="editor" onSubmit={save.submit}>
      <TextField
        label="Title"
        required
        value={d.title}
        onChange={field("title")}
        hint="Shown in question lists; learners see it above the prompt."
      />
      <SelectField label="Format" value={d.kind} options={FORMATS} onChange={field("kind")} />
      <TextAreaField
        label="Prompt"
        required
        rows={5}
        code
        value={d.body}
        onChange={field("body")}
      />
      <AnswerFields draft={d} field={field} />
      <TextAreaField
        label="Explanation"
        rows={3}
        code
        value={d.explanation}
        onChange={field("explanation")}
        hint="Shown after the learner answers."
      />
      <TargetsEditor index={index} targets={d.targets} onChange={field("targets")} />
      <IdentityFields identity={identity} index={index} />
      <EditorFooter
        label={submitLabel(existing, "Create question")}
        pending={save.pending}
        error={save.error}
      />
    </form>
  );
}
