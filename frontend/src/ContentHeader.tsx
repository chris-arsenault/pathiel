import { Link } from "react-router-dom";
import { BookMarked, Check, SkipForward } from "lucide-react";
import { displayKind, pathHref } from "./api";
import { Badge, PageHeading } from "./components";
import type { Context, RevisionProvenance, TopicData } from "./types";

function provenanceLabel(revision: number, provenance?: RevisionProvenance): string {
  const parts = [`Revision ${revision}`];
  if (provenance?.kind) {
    parts.push(displayKind(provenance.kind));
  }
  if (provenance?.provider) {
    parts.push(provenance.provider);
  }
  return parts.join(" · ");
}

function ContentActions({
  isTopic,
  completed,
  pending,
  onMark,
}: {
  isTopic: boolean;
  completed: boolean;
  pending: boolean;
  onMark: (event: string) => void;
}) {
  return (
    <div className="actions">
      <button
        type="button"
        className="button secondary"
        disabled={pending}
        onClick={() => onMark("bookmarked")}
      >
        <BookMarked size={15} />
        Bookmark
      </button>
      {isTopic && (
        <>
          <button
            type="button"
            className="button quiet"
            disabled={pending}
            onClick={() => onMark("skipped")}
          >
            <SkipForward size={15} />
            Skip
          </button>
          <button
            type="button"
            className="button primary"
            disabled={pending}
            onClick={() => onMark("completed")}
          >
            <Check size={15} />
            {completed ? "Completed" : "Mark studied"}
          </button>
        </>
      )}
    </div>
  );
}

function PrivateDraftNotice({ count }: { count: number }) {
  if (count === 0) {
    return null;
  }
  const noun = count === 1 ? "draft" : "drafts";
  return (
    <div className="authoring-warning" role="note">
      <strong>Private tutor draft pending review</strong>
      <p>
        You have {count} unpublished tutor {noun} linked to this entry. Private drafts do not modify
        canonical material until published in <Link to="/authoring">Authoring</Link>.
      </p>
    </div>
  );
}

export function ContentHeader({
  ctx,
  topic,
  path,
  pending,
  onMark,
}: {
  ctx: Context;
  topic: TopicData | null;
  path: string | null;
  pending: boolean;
  onMark: (event: string) => void;
}) {
  const doc = ctx.content.document;
  const lastCompletion = ctx.profile.activity.find(
    (a) => a.event === "completed" || a.event === "skipped"
  );
  return (
    <>
      <div className="breadcrumbs">
        <Link to={path ? pathHref(path) : "/knowledge"}>
          {path ? "Learning path" : "Knowledge"}
        </Link>
        <span>/</span>
        <span>{doc.title}</span>
      </div>
      <PageHeading
        eyebrow={displayKind(doc.data.type)}
        title={doc.title}
        description={doc.summary}
        actions={
          <ContentActions
            isTopic={Boolean(topic)}
            completed={lastCompletion?.event === "completed"}
            pending={pending}
            onMark={onMark}
          />
        }
      />
      <div className="tag-row">
        {topic?.depth && <Badge>{displayKind(topic.depth)}</Badge>}
        {doc.tags.map((tag) => (
          <Badge key={tag}>{tag}</Badge>
        ))}
        <span className="micro">
          {provenanceLabel(ctx.content.revision, ctx.content.provenance)}
        </span>
        {lastCompletion && <Badge tone="success">{displayKind(lastCompletion.event)}</Badge>}
      </div>
      <PrivateDraftNotice count={(ctx.drafts ?? []).length} />
    </>
  );
}
