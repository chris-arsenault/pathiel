import { useCallback, useState } from "react";
import { BookOpen, Check, GitBranch, X } from "lucide-react";
import { contentApi, displayKind, operation } from "./api";
import { extractDraftEntries } from "./drafts";
import { useAction } from "./hooks";
import { Badge, Empty, ErrorMessage, Panel } from "./components";
import type { Artifact, DraftBundlePayload, DraftPublishResult, PackageEntry } from "./types";

function DraftEntryList({ entries }: { entries: PackageEntry[] }) {
  return (
    <ul className="draft-entry-list">
      {entries.map((entry) => (
        <li key={entry.document.id}>
          <Badge>{displayKind(entry.document.data.type)}</Badge>{" "}
          <strong>{entry.document.title}</strong>{" "}
          <span className="micro">
            {entry.document.id} ·{" "}
            {entry.expected_revision ? `rev ${entry.expected_revision} -> next` : "new item"}
          </span>
        </li>
      ))}
    </ul>
  );
}

function DraftBundleMeta({
  payload,
  entries,
}: {
  payload: DraftBundlePayload;
  entries: PackageEntry[];
}) {
  const citations = payload.citations ?? [];
  return (
    <>
      {payload.rationale && <p>{payload.rationale}</p>}
      {entries.length > 0 && <DraftEntryList entries={entries} />}
      {citations.length > 0 && <div className="micro">Citations: {citations.join(" · ")}</div>}
      {payload.branch_proposal && (
        <div className="micro">
          <GitBranch size={13} /> Stages personal branch “{payload.branch_proposal.branch.title}” on{" "}
          {payload.branch_proposal.path_id}
        </div>
      )}
    </>
  );
}

function DraftBundleActions({
  confirmed,
  busy,
  hasEntries,
  onPublish,
  onStage,
  onDismiss,
}: {
  confirmed: boolean;
  busy: boolean;
  hasEntries: boolean;
  onPublish: () => void;
  onStage: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="actions">
      <button
        type="button"
        className="button primary small"
        disabled={!confirmed || busy || !hasEntries}
        onClick={onPublish}
      >
        <Check size={14} /> Publish bundle
      </button>
      <button
        type="button"
        className="button secondary small"
        disabled={busy || !hasEntries}
        onClick={onStage}
      >
        Open in JSON editor
      </button>
      <button type="button" className="button quiet small" disabled={busy} onClick={onDismiss}>
        <X size={14} /> Dismiss
      </button>
    </div>
  );
}

function DraftBundleCard({
  artifact,
  pending,
  onStage,
  onPublished,
  onChanged,
}: {
  artifact: Artifact;
  pending: boolean;
  onStage: (artifact: Artifact) => void;
  onPublished: (result: DraftPublishResult) => void;
  onChanged: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const action = useAction();
  const payload = (artifact.payload ?? {}) as DraftBundlePayload;
  const entries = extractDraftEntries(payload);
  const busy = pending || action.pending;
  const countLabel = entries.length === 1 ? "1 entry" : `${entries.length} entries`;

  const publish = useCallback(() => {
    action.run(
      () => contentApi.publishDraft(artifact.id),
      (res) => {
        setConfirmed(false);
        onPublished(res);
        onChanged();
      }
    );
  }, [action, artifact.id, onChanged, onPublished]);
  const dismiss = useCallback(() => {
    action.run(
      () => operation("manage_annotations", { id: artifact.id, status: "dismissed" }),
      onChanged
    );
  }, [action, artifact.id, onChanged]);
  const stage = useCallback(() => onStage(artifact), [artifact, onStage]);
  const provider = artifact.source.provider ?? displayKind(artifact.source.kind);

  return (
    <details className="draft-bundle-card" open>
      <summary className="package-row">
        <BookOpen size={19} />
        <div className="grow">
          <strong>{artifact.title}</strong>
          <div className="micro">
            {payload.package_id ?? "unknown package"} · {countLabel} · {provider}
          </div>
        </div>
        <Badge>Private draft</Badge>
      </summary>
      <div className="draft-bundle-body">
        <DraftBundleMeta payload={payload} entries={entries} />
        <label className="check-label">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />{" "}
          Reviewed for factual accuracy, citations, and no private data.
        </label>
        <ErrorMessage error={action.error} />
        <DraftBundleActions
          confirmed={confirmed}
          busy={busy}
          hasEntries={entries.length > 0}
          onPublish={publish}
          onStage={stage}
          onDismiss={dismiss}
        />
      </div>
    </details>
  );
}

export function DraftsPanel({
  drafts,
  pending,
  lastPublished,
  onStage,
  onPublished,
  onAcceptBranch,
  onChanged,
}: {
  drafts: Artifact[];
  pending: boolean;
  lastPublished: DraftPublishResult | null;
  onStage: (artifact: Artifact) => void;
  onPublished: (result: DraftPublishResult) => void;
  onAcceptBranch: (proposalId: string) => void;
  onChanged: () => void;
}) {
  return (
    <Panel
      title="Tutor content drafts"
      subtitle="Draft bundles stay private until explicitly reviewed and published atomically."
    >
      {lastPublished && (
        <div className="inline-result" role="status">
          <Badge tone="success">Published</Badge> {lastPublished.package_id}:{" "}
          {lastPublished.changed} changed, {lastPublished.unchanged} unchanged.
          {lastPublished.branch_proposal_id && (
            <button
              type="button"
              className="button secondary small"
              disabled={pending}
              onClick={() => onAcceptBranch(lastPublished.branch_proposal_id!)}
            >
              <GitBranch size={14} /> Accept staged personal branch
            </button>
          )}
        </div>
      )}
      {drafts.length > 0 ? (
        drafts.map((a) => (
          <DraftBundleCard
            key={a.id}
            artifact={a}
            pending={pending}
            onStage={onStage}
            onPublished={onPublished}
            onChanged={onChanged}
          />
        ))
      ) : (
        <Empty>No pending content drafts.</Empty>
      )}
    </Panel>
  );
}
