/** The parts of a Markdown syntax tree this module reads and writes. */
type MdNode = {
  type: string;
  value?: string;
  children?: MdNode[];
  position?: { start: { offset?: number } };
  data?: Record<string, unknown>;
};

/**
 * The rest of a formula's line, when it holds nothing but the punctuation that ends the
 * sentence: that punctuation and how much of the text the line takes up.
 */
function restOfLine(text: string): { punctuation: string; length: number } | null {
  const lineBreak = text.indexOf("\n");
  const rest = (lineBreak < 0 ? text : text.slice(0, lineBreak)).trim();
  if (rest.length > 1 || !".,;:".includes(rest)) {
    return null;
  }
  return { punctuation: rest, length: lineBreak < 0 ? text.length : lineBreak + 1 };
}

/** Where text ends with a line break and nothing after it, or -1. */
function closingBreak(text: string): number {
  const lineBreak = text.lastIndexOf("\n");
  return lineBreak >= 0 && text.slice(lineBreak).trim() === "" ? lineBreak : -1;
}

function displayMath(value: string): MdNode {
  return {
    type: "math",
    value,
    data: {
      hName: "pre",
      hChildren: [
        {
          type: "element",
          tagName: "code",
          properties: { className: ["language-math", "math-display"] },
          children: [{ type: "text", value }],
        },
      ],
    },
  };
}

function opensLine(before: MdNode | undefined): boolean {
  return !before || (before.type === "text" && closingBreak(before.value ?? "") >= 0);
}

function closesLine(after: MdNode | undefined): boolean {
  return !after || (after.type === "text" && restOfLine(after.value ?? "") !== null);
}

/** Whether this child is a `$$…$$` formula with a source line to itself. */
function standsAlone(children: MdNode[], at: number, source: string): boolean {
  const node = children[at];
  const offset = node.position?.start.offset;
  return (
    node.type === "inlineMath" &&
    offset !== undefined &&
    source.startsWith("$$", offset) &&
    opensLine(children[at - 1]) &&
    closesLine(children[at + 1])
  );
}

/** Text without the rest of the formula line it starts with. */
function afterFormula(text: string): string {
  return text.slice(restOfLine(text)?.length ?? 0);
}

/** Text without the line break it ends with. */
function beforeFormula(text: string): string {
  const at = closingBreak(text);
  return at < 0 ? text : text.slice(0, at);
}

function retext(node: MdNode | undefined, change: (text: string) => string): void {
  if (node?.type === "text") {
    node.value = change(node.value ?? "");
  }
}

/**
 * A run of a paragraph's children as its own paragraph. The line break before a formula goes,
 * and so does the rest of a formula's line when the run follows one.
 */
function paragraphOf(run: MdNode[], followsFormula: boolean): MdNode[] {
  const children = run.map((node) => ({ ...node }));
  if (followsFormula) {
    retext(children[0], afterFormula);
  }
  retext(children.at(-1), beforeFormula);
  const kept = children.filter((node) => node.type !== "text" || node.value !== "");
  return kept.length ? [{ type: "paragraph", children: kept }] : [];
}

/** A paragraph as the paragraphs and display formulas it holds, in order. */
function splitParagraph(paragraph: MdNode, source: string): MdNode[] {
  const children = paragraph.children ?? [];
  const formulas = children.flatMap((_, at) => (standsAlone(children, at, source) ? [at] : []));
  if (formulas.length === 0) {
    return [paragraph];
  }
  const parts: MdNode[] = [];
  let from = 0;
  for (const at of formulas) {
    parts.push(...paragraphOf(children.slice(from, at), from > 0));
    const punctuation = restOfLine(children[at + 1]?.value ?? "")?.punctuation ?? "";
    parts.push(displayMath((children[at].value ?? "") + punctuation));
    from = at + 1;
  }
  parts.push(...paragraphOf(children.slice(from), true));
  return parts;
}

function lift(node: MdNode, source: string): void {
  if (!node.children) {
    return;
  }
  node.children = node.children.flatMap((child) => {
    if (child.type === "paragraph") {
      return splitParagraph(child, source);
    }
    lift(child, source);
    return [child];
  });
}

/**
 * Authors write a display formula as one line of `$$…$$`. Markdown math reads that as a formula
 * in the run of the text and sets it small, on the left. This plugin sets a `$$` formula that has
 * a line to itself as a display formula, and carries the punctuation after it into the formula.
 */
export function remarkDisplayMath() {
  return (tree: MdNode, file: { value: unknown }) => lift(tree, String(file.value));
}
