export type MarkdownSegment =
  | { type: "prose"; content: string }
  | { type: "reveal"; title: string; defaultOpen: boolean; content: string };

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

function parseRevealHeader(line: string): { title: string; defaultOpen: boolean } | null {
  const trimmed = line.trim();
  if (trimmed.startsWith(":::reveal[open]")) {
    return {
      title: trimmed.slice(":::reveal[open]".length).trim() || "Details",
      defaultOpen: true,
    };
  }
  if (trimmed === ":::reveal" || trimmed.startsWith(":::reveal ")) {
    return {
      title: trimmed.slice(":::reveal".length).trim() || "Reveal explanation",
      defaultOpen: false,
    };
  }
  return null;
}

function pushProse(segments: MarkdownSegment[], lines: string[]): void {
  const content = lines.join("\n").trim();
  if (content) {
    segments.push({ type: "prose", content });
  }
  lines.length = 0;
}

type ParseState = {
  segments: MarkdownSegment[];
  buf: string[];
  fence: { ch: string; len: number } | null;
  reveal: { title: string; defaultOpen: boolean } | null;
};

function flushReveal(state: ParseState): void {
  if (!state.reveal) {
    return;
  }
  state.segments.push({
    type: "reveal",
    title: state.reveal.title,
    defaultOpen: state.reveal.defaultOpen,
    content: state.buf.join("\n").trim(),
  });
  state.buf.length = 0;
  state.reveal = null;
}

function stepRevealLine(state: ParseState, line: string): void {
  if (state.fence) {
    state.buf.push(line);
    if (isClosingFence(line, state.fence)) {
      state.fence = null;
    }
    return;
  }
  const nextFence = fenceInfo(line);
  if (nextFence) {
    state.fence = nextFence;
    state.buf.push(line);
    return;
  }
  if (state.reveal && line.trim() === ":::") {
    flushReveal(state);
    return;
  }
  const header = state.reveal ? null : parseRevealHeader(line);
  if (header) {
    pushProse(state.segments, state.buf);
    state.reveal = header;
    return;
  }
  state.buf.push(line);
}

/**
 * Split top-level `:::reveal Title ... :::` blocks while respecting fenced code blocks
 * so code, KaTeX math, Mermaid, and embedded widgets all work inside reveals.
 */
export function parseRevealBlocks(markdown: string): MarkdownSegment[] {
  const state: ParseState = { segments: [], buf: [], fence: null, reveal: null };
  for (const line of markdown.split("\n")) {
    stepRevealLine(state, line);
  }
  if (state.reveal) {
    flushReveal(state);
  } else {
    pushProse(state.segments, state.buf);
  }
  return state.segments;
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
