import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { itemHref, operation } from "./api";
import { useLoad } from "./hooks";
import { Badge, ContentRow, Empty, ErrorMessage, Panel } from "./components";
import { ResourcePlayer } from "./MarkdownView";
import type { ContentDetail, Context, ResourceData, ResourceUse, TopicData } from "./types";

function formatStartTime(seconds?: number | null): string | null {
  if (seconds == null) {
    return null;
  }
  const mins = Math.floor(seconds / 60);
  const secs = String(seconds % 60).padStart(2, "0");
  return ` · starts at ${mins}:${secs}`;
}

function ResourceHeading({
  use,
  title,
  expanded,
  onToggle,
}: {
  use: ResourceUse;
  title: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const meta = [use.locator, formatStartTime(use.start_seconds)].filter(Boolean).join("");
  return (
    <div className="resource-title">
      <div>
        <Badge>{use.core ? "Core" : "Supplementary"}</Badge>
        <h3>
          <Link to={itemHref(use.resource_id)}>{title}</Link>
        </h3>
        <p>{use.purpose}</p>
        {meta && <span className="micro">{meta}</span>}
      </div>
      <button type="button" className="button small secondary" onClick={onToggle}>
        {expanded ? "Hide" : "View"}
      </button>
    </div>
  );
}

function ResourceReference({ use, title }: { use: ResourceUse; title: string }) {
  const [expanded, setExpanded] = useState(false);
  const toggle = useCallback(() => setExpanded((open) => !open), []);
  const resource = useLoad(
    () => operation<ContentDetail>("get_content", { id: use.resource_id }),
    `resource:${use.resource_id}`
  );
  const doc = resource.data?.document;
  const resolvedTitle = doc?.title ?? title;
  const resourceData = doc?.data.type === "resource" ? (doc.data as ResourceData) : null;

  return (
    <div className="resource-reference">
      <ResourceHeading use={use} title={resolvedTitle} expanded={expanded} onToggle={toggle} />
      {expanded && resourceData && (
        <ResourcePlayer
          resource={resourceData}
          title={resolvedTitle}
          start={use.start_seconds}
          end={use.end_seconds}
        />
      )}
      <ErrorMessage error={resource.error} />
    </div>
  );
}

export function ResourcesTab({ ctx, topic }: { ctx: Context; topic: TopicData | null }) {
  const related = (target: string) => ctx.related.find((r) => r.id === target);
  const linkedResources = ctx.related.filter((r) => r.kind === "resource");

  if (topic && topic.resources.length > 0) {
    return (
      <Panel title="External resources">
        {topic.resources.map((r, i) => (
          <ResourceReference
            key={`${r.resource_id}-${i}`}
            use={r}
            title={related(r.resource_id)?.title ?? r.resource_id}
          />
        ))}
      </Panel>
    );
  }
  return (
    <Panel title="External resources">
      {linkedResources.length > 0 ? (
        linkedResources.map((r) => <ContentRow key={r.id} item={r} />)
      ) : (
        <Empty>No associated resources.</Empty>
      )}
    </Panel>
  );
}
