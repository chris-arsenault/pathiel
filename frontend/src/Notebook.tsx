import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { LogIn, Plus, Search } from "lucide-react";
import { operation } from "./api";
import { useLoad, useParamSetter } from "./hooks";
import { Empty, ErrorMessage, Loading, PageHeader, Segmented } from "./components";
import { useCrumbs } from "./crumbs";
import { NoteComposer, NoteItem } from "./Annotations";
import { NOTE_KIND_LABEL } from "./library";
import { useSession } from "./sessionContext";
import { SessionsTimeline } from "./SessionsPanel";
import type { Artifact, ArtifactKind, ArtifactStatus, SessionSummary } from "./types";

const KINDS: ArtifactKind[] = ["note", "gotcha", "question", "recommendation"];
type StatusFilter = ArtifactStatus | "all";
const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "resolved", label: "Resolved" },
  { value: "all", label: "All" },
];
const VIEW_OPTIONS = [
  { value: "notes" as const, label: "Notes" },
  { value: "sessions" as const, label: "Tutor sessions" },
];

function matches(a: Artifact, kind: string, status: StatusFilter, needle: string): boolean {
  return (
    (!kind || a.kind === kind) &&
    (status === "all" || a.status === status) &&
    (!needle || `${a.title} ${a.body}`.toLowerCase().includes(needle))
  );
}

function KindFacets({
  notes,
  status,
  kind,
  onKind,
}: {
  notes: Artifact[];
  status: StatusFilter;
  kind: string;
  onKind: (k: string) => void;
}) {
  const pool = notes.filter((n) => status === "all" || n.status === status);
  const count = (k: string) => pool.filter((n) => n.kind === k).length;
  return (
    <div className="facets" role="group" aria-label="Filter by kind">
      <button type="button" aria-pressed={!kind} onClick={() => onKind("")}>
        All <span className="count">{pool.length}</span>
      </button>
      {KINDS.filter((k) => count(k) > 0 || kind === k).map((k) => (
        <button type="button" key={k} aria-pressed={kind === k} onClick={() => onKind(k)}>
          {NOTE_KIND_LABEL[k]} <span className="count">{count(k)}</span>
        </button>
      ))}
    </div>
  );
}

function NotesView({ notes, onReload }: { notes: Artifact[]; onReload: () => void }) {
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState<StatusFilter>("open");
  const [query, setQuery] = useState("");
  const shown = useMemo(
    () => notes.filter((n) => matches(n, kind, status, query.trim().toLowerCase())),
    [notes, kind, status, query]
  );
  const filtered = Boolean(kind || query || status !== "all");
  return (
    <>
      <div className="toolbar">
        <KindFacets notes={notes} status={status} kind={kind} onKind={setKind} />
        <div className="toolbar-end">
          <Segmented label="Status" value={status} options={STATUS_OPTIONS} onChange={setStatus} />
          <div className="inline-search">
            <Search size={14} aria-hidden="true" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter"
              aria-label="Filter notes"
            />
          </div>
        </div>
      </div>
      {shown.length > 0 ? (
        <div className="note-list">
          {shown.map((n) => (
            <NoteItem key={n.id} item={n} onChange={onReload} />
          ))}
        </div>
      ) : (
        <Empty>
          {filtered && notes.length > 0
            ? "No notes match these filters."
            : "No notes yet. Write one here, beside any reading, or ask a tutor to record outcomes."}
        </Empty>
      )}
    </>
  );
}

function AuthenticatedNotebook() {
  const [params] = useSearchParams();
  const setView = useParamSetter("view", "notes");
  const view = params.get("view") === "sessions" ? "sessions" : "notes";
  const [writing, setWriting] = useState(false);
  const state = useLoad(
    () =>
      Promise.all([
        operation<Artifact[]>("list_notes"),
        operation<SessionSummary[]>("list_sessions", { limit: 50 }),
      ]),
    "notebook"
  );
  const onSaved = useCallback(() => {
    setWriting(false);
    state.reload();
  }, [state]);
  const [notes, sessions] = state.data ?? [[], []];

  const notesView = view === "notes";
  const closeComposer = useCallback(() => setWriting(false), []);
  const newNote = !writing && (
    <button type="button" className="btn btn-primary" onClick={() => setWriting(true)}>
      <Plus size={15} /> New note
    </button>
  );

  return (
    <div className="page">
      <PageHeader title="Notebook" actions={notesView && newNote} />
      <Segmented label="Notebook view" value={view} options={VIEW_OPTIONS} onChange={setView} />
      {writing && notesView && <NoteComposer onSaved={onSaved} onCancel={closeComposer} />}
      <ErrorMessage error={state.error} />
      {state.loading && <Loading />}
      {!state.loading &&
        (notesView ? (
          <NotesView notes={notes} onReload={state.reload} />
        ) : (
          <SessionsTimeline sessions={sessions} />
        ))}
    </div>
  );
}

export function NotebookPage() {
  useCrumbs();
  const session = useSession();
  if (session.isAnonymous) {
    return (
      <div className="page">
        <PageHeader title="Notebook" />
        <Empty
          action={
            <button type="button" className="btn btn-primary" onClick={session.signIn}>
              <LogIn size={15} /> Sign in
            </button>
          }
        >
          Sign in to keep personal notes, gotchas, open questions, and tutor session logs.
        </Empty>
      </div>
    );
  }
  return <AuthenticatedNotebook />;
}
