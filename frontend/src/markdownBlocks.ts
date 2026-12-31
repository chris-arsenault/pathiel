import SPEC from "./markdownBlocks.spec.json";

/** What a block name allows. Publication enforces these rules; the browser only reads names. */
export type BlockRule = {
  flags?: string[];
  parent?: string;
  children?: string[];
  titled?: boolean;
};

export const BLOCK_RULES: Record<string, BlockRule> = SPEC.blocks;

/** The elements a fenced `svg` drawing may hold. */
export const DRAWING_ELEMENTS: string[] = SPEC.drawing.elements;

export type Block = {
  type: "block";
  name: string;
  flags: string[];
  title: string;
  children: BlockNode[];
};

/** A document is prose runs and named blocks; a block holds the same. */
export type BlockNode = { type: "prose"; content: string } | Block;

export type WidgetEmbedConfig = {
  id: string;
  props?: Record<string, unknown>;
  caption?: string;
  height?: number;
};

export type CheckEmbedConfig = {
  id: string;
  title?: string;
};

export { parseVoltafloraEmbed, type VoltafloraEmbedConfig } from "./voltafloraEmbedConfig";
export { parseVolvelleEmbed, type VolvelleEmbedConfig } from "./volvelleEmbedConfig";

export type ArconisEmbedConfig = {
  source?: string;
  url?: string;
  height?: number;
  focus?: string;
  caption?: string;
  grid?: boolean;
};

const VALID_ID_RE = /^[a-z0-9._:/-]{1,200}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fenceInfo(line: string): { ch: string; len: number } | null {
  const trimmed = line.trimStart();
  const ch = trimmed[0];
  if (ch !== "`" && ch !== "~") {
    return null;
  }
  let len = 0;
  while (trimmed[len] === ch) {
    len += 1;
  }
  return len >= 3 ? { ch, len } : null;
}

function isClosingFence(line: string, open: { ch: string; len: number }): boolean {
  const trimmed = line.trim();
  if (trimmed.length < open.len) {
    return false;
  }
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] !== open.ch) {
      return false;
    }
  }
  return true;
}

function colonRun(text: string): number {
  let n = 0;
  while (text[n] === ":") {
    n += 1;
  }
  return n;
}

type Opener = { name: string; flags: string[]; title: string };

/** `:::name[flag,flag] Title` as its parts, or null when the line opens nothing. */
function parseOpener(line: string): Opener | null {
  const trimmed = line.trim();
  const colons = colonRun(trimmed);
  const rest = trimmed.slice(colons).trimStart();
  const name = /^[a-z][a-z0-9-]*/.exec(rest)?.[0];
  if (colons < 3 || !name) {
    return null;
  }
  let tail = rest.slice(name.length);
  let flags: string[] = [];
  if (tail.startsWith("[")) {
    const end = tail.indexOf("]");
    if (end < 0) {
      return null;
    }
    flags = tail
      .slice(1, end)
      .split(/[\s,]+/)
      .filter(Boolean);
    tail = " " + tail.slice(end + 1);
  }
  return tail === "" || /^\s/.test(tail) ? { name, flags, title: tail.trim() } : null;
}

function isCloser(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.length >= 3 && colonRun(trimmed) === trimmed.length;
}

type Frame = { block: Block | null; children: BlockNode[]; buf: string[] };

function flushProse(frame: Frame): void {
  const content = frame.buf.join("\n").trim();
  if (content) {
    frame.children.push({ type: "prose", content });
  }
  frame.buf = [];
}

function closeBlock(stack: Frame[]): void {
  const frame = stack.pop();
  if (frame?.block) {
    flushProse(frame);
    stack[stack.length - 1].children.push(frame.block);
  }
}

/** One line outside a code fence: it opens a block, closes one, or belongs to the prose. */
function stepLine(stack: Frame[], line: string): void {
  const top = stack[stack.length - 1];
  const opener = parseOpener(line);
  if (opener && opener.name in BLOCK_RULES) {
    flushProse(top);
    const block: Block = { type: "block", ...opener, children: [] };
    stack.push({ block, children: block.children, buf: [] });
  } else if (isCloser(line) && stack.length > 1) {
    closeBlock(stack);
  } else {
    // An unknown name or a closer with nothing open stays visible as written.
    top.buf.push(line);
  }
}

/**
 * Read a document as a tree of blocks. `:::name[flags] Title` opens a block and `:::` closes the
 * innermost open one, so blocks nest. Fenced code is opaque, so code, math, diagrams, checks and
 * widgets work at any depth. Nothing fails: text that opens no known block is prose, and a block
 * left open ends with the document. Publication applies the same grammar strictly.
 */
export function parseBlocks(markdown: string): BlockNode[] {
  const root: Frame = { block: null, children: [], buf: [] };
  const stack: Frame[] = [root];
  let fence: { ch: string; len: number } | null = null;
  for (const line of markdown.split("\n")) {
    if (fence) {
      stack[stack.length - 1].buf.push(line);
      fence = isClosingFence(line, fence) ? null : fence;
      continue;
    }
    fence = fenceInfo(line);
    if (fence) {
      stack[stack.length - 1].buf.push(line);
    } else {
      stepLine(stack, line);
    }
  }
  while (stack.length > 1) {
    closeBlock(stack);
  }
  flushProse(root);
  return root.children;
}

export type ProseSections = { lead: string; sections: { title: string; content: string }[] };

