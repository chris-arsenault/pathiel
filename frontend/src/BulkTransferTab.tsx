import { useCallback, useMemo, useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { contentApi, operation } from "./api";
import { useAction, useLoad } from "./hooks";
import { Empty, ErrorMessage, Loading, Section } from "./components";
import { Menu } from "./Menu";
import { invalidateLibrary } from "./library";
import type { ContentPackage, PackageSummary } from "./types";

const EXAMPLE = JSON.stringify(
  {
    collection: "library",
    rationale: "Why these items are being added",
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

function CollectionMenu({
  id,
  title,
  onOpen,
}: {
  id: string;
  title: string;
  onOpen: (id: string) => void;
}) {
  const items = useMemo(
    () => [{ label: "Open as JSON below", onSelect: () => onOpen(id) }],
    [id, onOpen]
  );
  return <Menu label={`More for ${title}`} items={items} />;
}

function Collections({
  packages,
  pending,
  onDownload,
  onOpen,
}: {
  packages: PackageSummary[];
  pending: boolean;
  onDownload: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  if (packages.length === 0) {
    return <Empty>No collections yet. Import one below.</Empty>;
  }
  return (
    <ul className="list">
      {packages.map((p) => (
        <li className="row" key={p.id}>
          <div className="row-main">
            <span className="row-title">{p.title}</span>
            <span className="row-sub">
              {p.item_count ?? "?"} items · version {p.version}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={pending}
            onClick={() => onDownload(p.id)}
          >
            <Download size={14} /> Download
          </button>
          <CollectionMenu id={p.id} title={p.title} onOpen={onOpen} />
        </li>
      ))}
    </ul>
  );
}

function ImportBox({
  text,
  pending,
  result,
  onText,
  onSubmit,
}: {
  text: string;
  pending: boolean;
  result: string;
  onText: (t: string) => void;
  onSubmit: () => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <div className="import-box">
      <div className="import-tools">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => file.current?.click()}
        >
          <Upload size={14} /> Choose file
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onText(EXAMPLE)}>
          Insert example
        </button>
        <input
          type="file"
          ref={file}
          accept="application/json,.json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) {
              onText(await f.text());
            }
            e.target.value = "";
          }}
        />
      </div>
      <textarea
        className="code"
        spellCheck={false}
        rows={16}
        value={text}
        onChange={(e) => onText(e.target.value)}
        placeholder="Paste a collection export, or a batch of items ({ items: [...] })"
        aria-label="Items to import"
      />
      <div className="editor-footer-row">
        <span className="hint grow">
          Everything is validated first; nothing is saved unless every item is valid.
        </span>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!text.trim() || pending}
          onClick={onSubmit}
        >
          Import
        </button>
      </div>
      {result && (
        <p className="saved-note" role="status">
          {result}
        </p>
      )}
    </div>
  );
}

export function BulkTransferTab() {
  const state = useLoad(() => contentApi.packages(), "bulk-packages");
  const packages = useMemo(() => state.data ?? [], [state.data]);
  const action = useAction();
  const [text, setText] = useState("");
  const [result, setResult] = useState("");

  const onOpen = useCallback(
    (id: string) =>
      action.run(
        () => contentApi.export(id),
        (pkg) => setText(JSON.stringify(pkg, null, 2))
      ),
    [action]
  );
  const onDownload = useCallback(
    (id: string) =>
      action.run(
        () => contentApi.export(id),
        (pkg) => downloadJson(`${id}.json`, JSON.stringify(pkg, null, 2))
      ),
    [action]
  );
  const onSubmit = useCallback(() => {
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
        setResult(`Imported: ${res.changed} changed, ${res.unchanged} already up to date.`);
        invalidateLibrary();
        state.reload();
      }
    );
  }, [action, state, text]);

  return (
    <div className="transfer">
      <Section title="Collections">
        <p className="hint">
          Downloads include answer keys. Your notes and learning history are never exported.
        </p>
        {state.loading ? (
          <Loading />
        ) : (
          <Collections
            packages={packages}
            pending={action.pending}
            onDownload={onDownload}
            onOpen={onOpen}
          />
        )}
      </Section>
      <Section title="Import">
        <ImportBox
          text={text}
          pending={action.pending}
          result={result}
          onText={setText}
          onSubmit={onSubmit}
        />
        <ErrorMessage error={state.error ?? action.error} />
      </Section>
    </div>
  );
}
