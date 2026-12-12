import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { displayKind, itemHref, operation } from "./api";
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
import { ArtifactCard } from "./Annotations";
import type { Profile, Recommendations } from "./types";

const REVIEW_TABS = ["priorities", "all", "evidence"] as const;
type ReviewTab = (typeof REVIEW_TABS)[number];

function ReviewPriorities({ recs, onChange }: { recs: Recommendations; onChange: () => void }) {
  const assessments = recs.assessments ?? [];
  return (
    <>
      <div className="split-layout">
        <Panel
          title="Concepts to revisit"
          subtitle="Recent difficulty or aging evidence of demonstrated understanding"
        >
          {recs.gaps.length > 0 ? (
            recs.gaps.map((g) => (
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
      <Panel title="Tutor recommendations and open questions">
        {recs.artifacts.length > 0 ? (
          recs.artifacts.map((a) => <ArtifactCard key={a.id} item={a} onChange={onChange} />)
        ) : (
          <Empty>No unresolved recommendations or questions.</Empty>
        )}
      </Panel>
    </>
  );
}

function EvidenceHistoryPanel({ profile }: { profile: Profile }) {
  return (
    <Panel title="Evidence history">
      {profile.evidence.length > 0 ? (
        profile.evidence.map((e) => (
          <article className="evidence-row" key={e.id}>
            <div className="artifact-meta">
              <Badge>{displayKind(e.outcome)}</Badge>
              <Badge>{displayKind(e.dimension)}</Badge>
              <span className="micro">
                <DateText value={e.created_at} />
              </span>
            </div>
            <Link className="row-title" to={itemHref(e.target_id)}>
              {e.target_id}
            </Link>
            <p>{e.detail}</p>
            <div className="micro">
              Source: {e.source.provider ?? displayKind(e.source.kind)}
              {e.source.reference ? ` · ${e.source.reference}` : ""}
            </div>
            {e.source.excerpt && <blockquote>{e.source.excerpt}</blockquote>}
          </article>
        ))
      ) : (
        <Empty>No learning evidence yet.</Empty>
      )}
    </Panel>
  );
}

export function ReviewPage() {
  const state = useLoad(
    () =>
      Promise.all([
        operation<Recommendations>("get_recommendations"),
        operation<Profile>("get_learner_profile"),
      ]),
    "review"
  );
  const [view, setView] = useState<ReviewTab>("priorities");

  if (state.loading) {
    return <Loading />;
  }
  if (!state.data) {
    return <ErrorMessage error={state.error ?? "Review unavailable"} />;
  }

  const [recs, profile] = state.data;

  return (
    <>
      <PageHeading
        eyebrow="Understanding and retention"
        title="Review"
        description="Revisit gaps, retain previously demonstrated knowledge, and investigate the evidence behind your learning profile."
      />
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
      {view === "priorities" && <ReviewPriorities recs={recs} onChange={state.reload} />}
      {view === "all" && (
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
            <Empty>
              Complete assessments or record learning observations to establish evidence.
            </Empty>
          )}
        </Panel>
      )}
      {view === "evidence" && <EvidenceHistoryPanel profile={profile} />}
    </>
  );
}
