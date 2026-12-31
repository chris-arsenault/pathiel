import {
  validateDocument,
  validateSuite,
  type VolvelleDocument,
  type VolvelleSuite,
} from "volvelle/document";

export type VolvelleScalarPrimitive = string | number | boolean;

export type VolvelleEmbedSource =
  | { readonly kind: "url"; readonly url: string }
  | { readonly kind: "inline"; readonly rawObject: Readonly<Record<string, unknown>> };

export interface VolvelleEmbedConfig {
  readonly source: VolvelleEmbedSource;
  readonly figure: string | null;
  readonly scene: string | null;
  readonly height: number | null;
  readonly caption: string | null;
  readonly controls: boolean;
  readonly preset: string | null;
  readonly initialState: Readonly<Record<string, VolvelleScalarPrimitive>> | null;
  readonly inlineLabel: string | null;
}

export type ResolvedVolvelleArtifact =
  | { readonly kind: "document"; readonly document: VolvelleDocument }
  | { readonly kind: "suite"; readonly suite: VolvelleSuite };

const DESCRIPTOR_KEYS = new Set([
  "url",
  "document",
  "figure",
  "scene",
  "height",
  "caption",
  "controls",
  "preset",
  "initialState",
]);

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function isAllowedVolvelleUrl(url: string): boolean {
  return (
    url.startsWith("https://") ||
    url.startsWith("http://127.0.0.1") ||
    url.startsWith("http://localhost")
  );
}

function containsInlineRasterAsset(val: unknown): boolean {
  if (typeof val === "string") {
    return val.toLowerCase().includes("data:image/");
  }
  if (Array.isArray(val)) {
    return val.some(containsInlineRasterAsset);
  }
  if (isRecord(val)) {
    return Object.values(val).some(containsInlineRasterAsset);
  }
  return false;
}

export function validateVolvelleArtifact(
  raw: unknown
): ResolvedVolvelleArtifact | { readonly error: string } {
  if (!isRecord(raw)) {
    return { error: "Volvelle document must be a JSON object." };
  }
  if ("figures" in raw && Array.isArray(raw.figures)) {
    const suiteRes = validateSuite(raw);
    if (!suiteRes.ok) {
      const first = suiteRes.diagnostics.find((d) => d.severity === "error");
      return { error: first ? `${first.path}: ${first.message}` : "Invalid Volvelle suite." };
    }
    return { kind: "suite", suite: suiteRes.suite };
  }
  const docRes = validateDocument(raw);
  if (!docRes.ok) {
    const first = docRes.diagnostics.find((d) => d.severity === "error");
    return { error: first ? `${first.path}: ${first.message}` : "Invalid Volvelle document." };
  }
  return { kind: "document", document: docRes.document };
}

function validateInlineObject(obj: Record<string, unknown>): string | null {
  if (containsInlineRasterAsset(obj)) {
    return "Inline volvelle blocks cannot carry embedded 'data:image/' raster assets. Upload via create_upload and use 'url'.";
  }
  const validated = validateVolvelleArtifact(obj);
  return "error" in validated ? validated.error : null;
}

function parseDirectInlineConfig(
  obj: Record<string, unknown>
): VolvelleEmbedConfig | { readonly error: string } {
  const err = validateInlineObject(obj);
  if (err !== null) {
    return { error: err };
  }
  const title = typeof obj.title === "string" ? obj.title.trim() : "";
  return {
    source: { kind: "inline", rawObject: obj },
    figure: null,
    scene: null,
    height: null,
    caption: null,
    controls: true,
    preset: null,
    initialState: null,
    inlineLabel: title.length > 0 ? title : null,
  };
}

function parseDescriptorDocument(
  rawDoc: unknown
):
  | { readonly source: VolvelleEmbedSource; readonly inlineLabel: string | null }
  | { readonly error: string } {
  if (!isRecord(rawDoc) || rawDoc.formatVersion !== "1.0") {
    return { error: "Volvelle embed 'document' must be a v1.0 Volvelle figure or suite object." };
  }
  const err = validateInlineObject(rawDoc);
  if (err !== null) {
    return { error: err };
  }
  const title = typeof rawDoc.title === "string" ? rawDoc.title.trim() : "";
  return {
    source: { kind: "inline", rawObject: rawDoc },
    inlineLabel: title.length > 0 ? title : null,
  };
}

function parseDescriptorSource(
  obj: Record<string, unknown>
):
  | { readonly source: VolvelleEmbedSource; readonly inlineLabel: string | null }
  | { readonly error: string } {
  const hasUrl = obj.url !== undefined && obj.url !== null;
  const hasDoc = obj.document !== undefined && obj.document !== null;
  if (hasUrl === hasDoc) {
    return { error: "Volvelle embed JSON must specify either 'url' or 'document', not both." };
  }
  if (!hasUrl) {
    return parseDescriptorDocument(obj.document);
  }
  if (typeof obj.url !== "string" || !isAllowedVolvelleUrl(obj.url.trim())) {
    return { error: "Volvelle embed 'url' must be an https:// media address." };
  }
  return { source: { kind: "url", url: obj.url.trim() }, inlineLabel: null };
}

function parseOptionalText(obj: Record<string, unknown>, field: string): string | null | "invalid" {
  const val = obj[field];
  if (val === undefined || val === null) {
    return null;
  }
  return typeof val === "string" ? val : "invalid";
}

