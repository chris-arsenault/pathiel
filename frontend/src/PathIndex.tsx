import { Link } from "react-router-dom";
import { itemHref, operation, pathHref } from "./api";
import { Empty, ErrorMessage, Loading, PageHeader } from "./components";
import { useCrumbs } from "./crumbs";
import { useLoad } from "./hooks";
import { loadPath } from "./library";
import { groupPaths } from "./pathGroups";
import { RouteLine } from "./RouteLine";
import { useSession } from "./sessionContext";
import type { OrientData, OrientPath, PathDetail } from "./types";

type Entry = OrientPath & { detail: PathDetail | null };

async function loadEntries(): Promise<Entry[]> {
  const orient = await operation<OrientData>("orient");
  const details = await Promise.all(orient.paths.map((p) => loadPath(p.id).catch(() => null)));
  return orient.paths.map((p, i) => ({ ...p, detail: details[i] }));
}

/** Where to go next on the path, and how far along it the learner is. */
function NextStep({ path, anonymous }: { path: Entry; anonymous: boolean }) {
  const next = path.next_topic;
  const done = path.completed_topics;
  const started = !anonymous && done > 0;
  const topics = `${path.total_topics} ${path.total_topics === 1 ? "topic" : "topics"}`;
  const count = started ? `${done} of ${path.total_topics} topics studied` : topics;
  return (
    <p className="pi-next">
      {next ? (
        <Link to={`${itemHref(next.id)}?path=${encodeURIComponent(path.id)}`}>
          {started ? "Continue with" : "Start with"} {next.title}
        </Link>
      ) : (
        <span>Every topic studied</span>
      )}
      <span className="pi-count">{count}</span>
    </p>
  );
}

function PathEntry({ path, anonymous }: { path: Entry; anonymous: boolean }) {
  return (
    <div className="pi-body">
      <h2 className="pi-title">
        <Link to={pathHref(path.id)}>{path.title}</Link>
      </h2>
      {path.summary && <p className="pi-summary">{path.summary}</p>}
      {path.detail && <RouteLine detail={path.detail} next={path.next_topic?.id} />}
      <NextStep path={path} anonymous={anonymous} />
    </div>
  );
}

function Sequence({
  steps,
  related,
  anonymous,
}: {
  steps: { path: Entry; step: number }[];
  related: Entry[];
  anonymous: boolean;
}) {
  return (
    <li className="pi-sequence">
      <ol aria-label={`${steps.length} paths to take in order`}>
        {steps.map(({ path, step }) => (
          <li key={path.id} className="pi-entry pi-step">
            <span className="pi-marker" aria-label={`Step ${step}`}>
              {step}
            </span>
            <PathEntry path={path} anonymous={anonymous} />
          </li>
        ))}
      </ol>
      {related.length > 0 && (
        <ul aria-label="Related paths">
          {related.map((path) => (
            <li key={path.id} className="pi-entry pi-related">
              <span className="pi-marker" aria-hidden="true" />
              <div>
                <p className="pi-relation">Related path</p>
                <PathEntry path={path} anonymous={anonymous} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** Every path drawn as its route, with the paths that follow one another joined in order. */
export function PathsPage() {
  useCrumbs();
  const session = useSession();
  const state = useLoad(loadEntries, `paths-index:${session.role}`);
  if (state.loading) {
    return <Loading />;
  }
  const paths = state.data ?? [];
  const anonymous = session.isAnonymous;
  return (
    <div className="page paths-index">
      <PageHeader
        title="Learning paths"
        meta="Each line is a path and each stop a topic, with optional branches below. Numbered paths build on one another, in order."
      />
      <ErrorMessage error={state.error} />
      {paths.length > 0 ? (
        <ol className="pi-list">
          {groupPaths(paths).map((g) =>
            g.steps.length > 1 ? (
              <Sequence key={g.steps[0].path.id} {...g} anonymous={anonymous} />
            ) : (
              <li key={g.steps[0].path.id} className="pi-entry">
                <span className="pi-marker" aria-hidden="true" />
                <PathEntry path={g.steps[0].path} anonymous={anonymous} />
              </li>
            )
          )}
        </ol>
      ) : (
        <Empty action={session.canAuthor ? <Link to="/authoring">Open authoring</Link> : undefined}>
          {session.canAuthor
            ? "No learning paths yet. Create one or import a collection."
            : "No learning paths published yet."}
        </Empty>
      )}
    </div>
  );
}
