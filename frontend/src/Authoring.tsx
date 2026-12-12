import { useCallback, useRef, useState } from "react";
import { BookOpen, ClipboardCopy, Download, FileJson, Upload } from "lucide-react";
import { contentApi, operation } from "./api";
import { useAction, useLoad } from "./hooks";
import { Badge, Empty, ErrorMessage, Loading, PageHeading, Panel } from "./components";
import type { Artifact, ContentPackage, PackageEntry, PackageSummary } from "./types";

const TEMPLATE: ContentPackage = {
  schema_version: 1,
  id: "new-subject",
  title: "New subject",
  version: "0.1.0",
  entries: [
    {
      document: {
        id: "new-subject:introduction",
        title: "Introduction",
        summary: "",
        body: "# Introduction\n\nWrite the explanation here.",
        tags: [],
        links: [],
        data: { type: "concept" },
      },
    },
  ],
};

function downloadJson(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

async function buildStagedPackage(artifact: Artifact): Promise<ContentPackage> {
  const payload = artifact.payload as { package_id?: string; entry?: PackageEntry };
  if (!payload?.entry || !payload.package_id) {
    throw new Error("Draft is missing its content entry.");
  }
  const pkg = await contentApi.export(payload.package_id);
  const idx = pkg.entries.findIndex((e) => e.document.id === payload.entry!.document.id);
  if (idx >= 0) {
    pkg.entries[idx] = payload.entry;
  } else {
    pkg.entries.push(payload.entry);
  }
  return pkg;
}

function PublishedPackagesPanel({
  loading,
  packages,
  pending,
  onEdit,
  onDownload,
}: {
  loading: boolean;
  packages: PackageSummary[];
  pending: boolean;
  onEdit: (id: string) => void;
  onDownload: (id: string) => void;
}) {
  return (
    <Panel
      title="Published packages"
      subtitle="Load a revision-aware package into the editor or download it for agent authoring."
    >
      {loading && <Loading />}
      {!loading && packages.length === 0 && <Empty>No published packages.</Empty>}
      {!loading &&
        packages.map((p) => (
          <div className="package-row" key={p.id}>
            <FileJson size={23} />
            <div className="grow">
              <strong>{p.title}</strong>
              <div className="micro">
                {p.id} · {p.version}
              </div>
            </div>
            <button
              type="button"
              className="button small secondary"
              disabled={pending}
              onClick={() => onEdit(p.id)}
            >
              Edit
            </button>
            <button
              type="button"
              className="button small quiet"
              aria-label={`Download ${p.title}`}
              disabled={pending}
              onClick={() => onDownload(p.id)}
            >
              <Download size={17} />
            </button>
          </div>
        ))}
    </Panel>
  );
}

function DraftsPanel({
  drafts,
  pending,
  onStage,
}: {
  drafts: Artifact[];
  pending: boolean;
  onStage: (artifact: Artifact) => void;
}) {
  return (
    <Panel
      title="Tutor content drafts"
      subtitle="Drafts stay personal until explicitly promoted into canonical content."
    >
      {drafts.length > 0 ? (
        drafts.map((a) => (
          <div key={a.id} className="package-row">
            <BookOpen size={20} />
            <div className="grow">
              <strong>{a.title}</strong>
              <div className="micro">{a.source.provider ?? a.source.kind}</div>
            </div>
            <button
              type="button"
              className="button small secondary"
              disabled={pending}
              onClick={() => onStage(a)}
            >
              Stage
            </button>
          </div>
        ))
      ) : (
        <Empty>No pending content drafts.</Empty>
      )}
    </Panel>
  );
}

function EditorToolbar({ onTextChange }: { onTextChange: (next: string) => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  return (
    <div className="actions">
      <button
        type="button"
        className="button small secondary"
        onClick={() => onTextChange(JSON.stringify(TEMPLATE, null, 2))}
      >
        New template
      </button>
      <button
        type="button"
        className="button small secondary"
        onClick={() => fileInput.current?.click()}
      >
        <Upload size={15} /> Load file
      </button>
      <input
        type="file"
        ref={fileInput}
        accept="application/json,.json"
        hidden
        onChange={async (e) => {
          const selected = e.target.files?.[0];
          if (selected) {
            onTextChange(await selected.text());
          }
          e.target.value = "";
        }}
      />
    </div>
  );
}

function EditorActions({
  text,
  confirmed,
  pending,
  onPublish,
  onCopy,
}: {
  text: string;
  confirmed: boolean;
  pending: boolean;
  onPublish: () => void;
  onCopy: () => void;
}) {
  const empty = !text.trim();
  return (
    <div className="actions">
      <button
        type="button"
        className="button primary"
        disabled={empty || !confirmed || pending}
        onClick={onPublish}
      >
        Validate and publish
      </button>
      <button
        type="button"
        className="button secondary"
        disabled={empty}
        onClick={() => downloadJson("pathiel-package.json", text)}
      >
        <Download size={15} /> Download draft
      </button>
      <button type="button" className="button quiet" disabled={empty} onClick={onCopy}>
        <ClipboardCopy size={15} /> Copy JSON
      </button>
    </div>
  );
}

function PackageEditorPanel({
  text,
  confirmed,
  pending,
  result,
  onTextChange,
  onConfirmChange,
  onPublish,
  onCopy,
}: {
  text: string;
  confirmed: boolean;
  pending: boolean;
  result: string;
  onTextChange: (next: string) => void;
  onConfirmChange: (next: boolean) => void;
  onPublish: () => void;
  onCopy: () => void;
}) {
  return (
    <Panel
      title="Content package editor"
      subtitle="The server validates IDs, relationships, question formats and revision conflicts atomically."
      actions={<EditorToolbar onTextChange={onTextChange} />}
    >
      <div className="authoring-warning">
        <strong>Canonical content editor</strong>
        <p>
          Package exports include assessment answer keys. This is an intentional authoring surface,
          not an ordinary learner or tutor retrieval interface. Do not publish notes, private
          transcripts or secrets.
        </p>
      </div>
      <textarea
        className="json-editor"
        spellCheck={false}
        value={text}
        onChange={(e) => onTextChange(e.target.value)}
        placeholder="Paste a content package JSON document here…"
        rows={24}
        aria-label="Content package JSON"
      />
      <label className="check-label">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => onConfirmChange(e.target.checked)}
        />{" "}
        I have reviewed this package and intend to publish these educational revisions.
      </label>
      <EditorActions
        text={text}
        confirmed={confirmed}
        pending={pending}
        onPublish={onPublish}
        onCopy={onCopy}
      />
      {result && (
        <div className="inline-result" role="status">
          <Badge tone="success">Result</Badge> {result}
        </div>
      )}
    </Panel>
  );
}

function useAuthoringActions(reload: () => void) {
  const action = useAction();
  const [text, setText] = useState("");
  const [result, setResult] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  const updateText = useCallback((next: string) => {
    setText(next);
    setConfirmed(false);
    setResult("");
  }, []);

  const loadPackage = useCallback(
    (id: string) => {
      action.run(
        () => contentApi.export(id),
        (pkg) => updateText(JSON.stringify(pkg, null, 2))
      );
    },
    [action, updateText]
  );

  const downloadPackage = useCallback(
    (id: string) => {
      action.run(
        () => contentApi.export(id),
        (val) => downloadJson(`${id}.json`, JSON.stringify(val, null, 2))
      );
    },
    [action]
  );

  const publish = useCallback(() => {
    setResult("");
    action.run(
      async () => contentApi.import(JSON.parse(text) as ContentPackage),
      (res) => {
        setResult(`${res.package_id}: ${res.changed} changed, ${res.unchanged} unchanged.`);
        setConfirmed(false);
        reload();
      }
    );
  }, [action, reload, text]);

  const stageDraft = useCallback(
    (artifact: Artifact) => {
      action.run(
        () => buildStagedPackage(artifact),
        (pkg) => {
          setText(JSON.stringify(pkg, null, 2));
          setConfirmed(false);
          setResult("Draft staged in editor. Review the revision and contents before publishing.");
        }
      );
    },
    [action]
  );

  const copyJson = useCallback(() => {
    action.run(() => navigator.clipboard.writeText(text));
  }, [action, text]);

  return {
    text,
    result,
    confirmed,
    pending: action.pending,
    error: action.error,
    setConfirmed,
    updateText,
    loadPackage,
    downloadPackage,
    publish,
    stageDraft,
    copyJson,
  };
}

export function AuthoringPage() {
  const state = useLoad(
    () => Promise.all([contentApi.packages(), operation<Artifact[]>("list_annotations")]),
    "authoring"
  );
  const editor = useAuthoringActions(state.reload);
  const [packages, artifacts] = state.data ?? [[], []];
  const openDrafts = artifacts.filter((a) => a.kind === "content_draft" && a.status === "open");

  return (
    <>
      <PageHeading
        eyebrow="Content administration"
        title="Authoring"
        description="Import, revise and export subject-independent educational packages. Personal learner state is never included in content exports."
      />
      <ErrorMessage error={state.error ?? editor.error} />
      <div className="split-layout">
        <PublishedPackagesPanel
          loading={state.loading}
          packages={packages}
          pending={editor.pending}
          onEdit={editor.loadPackage}
          onDownload={editor.downloadPackage}
        />
        <DraftsPanel drafts={openDrafts} pending={editor.pending} onStage={editor.stageDraft} />
      </div>
      <PackageEditorPanel
        text={editor.text}
        confirmed={editor.confirmed}
        pending={editor.pending}
        result={editor.result}
        onTextChange={editor.updateText}
        onConfirmChange={editor.setConfirmed}
        onPublish={editor.publish}
        onCopy={editor.copyJson}
      />
    </>
  );
}
