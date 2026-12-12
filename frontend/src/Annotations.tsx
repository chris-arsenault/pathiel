import { useCallback, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { displayKind, itemHref, operation } from "./api";
import { useAction } from "./hooks";
import { Badge, DateText, ErrorMessage } from "./components";
import { Markdown } from "./MarkdownView";
import type { Artifact, ArtifactKind, ArtifactStatus } from "./types";

const ANNOTATION_KINDS: ArtifactKind[] = ["note", "gotcha", "question", "recommendation"];

export function AnnotationForm({ targetId, onSaved }: { targetId?: string; onSaved: () => void }) {
  const [kind, setKind] = useState<ArtifactKind>("note");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [target, setTarget] = useState(targetId ?? "");
  const action = useAction();

  function submit(e: FormEvent) {
    e.preventDefault();
    action.run(
      () =>
        operation("record_learning_session", {
          title: `Personal ${displayKind(kind).toLowerCase()}`,
          summary: "",
          source: { kind: "self_report" },
          artifacts: [{ target_id: target || null, kind, title, body, payload: {} }],
        }),
      () => {
        setTitle("");
        setBody("");
        onSaved();
      }
    );
  }

  return (
    <form className="stack-form" onSubmit={submit}>
      <div className="form-row">
        <label>
          Type
          <select value={kind} onChange={(e) => setKind(e.target.value as ArtifactKind)}>
            {ANNOTATION_KINDS.map((v) => (
              <option key={v} value={v}>
                {displayKind(v)}
              </option>
            ))}
          </select>
        </label>
        {!targetId && (
          <label>
            Linked content ID (optional)
            <input
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="Subject or topic ID"
            />
          </label>
        )}
      </div>
      <label>
        Title
        <input required value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label>
        Note
        <textarea
          required
          rows={3}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Write in Markdown…"
        />
      </label>
      <ErrorMessage error={action.error} />
      <button
        type="submit"
        className="button primary"
        disabled={action.pending || !title.trim() || !body.trim()}
      >
        Save {displayKind(kind).toLowerCase()}
      </button>
    </form>
  );
}

function ArtifactPayloadDetails({ item }: { item: Artifact }) {
  if (item.payload == null) {
    return null;
  }
  if (item.kind === "path_proposal") {
    return (
      <details>
        <summary>Branch proposal</summary>
        <pre>{JSON.stringify(item.payload, null, 2)}</pre>
      </details>
    );
  }
  if (item.kind === "content_draft") {
    return (
      <details>
        <summary>Draft content record</summary>
        <pre>{JSON.stringify(item.payload, null, 2)}</pre>
      </details>
    );
  }
  return null;
}

function ArtifactEditForm({
  title,
  body,
  pending,
  onTitleChange,
  onBodyChange,
  onSave,
  onCancel,
}: {
  title: string;
  body: string;
  pending: boolean;
  onTitleChange: (next: string) => void;
  onBodyChange: (next: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="stack-form">
      <input aria-label="Title" value={title} onChange={(e) => onTitleChange(e.target.value)} />
      <textarea
        aria-label="Body"
        rows={4}
        value={body}
        onChange={(e) => onBodyChange(e.target.value)}
      />
      <div className="actions">
        <button type="button" className="button primary" disabled={pending} onClick={onSave}>
          Save changes
        </button>
        <button type="button" className="button secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function ArtifactActions({
  item,
  pending,
  onEdit,
  onStatus,
  onAccept,
}: {
  item: Artifact;
  pending: boolean;
  onEdit: () => void;
  onStatus: (status: ArtifactStatus) => void;
  onAccept: () => void;
}) {
  if (item.status === "accepted") {
    return null;
  }
  if (item.status !== "open") {
    return (
      <div className="actions">
        <button
          type="button"
          className="button small secondary"
          disabled={pending}
          onClick={() => onStatus("open")}
        >
          Reopen
        </button>
      </div>
    );
  }
  return (
    <div className="actions">
      <button type="button" className="button small secondary" onClick={onEdit}>
        Edit
      </button>
      <button
        type="button"
        className="button small secondary"
        disabled={pending}
        onClick={() => onStatus("resolved")}
      >
        Resolve
      </button>
      <button
        type="button"
        className="button small quiet"
        disabled={pending}
        onClick={() => onStatus("dismissed")}
      >
        Dismiss
      </button>
      {item.kind === "path_proposal" && (
        <button
          type="button"
          className="button small primary"
          disabled={pending}
          onClick={onAccept}
        >
          Accept branch
        </button>
      )}
    </div>
  );
}

function ArtifactMeta({ item }: { item: Artifact }) {
  return (
    <div className="artifact-meta">
      <Badge>{displayKind(item.kind)}</Badge>
      <span className="micro">
        {item.source.provider ?? displayKind(item.source.kind)} ·{" "}
        <DateText value={item.created_at} />
      </span>
      <Badge tone={item.status === "open" ? "" : "success"}>{displayKind(item.status)}</Badge>
    </div>
  );
}

export function ArtifactCard({
  item,
  onChange,
  compact = false,
}: {
  item: Artifact;
  onChange: () => void;
  compact?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(item.title);
  const [body, setBody] = useState(item.body);
  const action = useAction();

  const startEdit = useCallback(() => setEditing(true), []);
  const cancelEdit = useCallback(() => setEditing(false), []);
  const saveEdit = useCallback(() => {
    action.run(
      () => operation("manage_annotations", { id: item.id, title, body }),
      () => {
        setEditing(false);
        onChange();
      }
    );
  }, [action, body, item.id, onChange, title]);

  const changeStatus = useCallback(
    (status: ArtifactStatus) => {
      action.run(() => operation("manage_annotations", { id: item.id, status }), onChange);
    },
    [action, item.id, onChange]
  );

  const acceptBranch = useCallback(() => {
    action.run(() => operation("apply_path_change", { proposal_id: item.id }), onChange);
  }, [action, item.id, onChange]);

  return (
    <article className={`artifact-card ${compact ? "compact" : ""}`}>
      <ArtifactMeta item={item} />
      {editing ? (
        <ArtifactEditForm
          title={title}
          body={body}
          pending={action.pending}
          onTitleChange={setTitle}
          onBodyChange={setBody}
          onSave={saveEdit}
          onCancel={cancelEdit}
        />
      ) : (
        <>
          <h3>{item.title}</h3>
          <Markdown>{item.body}</Markdown>
        </>
      )}
      {item.target_id && (
        <Link className="text-link" to={itemHref(item.target_id)}>
          Linked content <ArrowUpRight size={13} />
        </Link>
      )}
      <ArtifactPayloadDetails item={item} />
      <ErrorMessage error={action.error} />
      {!editing && (
        <ArtifactActions
          item={item}
          pending={action.pending}
          onEdit={startEdit}
          onStatus={changeStatus}
          onAccept={acceptBranch}
        />
      )}
    </article>
  );
}
