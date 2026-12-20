import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { pathHref } from "./api";
import { KindIcon, Section } from "./components";
import { groupPaths, type PathGroup } from "./pathGroups";
import { ProgressMeter } from "./Progress";
import type { OrientPath, PathConnection } from "./types";

type RowOptions = { anonymous: boolean; summaries?: boolean };

function PathRow({
  path,
  marker,
  anonymous,
  summaries = false,
}: RowOptions & { path: OrientPath; marker: ReactNode }) {
  return (
    <li className={summaries ? "row tall" : "row"}>
      {marker}
      <div className="row-main">
        <Link className="row-title" to={pathHref(path.id)}>
          {path.title}
        </Link>
        {summaries && path.summary && <span className="row-sub">{path.summary}</span>}
        {path.next_topic && (
          <span className="row-sub">
            {anonymous ? "Starts with" : "Next"}: {path.next_topic.title}
          </span>
        )}
      </div>
      {anonymous ? (
        <span className="row-meta">
          {path.total_topics} {path.total_topics === 1 ? "topic" : "topics"}
        </span>
      ) : (
        <ProgressMeter done={path.completed_topics} total={path.total_topics} />
      )}
    </li>
  );
}

function Sequence({ group, ...options }: RowOptions & { group: PathGroup<OrientPath> }) {
  return (
    <li className="path-group">
      <p className="path-group-label">{group.steps.length} paths in order</p>
      <ol className="path-steps">
        {group.steps.map(({ path, step }) => (
          <PathRow
            key={path.id}
            path={path}
            marker={<span className="path-step">{step}</span>}
            {...options}
          />
        ))}
      </ol>
      {group.related.length > 0 && (
        <>
          <p className="path-group-label">Related</p>
          <ul className="path-steps">
            {group.related.map((path) => (
              <PathRow key={path.id} path={path} marker={<KindIcon kind="path" />} {...options} />
            ))}
          </ul>
        </>
      )}
    </li>
  );
}

/** Every path, with the ones that follow each other listed together in study order. */
export function PathList({ paths, ...options }: RowOptions & { paths: OrientPath[] }) {
  return (
    <ul className="list">
      {groupPaths(paths).map((group) =>
        group.steps.length > 1 ? (
          <Sequence key={group.steps[0].path.id} group={group} {...options} />
        ) : (
          <PathRow
            key={group.steps[0].path.id}
            path={group.steps[0].path}
            marker={<KindIcon kind="path" />}
            {...options}
          />
        )
      )}
    </ul>
  );
}

const NEIGHBOURS: { position: PathConnection["position"]; label: string }[] = [
  { position: "before", label: "Take first" },
  { position: "after", label: "Continue with" },
  { position: "related", label: "Related" },
];

/** The paths on either side of this one, and its companions. */
export function ConnectedPaths({ connections = [] }: { connections?: PathConnection[] }) {
  if (connections.length === 0) {
    return null;
  }
  return (
    <Section title="Connected paths">
      <dl className="connected-paths">
        {NEIGHBOURS.map(({ position, label }) => {
          const paths = connections.filter((c) => c.position === position);
          return (
            paths.length > 0 && (
              <div key={position}>
                <dt>{label}</dt>
                {paths.map((p) => (
                  <dd key={p.id}>
                    <Link to={pathHref(p.id)}>{p.title}</Link>
                  </dd>
                ))}
              </div>
            )
          );
        })}
      </dl>
    </Section>
  );
}
