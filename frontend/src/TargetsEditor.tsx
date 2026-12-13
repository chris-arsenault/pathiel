import { useMemo } from "react";
import { Plus, X } from "lucide-react";
import { ContentPicker } from "./ContentPicker";
import { SelectField } from "./FormFields";
import { usePicked, useRows, useObjectiveOptions } from "./formState";
import type { EditorProps } from "./DomainForms";
import { DIMENSIONS, TARGET_KINDS } from "./library";
import type { Dimension, Target } from "./types";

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

export function TargetsEditor({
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
