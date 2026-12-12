import { Link } from "react-router-dom";
import { displayKind, itemHref } from "./api";
import { Badge, DateText, Empty, Panel } from "./components";
import type { SessionSummary } from "./types";

export function SessionsPanel({ sessions }: { sessions: SessionSummary[] }) {
  if (sessions.length === 0) {
    return (
      <Empty>
        No tutoring or study sessions recorded yet. Sessions saved from ChatGPT, Claude, or the web
        app will appear here for continuity.
      </Empty>
    );
  }
  return (
    <div className="notebook-grid">
      {sessions.map((s) => (
        <Panel
          key={s.id}
          title={s.title}
          subtitle={s.source.provider ?? displayKind(s.source.kind)}
        >
          <div className="micro">
            <DateText value={s.created_at} />
          </div>
          {s.summary && <p>{s.summary}</p>}
          {s.evidence.length > 0 && (
            <div className="evidence-list">
              {s.evidence.map((e) => (
                <div key={e.id} className="evidence-item">
                  <Badge>{displayKind(e.outcome)}</Badge>
                  <Badge>{displayKind(e.dimension)}</Badge>
                  <Link to={itemHref(e.target_id)}>{e.target_id}</Link>
                  <span>{e.detail}</span>
                </div>
              ))}
            </div>
          )}
          {s.artifacts.length > 0 && (
            <div className="evidence-list">
              {s.artifacts.map((a) => (
                <div key={a.id} className="evidence-item">
                  <Badge>{displayKind(a.kind)}</Badge>
                  <strong>{a.title}</strong>
                  <span className="micro">{displayKind(a.status)}</span>
                </div>
              ))}
            </div>
          )}
        </Panel>
      ))}
    </div>
  );
}
