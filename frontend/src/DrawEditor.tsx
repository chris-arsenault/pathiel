import { useMemo } from "react";
import { Plus, X } from "lucide-react";
import { ContentPicker } from "./ContentPicker";
import { Field, SelectField } from "./FormFields";
import type { StudioIndex } from "./authoringIndex";
import { usePicked, useRows, useObjectiveOptions } from "./formState";
import { DIFFICULTIES, DIMENSIONS, TARGET_KINDS } from "./library";
import type { Difficulty, Dimension, Draw } from "./types";

const EMPTY: string[] = [];
const QUESTIONS = ["question"];
const LEVELS = [{ value: "", label: "Any difficulty" }, ...DIFFICULTIES] as const;
const SKILLS = [{ value: "" as const, label: "Any skill" }, ...DIMENSIONS];
const SELECTIONS = [
  { value: "random", label: "Random" },
  { value: "review", label: "Unseen, then lowest scores" },
] as const;

type Props = {
  studio: StudioIndex;
  collection: string;
  fixed: string[];
  draws: Draw[];
  onChange: (draws: Draw[]) => void;
};
type RowProps = {
  studio: StudioIndex;
  index: number;
  draw: Draw;
  update: (index: number, changes: Partial<Draw>) => void;
  remove: (index: number) => void;
};

function useDrawFields(index: number, update: RowProps["update"]) {
  return useMemo(
    () => ({
      difficulty: (v: Difficulty | "") => update(index, { difficulty: v || null }),
      target: (ids: string[]) => update(index, { target_id: ids[0] ?? null, objective_id: null }),
      objective: (v: string) => update(index, { objective_id: v || null }),
      dimension: (v: Dimension | "") => update(index, { dimension: v || null }),
      selection: (v: "random" | "review") => update(index, { selection: v }),
      tags: (v: string[]) => update(index, { tags: v }),
      pool: (v: string[]) => update(index, { question_ids: v }),
    }),
    [index, update]
  );
}

function DrawRow({ studio, index, draw, update, remove }: RowProps) {
  const set = useDrawFields(index, update);
  return (
    <div className="source-editor">
      <div className="source-editor-foot">
        <strong>Draw {index + 1}</strong>
        <button
          type="button"
          className="icon-button"
          aria-label={`Remove draw ${index + 1}`}
          onClick={() => remove(index)}
        >
          <X size={15} />
        </button>
      </div>
      <div className="field-row">
        <Field label="Questions">
          <input
            type="number"
            min="1"
            step="1"
            required
            value={draw.count || ""}
            onChange={(e) => update(index, { count: Number(e.target.value) })}
          />
        </Field>
        <SelectField
          label="Difficulty"
          value={draw.difficulty ?? ""}
          options={LEVELS}
          onChange={set.difficulty}
        />
        <SelectField
          label="Selection"
          value={draw.selection ?? "random"}
          options={SELECTIONS}
          onChange={set.selection}
        />
      </div>
      <DrawFilters studio={studio} draw={draw} set={set} />
    </div>
  );
}

function DrawFilters({
  studio,
  draw,
  set,
}: Pick<RowProps, "studio" | "draw"> & { set: ReturnType<typeof useDrawFields> }) {
  const picked = usePicked(draw.target_id ?? null);
  const objectives = useObjectiveOptions(studio, draw.target_id ?? "", "Any objective");
  const tags = useMemo(
    () =>
      [
        ...new Set(
          studio.entries.flatMap((e) =>
            e.document.data.type === "question" ? e.document.tags : []
          )
        ),
      ]
        .sort()
        .map((id) => ({ id, title: id, kind: "tag" })),
    [studio.entries]
  );
  return (
    <>
      <ContentPicker
        label="Required tags"
        options={tags}
        value={draw.tags ?? EMPTY}
        multiple
        onChange={set.tags}
        placeholder="Match all selected tags"
      />
      <div className="field-row">
        <ContentPicker
          label="Learning target"
          options={studio.options}
          kinds={TARGET_KINDS}
          value={picked}
          onChange={set.target}
          placeholder="Any topic, concept or term"
        />
        {objectives.length > 1 && (
          <SelectField
            label="Objective"
            value={draw.objective_id ?? ""}
            options={objectives}
            onChange={set.objective}
          />
        )}
        <SelectField
          label="Skill"
          value={draw.dimension ?? ""}
          options={SKILLS}
          onChange={set.dimension}
        />
      </div>
      <ContentPicker
        label="Limit to specific questions"
        kinds={QUESTIONS}
        options={studio.options}
        value={draw.question_ids ?? EMPTY}
        multiple
        onChange={set.pool}
        placeholder="All matching questions in this collection"
      />
    </>
  );
}

export function DrawEditor({ studio, collection, fixed, draws, onChange }: Props) {
  const rows = useRows(draws, onChange);
  const total = fixed.length + draws.reduce((n, draw) => n + draw.count, 0);
  const name = studio.collections.find((c) => c.id === collection)?.title ?? collection;
  return (
    <fieldset className="field list-editor">
      <legend className="field-label">Question draws</legend>
      <span className="hint">
        Draw from {name} or choose a specific pool. Each question appears at most once.
      </span>
      {draws.map((draw, i) => (
        <DrawRow
          key={i}
          index={i}
          studio={studio}
          draw={draw}
          update={rows.update}
          remove={rows.remove}
        />
      ))}
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() => onChange([...draws, { count: 1 }])}
      >
        <Plus size={14} />
        Add draw
      </button>
      <span className="hint" aria-live="polite">
        {total} {total === 1 ? "question" : "questions"} per attempt · {fixed.length} fixed ·{" "}
        {total - fixed.length} drawn
      </span>
    </fieldset>
  );
}
