import { Link, useNavigate } from "react-router-dom";
import { Bookmark, Check } from "lucide-react";
import { pathHref } from "./api";
import { DateText, KindIcon, Tag } from "./components";
import { depthLabel, kindLabel } from "./library";
import { Menu, type MenuItem } from "./Menu";
import { useSession } from "./sessionContext";
import type { Activity, Context, TopicData } from "./types";

export type StudyMark = "completed" | "skipped" | "bookmarked";

function lastEvent(activity: Activity[], event: Activity["event"]): Activity | undefined {
  return activity.find((a) => a.event === event);
}

function StudyAction({
  activity,
  pending,
  onMark,
}: {
  activity: Activity[];
  pending: boolean;
  onMark: (event: StudyMark) => void;
}) {
  const studied = lastEvent(activity, "completed");
  if (studied) {
    return (
      <span className="study-state" role="status">
        <Check size={15} /> Studied <DateText value={studied.occurred_at} />
      </span>
    );
  }
  return (
    <button
      type="button"
      className="btn btn-primary"
      disabled={pending}
      onClick={() => onMark("completed")}
    >
      <Check size={15} /> Mark as studied
    </button>
  );
}

function headerMenu(
  ctx: Context,
  isTopic: boolean,
  canAuthor: boolean,
  onMark: (event: StudyMark) => void,
  onEdit: () => void
): MenuItem[] {
  const skipped = Boolean(lastEvent(ctx.profile.activity, "skipped"));
  const bookmarked = Boolean(lastEvent(ctx.profile.activity, "bookmarked"));
  const items: MenuItem[] = [];
  if (isTopic && !skipped) {
    items.push({ label: "Skip this topic", onSelect: () => onMark("skipped") });
  }
  if (!bookmarked) {
    items.push({ label: "Bookmark", onSelect: () => onMark("bookmarked") });
  }
  if (canAuthor) {
    items.push({ label: "Edit content", onSelect: onEdit });
  }
  return items;
}

function KindLine({
  ctx,
  topic,
  pathTitle,
  pathId,
}: {
  ctx: Context;
  topic: TopicData | null;
  pathTitle?: string;
  pathId: string | null;
}) {
  const doc = ctx.content.document;
  const bookmarked = Boolean(lastEvent(ctx.profile.activity, "bookmarked"));
  const skipped = Boolean(lastEvent(ctx.profile.activity, "skipped"));
  return (
    <div className="doc-kind">
      <KindIcon kind={doc.data.type} size={14} />
      <span>{kindLabel(doc.data.type)}</span>
      {topic?.depth && <span>{depthLabel(topic.depth)}</span>}
      {pathId && pathTitle && (
        <span>
          in <Link to={pathHref(pathId)}>{pathTitle}</Link>
        </span>
      )}
      {skipped && <span className="flag">Skipped</span>}
      {bookmarked && (
        <span className="flag">
          <Bookmark size={12} aria-hidden="true" /> Bookmarked
        </span>
      )}
    </div>
  );
}

export function ContentHeader({
  ctx,
  topic,
  pathId,
  pathTitle,
  pending,
  onMark,
}: {
  ctx: Context;
  topic: TopicData | null;
  pathId: string | null;
  pathTitle?: string;
  pending: boolean;
  onMark: (event: StudyMark) => void;
}) {
  const nav = useNavigate();
  const session = useSession();
  const doc = ctx.content.document;
  const onEdit = () => nav(`/authoring?edit=${encodeURIComponent(doc.id)}`);
  const aliases = doc.data.type === "term" ? doc.data.aliases : [];
  const menuItems = session.isAuthenticated
    ? headerMenu(ctx, Boolean(topic), session.canAuthor, onMark, onEdit)
    : [];

  return (
    <header className="doc-header">
      <div className="doc-header-main">
        <KindLine ctx={ctx} topic={topic} pathId={pathId} pathTitle={pathTitle} />
        <h1 className="doc-title">{doc.title}</h1>
        {aliases.length > 0 && <p className="doc-aliases">Also called {aliases.join(", ")}</p>}
        {doc.summary && <p className="doc-lede">{doc.summary}</p>}
        {doc.tags.length > 0 && (
          <div className="tag-row">
            {doc.tags.map((t) => (
              <Link key={t} to={`/knowledge?tag=${encodeURIComponent(t)}`} className="tag-link">
                <Tag>{t}</Tag>
              </Link>
            ))}
          </div>
        )}
      </div>
      {session.isAuthenticated && (
        <div className="doc-actions">
          {!["assessment", "question", "widget"].includes(doc.data.type) && (
            <StudyAction activity={ctx.profile.activity} pending={pending} onMark={onMark} />
          )}
          {menuItems.length > 0 && <Menu label="More actions" items={menuItems} />}
        </div>
      )}
    </header>
  );
}
