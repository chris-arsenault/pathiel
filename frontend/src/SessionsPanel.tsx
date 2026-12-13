import { Link } from "react-router-dom";
import { itemHref } from "./api";
import { DateText, Empty } from "./components";
import { NoteKind } from "./Annotations";
import { DIMENSION_LABEL, OUTCOME_LABEL, sourceLabel, useLibrary } from "./library";
import type { SessionSummary } from "./types";

function SessionOutcomes({ session }: { session: SessionSummary }) {
  const { titleOf } = useLibrary();
  if (session.evidence.length + session.artifacts.length === 0) {
    return null;
  }
  return (
    <ul className="session-outcomes">
      {session.evidence.map((e) => (
        <li key={e.id} className={`evidence outcome-${e.outcome}`}>
          <span className="evidence-head">
            {OUTCOME_LABEL[e.outcome] ?? e.outcome} · {DIMENSION_LABEL[e.dimension] ?? e.dimension}{" "}
            · <Link to={itemHref(e.target_id)}>{titleOf(e.target_id)}</Link>
          </span>
          <span className="evidence-detail">{e.detail}</span>
        </li>
      ))}
      {session.artifacts.map((a) => (
        <li key={a.id} className="session-note">
          <NoteKind kind={a.kind} />
          <Link to={`/notebook#${a.id}`}>{a.title}</Link>
        </li>
      ))}
    </ul>
  );
}

/** Tutor conversations in time order, with what each one recorded. */
export function SessionsTimeline({ sessions }: { sessions: SessionSummary[] }) {
  if (sessions.length === 0) {
    return (
      <Empty>
        No tutor sessions yet. Conversations recorded from Claude or ChatGPT appear here with the
        notes and evidence they produced.
      </Empty>
    );
  }
  return (
    <ol className="timeline">
      {sessions.map((s) => (
        <li key={s.id} id={s.id} className="session">
          <div className="session-when">
            <DateText value={s.created_at} />
            <span>{sourceLabel(s.source)}</span>
          </div>
          <div className="session-body">
            <h2 className="session-title">{s.title}</h2>
            {s.summary && <p className="session-summary">{s.summary}</p>}
            <SessionOutcomes session={s} />
          </div>
        </li>
      ))}
    </ol>
  );
}
