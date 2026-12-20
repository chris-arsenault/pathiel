import { useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Trash2 } from "lucide-react";
import { ContentInUseError, operation } from "./api";
import type { IndexEntry, StudioIndex } from "./authoringIndex";
import { ErrorMessage } from "./components";
import { useAction, useToggle } from "./hooks";
import { invalidateLibrary, kindLabel } from "./library";
import { topicItemIds } from "./libraryTree";
import { useSession } from "./sessionContext";

type Props = { entry: IndexEntry; index: StudioIndex; onDeleted: (message: string) => void };

// Only offer topics on this route and lessons assigned to its topics. Shared items
// still have to pass the server's reference check at the time of deletion.
function relatedItems({ entry, index }: Props) {
  const related = new Set<IndexEntry>();
  function addLessons(topic: IndexEntry) {
    const data = topic.document.data;
    if (data.type !== "topic") return;
    for (const id of topicItemIds(data)) {
      const lesson = index.byId.get(id);
      if (lesson?.document.data.type === "lesson") related.add(lesson);
    }
  }
  const data = entry.document.data;
  if (data.type === "path") {
    for (const id of [...data.primary, ...data.branches.flatMap((b) => b.topics)]) {
      const topic = index.byId.get(id);
      if (topic?.document.data.type === "topic") {
        related.add(topic);
        addLessons(topic);
      }
    }
  } else {
    addLessons(entry);
  }
  return [...related];
}

function AlsoDelete({
  options,
  selected,
  setSelected,
  disabled,
}: {
  disabled: boolean;
  options: IndexEntry[];
  selected: IndexEntry[];
  setSelected: (items: IndexEntry[]) => void;
}) {
  if (!options.length) return null;
  const all = selected.length === options.length;
  return (
    <fieldset className="field" disabled={disabled}>
      <legend className="field-label">Also delete</legend>
      <button
        className="btn btn-secondary btn-sm"
        type="button"
        onClick={() => setSelected(all ? [] : options)}
      >
        {all ? "Clear selection" : `Select all ${options.length}`}
      </button>
      <div className="delete-options">
        {options.map((option) => {
          const doc = option.document;
          const checked = selected.includes(option);
          return (
            <label key={doc.id} className="check">
              <input
                type="checkbox"
                checked={checked}
                onChange={() =>
                  setSelected(
                    checked ? selected.filter((i) => i !== option) : [...selected, option]
                  )
                }
              />
              <span>
                {doc.title}{" "}
                <span className="muted">
                  {kindLabel(doc.data.type)} · {doc.id}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

function Blockers({ blocked, index }: { blocked: ContentInUseError; index: StudioIndex }) {
  return (
    <div role="alert">
      <strong>Nothing was deleted. Remove these references first.</strong>
      <ul>
        {blocked.references.map(({ source_id, target_id }) => {
          const source = index.byId.get(source_id);
          const to =
            !source && source_id.startsWith("guidance:")
              ? `?guidance=${source_id.slice(9)}`
              : `?edit=${encodeURIComponent(source_id)}`;
          return (
            <li key={JSON.stringify([source_id, target_id])}>
              <Link to={to}>{source?.document.title ?? source_id}</Link> refers to{" "}
              {index.byId.get(target_id)?.document.title ?? target_id}.
            </li>
          );
        })}
      </ul>
    </div>
  );
}

async function withdraw(entries: IndexEntry[]) {
  const items = entries.map(({ document, revision }) => ({
    id: document.id,
    kind: document.data.type,
    expected_revision: revision,
  }));
  const [first] = items;
  if (items.some((item) => !item.expected_revision)) {
    throw new Error("Reload the page to check each selected revision.");
  }
  if (items.length === 1) {
    return operation(`delete_${first.kind}`, {
      id: first.id,
      expected_revision: first.expected_revision,
    });
  }
  return operation("batch_delete", { items });
}

function useWithdrawal({ entry, onDeleted }: Props, selected: IndexEntry[]) {
  const [blocked, setBlocked] = useState<ContentInUseError | null>(null);
  const action = useAction();
  function confirm() {
    setBlocked(null);
    action.run(async () => {
      try {
        await withdraw([entry, ...selected]);
      } catch (err) {
        if (err instanceof ContentInUseError) {
          setBlocked(err);
          return;
        }
        throw err;
      }
      invalidateLibrary();
      onDeleted(
        selected.length
          ? `Deleted ${selected.length + 1} items.`
          : `Deleted ${entry.document.title}.`
      );
    });
  }

  return { ...action, confirm, blocked };
}

function DeleteDialog(props: Props & { close: () => void }) {
  const { entry, index, close } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<IndexEntry[]>([]);
  const action = useWithdrawal(props, selected);
  const doc = entry.document;
  useLayoutEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  return (
    <dialog
      className="delete-dialog"
      ref={dialog}
      aria-labelledby="delete-title"
      onCancel={(event) => {
        if (action.pending) event.preventDefault();
      }}
      onClose={close}
    >
      <h2 className="editor-title" id="delete-title">
        Delete {doc.title}?
      </h2>
      <span className="muted">
        {kindLabel(doc.data.type)} · {doc.id} · revision {entry.revision}
      </span>
      <p>
        This removes the item from publication and reserves its ID permanently. Quizzes, practice
        sets and learner history stay intact.
      </p>
      <AlsoDelete
        disabled={action.pending}
        options={relatedItems(props)}
        selected={selected}
        setSelected={setSelected}
      />
      {action.blocked && <Blockers blocked={action.blocked} index={index} />}
      <ErrorMessage error={action.error} />
      <div className="editor-footer-row">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={action.pending}
          onClick={close}
        >
          Cancel
        </button>
        <button
          type="button"
          className="btn confirm-delete"
          disabled={action.pending}
          onClick={action.confirm}
        >
          {selected.length ? `Delete ${selected.length + 1} items` : `Delete ${doc.data.type} only`}
        </button>
      </div>
    </dialog>
  );
}

export function DeleteCurriculum(props: Props) {
  const session = useSession();
  const dialog = useToggle();
  const kind = props.entry.document.data.type;
  if (session.role !== "admin" || !["path", "topic", "lesson"].includes(kind)) return null;
  return (
    <>
      <button
        type="button"
        className="btn btn-sm delete-item"
        onClick={dialog.open}
        disabled={props.index.refreshing || !props.entry.revision}
      >
        <Trash2 size={14} /> Delete {kind}
      </button>
      {dialog.on && <DeleteDialog {...props} close={dialog.close} />}
    </>
  );
}
