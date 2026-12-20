import { Link } from "react-router-dom";
import { contentApi, itemHref, operation, pathHref } from "./api";
import { Empty, ErrorMessage, Loading, PageHeader } from "./components";
import { useCrumbs } from "./crumbs";
import { useLoad } from "./hooks";
import { searchAll } from "./library";
import { departmentsOf, type Department } from "./pathDepartments";
import type { PathGroup } from "./pathGroups";
import { useSession } from "./sessionContext";
import type { OrientData, OrientPath, PackageSummary } from "./types";

type Listing = {
  paths: OrientPath[];
  collectionOf: Map<string, string>;
  packages: PackageSummary[];
};

async function loadListing(): Promise<Listing> {
  const [orient, listed, packages] = await Promise.all([
    operation<OrientData>("orient"),
    searchAll({ kind: "path" }).catch(() => []),
    contentApi.packages().catch(() => []),
  ]);
  const collectionOf = new Map(
    listed.flatMap((s) => (s.package_id ? [[s.id, s.package_id] as const] : []))
  );
  return { paths: orient.paths, collectionOf, packages };
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** How big the path is, or for a learner who has begun it, how far along they are. */
function Progress({ path, anonymous }: { path: OrientPath; anonymous: boolean }) {
  const total = path.total_topics;
  const done = anonymous ? 0 : path.completed_topics;
  if (done === 0 || total === 0) {
    return <p className="dp-meta">{plural(total, "topic")}</p>;
  }
  const next = path.next_topic;
  return (
    <p className="dp-meta">
      <progress value={done} max={total} aria-hidden="true" />
      <span>
        {done} of {total} studied
      </span>
      {next ? (
        <Link to={`${itemHref(next.id)}?path=${encodeURIComponent(path.id)}`}>
          Continue with {next.title}
        </Link>
      ) : null}
    </p>
  );
}

function PathRow({
  path,
  step,
  anonymous,
}: {
  path: OrientPath;
  step?: number;
  anonymous: boolean;
}) {
  return (
    <li className="dp-path">
      {step !== undefined && (
        <span className="dp-marker" aria-label={`Step ${step}`}>
          {step}
        </span>
      )}
      <div className="dp-body">
        <h3 className="dp-title">
          <Link to={pathHref(path.id)}>{path.title}</Link>
        </h3>
        {path.summary && <p className="dp-summary">{path.summary}</p>}
        <Progress path={path} anonymous={anonymous} />
      </div>
    </li>
  );
}

function Group({ group, anonymous }: { group: PathGroup<OrientPath>; anonymous: boolean }) {
  if (group.steps.length === 1) {
    return (
      <ul className="dp-paths">
        <PathRow path={group.steps[0].path} anonymous={anonymous} />
      </ul>
    );
  }
  return (
    <>
      <ol className="dp-paths dp-sequence" aria-label="Paths to take in order">
        {group.steps.map(({ path, step }) => (
          <PathRow key={path.id} path={path} step={step} anonymous={anonymous} />
        ))}
      </ol>
      {group.related.length > 0 && (
        <>
          <p className="dp-label">Related</p>
          <ul className="dp-paths dp-related">
            {group.related.map((path) => (
              <PathRow key={path.id} path={path} anonymous={anonymous} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function DepartmentCard({
  department,
  anonymous,
}: {
  department: Department<OrientPath>;
  anonymous: boolean;
}) {
  const count = department.groups.reduce((n, g) => n + g.steps.length + g.related.length, 0);
  return (
    <section className="dept" aria-label={department.name}>
      <header className="dept-head">
        <h2>{department.name}</h2>
        {count > 1 && <span>{plural(count, "path")}</span>}
      </header>
      {department.groups.map((g) => (
        <div key={g.steps[0].path.id} className="dept-group">
          <Group group={g} anonymous={anonymous} />
        </div>
      ))}
    </section>
  );
}

/** Every path, listed in departments, with the paths that follow one another numbered in order. */
export function PathsPage() {
  useCrumbs();
  const session = useSession();
  const state = useLoad(loadListing, `paths-index:${session.role}`);
  if (state.loading) {
    return <Loading />;
  }
  const listing = state.data;
  const paths = listing?.paths ?? [];
  const departments = listing
    ? departmentsOf(listing.paths, listing.collectionOf, listing.packages)
    : [];
  return (
    <div className="page page-full paths-index">
      <PageHeader
        title="Learning paths"
        meta={
          paths.length > 0
            ? `${plural(paths.length, "path")} in ${plural(departments.length, "department")}. Numbered paths are taken in order.`
            : undefined
        }
      />
      <ErrorMessage error={state.error} />
      {paths.length > 0 ? (
        <div className="departments">
          {departments.map((d) => (
            <DepartmentCard key={d.name} department={d} anonymous={session.isAnonymous} />
          ))}
        </div>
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
