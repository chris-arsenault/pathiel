import { useMemo } from "react";
import { Plus, X } from "lucide-react";
import { ContentPicker, type PickerOption } from "./ContentPicker";
import { TextAreaField, TextField } from "./FormFields";
import { usePicked, useRows } from "./formState";
import type { Exclusion, Objective, PathData } from "./types";

export function OutcomesEditor({
  value,
  onChange,
}: {
  value: Objective[];
  onChange: (next: Objective[]) => void;
}) {
  const rows = useRows(value, onChange);
  return (
    <fieldset className="field list-editor">
      <legend className="field-label">Learning outcomes</legend>
      {value.map((o, i) => (
        <div key={o.id} className="list-editor-row">
          <span className="chip-index">{i + 1}</span>
          <textarea
            required
            rows={2}
            aria-label={`Outcome ${i + 1}`}
            value={o.text}
            placeholder="What the learner will be able to do"
            onChange={(e) => rows.update(i, { text: e.target.value })}
          />
          <button
            type="button"
            className="icon-button"
            aria-label={`Remove outcome ${i + 1}`}
            onClick={() => rows.remove(i)}
          >
            <X size={14} />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() => onChange([...value, { id: crypto.randomUUID(), text: "" }])}
      >
        <Plus size={14} /> Add outcome
      </button>
    </fieldset>
  );
}

type ScopeOptions = { topics: PickerOption[]; resources: PickerOption[] };

function ExclusionRow({
  entry,
  index,
  options,
  rows,
}: {
  entry: Exclusion;
  index: number;
  options: ScopeOptions;
  rows: ReturnType<typeof useRows<Exclusion>>;
}) {
  const near = usePicked(entry.near);
  const { update, remove } = rows;
  const set = useMemo(
    () => ({
      title: (title: string) => update(index, { title }),
      reason: (reason: string) => update(index, { reason }),
      near: (ids: string[]) => update(index, { near: ids[0] ?? null }),
      pointers: (pointers: string[]) => update(index, { pointers }),
    }),
    [index, update]
  );
  return (
    <div className="source-editor">
      <TextField label="Excluded subject" required value={entry.title} onChange={set.title} />
      <TextAreaField
        label="Why it falls outside the learning outcomes"
        required
        rows={2}
        value={entry.reason}
        onChange={set.reason}
      />
      <ContentPicker
        label="Related topic"
        options={options.topics}
        value={near}
        onChange={set.near}
        placeholder="Optional topic on this path"
      />
      <ContentPicker
        label="Further reading"
        options={options.resources}
        multiple
        value={entry.pointers}
        onChange={set.pointers}
        placeholder="Optional sources"
      />
      <div className="source-editor-foot">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => remove(index)}>
          Remove exclusion
        </button>
      </div>
    </div>
  );
}

export function ExclusionsEditor({
  path,
  options,
  onChange,
}: {
  path: Pick<PathData, "primary" | "branches"> & { exclusions: Exclusion[] };
  options: PickerOption[];
  onChange: (next: Exclusion[]) => void;
}) {
  const rows = useRows(path.exclusions, onChange);
  const choices = useMemo(() => {
    const topics = new Set([...path.primary, ...path.branches.flatMap((b) => b.topics)]);
    return {
      topics: options.filter((o) => topics.has(o.id)),
      resources: options.filter((o) => o.kind === "resource"),
    };
  }, [options, path.primary, path.branches]);
  return (
    <fieldset className="field list-editor">
      <legend className="field-label">Beyond this path</legend>
      {path.exclusions.map((entry, index) => (
        <ExclusionRow key={entry.id} entry={entry} index={index} options={choices} rows={rows} />
      ))}
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() =>
          onChange([
            ...path.exclusions,
            { id: crypto.randomUUID(), title: "", reason: "", pointers: [] },
          ])
        }
      >
        <Plus size={14} /> Add exclusion
      </button>
    </fieldset>
  );
}
