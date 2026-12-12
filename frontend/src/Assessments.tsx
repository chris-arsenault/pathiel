import { useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, CheckCircle2, ClipboardCheck, Clock, RotateCcw } from "lucide-react";
import { attemptHref, displayKind, itemHref, operation } from "./api";
import { useAction, useLoad } from "./hooks";
import { Badge, DateText, Empty, ErrorMessage, Loading, PageHeading, Panel } from "./components";
import type { Attempt, AttemptDetail, Summary } from "./types";

function AvailableAssessmentsPanel({
  items,
  pending,
  onStart,
}: {
  items: Summary[];
  pending: boolean;
  onStart: (id: string) => void;
}) {
  return (
    <Panel title="Available assessments">
      {items.length > 0 ? (
        items.map((a) => (
          <div key={a.id} className="assessment-list-row">
            <div className="content-row-icon">
              <ClipboardCheck size={20} />
            </div>
            <div className="grow">
              <Link className="row-title" to={itemHref(a.id)}>
                {a.title}
              </Link>
              <p>{a.summary}</p>
            </div>
            <button
              type="button"
              className="button primary small"
              disabled={pending}
              onClick={() => onStart(a.id)}
            >
              Begin <ArrowRight size={14} />
            </button>
          </div>
        ))
      ) : (
        <Empty>No assessments are available yet.</Empty>
      )}
    </Panel>
  );
}

function AttemptHistoryPanel({ attempts }: { attempts: Attempt[] }) {
  return (
    <Panel
      title="Attempt history"
      subtitle="Answers and evaluations retain their original content revision."
    >
      {attempts.length > 0 ? (
        attempts.map((a) => (
          <Link to={attemptHref(a.id)} key={a.id} className="history-row">
            {a.submitted_at ? (
              <CheckCircle2 className="success" size={19} />
            ) : (
              <Clock className="muted" size={19} />
            )}
            <div className="grow">
              <strong>{a.title ?? a.assessment_id}</strong>
              <div className="micro">
                {displayKind(a.mode)} · <DateText value={a.started_at} />
              </div>
            </div>
            <Badge>{a.submitted_at ? "Submitted" : "In progress"}</Badge>
          </Link>
        ))
      ) : (
        <Empty>No attempts yet.</Empty>
      )}
    </Panel>
  );
}

export function AssessmentsPage() {
  const state = useLoad(
    () =>
      Promise.all([
        operation<Summary[]>("search_knowledge", { kind: "assessment" }),
        operation<Attempt[]>("list_attempts"),
      ]),
    "assessments"
  );
  const action = useAction();
  const nav = useNavigate();
  const [items, attempts] = state.data ?? [[], []];

  const start = useCallback(
    (id: string) => {
      action.run(
        () => operation<AttemptDetail>("start_assessment", { id }),
        (a) => nav(attemptHref(a.attempt.id))
      );
    },
    [action, nav]
  );

  const startTargetedReview = useCallback(() => {
    action.run(
      () => operation<AttemptDetail>("start_review_attempt", { limit: 6 }),
      (a) => nav(attemptHref(a.attempt.id))
    );
  }, [action, nav]);

  return (
    <>
      <PageHeading
        eyebrow="Practice and evaluation"
        title="Assessments"
        description="Test what you can explain, derive and apply. Practice is for feedback; tests are evidence of understanding."
        actions={
          <button
            type="button"
            className="button secondary"
            disabled={action.pending}
            onClick={startTargetedReview}
          >
            <RotateCcw size={15} /> Start targeted review
          </button>
        }
      />
      <ErrorMessage error={state.error ?? action.error} />
      {state.loading ? (
        <Loading />
      ) : (
        <div className="split-layout">
          <AvailableAssessmentsPanel items={items} pending={action.pending} onStart={start} />
          <AttemptHistoryPanel attempts={attempts} />
        </div>
      )}
    </>
  );
}
