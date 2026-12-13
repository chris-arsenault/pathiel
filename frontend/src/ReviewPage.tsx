import { useCallback, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, RotateCcw } from "lucide-react";
import { attemptHref, displayKind, itemHref, operation } from "./api";
import { useAction, useLoad } from "./hooks";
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
import { ArtifactCard } from "./Annotations";
import type { AttemptDetail, Evidence, OrientData, Profile } from "./types";

const REVIEW_TABS = ["priorities", "all", "evidence"] as const;
type ReviewTab = (typeof REVIEW_TABS)[number];

function ReviewPriorities({ orient, onChange }: { orient: OrientData; onChange: () => void }) {
  const assessments = orient.recommended_assessments ?? [];
  const pendingEvals = orient.pending_evaluations ?? [];
  return (
    <>
      {pendingEvals.length > 0 && (
        <Panel
          title="Pending rubric evaluations"
          subtitle="Submitted open-ended responses awaiting self-reflection or tutor evaluation"
        >
          {pendingEvals.map((item) => (
            <Link
              key={`${item.attempt_id}-${item.question_id}`}
              to={attemptHref(item.attempt_id)}
              className="history-row"
            >
              <div className="grow">
                <strong>{item.question_title}</strong>
                <div className="micro">
                  {item.attempt_title} · {displayKind(item.mode)} ·{" "}
                  <DateText value={item.submitted_at} />
                </div>
              </div>
              <Badge tone="warning">Needs evaluation</Badge>
            </Link>
          ))}
        </Panel>
      )}
      <div className="split-layout">
        <Panel
          title="Concepts to revisit"
          subtitle="Recent difficulty or aging evidence of demonstrated understanding"
        >
          {orient.review_gaps.length > 0 ? (
            orient.review_gaps.map((g) => (
              <UnderstandingRow
                key={`${g.target_id}-${g.objective_id ?? ""}-${g.dimension}`}
                item={g}
              />
            ))
          ) : (
            <Empty>No evidence-based review priorities.</Empty>
          )}
        </Panel>
        <Panel title="Relevant practice">
          {assessments.length > 0 ? (
            assessments.map((a) => <ContentRow key={a.id} item={a} />)
          ) : (
            <Empty>No linked assessments for current gaps.</Empty>
          )}
          <Link className="text-link" to="/assessments">
            Browse assessments <ArrowRight size={14} />
          </Link>
        </Panel>
      </div>
      <Panel title="Open notes, gotchas, questions, and recommendations">
        {orient.open_notes.length > 0 ? (
          orient.open_notes.map((a) => <ArtifactCard key={a.id} item={a} onChange={onChange} />)
        ) : (
          <Empty>No unresolved recommendations, gotchas, or questions.</Empty>
        )}
      </Panel>
    </>
  );
}

function EvidenceRowItem({ item, onChanged }: { item: Evidence; onChanged: () => void }) {
  const [outcome, setOutcome] = useState("correction");
  const [detail, setDetail] = useState("");
  const action = useAction();

  const submitCorrection = () =>
    action.run(
      () =>
        operation("correct_evidence", {
          supersedes_id: item.id,
          outcome,
          detail,
          source: { kind: "self_report", provider: "web" },
        }),
      () => {
        setDetail("");
        onChanged();
      }
    );

  return (
    <article className="evidence-row">
      <div className="artifact-meta">
        <Badge>{displayKind(item.outcome)}</Badge>
        <Badge>{displayKind(item.dimension)}</Badge>
        <span className="micro">
          <DateText value={item.created_at} />
        </span>
      </div>
      <Link className="row-title" to={itemHref(item.target_id)}>
        {item.target_id}
      </Link>
      <p>{item.detail}</p>
      <div className="micro">
        Source: {item.source.provider ?? displayKind(item.source.kind)}
        {item.source.reference ? ` · ${item.source.reference}` : ""}
      </div>
      {item.source.excerpt && <blockquote>{item.source.excerpt}</blockquote>}
      <details className="rubric-self">
        <summary>Correct or supersede record</summary>
        <label>
          Revised outcome
          <select value={outcome} onChange={(e) => setOutcome(e.target.value)}>
            <option value="correction">Correction</option>
            <option value="familiar">Familiar</option>
            <option value="difficulty">Difficulty</option>
            <option value="success">Success (self-report)</option>
          </select>
        </label>
        <label>
          Rationale
          <textarea
            rows={2}
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
            placeholder="Explain why this evidence record is being superseded…"
          />
        </label>
        <ErrorMessage error={action.error} />
        <button
          type="button"
          className="button secondary small"
          disabled={!detail.trim() || action.pending}
          onClick={submitCorrection}
        >
          Supersede evidence
        </button>
      </details>
    </article>
  );
}

