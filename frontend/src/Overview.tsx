import { Link } from "react-router-dom";
import { ArrowRight, LogIn } from "lucide-react";
import { attemptHref, itemHref, operation, pathHref } from "./api";
import { useLoad } from "./hooks";
import {
  DateText,
  Empty,
  ErrorMessage,
  Glyph,
  KindIcon,
  Loading,
  PageHeader,
  Section,
} from "./components";
import { useCrumbs } from "./crumbs";
import { sourceLabel, useLibrary, weakestState, type UnderstandingState } from "./library";
import { ProgressMeter } from "./Progress";
import { useSession } from "./sessionContext";
import type { Activity, Artifact, OrientData, OrientPath, Understanding } from "./types";

function ContinueCard({ path }: { path: OrientPath }) {
  const next = path.next_topic;
  if (!next) {
    return null;
  }
  return (
    <section className="continue" aria-label="Continue">
      <div className="continue-text">
        <span className="continue-label">Next in {path.title}</span>
        <Link
          className="continue-title"
          to={`${itemHref(next.id)}?path=${encodeURIComponent(path.id)}`}
        >
          {next.title}
        </Link>
      </div>
      <Link
        className="btn btn-primary"
        to={`${itemHref(next.id)}?path=${encodeURIComponent(path.id)}`}
      >
        Continue <ArrowRight size={15} />
      </Link>
    </section>
  );
}

function PathRow({ path, anonymous }: { path: OrientPath; anonymous: boolean }) {
  return (
    <li className="row">
      <KindIcon kind="path" />
      <div className="row-main">
        <Link className="row-title" to={pathHref(path.id)}>
          {path.title}
        </Link>
        {path.next_topic && (
          <span className="row-sub">
            {anonymous ? "Starts with" : "Next"}: {path.next_topic.title}
          </span>
        )}
      </div>
      {anonymous ? (
        <span className="row-meta">
          {path.total_topics} {path.total_topics === 1 ? "topic" : "topics"}
        </span>
      ) : (
        <ProgressMeter done={path.completed_topics} total={path.total_topics} />
      )}
    </li>
  );
}

function recentItems(activity: Activity[]): Activity[] {
  const seen = new Set<string>();
  return activity.filter((a) => {
    if (a.event !== "opened" || seen.has(a.item_id)) {
      return false;
    }
    seen.add(a.item_id);
    return true;
  });
}

