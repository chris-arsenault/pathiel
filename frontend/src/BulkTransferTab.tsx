import { useCallback, useRef, useState } from "react";
import { ClipboardCopy, Download, FileJson, Upload } from "lucide-react";
import { contentApi, operation } from "./api";
import { useAction, useLoad } from "./hooks";
import { Badge, Empty, ErrorMessage, Loading, Panel } from "./components";
import type { ContentPackage, PackageSummary } from "./types";

const EMPTY_PACKAGES: PackageSummary[] = [];

const BATCH_TEMPLATE = JSON.stringify(
  {
    collection: "library",
    rationale: "Batch upload example",
    items: [
      {
        kind: "concept",
        id: "example:concept-a",
        title: "Concept A",
        summary: "Short summary.",
        body: "Substantive Markdown explanation.",
        tags: ["example"],
      },
    ],
  },
  null,
  2
);

function downloadJson(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

function CollectionsPanel({
  loading,
  packages,
  pending,
  onLoad,
  onDownload,
}: {
  loading: boolean;
  packages: PackageSummary[];
  pending: boolean;
  onLoad: (id: string) => void;
  onDownload: (id: string) => void;
}) {
  return (
    <Panel
      title="Collections & backup export"
      subtitle="Export any collection for backup or transfer (exports include question answer keys)."
    >
      {loading && <Loading />}
      {!loading && packages.length === 0 && <Empty>No collections yet.</Empty>}
      {!loading &&
        packages.map((p) => (
          <div className="package-row" key={p.id}>
            <FileJson size={21} />
            <div className="grow">
              <strong>{p.title}</strong>
              <div className="micro">
                {p.id} · {p.version}
                {p.item_count !== undefined ? ` · ${p.item_count} items` : ""}
              </div>
            </div>
            <button
              type="button"
              className="button small secondary"
              disabled={pending}
              onClick={() => onLoad(p.id)}
            >
              Load JSON
            </button>
            <button
              type="button"
              className="button small quiet"
              aria-label={`Download ${p.title}`}
              disabled={pending}
              onClick={() => onDownload(p.id)}
            >
              <Download size={16} />
            </button>
          </div>
        ))}
    </Panel>
  );
}

function BulkToolbar({ onChange }: { onChange: (next: string) => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  return (
    <div className="actions">
      <button
        type="button"
        className="button small secondary"
        onClick={() => onChange(BATCH_TEMPLATE)}
      >
        Batch template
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
          const f = e.target.files?.[0];
          if (f) {
            onChange(await f.text());
          }
          e.target.value = "";
        }}
      />
    </div>
  );
}

function BulkEditorPanel({
  text,
  error,
  result,
  pending,
  onChange,
  onSubmit,
}: {
  text: string;
  error: string | null;
  result: string;
  pending: boolean;
  onChange: (next: string) => void;
  onSubmit: () => void;
}) {
  return (
    <Panel
      title="Bulk upload (batch_save or package JSON)"
      subtitle="Paste either a domain batch_save payload ({ items: [...] }) or a full backup package JSON."
      actions={<BulkToolbar onChange={onChange} />}
    >
      <textarea
        className="json-editor"
        spellCheck={false}
        rows={18}
        value={text}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Paste a batch_save or backup package JSON payload…"
        aria-label="Bulk JSON payload"
      />
      <ErrorMessage error={error} />
      <div className="actions">
        <button
          type="button"
          className="button primary"
          disabled={!text.trim() || pending}
          onClick={onSubmit}
        >
          Validate and save
        </button>
        <button
          type="button"
          className="button quiet"
          disabled={!text.trim()}
          onClick={() => navigator.clipboard.writeText(text)}
        >
          <ClipboardCopy size={15} /> Copy JSON
        </button>
      </div>
      {result && (
        <div className="inline-result" role="status">
          <Badge tone="success">Result</Badge> {result}
        </div>
      )}
    </Panel>
  );
}

export function BulkTransferTab() {
  const state = useLoad(() => contentApi.packages(), "bulk-packages");
  const action = useAction();
  const [text, setText] = useState("");
  const [result, setResult] = useState("");

  const loadPkg = useCallback(
    (id: string) => {
      action.run(
        () => contentApi.export(id),
        (pkg) => setText(JSON.stringify(pkg, null, 2))
      );
    },
    [action]
  );

  const downloadPkg = useCallback(
    (id: string) => {
      action.run(
        () => contentApi.export(id),
        (pkg) => downloadJson(`${id}.json`, JSON.stringify(pkg, null, 2))
      );
    },
    [action]
  );

  const submitBulk = useCallback(() => {
    setResult("");
    action.run(
      async () => {
        const parsed = JSON.parse(text) as Record<string, unknown>;
        if (Array.isArray(parsed.items)) {
          return operation<{ changed: number; unchanged: number }>("batch_save", {
            ...parsed,
            provider: "web",
          });
        }
        return contentApi.import(parsed as unknown as ContentPackage);
      },
      (res) => {
        setResult(`${res.changed} changed, ${res.unchanged} unchanged.`);
        state.reload();
      }
    );
  }, [action, state, text]);

  return (
    <>
      <CollectionsPanel
        loading={state.loading}
        packages={state.data ?? EMPTY_PACKAGES}
        pending={action.pending}
        onLoad={loadPkg}
        onDownload={downloadPkg}
      />
      <BulkEditorPanel
        text={text}
        error={state.error ?? action.error}
        result={result}
        pending={action.pending}
        onChange={setText}
        onSubmit={submitBulk}
      />
    </>
  );
}