function EvidenceHistoryPanel({ profile, onChanged }: { profile: Profile; onChanged: () => void }) {
  return (
    <Panel title="Evidence history" subtitle="Superseding a record preserves prior history.">
      {profile.evidence.length > 0 ? (
        profile.evidence.map((e) => <EvidenceRowItem key={e.id} item={e} onChanged={onChanged} />)
      ) : (
        <Empty>No learning evidence yet.</Empty>
      )}
    </Panel>
  );
}

function ReviewTabContent({
  view,
  orient,
  profile,
  onReload,
}: {
  view: ReviewTab;
  orient: OrientData;
  profile: Profile;
  onReload: () => void;
}) {
  if (view === "priorities") {
    return <ReviewPriorities orient={orient} onChange={onReload} />;
  }
  if (view === "evidence") {
    return <EvidenceHistoryPanel profile={profile} onChanged={onReload} />;
  }
  return (
    <Panel
      title="Understanding"
      subtitle="Distinct dimensions, grounded in actual evidence; not a global mastery score."
    >
      {profile.understanding.length > 0 ? (
        profile.understanding.map((g) => (
          <UnderstandingRow
            key={`${g.target_id}-${g.objective_id ?? ""}-${g.dimension}`}
            item={g}
          />
        ))
      ) : (
        <Empty>Complete assessments or record learning observations to establish evidence.</Empty>
      )}
    </Panel>
  );
}

export function ReviewPage() {
  const state = useLoad(
    () => Promise.all([operation<OrientData>("orient"), operation<Profile>("get_learner_profile")]),
    "review"
  );
  const [view, setView] = useState<ReviewTab>("priorities");
  const action = useAction();
  const nav = useNavigate();

  const startTargetedReview = useCallback(() => {
    action.run(
      () => operation<AttemptDetail>("start_review", { limit: 6 }),
      (a) => nav(attemptHref(a.attempt.id))
    );
  }, [action, nav]);

  if (state.loading) {
    return <Loading />;
  }
  if (!state.data) {
    return <ErrorMessage error={state.error ?? "Review unavailable"} />;
  }

  const [orient, profile] = state.data;

  return (
    <>
      <PageHeading
        eyebrow="Understanding and retention"
        title="Review"
        description="Revisit gaps, retain previously demonstrated knowledge, and investigate the evidence behind your learning profile."
        actions={
          orient.review_gaps.length > 0 && (
            <button
              type="button"
              className="button primary"
              disabled={action.pending}
              onClick={startTargetedReview}
            >
              <RotateCcw size={15} /> Start targeted review
            </button>
          )
        }
      />
      <ErrorMessage error={action.error} />
      <div className="tabs">
        {REVIEW_TABS.map((t) => (
          <button
            type="button"
            key={t}
            className={view === t ? "active" : ""}
            onClick={() => setView(t)}
          >
            {t === "all" ? "Understanding" : displayKind(t)}
          </button>
        ))}
      </div>
      <ReviewTabContent view={view} orient={orient} profile={profile} onReload={state.reload} />
    </>
  );
}
