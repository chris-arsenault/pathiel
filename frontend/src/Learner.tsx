import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, BookOpen, Brain, GitBranch, NotebookPen, RotateCcw } from "lucide-react";
import { displayKind, itemHref, operation, pathHref } from "./api";
import { useLoad } from "./hooks";
import {
  Badge,
  ContentRow,
  DateText,
  Empty,
  ErrorMessage,
  Loading,
  PageHeading,
  Panel,
  UnderstandingRow,
} from "./components";
import { AnnotationForm, ArtifactCard } from "./Annotations";
import { SessionsPanel } from "./SessionsPanel";
import type {
  Activity,
  Artifact,
  ArtifactKind,
  ArtifactStatus,
  Profile,
  Recommendations,
  SessionSummary,
  Summary,
} from "./types";

function overviewHero(paths: Summary[], recent?: Activity) {
  if (recent) {
    return {
      heading: "Pick up where you left off",
      copy: "Return to your last reading or explore another branch.",
      cta: "Resume reading",
      to: itemHref(recent.item_id),
    };
  }
  if (paths[0]) {
    return {
      heading: paths[0].title,
      copy: paths[0].summary,
      cta: "Open learning path",
      to: pathHref(paths[0].id),
    };
  }
  return {
    heading: "Begin a new learning path",
    copy: "Import an educational package to establish your first curriculum.",
    cta: "Import content",
    to: "/authoring",
  };
}

function OverviewPanels({
  paths,
  profile,
  recs,
}: {
  paths: Summary[];
  profile: Profile;
  recs: Recommendations;
}) {
  return (
    <>
      <div className="split-layout">
        <Panel
          title="Learning paths"
          actions={
            <Link className="text-link" to="/paths">
              All paths <ArrowRight size={14} />
            </Link>
          }
        >
          {paths.length > 0 ? (
            paths.map((p) => <ContentRow key={p.id} item={p} />)
          ) : (
            <Empty>No curriculum imported yet.</Empty>
          )}
        </Panel>
        <Panel
          title="Suggested review"
          subtitle="Based on your current learning evidence"
          actions={
            <Link className="text-link" to="/review">
              Review <ArrowRight size={14} />
            </Link>
          }
        >
          {recs.gaps.length > 0 ? (
            recs.gaps
              .slice(0, 4)
              .map((r) => (
                <UnderstandingRow
                  key={`${r.target_id}-${r.objective_id ?? ""}-${r.dimension}`}
                  item={r}
                />
              ))
          ) : (
            <Empty>
              No review priorities yet. Your assessment and tutoring history will inform this view.
            </Empty>
          )}
        </Panel>
      </div>
      <Panel title="Recent learning activity">
        {profile.activity.length > 0 ? (
          profile.activity.slice(0, 8).map((a) => (
            <div key={a.id} className="activity-row">
              <Badge>{displayKind(a.event)}</Badge>
              <Link to={itemHref(a.item_id)}>
                {a.item_id.split(":").at(-1)?.replaceAll("-", " ")}
              </Link>
              <span className="micro">
                <DateText value={a.occurred_at} />
              </span>
            </div>
          ))
        ) : (
          <Empty>No learning activity yet.</Empty>
        )}
      </Panel>
    </>
  );
}

export function OverviewPage() {
  const state = useLoad(
    () =>
      Promise.all([
        operation<Summary[]>("search_knowledge", { kind: "path" }),
        operation<Profile>("get_learner_profile"),
        operation<Recommendations>("get_recommendations"),
      ]),
    "overview"
  );

  if (state.loading) {
    return <Loading />;
  }
  if (!state.data) {
    return <ErrorMessage error={state.error ?? "Workspace unavailable"} />;
  }

  const [paths, profile, recs] = state.data;
  const hero = overviewHero(
    paths,
    profile.activity.find((a) => a.event === "opened")
  );
  const openRecsCount = recs.artifacts.filter(
    (a) => a.kind === "recommendation" || a.kind === "path_proposal"
  ).length;
  const metrics = [
    { label: "Learning paths", value: paths.length, icon: BookOpen, to: "/paths" },
    {
      label: "Understanding records",
      value: profile.understanding.length,
      icon: Brain,
      to: "/review",
    },
    { label: "Open recommendations", value: openRecsCount, icon: NotebookPen, to: "/notebook" },
    { label: "Review priorities", value: recs.gaps.length, icon: RotateCcw, to: "/review" },
  ];

  return (
    <>
      <PageHeading
        eyebrow="Personal learning workspace"
        title="Your learning workspace"
        description="A connected curriculum, a growing knowledge library, and an evidence-based record of what you understand."
      />
      <div className="overview-hero">
        <div>
          <div className="eyebrow">Continue learning</div>
          <h2>{hero.heading}</h2>
          <p>{hero.copy}</p>
          <Link className="button primary" to={hero.to}>
            {hero.cta} <ArrowRight size={16} />
          </Link>
        </div>
        <div className="hero-symbol">
          <GitBranch size={96} strokeWidth={0.8} />
        </div>
      </div>
      <div className="metric-grid">
        {metrics.map((m) => (
          <Link key={m.label} to={m.to} className="metric">
            <m.icon size={19} />
            <strong>{m.value}</strong>
            <span>{m.label}</span>
          </Link>
        ))}
      </div>
      <OverviewPanels paths={paths} profile={profile} recs={recs} />
    </>
  );
}

