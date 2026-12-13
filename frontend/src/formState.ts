import { useCallback, useMemo, useState, type FormEvent } from "react";
import { operation } from "./api";
import { useAction } from "./hooks";
import { invalidateLibrary } from "./library";
import { proposeId, type IndexEntry, type StudioIndex } from "./authoringIndex";
import type { ContentData, Document } from "./types";

/** The item's type-specific data, or `blank` for a new item (or one of another kind). */
export function dataOf<T extends ContentData>(doc: Document | undefined, blank: T): T {
  return doc?.data.type === blank.type ? (doc.data as T) : blank;
}

/** Form state held as one object; `field(key)` gives the setter for one property. */
export function useDraft<T extends object>(init: () => T) {
  const [draft, setDraft] = useState<T>(init);
  const field =
    <K extends keyof T>(key: K) =>
    (value: T[K]) =>
      setDraft((d) => ({ ...d, [key]: value }));
  return { draft, field };
}

/** The text fields every editor starts from. */
export function baseFields(doc: Document | undefined) {
  return {
    title: doc?.title ?? "",
    summary: doc?.summary ?? "",
    body: doc?.body ?? "",
    tags: doc?.tags.join(", ") ?? "",
  };
}

/** Tags and links an editor does not manage, carried through unchanged. */
export function carried(doc: Document | undefined) {
  return { tags: doc?.tags ?? [], links: doc?.links ?? [] };
}

export function submitLabel(existing: IndexEntry | null, create: string): string {
  return existing ? "Save changes" : create;
}

/** Where a new item is saved and what it will be called. Existing items show their identity read-only. */
export function useIdentity(index: StudioIndex, existing: IndexEntry | null, title: string) {
  const [collection, setCollection] = useState(index.collections[0]?.id ?? "library");
  const [override, setOverride] = useState("");
  const namespace = index.collections.find((c) => c.id === collection)?.namespace ?? collection;
  const taken = new Set(index.byId.keys());
  const id = existing?.document.id ?? (override.trim() || proposeId(namespace, title, taken));
  return { id, collection, setCollection, override, setOverride, isNew: !existing };
}

export type Identity = ReturnType<typeof useIdentity>;

/** Identifier, target collection and revision guard sent with every save. */
export function envelope(identity: Identity, existing: IndexEntry | null) {
  return {
    id: identity.id,
    collection: identity.isNew ? identity.collection : undefined,
    expected_revision: existing?.revision ?? null,
  };
}

type SaveResult = { saved: { id: string; revision: number; status: string }[] };
export type Saved = { id: string; revision: number };

/** Submit a domain write, then refresh the index and tell the studio which item was saved. */
export function useEditorSave(
  op: string,
  payload: () => Record<string, unknown>,
  onSaved: (s: Saved) => void
) {
  const action = useAction();
  function submit(e: FormEvent) {
    e.preventDefault();
    action.run(
      () => operation<SaveResult>(op, { ...payload(), provider: "web" }),
      (res) => {
        invalidateLibrary();
        const first = res.saved?.[0];
        onSaved(
          first
            ? { id: first.id, revision: first.revision }
            : { id: String(payload().id ?? ""), revision: 0 }
        );
      }
    );
  }
  return { submit, pending: action.pending, error: action.error };
}

/** Options for a select that always include the current value, even an unfamiliar one. */
export function optionsWith(known: string[], current: string) {
  return [...new Set([...known, current])].map((v) => ({
    value: v,
    label: (v.charAt(0).toUpperCase() + v.slice(1)).replaceAll("_", " "),
  }));
}

/** Stable update and remove handlers for one list of editable rows. */
export function useRows<T>(rows: T[], onChange: (next: T[]) => void) {
  const update = useCallback(
    (i: number, patch: Partial<T>) =>
      onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r))),
    [rows, onChange]
  );
  const remove = useCallback(
    (i: number) => onChange(rows.filter((_, j) => j !== i)),
    [rows, onChange]
  );
  return { update, remove };
}

/** A single-item picker value as the list the picker expects. */
export function usePicked(id: string | null | undefined): string[] {
  return useMemo(() => (id ? [id] : []), [id]);
}

/** "The topic as a whole" plus each objective of the chosen topic. */
export function useObjectiveOptions(
  studio: StudioIndex,
  itemId: string,
  fallback = "The topic as a whole"
) {
  const data = studio.byId.get(itemId)?.document.data;
  return useMemo(() => {
    if (data?.type !== "topic" || data.objectives.length === 0) {
      return [];
    }
    return [
      { value: "", label: fallback },
      ...data.objectives.map((o) => ({ value: o.id, label: o.text })),
    ];
  }, [data, fallback]);
}
