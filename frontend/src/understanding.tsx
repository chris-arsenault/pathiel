import { StudyLinks } from "./InstructionFeedback";
import { objectiveText, type Instruction } from "./instruction";
import { Link } from "react-router-dom";
import { itemHref } from "./api";
import { DateText, Glyph, StateLabel } from "./components";
import { DIMENSION_LABEL } from "./library";
import type { Understanding } from "./types";
import type { UnderstandingGroup } from "./understandingData";

function recordLabel(r: Understanding, data: Instruction | null): string {
  const objective = objectiveText(data, r.target_id, r.objective_id);
  return objective ?? r.objective_id ?? "The topic as a whole";
}

/** One topic or concept with the understanding recorded for each of its objectives. */
export function UnderstandingCard({
  group,
  data,
  showRationale = true,
}: {
  group: UnderstandingGroup;
  data: Instruction | null;
  showRationale?: boolean;
}) {
  const rationales = [...new Set(group.records.map((r) => r.rationale).filter(Boolean))];
  return (
    <article className="u-card">
      <header className="u-card-head">
        <Link className="u-card-title" to={itemHref(group.targetId)}>
          {group.title}
        </Link>
        <StateLabel state={group.state} />
      </header>
      <ul className="u-rows">
        {group.records.map((r) => (
          <li key={`${r.objective_id ?? ""}-${r.dimension}`}>
            <Glyph state={r.state} />
            <div className="row-main">
              <span className="u-objective">
                {recordLabel(r, data)}
                <span className="u-dimension">{DIMENSION_LABEL[r.dimension] ?? r.dimension}</span>
                {r.has_conflict && <span className="flag">Mixed evidence</span>}
              </span>
              <StudyLinks data={data} id={r.target_id} objective={r.objective_id} />
              {r.detail && <span className="row-sub">{r.detail}</span>}
            </div>
            <span className="row-meta">
              <DateText value={r.last_evidence} />
            </span>
          </li>
        ))}
      </ul>
      {showRationale && rationales.length > 0 && (
        <footer className="u-card-foot">
          {rationales.map((t) => (
            <p key={t}>{t}</p>
          ))}
        </footer>
      )}
    </article>
  );
}
