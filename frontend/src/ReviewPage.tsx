import { useInstruction } from "./instruction";
import { useCallback } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { LogIn, RotateCcw } from "lucide-react";
import { attemptHref, itemHref, operation } from "./api";
import { useAction, useLoad, useParamSetter } from "./hooks";
import {
  DateText,
  Empty,
  ErrorMessage,
  KindIcon,
  Loading,
  PageHeader,
  Section,
  Segmented,
} from "./components";
import { useCrumbs } from "./crumbs";
import { NoteItem } from "./Annotations";
import { EvidenceLog } from "./EvidenceLog";
import { useSession } from "./sessionContext";
import { UnderstandingCard } from "./understanding";
import { groupByTarget } from "./understandingData";
import type { AttemptDetail, OrientData, Profile } from "./types";

type View = "review" | "understanding" | "evidence";
const VIEWS: { value: View; label: string }[] = [
  { value: "review", label: "To review" },
  { value: "understanding", label: "Understanding" },
  { value: "evidence", label: "Evidence log" },
];

function Pending({ orient }: { orient: OrientData }) {
  if (orient.pending_evaluations.length === 0) {
    return null;
  }
  return (
    <Section title="Answers to evaluate" count={orient.pending_evaluations.length}>
      <ul className="list">
        {orient.pending_evaluations.map((p) => (
          <li key={`${p.attempt_id}-${p.question_id}`} className="row">
            <span className="dot dot-alert" aria-hidden="true" />
            <div className="row-main">
              <span className="row-title">{p.question_title}</span>
              <span className="row-sub">
                {p.attempt_title} · submitted <DateText value={p.submitted_at} />
              </span>
            </div>
            <Link className="btn btn-secondary btn-sm" to={attemptHref(p.attempt_id)}>
              Evaluate
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function ToReview({ orient, onReload }: { orient: OrientData; onReload: () => void }) {
  const groups = groupByTarget(orient.review_gaps);
  const route = useInstruction(groups.map((g) => g.targetId));
  const gotchas = orient.open_notes.filter((n) => n.kind === "gotcha");
  const practice = orient.recommended_assessments ?? [];
  return (
    <div className="columns">
      <div className="column-main">
        <Pending orient={orient} />
        <Section title="Gaps" count={groups.length}>
          {groups.length > 0 ? (
            groups.map((g) => <UnderstandingCard key={g.targetId} group={g} data={route.data} />)
          ) : (
            <Empty>
              No gaps in your recorded evidence. Assessments and tutor sessions add evidence.
            </Empty>
          )}
        </Section>
      </div>
      <aside className="column-side">
        <Section title="Practice for these gaps">
          {practice.length > 0 ? (
            <ul className="link-list">
              {practice.map((a) => (
                <li key={a.id}>
                  <KindIcon kind="assessment" size={14} />
                  <Link to={itemHref(a.id)}>{a.title}</Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No assessments target these gaps yet.</Empty>
          )}
        </Section>
        {gotchas.length > 0 && (
          <Section title="Gotchas" count={gotchas.length}>
            <div className="note-list">
              {gotchas.map((n) => (
                <NoteItem key={n.id} item={n} onChange={onReload} />
              ))}
            </div>
          </Section>
        )}
      </aside>
    </div>
  );
}

function AllUnderstanding({ profile }: { profile: Profile }) {
  const groups = groupByTarget(profile.understanding);
  const route = useInstruction(groups.map((g) => g.targetId));
  if (groups.length === 0) {
    return (
      <Empty>
        No understanding recorded yet. Take an assessment or discuss a topic with a tutor.
      </Empty>
    );
  }
  return (
    <div className="u-grid">
      {groups.map((g) => (
        <UnderstandingCard key={g.targetId} group={g} data={route.data} showRationale={false} />
      ))}
    </div>
  );
}

function AuthenticatedReview() {
  const [params] = useSearchParams();
  const setView = useParamSetter("view", "review");
  const view = (params.get("view") as View | null) ?? "review";
  const state = useLoad(
    () => Promise.all([operation<OrientData>("orient"), operation<Profile>("get_learner_profile")]),
    "review"
  );
  const action = useAction();
  const nav = useNavigate();
  const startReview = useCallback(() => {
    action.run(
      () => operation<AttemptDetail>("start_review", { limit: 6 }),
      (a) => nav(attemptHref(a.attempt.id))
    );
  }, [action, nav]);

  if (state.loading) {
    return <Loading />;
  }
  if (!state.data) {
    return <ErrorMessage error={state.error ?? "Couldn’t load your review."} />;
  }
  const [orient, profile] = state.data;

  return (
    <div className="page page-wide">
      <PageHeader
        title="Review"
        actions={
          orient.review_gaps.length > 0 && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={action.pending}
              onClick={startReview}
            >
              <RotateCcw size={15} /> Start a review session
            </button>
          )
        }
      />
      <ErrorMessage error={action.error} />
      <Segmented label="Review view" value={view} options={VIEWS} onChange={setView} />
      {view === "review" && <ToReview orient={orient} onReload={state.reload} />}
      {view === "understanding" && <AllUnderstanding profile={profile} />}
      {view === "evidence" && <EvidenceLog evidence={profile.evidence} onChanged={state.reload} />}
    </div>
  );
}

export function ReviewPage() {
  useCrumbs();
  const session = useSession();
  if (session.isAnonymous) {
    return (
      <div className="page">
        <PageHeader title="Review" />
        <Empty
          action={
            <button type="button" className="btn btn-primary" onClick={session.signIn}>
              <LogIn size={15} /> Sign in
            </button>
          }
        >
          Sign in to track understanding, knowledge gaps, and targeted review sessions.
        </Empty>
      </div>
    );
  }
  return <AuthenticatedReview />;
}
