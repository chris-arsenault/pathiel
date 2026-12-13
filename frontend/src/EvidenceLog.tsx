import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { itemHref, operation } from "./api";
import { useAction, useCloseThen, useToggle } from "./hooks";
import { DateText, Empty, ErrorMessage } from "./components";
import { DIMENSION_LABEL, OUTCOME_LABEL, sourceLabel, useLibrary } from "./library";
import { Menu } from "./Menu";
import type { Evidence } from "./types";

const CORRECTIONS = [
  { value: "correction", label: "This record is wrong" },
  { value: "familiar", label: "I’m only familiar with it" },
  { value: "difficulty", label: "I actually struggle with it" },
  { value: "success", label: "I can actually do this" },
];

function Correction({
  item,
  onDone,
  onCancel,
}: {
  item: Evidence;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [outcome, setOutcome] = useState("correction");
  const [detail, setDetail] = useState("");
  const action = useAction();
  const submit = () =>
    action.run(
      () =>
        operation("correct_evidence", {
          supersedes_id: item.id,
          outcome,
          detail,
          source: { kind: "self_report", provider: "web" },
        }),
      onDone
    );
  return (
    <div className="composer correction">
      <label className="field">
        <span className="field-label">What’s accurate?</span>
        <select value={outcome} onChange={(e) => setOutcome(e.target.value)}>
          {CORRECTIONS.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field-label">Why</span>
        <textarea rows={2} value={detail} onChange={(e) => setDetail(e.target.value)} />
      </label>
      <p className="hint">The original record stays in your history, marked as corrected.</p>
      <ErrorMessage error={action.error} />
      <div className="composer-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!detail.trim() || action.pending}
          onClick={submit}
        >
          Save correction
        </button>
      </div>
    </div>
  );
}

function EvidenceRow({ item, onChanged }: { item: Evidence; onChanged: () => void }) {
  const { titleOf } = useLibrary();
  const correction = useToggle();
  const afterCorrect = useCloseThen(correction.close, onChanged);
  const menu = useMemo(
    () => [{ label: "Correct this record…", onSelect: correction.open }],
    [correction.open]
  );
  return (
    <li className={`log-row outcome-${item.outcome}`}>
      <span className="log-date">
        <DateText value={item.created_at} />
      </span>
      <div className="row-main">
        <span className="log-head">
          <span className="log-outcome">{OUTCOME_LABEL[item.outcome] ?? item.outcome}</span>
          <span>{DIMENSION_LABEL[item.dimension] ?? item.dimension}</span>
          <Link to={itemHref(item.target_id)}>{titleOf(item.target_id)}</Link>
        </span>
        <span className="row-sub">{item.detail}</span>
        {item.source.excerpt && <blockquote>{item.source.excerpt}</blockquote>}
        {correction.on && (
          <Correction item={item} onCancel={correction.close} onDone={afterCorrect} />
        )}
      </div>
      <span className="row-meta">{sourceLabel(item.source)}</span>
      <Menu label="Evidence actions" items={menu} />
    </li>
  );
}

/** Every recorded observation of understanding, newest first, with where it came from. */
export function EvidenceLog({
  evidence,
  onChanged,
}: {
  evidence: Evidence[];
  onChanged: () => void;
}) {
  if (evidence.length === 0) {
    return (
      <Empty>
        No evidence yet. Assessments, self-evaluations and tutor sessions add to this log.
      </Empty>
    );
  }
  return (
    <ul className="log">
      {evidence.map((e) => (
        <EvidenceRow key={e.id} item={e} onChanged={onChanged} />
      ))}
    </ul>
  );
}
