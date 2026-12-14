import { Link } from "react-router-dom";
import { itemHref, operation } from "./api";
import { ErrorMessage, Loading, PageHeader, Section } from "./components";
import { useLoad } from "./hooks";
import { kindLabel } from "./library";
import { Markdown } from "./MarkdownView";
import type { GuidanceRevision } from "./types";

type Guidance = GuidanceRevision & {
  body: string;
  exemplars: string[];
  actor?: string | null;
  created_at: string | null;
};

function label(scope: string) {
  return scope === "north_star" ? "North star" : kindLabel(scope);
}

export function GuidanceLinks({ links }: { links?: GuidanceRevision[] }) {
  if (!links?.length) return null;
  return (
    <div className="margin-group">
      <h3>Exemplar for</h3>
      <ul className="link-list">
        {links.map(({ scope, revision }) => (
          <li key={scope}>
            <Link to={`/authoring?guidance=${scope}`}>
              {label(scope)} guidance · revision {revision}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function GuidanceRecord({ scope }: { scope: string }) {
  const state = useLoad(() => operation<Guidance>("guide", { topic: scope }), `guidance:${scope}`);
  if (state.loading) return <Loading />;
  const record = state.data;
  if (!record?.scope) return <ErrorMessage error={state.error ?? "Unknown guidance scope."} />;
  return (
    <div className="page">
      <PageHeader title={`${label(record.scope)} guidance`} />
      <span className="muted">Revision {record.revision}</span>
      <Markdown>{record.body}</Markdown>
      {record.exemplars.length > 0 && (
        <Section title="Exemplars">
          <ul>
            {record.exemplars.map((id) => (
              <li key={id}>
                <Link to={itemHref(id)}>{id}</Link>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
