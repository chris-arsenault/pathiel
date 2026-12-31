import type { VolvelleHandle } from "volvelle/viewer";

export type VolvelleCueAction =
  | {
      readonly kind: "highlight";
      readonly docId: string | null;
      readonly markIds: readonly string[];
    }
  | { readonly kind: "scene"; readonly docId: string | null; readonly sceneId: string }
  | { readonly kind: "reset"; readonly docId: string | null }
  | { readonly kind: "sync"; readonly docId: string | null };

export interface SuiteFigureTargetMeta {
  readonly figureId: string;
  readonly documentId: string;
  readonly sceneIds: readonly string[];
}

export interface RegisteredVolvelleInstance {
  readonly instanceId: string;
  readonly docIds: readonly string[];
  readonly suiteFigures: readonly SuiteFigureTargetMeta[];
  readonly getActiveFigureId: () => string | null;
  readonly switchFigure: (figureId: string) => void;
  readonly getHandle: () => VolvelleHandle | null;
  readonly getElement: () => HTMLElement | null;
  readonly isPinned: () => boolean;
}

interface PendingVolvelleCue {
  readonly targetFigureId: string | null;
  readonly action: VolvelleCueAction;
}

interface InternalInstanceEntry extends RegisteredVolvelleInstance {
  lastInteractedSeq: number;
  pinnedHighlightKey: string | null;
  pinnedHighlightIds: readonly string[] | null;
  pendingCue: PendingVolvelleCue | null;
}

const instances = new Map<string, InternalInstanceEntry>();
const listeners = new Set<() => void>();
let interactionClock = 0;

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeVolvelleCueBus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function registerVolvelleInstance(reg: RegisteredVolvelleInstance): () => void {
  instances.set(reg.instanceId, {
    ...reg,
    lastInteractedSeq: 0,
    pinnedHighlightKey: null,
    pinnedHighlightIds: null,
    pendingCue: null,
  });
  notifyListeners();
  return () => {
    instances.delete(reg.instanceId);
    notifyListeners();
  };
}

export function markVolvelleInteracted(instanceId: string): void {
  const entry = instances.get(instanceId);
  if (!entry) {
    return;
  }
  interactionClock += 1;
  entry.lastInteractedSeq = interactionClock;
}

function splitMarkIds(raw: string): readonly string[] {
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function parseScopedAction(trimmed: string): VolvelleCueAction | null {
  if (trimmed.endsWith(":reset") && trimmed.length > ":reset".length) {
    return { kind: "reset", docId: trimmed.slice(0, -":reset".length) };
  }
  if (trimmed.endsWith(":sync") && trimmed.length > ":sync".length) {
    return { kind: "sync", docId: trimmed.slice(0, -":sync".length) };
  }
  const hlIdx = trimmed.indexOf(":highlight:");
  if (hlIdx > 0) {
    const ids = splitMarkIds(trimmed.slice(hlIdx + ":highlight:".length));
    return ids.length > 0
      ? { kind: "highlight", docId: trimmed.slice(0, hlIdx), markIds: ids }
      : null;
  }
  const sceneIdx = trimmed.indexOf(":scene:");
  if (sceneIdx > 0) {
    const sceneId = trimmed.slice(sceneIdx + ":scene:".length).trim();
    return sceneId.length > 0
      ? { kind: "scene", docId: trimmed.slice(0, sceneIdx), sceneId }
      : null;
  }
  return null;
}

export function parseVolvelleCueTarget(rawTarget: string): VolvelleCueAction | null {
  const trimmed = rawTarget.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed === "reset") {
    return { kind: "reset", docId: null };
  }
  if (trimmed === "sync") {
    return { kind: "sync", docId: null };
  }
  if (trimmed.startsWith("highlight:")) {
    const ids = splitMarkIds(trimmed.slice("highlight:".length));
    return ids.length > 0 ? { kind: "highlight", docId: null, markIds: ids } : null;
  }
  if (trimmed.startsWith("scene:")) {
    const sceneId = trimmed.slice("scene:".length).trim();
    return sceneId.length > 0 ? { kind: "scene", docId: null, sceneId } : null;
  }
  return parseScopedAction(trimmed);
}

function pickBestCandidate(
  candidates: readonly InternalInstanceEntry[]
): InternalInstanceEntry | null {
  if (candidates.length === 0) {
    return null;
  }
  const pinned = candidates.find((c) => c.isPinned());
  if (pinned) {
    return pinned;
  }
  let best = candidates[0];
  for (const candidate of candidates) {
    if (candidate.lastInteractedSeq > best.lastInteractedSeq) {
      best = candidate;
    }
  }
  return best;
}

function resolveTargetEntry(docId: string | null): InternalInstanceEntry | null {
  const all = [...instances.values()];
  if (docId !== null) {
    return pickBestCandidate(all.filter((entry) => entry.docIds.includes(docId)));
  }
  return pickBestCandidate(all);
}

function findSuiteFigureByDocId(
  figures: readonly SuiteFigureTargetMeta[],
  docId: string
): SuiteFigureTargetMeta | null {
  return (
    figures.find((f) => f.figureId === docId) ?? figures.find((f) => f.documentId === docId) ?? null
  );
}

function findSuiteFigureForScene(entry: InternalInstanceEntry, sceneId: string): string | null {
  const activeId = entry.getActiveFigureId();
  const activeFig = entry.suiteFigures.find((f) => f.figureId === activeId);
  if (activeFig?.sceneIds.includes(sceneId)) {
    return null;
  }
  return entry.suiteFigures.find((f) => f.sceneIds.includes(sceneId))?.figureId ?? null;
}

