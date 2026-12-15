import { conceptRole, CONCEPT_KINDS } from "./concepts";
import { ContentPicker } from "./ContentPicker";
import { BodyUpload } from "./UploadControl";
import { InstructionalDesignEditor } from "./InstructionalDesignEditor";
import { designDraft, designPayload, designStarted } from "./instructionalDesign";
import { EditorFooter, IdentityFields, SelectField, TextAreaField, TextField } from "./FormFields";
import {
  baseFields,
  envelope,
  submitLabel,
  useDraft,
  useEditorSave,
  useIdentity,
  type Identity,
} from "./formState";
import {
  keepLinks,
  linkTargets,
  splitList,
  type IndexEntry,
  type StudioIndex,
} from "./authoringIndex";
import type { EditorProps } from "./DomainForms";
import type { Document } from "./types";

const KNOWLEDGE_KINDS = [
  { value: "concept", label: "Concept (one idea or mechanism)" },
  { value: "lesson", label: "Lesson (structured instruction)" },
  { value: "worked_example", label: "Worked example (step-by-step solution)" },
  { value: "article", label: "Article (extended treatment)" },
  { value: "term", label: "Term (short definition)" },
] as const;
type KnowledgeKind = (typeof KNOWLEDGE_KINDS)[number]["value"];
const CONCEPT_LABELS: Record<string, string> = {
  teaches: "Concepts taught",
  part_of: "Part of",
  demonstrates: "Concepts demonstrated",
};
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

/** The design a lesson was published with, if it has one. */
function publishedDesign(doc: Document | undefined) {
  return doc?.data.type === "lesson" ? doc.data.instructional_design : undefined;
}

function initialKnowledge(doc: Document | undefined, initialKind?: string) {
  return {
    ...baseFields(doc),
    kind: resolveKnowledgeKind(doc, initialKind),
    ...knowledgeTypeExtras(doc),
    design: designDraft(publishedDesign(doc)),
    prereqs: linkTargets(doc?.links, "prerequisite"),
    concepts: linkTargets(doc?.links, conceptRole(doc?.data.type)),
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

type KnowledgeDraft = ReturnType<typeof initialKnowledge>;

/**
 * A new lesson needs a design, and a lesson that has one keeps one. A lesson published without
 * one stays as it is until the author starts writing its design.
 */
function designExpected(d: KnowledgeDraft, doc: Document | undefined): boolean {
  return !doc || Boolean(publishedDesign(doc)) || designStarted(d.design, d.concepts);
}

function lessonFields(d: KnowledgeDraft, doc: Document | undefined) {
  if (d.kind !== "lesson") {
    return {};
  }
  const design = designExpected(d, doc)
    ? { instructional_design: designPayload(d.design, d.concepts) }
    : {};
  return { assessments: d.assessments, ...design };
}

function useKnowledgeSave(
  d: KnowledgeDraft,
  identity: Identity,
  existing: IndexEntry | null,
  onSaved: EditorProps["onSaved"]
) {
  const doc = existing?.document;
  return useEditorSave(
    "save_knowledge",
    () => ({
      ...envelope(identity, existing),
      kind: d.kind,
      title: d.title.trim(),
      summary: d.summary,
      body: d.body,
      tags: splitList(d.tags),
      aliases: d.kind === "term" ? splitList(d.aliases) : [],
      ...lessonFields(d, doc),
      links: [
        ...keepLinks(doc?.links, ["prerequisite", "related", "teaches", "part_of", "demonstrates"]),
        ...(conceptRole(d.kind)
          ? d.concepts.map((target_id) => ({ target_id, relation: conceptRole(d.kind) }))
          : []),
        ...d.prereqs.map((target_id) => ({ target_id, relation: "prerequisite" })),
        ...d.related.map((target_id) => ({ target_id, relation: "related" })),
      ],
      rationale: d.rationale.trim() || null,
    }),
    onSaved
  );
}

/** The Markdown text of a reading, with the button that uploads a file into it. */
function BodyField({ body, onBody }: { body: string; onBody: (next: string) => void }) {
  return (
    <>
      <TextAreaField
        label="Text"
        rows={18}
        code
        value={body}
        onChange={onBody}
        hint="Markdown with $math$, ```mermaid, ```widget, ```check, blocks such as :::figure Caption ... ::: and [links](pathiel:id)."
      />
      <BodyUpload body={body} onBody={onBody} />
    </>
  );
}

/** The concepts an item teaches, demonstrates or belongs to. Kinds with no such role show nothing. */
function ConceptsPicker({
  kind,
  value,
  options,
  onChange,
}: {
  kind: KnowledgeKind;
  value: string[];
  options: StudioIndex["options"];
  onChange: (ids: string[]) => void;
}) {
  const role = conceptRole(kind);
  if (!role) {
    return null;
  }
  return (
    <ContentPicker
      label={CONCEPT_LABELS[role]}
      kinds={CONCEPT_KINDS}
      value={value}
      options={options}
      onChange={onChange}
      multiple
    />
  );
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

  const save = useKnowledgeSave(d, identity, existing, onSaved);
  const lesson = d.kind === "lesson";
  const concepts = (
    <ConceptsPicker
      kind={d.kind}
      value={d.concepts}
      options={others}
      onChange={field("concepts")}
    />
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
      {lesson && concepts}
      {lesson && (
        <InstructionalDesignEditor
          draft={d.design}
          concepts={d.concepts}
          index={index}
          required={designExpected(d, doc)}
          onChange={field("design")}
        />
      )}
      <BodyField body={d.body} onBody={field("body")} />
      <KnowledgeKindExtras
        kind={d.kind}
        aliases={d.aliases}
        assessments={d.assessments}
        options={others}
        onAliases={field("aliases")}
        onAssessments={field("assessments")}
      />
      {!lesson && concepts}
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
