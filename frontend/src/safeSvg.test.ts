import { describe, expect, it } from "vitest";
import { sanitizeDiagram, sanitizeDrawing } from "./safeSvg";

function parse(svg: string): Element {
  const holder = document.createElement("div");
  holder.innerHTML = svg;
  return holder;
}

describe("sanitizeDiagram", () => {
  const LABEL =
    '<foreignObject width="120" height="24"><div xmlns="http://www.w3.org/1999/xhtml" ' +
    'style="display: table-cell;"><span class="nodeLabel"><p>Method M &gt; Baseline B</p>' +
    '<img src="x" onerror="alert(1)"><script>alert(2)</script></span></div></foreignObject>';
  const DIAGRAM =
    '<svg viewBox="0 0 200 60" class="flowchart"><style>#d{fill:#1e2227}</style>' +
    `<g class="node" onclick="alert(3)"><rect width="120" height="24"/>${LABEL}</g>` +
    '<text dominant-baseline="middle">No</text></svg>';

  it("keeps the labels Mermaid writes as HTML inside the diagram", () => {
    const diagram = parse(sanitizeDiagram(DIAGRAM));
    expect(diagram.querySelector("foreignObject .nodeLabel p")?.textContent).toBe(
      "Method M > Baseline B"
    );
    expect(diagram.querySelector("text")?.getAttribute("dominant-baseline")).toBe("middle");
    expect(diagram.querySelector("rect")).not.toBeNull();
  });

  it("removes anything in a label that could run", () => {
    const clean = sanitizeDiagram(DIAGRAM);
    expect(clean).not.toMatch(/script|onerror|onclick|alert/);
  });
});

describe("sanitizeDrawing", () => {
  it("keeps one svg made of the listed elements", () => {
    const drawing = parse(
      sanitizeDrawing('\n<svg viewBox="0 0 4 4"><path d="M0 0h4"/><use href="#a"/></svg>\n')
    );
    expect(drawing.querySelector("svg > path")).not.toBeNull();
    expect(drawing.querySelector("use")).toBeNull();
  });

  it("shows a drawing at the size its viewBox states unless it sets a width", () => {
    const sized = (source: string) =>
      parse(sanitizeDrawing(source)).querySelector("svg")?.getAttribute("style") ?? null;
    expect(sized('<svg viewBox="0 0 480 220"><path d="M0 0h4"/></svg>')).toBe("max-width:480px;");
    expect(sized('<svg viewBox="0,0,60,60" style="opacity:.5"></svg>')).toBe(
      "max-width:60px;opacity:.5"
    );
    expect(sized('<svg viewBox="0 0 480 220" width="200"></svg>')).toBeNull();
    expect(sized('<svg><path d="M0 0h4"/></svg>')).toBeNull();
  });

  it("gives nothing for text that is not a drawing", () => {
    expect(sanitizeDrawing("not a drawing")).toBe("");
    expect(sanitizeDrawing("<p>a paragraph</p>")).toBe("");
    expect(sanitizeDrawing("<svg></svg><svg></svg>")).toBe("");
  });
});
