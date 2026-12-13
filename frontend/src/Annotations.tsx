import { useCallback, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  Check,
  CircleHelp,
  Lightbulb,
  StickyNote,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { itemHref, operation } from "./api";
import { useAction, useCloseThen, useToggle } from "./hooks";
import { DateText, ErrorMessage, Segmented } from "./components";
import { ContentPicker } from "./ContentPicker";
import { NOTE_KIND_LABEL, sourceLabel, useLibrary } from "./library";
import { Markdown } from "./MarkdownView";
import { Menu } from "./Menu";
import type { Artifact, ArtifactKind, ArtifactStatus } from "./types";

const NOTE_ICON: Record<ArtifactKind, LucideIcon> = {
  note: StickyNote,
  gotcha: TriangleAlert,
  question: CircleHelp,
  recommendation: Lightbulb,
};

export function NoteKind({ kind }: { kind: ArtifactKind }) {
  const Icon = NOTE_ICON[kind] ?? StickyNote;
  return (
    <span className={`note-kind note-kind-${kind}`}>
      <Icon size={13} aria-hidden="true" />
      {NOTE_KIND_LABEL[kind] ?? kind}
    </span>
  );
}

const KIND_OPTIONS = (["note", "gotcha", "question"] as const).map((k) => ({
  value: k as ArtifactKind,
  label: NOTE_KIND_LABEL[k],
}));

function ComposerActions({
  label,
  disabled,
  onCancel,
}: {
  label: string;
  disabled: boolean;
  onCancel?: () => void;
}) {
  return (
    <div className="composer-actions">
      {onCancel && (
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      )}
      <button type="submit" className="btn btn-primary" disabled={disabled}>
        {label}
      </button>
    </div>
  );
}

/** Write a personal note. With `targetId` it attaches to that item; otherwise the learner may pick one. */
export function NoteComposer({
  targetId,
  onSaved,
  onCancel,
}: {
  targetId?: string;
  onSaved: () => void;
  onCancel?: () => void;
}) {
  const [kind, setKind] = useState<ArtifactKind>("note");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [target, setTarget] = useState<string[]>(targetId ? [targetId] : []);
  const library = useLibrary();
  const action = useAction();

  function submit(e: FormEvent) {
    e.preventDefault();
    action.run(
      () =>
        operation("save_note", {
          target_id: target[0] ?? null,
          kind,
          title: title.trim(),
          body,
          source: { kind: "self_report", provider: "web" },
        }),
      () => {
        setTitle("");
        setBody("");
        onSaved();
      }
    );
  }

  return (
    <form className="composer" onSubmit={submit}>
      <Segmented label="Kind" value={kind} options={KIND_OPTIONS} onChange={setKind} />
      <input
        aria-label="Title"
        placeholder={kind === "question" ? "What don’t you understand yet?" : "Title"}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        required
      />
      <textarea
        aria-label="Body"
        rows={3}
        placeholder="Markdown and $math$ supported"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        required
      />
      {!targetId && (
        <ContentPicker
          label="About (optional)"
          options={library.items}
          value={target}
          onChange={setTarget}
        />
      )}
      <ErrorMessage error={action.error} />
      <ComposerActions
        label={`Save ${NOTE_KIND_LABEL[kind].toLowerCase()}`}
        disabled={action.pending || !title.trim() || !body.trim()}
        onCancel={onCancel}
      />
    </form>
  );
}

function NoteEditor({
  item,
  onDone,
  onCancel,
}: {
  item: Artifact;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(item.title);
  const [body, setBody] = useState(item.body);
  const action = useAction();
  const save = () => action.run(() => operation("save_note", { id: item.id, title, body }), onDone);
  return (
    <div className="composer">
      <input aria-label="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
      <textarea aria-label="Body" rows={4} value={body} onChange={(e) => setBody(e.target.value)} />
      <ErrorMessage error={action.error} />
      <div className="composer-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" disabled={action.pending} onClick={save}>
          Save changes
        </button>
      </div>
    </div>
  );
}

function NoteMeta({ item, showTarget }: { item: Artifact; showTarget: boolean }) {
  const { titleOf } = useLibrary();
  const parts: ReactNode[] = [];
  if (showTarget && item.target_id) {
    parts.push(
      <Link key="t" to={itemHref(item.target_id)}>
        {titleOf(item.target_id)}
      </Link>
    );
  }
  parts.push(<span key="s">{sourceLabel(item.source)}</span>);
  parts.push(<DateText key="d" value={item.created_at} />);
  if (item.status !== "open") {
    parts.push(<span key="st">{item.status === "resolved" ? "Resolved" : "Dismissed"}</span>);
  }
  return (
    <div className="note-meta">
      {parts.map((p, i) => (
        <span key={i}>{p}</span>
      ))}
    </div>
  );
}

/** One personal annotation. Resolve is the visible action; the rest live in its menu. */
export function NoteItem({
  item,
  onChange,
  showTarget = true,
}: {
  item: Artifact;
  onChange: () => void;
  showTarget?: boolean;
}) {
  const editor = useToggle();
  const afterEdit = useCloseThen(editor.close, onChange);
  const action = useAction();
  const setStatus = useCallback(
    (status: ArtifactStatus) =>
      action.run(() => operation("save_note", { id: item.id, status }), onChange),
    [action, item.id, onChange]
  );
  const open = item.status === "open";
  const menu = open
    ? [
        { label: "Edit", onSelect: () => editor.open() },
        { label: "Dismiss", onSelect: () => setStatus("dismissed") },
      ]
    : [{ label: "Reopen", onSelect: () => setStatus("open") }];

  return (
    <article className={`note ${open ? "" : "closed"}`} id={item.id}>
      <header className="note-header">
        <NoteKind kind={item.kind} />
        <div className="note-actions">
          {open && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={action.pending}
              onClick={() => setStatus("resolved")}
            >
              <Check size={14} /> Resolve
            </button>
          )}
          <Menu label={`More actions for ${item.title}`} items={menu} />
        </div>
      </header>
      {editor.on ? (
        <NoteEditor item={item} onCancel={editor.close} onDone={afterEdit} />
      ) : (
        <>
          <h3 className="note-title">{item.title}</h3>
          <Markdown>{item.body}</Markdown>
        </>
      )}
      <NoteMeta item={item} showTarget={showTarget} />
      <ErrorMessage error={action.error} />
    </article>
  );
}
