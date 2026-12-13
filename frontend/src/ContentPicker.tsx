import { useId, useMemo, useState, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { KindIcon } from "./components";
import { humanizeId, kindLabel } from "./library";

export type PickerOption = { id: string; title: string; kind: string };

function matches(option: PickerOption, needle: string): boolean {
  return `${option.title} ${option.id}`.toLowerCase().includes(needle);
}

function usePickerState(options: PickerOption[], exclude: string[], kinds?: string[]) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return options
      .filter((o) => !exclude.includes(o.id))
      .filter((o) => !kinds || kinds.includes(o.kind))
      .filter((o) => !needle || matches(o, needle))
      .slice(0, 12);
  }, [options, exclude, kinds, query]);
  return { query, setQuery, open, setOpen, active, setActive, filtered };
}

function Chips({
  value,
  byId,
  multiple,
  onChange,
}: {
  value: string[];
  byId: Map<string, PickerOption>;
  multiple: boolean;
  onChange: (next: string[]) => void;
}) {
  return value.map((id, i) => {
    const title = byId.get(id)?.title ?? humanizeId(id);
    return (
      <span key={id} className="picker-chip">
        {multiple && <span className="chip-index">{i + 1}</span>}
        <KindIcon kind={byId.get(id)?.kind ?? ""} size={13} />
        <span className="truncate">{title}</span>
        <button
          type="button"
          aria-label={`Remove ${title}`}
          onClick={() => onChange(value.filter((v) => v !== id))}
        >
          <X size={12} />
        </button>
      </span>
    );
  });
}

function OptionList({
  id,
  options,
  active,
  onChoose,
}: {
  id: string;
  options: PickerOption[];
  active: number;
  onChoose: (o: PickerOption) => void;
}) {
  return (
    <ul id={id} role="listbox" className="picker-list">
      {options.length === 0 && <li className="picker-empty">No matching items</li>}
      {options.map((o, i) => (
        <li
          key={o.id}
          id={`${id}-${i}`}
          role="option"
          aria-selected={i === active}
          className={i === active ? "active" : ""}
          onMouseDown={(e) => {
            // Keep focus in the input so the list stays open for further choices.
            e.preventDefault();
            onChoose(o);
          }}
        >
          <KindIcon kind={o.kind} size={14} />
          <span className="grow truncate">{o.title}</span>
          <span className="picker-kind">{kindLabel(o.kind)}</span>
        </li>
      ))}
    </ul>
  );
}

type PickerState = ReturnType<typeof usePickerState>;

/** Arrow keys move through matches, Enter chooses, Escape closes, Backspace removes the last chip. */
function pickerKey(
  e: KeyboardEvent<HTMLInputElement>,
  s: PickerState,
  choose: (o: PickerOption) => void,
  removeLast: () => void
) {
  const handlers: Record<string, () => void> = {
    ArrowDown: () => move(e, s, 1),
    ArrowUp: () => move(e, s, -1),
    Enter: () => {
      const option = s.open ? s.filtered[s.active] : undefined;
      if (option) {
        e.preventDefault();
        choose(option);
      }
    },
    Escape: () => {
      if (s.open) {
        e.stopPropagation();
        s.setOpen(false);
      }
    },
    Backspace: () => {
      if (!s.query) {
        removeLast();
      }
    },
  };
  handlers[e.key]?.();
}

function move(e: KeyboardEvent<HTMLInputElement>, s: PickerState, delta: number) {
  e.preventDefault();
  s.setOpen(true);
  s.setActive((i) => Math.max(0, Math.min(s.filtered.length - 1, i + delta)));
}

function PickerInput({
  label,
  listId,
  state: s,
  placeholder,
  onChoose,
  onRemoveLast,
}: {
  label: string;
  listId: string;
  state: PickerState;
  placeholder: string;
  onChoose: (o: PickerOption) => void;
  onRemoveLast: () => void;
}) {
  const activeId = s.open && s.filtered.length > 0 ? `${listId}-${s.active}` : undefined;
  return (
    <input
      role="combobox"
      aria-label={label}
      aria-expanded={s.open}
      aria-controls={listId}
      aria-autocomplete="list"
      aria-activedescendant={activeId}
      value={s.query}
      placeholder={placeholder}
      onChange={(e) => {
        s.setQuery(e.target.value);
        s.setOpen(true);
        s.setActive(0);
      }}
      onFocus={() => s.setOpen(true)}
      onBlur={() => s.setOpen(false)}
      onKeyDown={(e) => pickerKey(e, s, onChoose, onRemoveLast)}
    />
  );
}

/**
 * Choose library items by title. Multiple selections keep their order (shown numbered),
 * which is the order saved — study materials and routes are sequences.
 */
export function ContentPicker({
  label,
  options,
  value,
  onChange,
  multiple = false,
  kinds,
  placeholder = "Search by title",
}: {
  label: string;
  options: PickerOption[];
  value: string[];
  onChange: (next: string[]) => void;
  multiple?: boolean;
  kinds?: string[];
  placeholder?: string;
}) {
  const s = usePickerState(options, value, kinds);
  const listId = useId();
  const byId = new Map(options.map((o) => [o.id, o]));
  const showInput = multiple || value.length === 0;

  function removeLast() {
    if (multiple) {
      onChange(value.slice(0, -1));
    }
  }

  function choose(option: PickerOption) {
    onChange(multiple ? [...value, option.id] : [option.id]);
    s.setQuery("");
    s.setActive(0);
    s.setOpen(multiple);
  }

  return (
    <div className="field picker">
      <span className="field-label">{label}</span>
      <div className={`picker-box ${multiple ? "multi" : ""}`}>
        <Chips value={value} byId={byId} multiple={multiple} onChange={onChange} />
        {showInput && (
          <PickerInput
            label={label}
            listId={listId}
            state={s}
            placeholder={value.length > 0 ? "Add another" : placeholder}
            onChoose={choose}
            onRemoveLast={removeLast}
          />
        )}
      </div>
      {s.open && showInput && (
        <OptionList id={listId} options={s.filtered} active={s.active} onChoose={choose} />
      )}
    </div>
  );
}
