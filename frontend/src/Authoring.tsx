import { DeleteCurriculum } from "./DeleteCurriculum";
import { GuidanceRecord } from "./GuidanceLinks";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Check, Search } from "lucide-react";
import { itemHref, pathHref } from "./api";
import { Empty, ErrorMessage, KindIcon, Loading, PageHeader, Segmented } from "./components";
import { useParamSetter } from "./hooks";
import { useCrumbs } from "./crumbs";
import { KIND_LABEL, kindLabel } from "./library";
import { Menu } from "./Menu";
import { useStudioIndex, type IndexEntry, type StudioIndex } from "./authoringIndex";
import { KnowledgeForm, PathForm, ResourceForm, type EditorProps } from "./DomainForms";
import { TopicForm } from "./TopicForm";
import { QuestionForm } from "./QuestionForm";
import { AssessmentForm, BranchForm } from "./AssessmentForms";
import { WidgetForm } from "./WidgetForm";
import { BulkTransferTab } from "./BulkTransferTab";
import { useSession } from "./sessionContext";
import type { Saved } from "./formState";
import type { ContentKind } from "./types";

const NEW_ITEMS: { kind: string; label: string }[] = [
  { kind: "concept", label: "Concept, lesson or article" },
  { kind: "widget", label: "Interactive widget" },
  { kind: "topic", label: "Topic" },
  { kind: "resource", label: "Source" },
  { kind: "question", label: "Question" },
  { kind: "assessment", label: "Assessment" },
  { kind: "path", label: "Learning path" },
  { kind: "branch", label: "Branch on a path" },
];

const KNOWLEDGE = ["lesson", "concept", "term", "article", "worked_example"];

function Editor({ kind, ...props }: EditorProps & { kind: string; pathId?: string }) {
  if (kind === "branch") {
    return <BranchForm index={props.index} initialPathId={props.pathId} onSaved={props.onSaved} />;
  }
  const forms: Record<string, (p: EditorProps) => ReactNode> = {
    topic: (p) => <TopicForm {...p} />,
    resource: (p) => <ResourceForm {...p} />,
    question: (p) => <QuestionForm {...p} />,
    assessment: (p) => <AssessmentForm {...p} />,
    path: (p) => <PathForm {...p} />,
    widget: (p) => <WidgetForm {...p} />,
  };
  const form = forms[kind];
  return form ? form(props) : <KnowledgeForm {...props} initialKind={kind} />;
}

function ItemIndex({
  index,
  selected,
  onSelect,
}: {
  index: StudioIndex;
  selected: string;
  onSelect: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [params] = useSearchParams();
  const kind = params.get("kind") ?? "";
  const setKind = useParamSetter("kind");
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return index.entries
      .filter(
        (e) =>
          !kind ||
          (kind === "knowledge"
            ? KNOWLEDGE.includes(e.document.data.type)
            : e.document.data.type === kind)
      )
      .filter(
        (e) => !needle || `${e.document.title} ${e.document.id}`.toLowerCase().includes(needle)
      )
      .sort((a, b) => a.document.title.localeCompare(b.document.title));
  }, [index.entries, query, kind]);
  const kinds = [
    { value: "", label: "Everything" },
    { value: "knowledge", label: "Reading" },
    ...(["widget", "topic", "resource", "question", "assessment", "path"] as ContentKind[]).map(
      (k) => ({
        value: k,
        label: KIND_LABEL[k] + "s",
      })
    ),
  ];
  return (
    <nav className="studio-index" aria-label="Authored items">
      <div className="inline-search">
        <Search size={14} aria-hidden="true" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find an item"
          aria-label="Find an item"
        />
      </div>
      <select aria-label="Show" value={kind} onChange={(e) => setKind(e.target.value)}>
        {kinds.map((k) => (
          <option key={k.value} value={k.value}>
            {k.label}
          </option>
        ))}
      </select>
      <ul>
        {shown.map((e) => (
          <li key={e.document.id}>
            <button
              type="button"
              aria-current={e.document.id === selected ? "true" : undefined}
              onClick={() => onSelect(e.document.id)}
            >
              <KindIcon kind={e.document.data.type} size={14} />
              <span className="truncate">{e.document.title}</span>
            </button>
          </li>
        ))}
        {shown.length === 0 && <li className="picker-empty">No matching items</li>}
      </ul>
    </nav>
  );
}

function newLabel(kind: string): string {
  if (kind === "branch") {
    return "branch";
  }
  return KNOWLEDGE.includes(kind) ? "reading" : kindLabel(kind).toLowerCase();
}

function EditorHead({ entry, kind }: { entry: IndexEntry | null; kind: string }) {
  if (!entry) {
    return <h2 className="editor-title">New {newLabel(kind)}</h2>;
  }
  const doc = entry.document;
  const href = doc.data.type === "path" ? pathHref(doc.id) : itemHref(doc.id);
  return (
    <div className="editor-head">
      <h2 className="editor-title">{doc.title}</h2>
      <span className="muted">
        {kindLabel(doc.data.type)} · revision {entry.revision ?? 1} ·{" "}
        <Link to={href}>View as learner</Link>
      </span>
    </div>
  );
}

