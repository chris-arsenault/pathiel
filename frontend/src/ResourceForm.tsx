import { Plus } from "lucide-react";
import { ContentPicker, type PickerOption } from "./ContentPicker";
import { CONCEPT_KINDS } from "./concepts";
import { LinkUpload } from "./UploadControl";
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
  useRows,
  usePicked,
} from "./formState";
import { keepLinks, splitList } from "./authoringIndex";
import type { Document, ResourceData, LinkRef } from "./types";
import type { EditorProps } from "./DomainForms";

function CoverageRow({
  link,
  options,
  index,
  update,
  remove,
}: {
  link: LinkRef;
  options: PickerOption[];
  index: number;
  update: (index: number, patch: Partial<LinkRef>) => void;
  remove: (index: number) => void;
}) {
  const picked = usePicked(link.target_id);
  function field(key: "locator" | "explanation") {
    return (value: string) => update(index, { [key]: value });
  }
  function seconds(key: "start_seconds" | "end_seconds") {
    return (value: string) => update(index, { [key]: value ? Number(value) : undefined });
  }
  function select(ids: string[]) {
    update(index, { target_id: ids[0] ?? "" });
  }
  return (
    <div className="source-editor">
      <ContentPicker
        label="Covered concept"
        options={options}
        kinds={CONCEPT_KINDS}
        value={picked}
        onChange={select}
      />
      <TextField
        label="Chapter, section or pages"
        value={link.locator ?? ""}
        onChange={field("locator")}
        hint="Enter a location or a video start time."
      />
      <div className="field-row">
        <TextField
          label="Start (seconds)"
          type="number"
          value={String(link.start_seconds ?? "")}
          onChange={seconds("start_seconds")}
        />
        <TextField
          label="End (seconds)"
          type="number"
          value={String(link.end_seconds ?? "")}
          onChange={seconds("end_seconds")}
        />
      </div>
      <TextField
        label="Coverage note"
        value={link.explanation ?? ""}
        onChange={field("explanation")}
      />
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => remove(index)}>
        Remove passage
      </button>
    </div>
  );
}

function CoverageEditor({
  value,
  options,
  onChange,
}: {
  value: LinkRef[];
  options: PickerOption[];
  onChange: (v: LinkRef[]) => void;
}) {
  const rows = useRows(value, onChange);
  return (
    <fieldset className="field list-editor">
      <legend className="field-label">Concept coverage</legend>
      {value.map((link, index) => (
        <CoverageRow key={index} link={link} options={options} index={index} {...rows} />
      ))}
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() => onChange([...value, { relation: "covers", target_id: "" }])}
      >
        <Plus size={14} />
        Add passage
      </button>
    </fieldset>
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
    coverage: doc?.links.filter((l) => l.relation === "covers") ?? [],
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
      links: [...keepLinks(doc?.links, ["covers"]), ...d.coverage],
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
      <LinkUpload onLink={field("url")} />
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
      <CoverageEditor value={d.coverage} options={index.options} onChange={field("coverage")} />
      <IdentityFields identity={identity} index={index} />
      <EditorFooter
        label={submitLabel(existing, "Add source")}
        pending={save.pending}
        error={save.error}
      />
    </form>
  );
}