function resolveRequiredSuiteFigureId(
  entry: InternalInstanceEntry,
  action: VolvelleCueAction
): string | null {
  if (entry.suiteFigures.length === 0) {
    return null;
  }
  if (action.docId !== null) {
    const matched = findSuiteFigureByDocId(entry.suiteFigures, action.docId);
    if (matched) {
      return matched.figureId;
    }
  }
  if (action.kind === "scene") {
    return findSuiteFigureForScene(entry, action.sceneId);
  }
  return null;
}

function targetsInactiveSuiteFigure(entry: InternalInstanceEntry, docId: string | null): boolean {
  if (docId === null || entry.suiteFigures.length === 0) {
    return false;
  }
  const matched = findSuiteFigureByDocId(entry.suiteFigures, docId);
  return Boolean(matched && matched.figureId !== entry.getActiveFigureId());
}

function scrollEntryIntoViewIfOffscreen(entry: InternalInstanceEntry): void {
  if (entry.isPinned() || typeof window === "undefined") {
    return;
  }
  const el = entry.getElement();
  if (!el || typeof el.getBoundingClientRect !== "function") {
    return;
  }
  const rect = el.getBoundingClientRect();
  const viewHeight = window.innerHeight || document.documentElement.clientHeight;
  if (viewHeight > 0 && (rect.bottom < 0 || rect.top > viewHeight)) {
    el.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  }
}

function makeHighlightKey(markIds: readonly string[]): string {
  return markIds.join(",");
}

export function isVolvelleHighlightPinned(
  docId: string | null,
  markIds: readonly string[]
): boolean {
  const entry = resolveTargetEntry(docId);
  if (!entry || targetsInactiveSuiteFigure(entry, docId)) {
    return false;
  }
  return entry.pinnedHighlightKey === makeHighlightKey(markIds);
}

export function previewVolvelleHighlight(docId: string | null, markIds: readonly string[]): void {
  const entry = resolveTargetEntry(docId);
  if (!entry || targetsInactiveSuiteFigure(entry, docId)) {
    return;
  }
  entry.getHandle()?.highlight(markIds);
}

export function endVolvelleHighlightPreview(docId: string | null): void {
  const entry = resolveTargetEntry(docId);
  if (!entry || targetsInactiveSuiteFigure(entry, docId)) {
    return;
  }
  entry.getHandle()?.highlight(entry.pinnedHighlightIds);
}

function applyHighlightCue(
  entry: InternalInstanceEntry,
  handle: VolvelleHandle,
  markIds: readonly string[],
  allowToggleOff: boolean
): void {
  const key = makeHighlightKey(markIds);
  if (allowToggleOff && entry.pinnedHighlightKey === key) {
    entry.pinnedHighlightKey = null;
    entry.pinnedHighlightIds = null;
    handle.highlight(null);
  } else {
    entry.pinnedHighlightKey = key;
    entry.pinnedHighlightIds = markIds;
    handle.highlight(markIds);
    scrollEntryIntoViewIfOffscreen(entry);
  }
  notifyListeners();
}

function executeCueOnHandle(
  entry: InternalInstanceEntry,
  handle: VolvelleHandle,
  action: VolvelleCueAction,
  allowToggleOff: boolean
): void {
  if (action.kind === "highlight") {
    applyHighlightCue(entry, handle, action.markIds, allowToggleOff);
    return;
  }
  if (action.kind === "scene") {
    handle.goToScene(action.sceneId);
    scrollEntryIntoViewIfOffscreen(entry);
    return;
  }
  if (action.kind === "reset") {
    entry.pinnedHighlightKey = null;
    entry.pinnedHighlightIds = null;
    handle.highlight(null);
    handle.resetExperiment();
    notifyListeners();
    return;
  }
  handle.syncToLive();
}

export function notifyVolvelleHandleReady(instanceId: string, handle: VolvelleHandle | null): void {
  const entry = instances.get(instanceId);
  if (!entry) {
    return;
  }
  if (handle !== null && entry.pendingCue !== null) {
    const { targetFigureId, action } = entry.pendingCue;
    if (targetFigureId === null || targetFigureId === entry.getActiveFigureId()) {
      entry.pendingCue = null;
      executeCueOnHandle(entry, handle, action, false);
      return;
    }
  }
  notifyListeners();
}

export function notifyVolvelleFigureChanged(instanceId: string, nextFigureId: string): void {
  const entry = instances.get(instanceId);
  if (!entry) {
    return;
  }
  entry.pinnedHighlightKey = null;
  entry.pinnedHighlightIds = null;
  if (entry.pendingCue && entry.pendingCue.targetFigureId !== nextFigureId) {
    entry.pendingCue = null;
  }
  notifyListeners();
}

export function triggerVolvelleCue(action: VolvelleCueAction): boolean {
  const entry = resolveTargetEntry(action.docId);
  if (!entry) {
    return false;
  }
  markVolvelleInteracted(entry.instanceId);
  const requiredFigId = resolveRequiredSuiteFigureId(entry, action);
  if (requiredFigId !== null && requiredFigId !== entry.getActiveFigureId()) {
    entry.pinnedHighlightKey = null;
    entry.pinnedHighlightIds = null;
    entry.pendingCue = { targetFigureId: requiredFigId, action };
    entry.switchFigure(requiredFigId);
    scrollEntryIntoViewIfOffscreen(entry);
    notifyListeners();
    return true;
  }
  const handle = entry.getHandle();
  if (!handle) {
    entry.pendingCue = { targetFigureId: requiredFigId, action };
    notifyListeners();
    return true;
  }
  entry.pendingCue = null;
  executeCueOnHandle(entry, handle, action, true);
  return true;
}

export function resetVolvelleCueBusForTests(): void {
  instances.clear();
  listeners.clear();
  interactionClock = 0;
}