function SavedBanner({ saved, index }: { saved: Saved; index: StudioIndex }) {
  const entry = index.byId.get(saved.id);
  const isPath = entry?.document.data.type === "path";
  return (
    <div className="banner banner-ok" role="status">
      <Check size={15} /> Saved {entry?.document.title ?? saved.id}
      {saved.revision > 0 && ` as revision ${saved.revision}`}.{" "}
      <Link to={isPath ? pathHref(saved.id) : itemHref(saved.id)}>View as learner</Link>
    </div>
  );
}

const VIEW_OPTIONS = [
  { value: "edit" as const, label: "Edit" },
  { value: "transfer" as const, label: "Import & export" },
];

function StudioActions({
  transfer,
  go,
}: {
  transfer: boolean;
  go: (p: Record<string, string>) => void;
}) {
  const onView = useCallback((v: string) => go(v === "transfer" ? { view: "transfer" } : {}), [go]);
  const items = useMemo(
    () => NEW_ITEMS.map((n) => ({ label: n.label, onSelect: () => go({ new: n.kind }) })),
    [go]
  );
  return (
    <>
      <Segmented
        label="Authoring view"
        value={transfer ? "transfer" : "edit"}
        options={VIEW_OPTIONS}
        onChange={onView}
      />
      <Menu label="New item" text="New" items={items} />
    </>
  );
}

function StudioEditor({
  index,
  editId,
  kind,
  pathId,
  onDeleted,
  onSaved,
}: {
  index: StudioIndex;
  editId: string;
  kind: string;
  pathId?: string;
  onSaved: (s: Saved) => void;
  onDeleted: (message: string) => void;
}) {
  const entry = editId ? (index.byId.get(editId) ?? null) : null;
  if (editId && !entry) {
    // A just-created item appears once the index has refreshed.
    return index.refreshing ? <Loading /> : <Empty>That item isn’t in any collection.</Empty>;
  }
  if (!kind) {
    return <Empty>Choose an item to edit, or start something new.</Empty>;
  }
  return (
    <>
      <div className="studio-heading">
        <EditorHead entry={entry} kind={kind} />
        {entry && (
          <DeleteCurriculum key={editId} entry={entry} index={index} onDeleted={onDeleted} />
        )}
      </div>
      <Editor
        key={`${editId || "new"}:${kind}`}
        kind={kind}
        index={index}
        existing={entry}
        onSaved={onSaved}
        pathId={pathId}
      />
    </>
  );
}

function Studio({
  index,
  editId,
  onSelect,
  children,
}: {
  index: StudioIndex;
  editId: string;
  onSelect: (id: string) => void;
  children: ReactNode;
}) {
  if (index.loading) {
    return <Loading />;
  }
  return (
    <div className="studio">
      <ItemIndex index={index} selected={editId} onSelect={onSelect} />
      <div className="studio-editor">{children}</div>
    </div>
  );
}

function StudioResult({
  result,
  index,
  editId,
}: {
  result: Saved | string;
  index: StudioIndex;
  editId: string;
}) {
  if (typeof result !== "string") return <SavedBanner saved={result} index={index} />;
  if (editId) return null;
  return (
    <div className="banner banner-ok" role="status">
      <Check size={15} /> {result}
    </div>
  );
}

function AuthoringWorkspace() {
  const [params, setParams] = useSearchParams();
  const index = useStudioIndex();
  const [result, setResult] = useState<Saved | string | null>(null);
  const transfer = params.get("view") === "transfer";
  const editId = params.get("edit") ?? "";
  const newKind = params.get("new") ?? "";
  const kind = index.byId.get(editId)?.document.data.type ?? newKind;

  const { reload } = index;
  const onSaved = useCallback(
    (s: Saved) => {
      setResult(s);
      reload();
      if (newKind !== "branch") {
        setParams({ edit: s.id });
      }
    },
    [newKind, reload, setParams]
  );
  const go = useCallback(
    (next: Record<string, string>) => {
      setResult(null);
      setParams(next);
    },
    [setParams]
  );
  const filter = params.get("kind");
  const onDeleted = useCallback(
    (message: string) => {
      setResult(message);
      setParams(filter ? { kind: filter } : {}, { replace: true });
      reload();
    },
    [filter, reload, setParams]
  );
  const select = useCallback(
    (id: string) => go(filter ? { edit: id, kind: filter } : { edit: id }),
    [go, filter]
  );

  return (
    <div className="page page-full">
      <PageHeader title="Authoring" actions={<StudioActions transfer={transfer} go={go} />} />
      <ErrorMessage error={index.error} />
      {transfer && <BulkTransferTab />}
      {!transfer && (
        <Studio index={index} editId={editId} onSelect={select}>
          {result && <StudioResult result={result} index={index} editId={editId} />}
          <StudioEditor
            index={index}
            editId={editId}
            kind={kind}
            pathId={params.get("path") ?? undefined}
            onDeleted={onDeleted}
            onSaved={onSaved}
          />
        </Studio>
      )}
    </div>
  );
}

export function AuthoringPage() {
  useCrumbs();
  const [params] = useSearchParams();
  const scope = params.get("guidance");
  const session = useSession();
  if (!session.canAuthor) {
    return (
      <div className="page">
        <PageHeader title="Authoring" />
        <Empty action={<Link to="/paths">Browse learning paths</Link>}>
          Author access is required to create or edit shared library content and paths.
        </Empty>
      </div>
    );
  }
  return scope ? <GuidanceRecord scope={scope} /> : <AuthoringWorkspace />;
}
