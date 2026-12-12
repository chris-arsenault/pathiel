import { Link } from "react-router-dom";
import { ArrowRight, ExternalLink } from "lucide-react";
import { displayKind, itemHref, pathHref } from "./api";
import { Badge, Panel } from "./components";
import { Markdown } from "./MarkdownView";
import type { Context, TopicData } from "./types";

export type ContentTab = "read" | "resources" | "notes" | "understanding";

type SideLink = {
  key: string;
  to: string;
  title: string;
  relation?: string;
};

function SideLinksPanel({
  title,
  subtitle,
  emptyText,
  links,
}: {
  title: string;
  subtitle?: string;
  emptyText: string;
  links: SideLink[];
}) {
  return (
    <Panel title={title} subtitle={subtitle}>
      {links.length > 0 ? (
        links.map((item) => (
          <Link className="side-link" key={item.key} to={item.to}>
            <span>
              {item.title}
              {item.relation && <small>{displayKind(item.relation)}</small>}
            </span>
            <ArrowRight size={13} />
          </Link>
        ))
      ) : (
        <p className="muted small-text">{emptyText}</p>
      )}
    </Panel>
  );
}

function buildAsideLinks(ctx: Context) {
  const prerequisites: SideLink[] = ctx.related
    .filter((r) => r.relation === "prerequisite")
    .map((r) => ({ key: r.id, to: itemHref(r.id), title: r.title }));
  const related: SideLink[] = ctx.related
    .filter(
      (r) => r.relation !== "prerequisite" && r.relation !== "contains" && r.kind !== "resource"
    )
    .map((r) => ({
      key: `${r.id}-${r.relation}`,
      to: itemHref(r.id),
      title: r.title,
      relation: r.relation,
    }));
  const backlinks: SideLink[] = ctx.content.backlinks.map((b) => ({
    key: `${b.id}-${b.relation}`,
    to: b.kind === "path" ? pathHref(b.id) : itemHref(b.id),
    title: b.title,
    relation: b.relation,
  }));
  return { prerequisites, related, backlinks };
}

export function ContentAside({
  ctx,
  topic,
  tab,
  onSelectTab,
}: {
  ctx: Context;
  topic: TopicData | null;
  tab: ContentTab;
  onSelectTab: (next: ContentTab) => void;
}) {
  const { prerequisites, related, backlinks } = buildAsideLinks(ctx);
  const openNotes = ctx.annotations.filter((a) => a.status === "open");
  const relatedTitle = (target: string) =>
    ctx.related.find((r) => r.id === target)?.title ?? target;

  return (
    <aside className="reading-aside">
      <SideLinksPanel
        title="Prerequisites"
        emptyText="No explicit prerequisites."
        links={prerequisites}
      />
      <SideLinksPanel title="Related knowledge" emptyText="No related entries." links={related} />
      <SideLinksPanel
        title="Backlinks"
        subtitle="Where this knowledge is used"
        emptyText="No backlinks yet."
        links={backlinks}
      />
      {tab !== "notes" && openNotes.length > 0 && (
        <Panel title="Your annotations">
          {openNotes.slice(0, 5).map((a) => (
            <div key={a.id} className="annotation-preview">
              <Badge>{displayKind(a.kind)}</Badge>
              <strong>{a.title}</strong>
              <Markdown>{a.body}</Markdown>
            </div>
          ))}
          <button type="button" className="button quiet small" onClick={() => onSelectTab("notes")}>
            All annotations
          </button>
        </Panel>
      )}
      {topic && topic.resources.length > 0 && tab !== "resources" && (
        <Panel title="Resources">
          {topic.resources.map((r, i) => (
            <Link key={`${r.resource_id}-${i}`} className="side-link" to={itemHref(r.resource_id)}>
              {relatedTitle(r.resource_id)}
              <ExternalLink size={13} />
            </Link>
          ))}
          <button
            type="button"
            className="button quiet small"
            onClick={() => onSelectTab("resources")}
          >
            View resource details
          </button>
        </Panel>
      )}
    </aside>
  );
}