const ARTIFACT_KINDS: ArtifactKind[] = [
  "note",
  "gotcha",
  "question",
  "recommendation",
  "path_proposal",
  "content_draft",
];
const ARTIFACT_STATUSES: ArtifactStatus[] = ["open", "resolved", "dismissed", "accepted"];

function NotebookToolbar({
  query,
  kind,
  status,
  onQuery,
  onKind,
  onStatus,
}: {
  query: string;
  kind: ArtifactKind | "";
  status: ArtifactStatus | "";
  onQuery: (next: string) => void;
  onKind: (next: ArtifactKind | "") => void;
  onStatus: (next: ArtifactStatus | "") => void;
}) {
  return (
    <div className="search-toolbar">
      <input
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        placeholder="Search your notebook"
        aria-label="Search notebook"
      />
      <select
        aria-label="Annotation type"
        value={kind}
        onChange={(e) => onKind(e.target.value as ArtifactKind | "")}
      >
        <option value="">All types</option>
        {ARTIFACT_KINDS.map((k) => (
          <option value={k} key={k}>
            {displayKind(k)}
          </option>
        ))}
      </select>
      <select
        aria-label="Annotation status"
        value={status}
        onChange={(e) => onStatus(e.target.value as ArtifactStatus | "")}
      >
        <option value="">All statuses</option>
        {ARTIFACT_STATUSES.map((k) => (
          <option key={k} value={k}>
            {displayKind(k)}
          </option>
        ))}
      </select>
    </div>
  );
}

function filterArtifacts(
  artifacts: Artifact[],
  kind: ArtifactKind | "",
  status: ArtifactStatus | "",
  query: string
): Artifact[] {
  const needle = query.toLowerCase();
  return artifacts.filter((a) => {
    const matchKind = !kind || a.kind === kind;
    const matchStatus = !status || a.status === status;
    const matchQuery =
      !needle || `${a.title} ${a.body} ${a.target_id ?? ""}`.toLowerCase().includes(needle);
    return matchKind && matchStatus && matchQuery;
  });
}

function NotebookBody({
  loading,
  tab,
  items,
  sessions,
  onReload,
}: {
  loading: boolean;
  tab: "annotations" | "sessions";
  items: Artifact[];
  sessions: SessionSummary[];
  onReload: () => void;
}) {
  if (loading) {
    return <Loading />;
  }
  if (tab === "sessions") {
    return <SessionsPanel sessions={sessions} />;
  }
  return (
    <div className="notebook-grid">
      {items.length > 0 ? (
        items.map((a) => <ArtifactCard key={a.id} item={a} onChange={onReload} />)
      ) : (
        <Empty>
          No matching annotations. Record notes as you study or ask your tutor to record learning
          outcomes through MCP.
        </Empty>
      )}
    </div>
  );
}

function NotebookTabs({
  tab,
  artifactCount,
  sessionCount,
  onSelect,
}: {
  tab: "annotations" | "sessions";
  artifactCount: number;
  sessionCount: number;
  onSelect: (next: "annotations" | "sessions") => void;
}) {
  return (
    <div className="tabs">
      <button
        type="button"
        className={tab === "annotations" ? "active" : ""}
        onClick={() => onSelect("annotations")}
      >
        Annotations ({artifactCount})
      </button>
      <button
        type="button"
        className={tab === "sessions" ? "active" : ""}
        onClick={() => onSelect("sessions")}
      >
        Tutor sessions ({sessionCount})
      </button>
    </div>
  );
}

export function NotebookPage() {
  const [tab, setTab] = useState<"annotations" | "sessions">("annotations");
  const [kind, setKind] = useState<ArtifactKind | "">("");
  const [status, setStatus] = useState<ArtifactStatus | "">("open");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const state = useLoad(
    () =>
      Promise.all([
        operation<Artifact[]>("list_annotations"),
        operation<SessionSummary[]>("list_sessions", { limit: 30 }),
      ]),
    "notebook"
  );

  const handleSaved = useCallback(() => {
    setAdding(false);
    state.reload();
  }, [state]);

  const [artifacts, sessions] = state.data ?? [[], []];
  const items = filterArtifacts(artifacts, kind, status, query);

  return (
    <>
      <PageHeading
        eyebrow="Personal knowledge"
        title="Notebook"
        description="Notes, gotchas, unresolved questions, proposals and tutoring session history across assistants."
        actions={
          <button
            type="button"
            className="button primary"
            onClick={() => setAdding((open) => !open)}
          >
            {adding ? "Close editor" : "New annotation"}
          </button>
        }
      />
      <NotebookTabs
        tab={tab}
        artifactCount={artifacts.length}
        sessionCount={sessions.length}
        onSelect={setTab}
      />
      {adding && (
        <Panel title="New annotation">
          <AnnotationForm onSaved={handleSaved} />
        </Panel>
      )}
      {tab === "annotations" && (
        <NotebookToolbar
          query={query}
          kind={kind}
          status={status}
          onQuery={setQuery}
          onKind={setKind}
          onStatus={setStatus}
        />
      )}
      <ErrorMessage error={state.error} />
      <NotebookBody
        loading={state.loading}
        tab={tab}
        items={items}
        sessions={sessions}
        onReload={state.reload}
      />
    </>
  );
}
