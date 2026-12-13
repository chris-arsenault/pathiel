import { useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import { RotateCcw } from "lucide-react";
import { attemptHref, itemHref, operation } from "./api";
import { useAction, useLoad } from "./hooks";
import {
  DateText,
  Empty,
  ErrorMessage,
  KindIcon,
  Loading,
  PageHeader,
  Section,
} from "./components";
import { useCrumbs } from "./crumbs";
import { MODE_LABEL } from "./library";
import type { Attempt, AttemptDetail, Summary } from "./types";

function AvailableRow({
  item,
  attempts,
  pending,
  onStart,
}: {
  item: Summary;
  attempts: Attempt[];
  pending: boolean;
  onStart: (id: string) => void;
}) {
  const last = attempts.find((a) => a.assessment_id === item.id && a.submitted_at);
  return (
    <li className="row">
      <KindIcon kind="assessment" />
      <div className="row-main">
        <Link className="row-title" to={itemHref(item.id)}>
          {item.title}
        </Link>
        {item.summary && <span className="row-sub">{item.summary}</span>}
      </div>
      <span className="row-meta">
        {last?.submitted_at ? (
          <>
            {MODE_LABEL[last.mode]} · taken <DateText value={last.submitted_at} />
          </>
        ) : (
          "Not taken yet"
        )}
      </span>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        disabled={pending}
        onClick={() => onStart(item.id)}
      >
        {last ? "Retake" : "Start"}
      </button>
    </li>
  );
}

function HistoryRow({ attempt }: { attempt: Attempt }) {
  return (
    <li className="row compact">
      <Link className="row-title grow" to={attemptHref(attempt.id)}>
        {attempt.title ?? "Review session"}
      </Link>
      <span className="row-meta">{MODE_LABEL[attempt.mode]}</span>
      <span className="row-meta">
        <DateText value={attempt.submitted_at ?? attempt.started_at} />
      </span>
    </li>
  );
}

function InProgress({ attempts }: { attempts: Attempt[] }) {
  if (attempts.length === 0) {
    return null;
  }
  return (
    <Section title="In progress" count={attempts.length}>
      <ul className="list">
        {attempts.map((a) => (
          <li key={a.id} className="row">
            <span className="dot dot-active" aria-hidden="true" />
            <div className="row-main">
              <span className="row-title">{a.title ?? "Review session"}</span>
              <span className="row-sub">
                {MODE_LABEL[a.mode]} · started <DateText value={a.started_at} />
              </span>
            </div>
            <Link className="btn btn-primary btn-sm" to={attemptHref(a.id)}>
              Resume
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function AssessmentsPage() {
  useCrumbs();
  const state = useLoad(
    () =>
      Promise.all([
        operation<Summary[]>("search", { kind: "assessment" }),
        operation<Attempt[]>("list_attempts"),
      ]),
    "assessments"
  );
  const action = useAction();
  const nav = useNavigate();
  const [items, attempts] = state.data ?? [[], []];
  const go = useCallback((d: AttemptDetail) => nav(attemptHref(d.attempt.id)), [nav]);
  const start = useCallback(
    (id: string) => action.run(() => operation<AttemptDetail>("start_assessment", { id }), go),
    [action, go]
  );
  const startReview = useCallback(
    () => action.run(() => operation<AttemptDetail>("start_review", { limit: 6 }), go),
    [action, go]
  );
  const open = attempts.filter((a) => !a.submitted_at);
  const done = attempts.filter((a) => a.submitted_at);

  return (
    <div className="page">
      <PageHeader
        title="Assessments"
        actions={
          <button
            type="button"
            className="btn btn-secondary"
            disabled={action.pending}
            onClick={startReview}
          >
            <RotateCcw size={15} /> Start a review session
          </button>
        }
      />
      <ErrorMessage error={state.error ?? action.error} />
      {state.loading && <Loading />}
      {!state.loading && <InProgress attempts={open} />}
      {!state.loading && (
        <Section title="Available" count={items.length}>
          {items.length > 0 ? (
            <ul className="list">
              {items.map((i) => (
                <AvailableRow
                  key={i.id}
                  item={i}
                  attempts={attempts}
                  pending={action.pending}
                  onStart={start}
                />
              ))}
            </ul>
          ) : (
            <Empty>No assessments yet. Create one in Authoring from published questions.</Empty>
          )}
        </Section>
      )}
      {!state.loading && done.length > 0 && (
        <Section title="Completed" count={done.length}>
          <ul className="list">
            {done.map((a) => (
              <HistoryRow key={a.id} attempt={a} />
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