function RecentlyOpened({ activity }: { activity: Activity[] }) {
  const { titleOf, byId } = useLibrary();
  const items = recentItems(activity).slice(0, 6);
  return (
    <Section title="Recently opened">
      {items.length > 0 ? (
        <ul className="list plain">
          {items.map((a) => (
            <li key={a.id} className="row compact">
              <KindIcon kind={byId.get(a.item_id)?.kind ?? "lesson"} />
              <Link className="row-title grow" to={itemHref(a.item_id)}>
                {titleOf(a.item_id)}
              </Link>
              <span className="row-meta">
                <DateText value={a.occurred_at} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>Nothing opened yet.</Empty>
      )}
    </Section>
  );
}

type GapGroup = { id: string; title: string; state: UnderstandingState; count: number };

function groupGaps(gaps: Understanding[]): GapGroup[] {
  const groups = new Map<string, GapGroup>();
  for (const g of gaps) {
    const prev = groups.get(g.target_id);
    groups.set(g.target_id, {
      id: g.target_id,
      title: g.title,
      state: weakestState([prev?.state ?? "none", g.state]),
      count: (prev?.count ?? 0) + 1,
    });
  }
  return [...groups.values()];
}

function AttentionList({ data }: { data: OrientData }) {
  const gaps = groupGaps(data.review_gaps).slice(0, 5);
  const questions = data.open_notes.filter((n: Artifact) => n.kind === "question").slice(0, 4);
  const pending = data.pending_evaluations;
  if (gaps.length + questions.length + pending.length === 0) {
    return <Empty>Nothing needs attention. Take an assessment to build evidence.</Empty>;
  }
  return (
    <ul className="list plain">
      {pending.map((p) => (
        <li key={`${p.attempt_id}-${p.question_id}`} className="row compact">
          <span className="dot dot-alert" aria-hidden="true" />
          <Link className="row-title grow" to={attemptHref(p.attempt_id)}>
            Evaluate your answer: {p.question_title}
          </Link>
        </li>
      ))}
      {gaps.map((g) => (
        <li key={g.id} className="row compact">
          <Glyph state={g.state} />
          <Link className="row-title grow" to={itemHref(g.id)}>
            {g.title}
          </Link>
          <span className="row-meta">
            {g.count} {g.count === 1 ? "objective" : "objectives"}
          </span>
        </li>
      ))}
      {questions.map((q) => (
        <li key={q.id} className="row compact personal">
          <span className="dot dot-personal" aria-hidden="true" />
          <Link className="row-title grow" to={q.target_id ? itemHref(q.target_id) : "/notebook"}>
            {q.title}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function SessionsList({ data }: { data: OrientData }) {
  const sessions = data.recent_sessions.slice(0, 4);
  if (sessions.length === 0) {
    return <Empty>Tutor conversations recorded from Claude or ChatGPT appear here.</Empty>;
  }
  return (
    <ul className="list plain">
      {sessions.map((s) => (
        <li key={s.id} className="row compact stacked">
          <Link className="row-title" to={`/notebook?view=sessions#${s.id}`}>
            {s.title}
          </Link>
          <span className="row-meta">
            {sourceLabel(s.source)} · <DateText value={s.created_at} />
          </span>
        </li>
      ))}
    </ul>
  );
}

function GuestAside({ onSignIn }: { onSignIn: () => void }) {
  return (
    <Section title="Personal workspace">
      <Empty
        action={
          <button type="button" className="btn btn-primary btn-sm" onClick={onSignIn}>
            <LogIn size={14} /> Sign in
          </button>
        }
      >
        Browse the library and practice quizzes locally as a guest. Sign in to track progress, keep
        notes, and connect Claude or ChatGPT via MCP.
      </Empty>
    </Section>
  );
}

export function OverviewPage() {
  useCrumbs();
  const session = useSession();
  const state = useLoad(() => operation<OrientData>("orient"), `overview:${session.role}`);
  if (state.loading) {
    return <Loading />;
  }
  if (!state.data) {
    return <ErrorMessage error={state.error ?? "Couldn’t load your workspace."} />;
  }
  const data = state.data;
  const current = data.paths.find((p) => p.next_topic);

  return (
    <div className="page page-wide">
      <PageHeader title="Overview" />
      <div className="columns">
        <div className="column-main">
          {current && <ContinueCard path={current} />}
          <Section
            title="Learning paths"
            actions={
              <Link className="text-link" to="/paths">
                All paths
              </Link>
            }
          >
            {data.paths.length > 0 ? (
              <ul className="list">
                {data.paths.map((p) => (
                  <PathRow key={p.id} path={p} anonymous={session.isAnonymous} />
                ))}
              </ul>
            ) : (
              <Empty
                action={session.canAuthor ? <Link to="/authoring">Open authoring</Link> : undefined}
              >
                {session.canAuthor
                  ? "No learning paths yet. Create one or import a collection."
                  : "No learning paths published yet."}
              </Empty>
            )}
          </Section>
          {session.isAuthenticated && <RecentlyOpened activity={data.recent_activity} />}
        </div>
        <div className="column-side">
          {session.isAnonymous ? (
            <GuestAside onSignIn={session.signIn} />
          ) : (
            <>
              <Section
                title="Needs attention"
                actions={
                  <Link className="text-link" to="/review">
                    Review
                  </Link>
                }
              >
                <AttentionList data={data} />
              </Section>
              <Section title="Tutor sessions">
                <SessionsList data={data} />
              </Section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