function parseOptionalHeight(val: unknown): number | null | "invalid" {
  if (val === undefined || val === null) {
    return null;
  }
  if (typeof val === "number" && Number.isInteger(val) && val >= 160 && val <= 1600) {
    return val;
  }
  return "invalid";
}

function isScalarPrimitive(val: unknown): val is VolvelleScalarPrimitive {
  return (
    typeof val === "string" ||
    typeof val === "boolean" ||
    (typeof val === "number" && Number.isFinite(val))
  );
}

function parseInitialState(
  val: unknown
): Readonly<Record<string, VolvelleScalarPrimitive>> | null | "invalid" {
  if (val === undefined || val === null) {
    return null;
  }
  if (!isRecord(val)) {
    return "invalid";
  }
  const out: Record<string, VolvelleScalarPrimitive> = {};
  for (const [key, item] of Object.entries(val)) {
    if (key.trim().length === 0 || !isScalarPrimitive(item)) {
      return "invalid";
    }
    out[key] = item;
  }
  return out;
}

interface DescriptorStrings {
  readonly figure: string | null;
  readonly scene: string | null;
  readonly caption: string | null;
  readonly preset: string | null;
}

function parseDescriptorStrings(
  obj: Record<string, unknown>
): DescriptorStrings | { readonly error: string } {
  const figure = parseOptionalText(obj, "figure");
  const scene = parseOptionalText(obj, "scene");
  const caption = parseOptionalText(obj, "caption");
  const preset = parseOptionalText(obj, "preset");
  const bad = [
    ["figure", figure],
    ["scene", scene],
    ["caption", caption],
    ["preset", preset],
  ].find(([, v]) => v === "invalid");
  if (bad) {
    return { error: `Volvelle embed '${bad[0]}' must be a string.` };
  }
  return {
    figure: figure as string | null,
    scene: scene as string | null,
    caption: caption as string | null,
    preset: preset as string | null,
  };
}

function parseDescriptorObject(
  obj: Record<string, unknown>
): VolvelleEmbedConfig | { readonly error: string } {
  const unknown = Object.keys(obj).find((k) => !DESCRIPTOR_KEYS.has(k));
  if (unknown) {
    return { error: `Unknown field '${unknown}' in volvelle embed block.` };
  }
  const src = parseDescriptorSource(obj);
  if ("error" in src) {
    return src;
  }
  const height = parseOptionalHeight(obj.height);
  if (height === "invalid") {
    return { error: "Volvelle embed 'height' must be between 160 and 1600." };
  }
  const strings = parseDescriptorStrings(obj);
  if ("error" in strings) {
    return strings;
  }
  if (obj.controls !== undefined && obj.controls !== null && typeof obj.controls !== "boolean") {
    return { error: "Volvelle embed 'controls' must be true or false." };
  }
  const initialState = parseInitialState(obj.initialState);
  if (initialState === "invalid") {
    return {
      error:
        "Volvelle embed 'initialState' must map non-empty state names to string, number, or boolean values.",
    };
  }
  return {
    source: src.source,
    ...strings,
    height,
    controls: typeof obj.controls === "boolean" ? obj.controls : true,
    initialState,
    inlineLabel: src.inlineLabel,
  };
}

function isDirectV1Object(obj: Record<string, unknown>): boolean {
  return !("url" in obj) && !("document" in obj) && obj.formatVersion === "1.0";
}

export function parseVolvelleEmbed(raw: string): VolvelleEmbedConfig | { readonly error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { error: "Empty volvelle visualization block." };
  }
  if (!trimmed.startsWith("{")) {
    return { error: "Invalid JSON in volvelle visualization block." };
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!isRecord(parsed)) {
      return { error: "Volvelle embed JSON must be an object." };
    }
    return isDirectV1Object(parsed)
      ? parseDirectInlineConfig(parsed)
      : parseDescriptorObject(parsed);
  } catch {
    return { error: "Invalid JSON in volvelle visualization block." };
  }
}

function resolveDocumentPresetValues(
  doc: VolvelleDocument,
  presetId: string | null
): Readonly<Record<string, VolvelleScalarPrimitive>> | null {
  if (!presetId) {
    return null;
  }
  const found = doc.presets.find((p) => p.id === presetId);
  return found ? (found.values as Readonly<Record<string, VolvelleScalarPrimitive>>) : null;
}

function resolveSuitePresetValues(
  suite: VolvelleSuite,
  figureId: string | null,
  presetId: string | null
): Readonly<Record<string, VolvelleScalarPrimitive>> | null {
  if (!presetId) {
    return null;
  }
  const entry =
    (figureId ? suite.figures.find((f) => f.id === figureId) : undefined) ?? suite.figures[0];
  return entry ? resolveDocumentPresetValues(entry.document, presetId) : null;
}

export function resolveInitialReaderState(
  artifact: ResolvedVolvelleArtifact,
  config: VolvelleEmbedConfig,
  activeFigureId: string | null
): Readonly<Record<string, VolvelleScalarPrimitive>> | null {
  const targetFig = activeFigureId ?? config.figure;
  const presetValues =
    artifact.kind === "document"
      ? resolveDocumentPresetValues(artifact.document, config.preset)
      : resolveSuitePresetValues(artifact.suite, targetFig, config.preset);
  if (!presetValues && !config.initialState) {
    return null;
  }
  return { ...presetValues, ...config.initialState };
}
