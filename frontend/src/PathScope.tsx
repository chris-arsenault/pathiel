import { Link } from "react-router-dom";
import { itemHref } from "./api";
import { Section } from "./components";
import type { PathData, PathDetail } from "./types";

export function LearningOutcomes({ path }: { path: PathData }) {
  if (!path.outcomes?.length) return null;
  return (
    <Section title="Learning outcomes" className="objectives">
      <ul>
        {path.outcomes.map((o) => (
          <li key={o.id} className="objective-text">
            {o.text}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Pointers({ ids, titles }: { ids: string[]; titles: PathDetail["pointer_titles"] }) {
  return (
    <ul aria-label="Further reading">
      {ids.map((id) => (
        <li key={id}>
          <Link to={itemHref(id)}>{titles[id] ?? id}</Link>
        </li>
      ))}
    </ul>
  );
}

export function BeyondPath({ detail }: { detail: PathDetail }) {
  const { id, data } = detail.document;
  if (!data.exclusions?.length) return null;
  return (
    <Section title="Beyond this path">
      <ul className="list">
        {data.exclusions.map((entry) => {
          const topic = detail.topics.find((t) => t.id === entry.near);
          return (
            <li key={entry.id} className="row tall">
              <div className="row-main">
                <span className="row-title">{entry.title}</span>
                <span>{entry.reason}</span>
                {topic && (
                  <span className="row-sub">
                    Related to{" "}
                    <Link to={`${itemHref(topic.id)}?path=${encodeURIComponent(id)}`}>
                      {topic.title}
                    </Link>
                  </span>
                )}
                {entry.pointers.length > 0 && (
                  <Pointers ids={entry.pointers} titles={detail.pointer_titles} />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
