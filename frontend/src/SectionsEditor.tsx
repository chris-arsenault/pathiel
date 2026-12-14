import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { ContentPicker, type PickerOption } from "./ContentPicker";
import { SelectField, TextAreaField, TextField } from "./FormFields";
import { usePicked } from "./formState";
import type { InstructionSection, Material } from "./instruction";
import type { Objective } from "./types";

type ListProps<T> = { value: T[]; onChange: (next: T[]) => void };
type Sources = { options: PickerOption[]; objectives: Objective[] };
const MATERIALS = ["lesson", "concept", "term", "worked_example", "article", "resource"];
const CHECKS = ["assessment"];
const ROLES = [
  { value: "instruction", label: "Instruction" },
  { value: "prerequisite", label: "Prerequisite" },
  { value: "reference", label: "Reference" },
  { value: "extension", label: "Extension" },
] as const;

function Order<T>({
  value,
  onChange,
  index,
  name,
}: ListProps<T> & { index: number; name: string }) {
  function move(delta: number) {
    const copy = [...value];
    copy.splice(index, 1);
    copy.splice(index + delta, 0, value[index]);
    onChange(copy);
  }
  return (
    <div className="route-order">
      <strong>
        {name} {index + 1}
      </strong>
      <button
        className="icon-button"
        type="button"
        aria-label={"Move " + name + " up"}
        disabled={index === 0}
        onClick={() => move(-1)}
      >
        <ArrowUp size={15} />
      </button>
      <button
        className="icon-button"
        type="button"
        aria-label={"Move " + name + " down"}
        disabled={index === value.length - 1}
        onClick={() => move(1)}
      >
        <ArrowDown size={15} />
      </button>
      <button
        className="icon-button"
        type="button"
        aria-label={"Remove " + name}
        onClick={() => onChange(value.filter((_, i) => i !== index))}
      >
        <X size={15} />
      </button>
    </div>
  );
}

function Choices({
  value,
  onChange,
  options,
  label,
}: ListProps<string> & { options: Objective[]; label: string }) {
  const choices = options.concat(
    value
      .filter((id) => !options.some((o) => o.id === id))
      .map((id) => ({ id, text: "Missing · " + id }))
  );
  if (!choices.length) {
    return null;
  }
  return (
    <fieldset className="field list-editor">
      <legend className="field-label">{label}</legend>
      {choices.map((o) => (
        <label className="check" key={o.id}>
          <input
            type="checkbox"
            checked={value.includes(o.id)}
            onChange={(e) =>
              onChange(e.target.checked ? [...value, o.id] : value.filter((id) => id !== o.id))
            }
          />
          {o.text || o.id}
        </label>
      ))}
    </fieldset>
  );
}

function materialFields(
  items: Material[],
  index: number,
  options: PickerOption[],
  onChange: (items: Material[]) => void
) {
  const m = items[index];
  const lessons = items
    .filter((v, i) => i !== index && !v.lesson_id && v.role === "instruction")
    .map((v) => options.find((o) => o.id === v.item_id && o.kind === "lesson"))
    .flatMap((o) => (o ? [{ value: o.id, label: o.title }] : []));
  const scopes = [{ value: "", label: "Entire section" }, ...lessons];
  if (m.lesson_id && !lessons.some((o) => o.value === m.lesson_id)) {
    scopes.push({ value: m.lesson_id, label: "Missing lesson · " + m.lesson_id });
  }
  const update = (patch: Partial<Material>) =>
    onChange(items.map((v, i) => (i === index ? { ...v, ...patch } : v)));
  const select = (ids: string[]) => update({ item_id: ids[0] ?? "" });
  const role = (role: Material["role"]) => update({ role, required: role === "instruction" });
  const scope = (id: string) => update({ lesson_id: id || undefined });
  const align = (ids: string[]) => update({ objective_ids: ids });
  return { scopes, select, role, scope, align, update };
}

function MaterialRow({
  section,
  index,
  options,
  objectives,
  onChange,
}: Sources & {
  section: InstructionSection;
  index: number;
  onChange: (materials: Material[]) => void;
}) {
  const items = section.materials;
  const m = items[index];
  const picked = usePicked(m.item_id);
  const { scopes, select, role, scope, align, update } = materialFields(
    items,
    index,
    options,
    onChange
  );
  return (
    <div className="source-editor">
      <Order value={items} index={index} name="Material" onChange={onChange} />
      <ContentPicker
        label="Item"
        value={picked}
        onChange={select}
        options={options}
        kinds={MATERIALS}
      />
      <div className="field-row">
        <SelectField label="Role" value={m.role} options={ROLES} onChange={role} />
        <SelectField
          label="Applies to"
          value={m.lesson_id ?? ""}
          options={scopes}
          onChange={scope}
        />
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={m.required}
          disabled={m.role === "extension"}
          onChange={(e) => update({ required: e.target.checked })}
        />
        Required
      </label>
      <Choices
        value={m.objective_ids}
        options={objectives.filter((o) => section.objective_ids.includes(o.id))}
        label="Specific objectives (leave empty to inherit)"
        onChange={align}
      />
    </div>
  );
}

function SectionRow({
  value,
  index,
  objectives,
  options,
  onChange,
}: ListProps<InstructionSection> & Sources & { index: number }) {
  const s = value[index];
  function field<K extends keyof InstructionSection>(key: K) {
    return (next: InstructionSection[K]) =>
      onChange(value.map((v, i) => (i === index ? { ...v, [key]: next } : v)));
  }
  const prerequisites = value
    .filter((other) => other !== s)
    .map((other) => ({ id: other.id, text: other.title }));
  const materials = field("materials");
  const add = () =>
    materials([
      ...s.materials,
      { item_id: "", role: "instruction", required: true, objective_ids: [] },
    ]);
  return (
    <div className="source-editor">
      <Order value={value} index={index} name="Section" onChange={onChange} />
      <TextField label="Section title" required value={s.title} onChange={field("title")} />
      <TextAreaField
        label="Purpose"
        rows={2}
        value={s.description}
        onChange={field("description")}
      />
      <Choices
        label="Section objectives"
        options={objectives}
        value={s.objective_ids}
        onChange={field("objective_ids")}
      />
      <Choices
        label="Suggested prior sections"
        options={prerequisites}
        value={s.prerequisites}
        onChange={field("prerequisites")}
      />
      {s.materials.map((_, i) => (
        <MaterialRow
          key={i}
          section={s}
          index={i}
          objectives={objectives}
          options={options}
          onChange={materials}
        />
      ))}
      <button type="button" className="btn btn-secondary btn-sm" onClick={add}>
        <Plus size={14} />
        Add material
      </button>
      <ContentPicker
        label="Section assessments"
        options={options}
        kinds={CHECKS}
        value={s.assessments}
        onChange={field("assessments")}
        multiple
      />
    </div>
  );
}

export function SectionsEditor(props: ListProps<InstructionSection> & Sources) {
  const add = () =>
    props.onChange([
      ...props.value,
      {
        id: crypto.randomUUID(),
        title: "",
        description: "",
        objective_ids: [],
        prerequisites: [],
        materials: [],
        assessments: [],
      },
    ]);
  return (
    <fieldset className="field list-editor">
      <legend className="field-label">Study route</legend>
      {props.value.map((s, i) => (
        <SectionRow key={s.id} {...props} index={i} />
      ))}
      <button type="button" className="btn btn-ghost btn-sm" onClick={add}>
        <Plus size={14} />
        Add section
      </button>
    </fieldset>
  );
}