function headingTitle(line: string): string | null {
  if (!line.startsWith("## ")) {
    return null;
  }
  return (
    line
      .slice(3)
      .replaceAll(/[*_`#]/g, "")
      .trim() || null
  );
}

/**
 * Split prose at its second-level headings, ignoring any inside fenced code, so a long
 * side text can show its headings and open one section at a time.
 */
export function splitSections(markdown: string): ProseSections {
  const result: ProseSections = { lead: "", sections: [] };
  let fence: { ch: string; len: number } | null = null;
  let buf: string[] = [];
  const flush = () => {
    const content = buf.join("\n").trim();
    const current = result.sections.at(-1);
    if (current) {
      current.content = content;
    } else {
      result.lead = content;
    }
    buf = [];
  };
  for (const line of markdown.split("\n")) {
    const title = fence ? null : headingTitle(line);
    if (title) {
      flush();
      result.sections.push({ title, content: "" });
      continue;
    }
    if (fence) {
      fence = isClosingFence(line, fence) ? null : fence;
    } else {
      fence = fenceInfo(line);
    }
    buf.push(line);
  }
  flush();
  return result;
}

function optionalHeight(value: unknown): number | undefined {
  if (typeof value === "number" && value >= 120 && value <= 2400) {
    return Math.round(value);
  }
  return undefined;
}

function parseWidgetEmbedObject(parsed: unknown): WidgetEmbedConfig | { error: string } {
  if (!isRecord(parsed) || typeof parsed.id !== "string" || !VALID_ID_RE.test(parsed.id)) {
    return { error: "Widget embed JSON must include a valid string 'id'." };
  }
  return {
    id: parsed.id,
    props: isRecord(parsed.props) ? parsed.props : undefined,
    caption: typeof parsed.caption === "string" ? parsed.caption : undefined,
    height: optionalHeight(parsed.height),
  };
}

export function parseWidgetEmbed(raw: string): WidgetEmbedConfig | { error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { error: "Empty widget embed block." };
  }
  if (!trimmed.startsWith("{")) {
    return VALID_ID_RE.test(trimmed)
      ? { id: trimmed }
      : { error: `Invalid widget ID '${trimmed}'.` };
  }
  try {
    return parseWidgetEmbedObject(JSON.parse(trimmed));
  } catch {
    return { error: "Invalid JSON in widget embed block." };
  }
}

export function parseCheckEmbed(raw: string): CheckEmbedConfig | { error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { error: "Empty check embed block." };
  }
  if (!trimmed.startsWith("{")) {
    return VALID_ID_RE.test(trimmed)
      ? { id: trimmed }
      : { error: `Invalid assessment ID '${trimmed}'.` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { error: "Invalid JSON in check embed block." };
  }
  if (!isRecord(parsed) || typeof parsed.id !== "string" || !VALID_ID_RE.test(parsed.id)) {
    return { error: "Check embed JSON must include a valid string 'id'." };
  }
  return {
    id: parsed.id,
    title: typeof parsed.title === "string" ? parsed.title : undefined,
  };
}

const ARCONIS_KEYS = new Set(["url", "source", "height", "focus", "caption", "grid"]);

function optionalArconisHeight(value: unknown): number | "invalid" | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === "number" && Number.isFinite(value) && value >= 160 && value <= 1600) {
    return Math.round(value);
  }
  return "invalid";
}

function isAllowedArconisUrl(url: string): boolean {
  return (
    url.startsWith("https://") ||
    url.startsWith("http://127.0.0.1") ||
    url.startsWith("http://localhost")
  );
}

function validateArconisTarget(parsed: Record<string, unknown>): string | null {
  const hasUrl = parsed.url !== undefined && parsed.url !== null;
  const hasSource = parsed.source !== undefined && parsed.source !== null;
  if (hasUrl === hasSource) {
    return "Arconis embed JSON must specify either 'url' or 'source', not both.";
  }
  if (hasUrl && (typeof parsed.url !== "string" || !isAllowedArconisUrl(parsed.url.trim()))) {
    return "Arconis embed 'url' must be an https:// media address.";
  }
  if (hasSource && (typeof parsed.source !== "string" || !parsed.source.trim())) {
    return "Arconis embed 'source' must be a non-empty string.";
  }
  return null;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function parseArconisJsonFields(
  parsed: Record<string, unknown>
): ArconisEmbedConfig | { error: string } {
  const unknownKey = Object.keys(parsed).find((key) => !ARCONIS_KEYS.has(key));
  if (unknownKey) {
    return { error: `Unknown field '${unknownKey}' in arconis embed block.` };
  }
  const targetError = validateArconisTarget(parsed);
  if (targetError) {
    return { error: targetError };
  }
  const height = optionalArconisHeight(parsed.height);
  if (height === "invalid") {
    return { error: "Arconis embed 'height' must be between 160 and 1600." };
  }
  return {
    url: optionalString(parsed.url)?.trim(),
    source: optionalString(parsed.source),
    height,
    focus: optionalString(parsed.focus),
    caption: optionalString(parsed.caption),
    grid: typeof parsed.grid === "boolean" ? parsed.grid : undefined,
  };
}

export function parseArconisEmbed(raw: string): ArconisEmbedConfig | { error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { error: "Empty arconis diagram block." };
  }
  if (!trimmed.startsWith("{")) {
    return { source: raw };
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!isRecord(parsed)) {
      return { error: "Arconis embed JSON must be an object." };
    }
    return parseArconisJsonFields(parsed);
  } catch {
    return { error: "Invalid JSON in arconis diagram block." };
  }
}
