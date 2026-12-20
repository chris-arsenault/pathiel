import { GuidanceLinks } from "./GuidanceLinks";
import { Link, useSearchParams } from "react-router-dom";
import { LogIn, Plus } from "lucide-react";
import { useCloseThen, useToggle } from "./hooks";
import { itemHref, pathHref } from "./api";
import { DateText, Fold, KindIcon } from "./components";
import { NoteComposer, NoteItem } from "./Annotations";
import { DIMENSION_LABEL, OUTCOME_LABEL, sourceLabel } from "./library";
import { useSession } from "./sessionContext";
import type { Context, Evidence, TopicData } from "./types";

type LinkItem = { id: string; title: string; kind: string };

function uniqueLinks(items: LinkItem[], exclude: Set<string>): LinkItem[] {
  const seen = new Set(exclude);
  return items.filter((i) => {
    if (seen.has(i.id)) {
      return false;
    }
    seen.add(i.id);
    return true;
  });
}

const SHOWN_LINKS = 5;

function LinkRows({ items }: { items: LinkItem[] }) {
  const [params] = useSearchParams();
  const pathId = params.get("path");
  return (
    <ul className="link-list">
      {items.map((i) => (
        <li key={i.id}>
          <KindIcon kind={i.kind} size={14} />
          <Link to={i.kind === "path" ? pathHref(i.id) : itemHref(i.id, pathId)}>{i.title}</Link>
        </li>
      ))}
    </ul>
  );
}

function LinkList({ title, items }: { title: string; items: LinkItem[] }) {
  if (items.length === 0) {
    return null;
  }
  // One or two extra rows are cheaper to show than to hide.
  const shown = items.length > SHOWN_LINKS + 2 ? SHOWN_LINKS : items.length;
  return (
    <div className="margin-group">
      <h3>{title}</h3>
      <LinkRows items={items.slice(0, shown)} />
      {shown < items.length && (
        <Fold label={`${items.length - shown} more`}>
          <LinkRows items={items.slice(shown)} />
        </Fold>
      )}
    </div>
  );
}

function sectionItems(topic: TopicData | null) {
  return (
    topic?.sections?.flatMap((s) => [...s.assessments, ...s.materials.map((m) => m.item_id)]) ?? []
  );
}

/** Items shown elsewhere on the page are not repeated in the margin. */
function connections(ctx: Context, topic: TopicData | null) {
  const doc = ctx.content.document;
  const lessonAssessments = doc.data.type === "lesson" ? (doc.data.assessments ?? []) : [];
  const onPage = new Set<string>([
    doc.id,
    ...(topic?.materials ?? []),
    ...(topic?.assessments ?? []),
    ...lessonAssessments,
    ...sectionItems(topic),
    ...(topic?.resources.map((r) => r.resource_id) ?? []),
  ]);
  const by = (relations: string[]) =>
    ctx.related
      .filter((r) => relations.includes(r.relation))
      .map(({ id, title, kind }) => ({ id, title, kind }));
  const prerequisites = uniqueLinks(by(["prerequisite"]), onPage).filter(
    (item) =>
      item.kind !== "concept" || !["concept", "lesson", "worked_example"].includes(doc.data.type)
  );
  const related = uniqueLinks(
    by(["related", "extension"]),
    new Set([...onPage, ...prerequisites.map((p) => p.id)])
  );
  const usedIn = uniqueLinks(
    ctx.content.backlinks.filter(
      (l) => !["covers", "part_of", "teaches", "demonstrates", "aligns"].includes(l.relation)
    ),
    new Set([doc.id])
  );
  return { prerequisites, related, usedIn };
}

function EvidenceList({ evidence }: { evidence: Evidence[] }) {
  if (evidence.length === 0) {
    return null;
  }
  return (
    <div className="margin-group">
      <h3>Evidence</h3>
      <ul className="evidence-list">
        {evidence.slice(0, 6).map((e) => (
          <li key={e.id} className={`evidence outcome-${e.outcome}`}>
            <span className="evidence-head">
              {OUTCOME_LABEL[e.outcome] ?? e.outcome} ·{" "}
              {DIMENSION_LABEL[e.dimension] ?? e.dimension}
            </span>
            <span className="evidence-detail">{e.detail}</span>
            <span className="evidence-meta">
              {sourceLabel(e.source)} · <DateText value={e.created_at} />
            </span>
          </li>
        ))}
      </ul>
      {evidence.length > 6 && (
        <Link className="text-link" to="/review?view=evidence">
          All evidence
        </Link>
      )}
    </div>
  );
}

function NotesGroup({ ctx, onReload }: { ctx: Context; onReload: () => void }) {
  const composer = useToggle();
  const afterSave = useCloseThen(composer.close, onReload);
  const open = ctx.notes.filter((n) => n.status === "open");
  return (
    <div className="margin-group personal">
      <div className="margin-group-head">
        <h3>Your notes</h3>
        {!composer.on && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={composer.open}>
            <Plus size={14} /> Add
          </button>
        )}
      </div>
      {composer.on && (
        <NoteComposer
          targetId={ctx.content.document.id}
          onCancel={composer.close}
          onSaved={afterSave}
        />
      )}
      {open.map((n) => (
        <NoteItem key={n.id} item={n} onChange={onReload} showTarget={false} />
      ))}
      {open.length === 0 && !composer.on && (
        <p className="margin-empty">
          Notes, gotchas and questions from you or a tutor appear here.
        </p>
      )}
    </div>
  );
}

function GuestNotesGroup({ onSignIn }: { onSignIn: () => void }) {
  return (
    <div className="margin-group personal">
      <div className="margin-group-head">
        <h3>Your notes</h3>
      </div>
      <p className="margin-empty">
        Sign in to keep notes, gotchas, open questions, and study progress on this item.
      </p>
      <button type="button" className="btn btn-secondary btn-sm" onClick={onSignIn}>
        <LogIn size={14} /> Sign in
      </button>
    </div>
  );
}

export function ContentAside({
  ctx,
  topic,
  onReload,
}: {
  ctx: Context;
  topic: TopicData | null;
  onReload: () => void;
}) {
  const session = useSession();
  const { prerequisites, related, usedIn } = connections(ctx, topic);
  return (
    <aside className="margin" aria-label="Notes and connections">
      {session.isAnonymous ? (
        <GuestNotesGroup onSignIn={session.signIn} />
      ) : (
        <>
          <NotesGroup ctx={ctx} onReload={onReload} />
          <EvidenceList evidence={ctx.profile.evidence} />
        </>
      )}
      <LinkList title="Prerequisites" items={prerequisites} />
      <LinkList title="Related" items={related} />
      <LinkList title="Used in" items={usedIn} />
      <GuidanceLinks links={ctx.content.guidance_backlinks} />
    </aside>
  );
}
