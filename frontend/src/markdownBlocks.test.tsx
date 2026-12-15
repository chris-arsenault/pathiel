import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CASES from "./markdownBlocks.fixtures.json";
import { invalidateLibrary } from "./library";
import { parseBlocks, type BlockNode } from "./markdownBlocks";
import { Markdown } from "./MarkdownView";

beforeEach(() => {
  // An embedded widget asks for its build; answer with nothing so the frame shows its fallback.
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}", { headers: { "content-type": "application/json" } }))
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The tree in the shape the shared cases record: prose as its text, a block as an object. */
function outline(nodes: BlockNode[]): unknown[] {
  return nodes.map((node) =>
    node.type === "prose"
      ? node.content
      : {
          block: node.name,
          flags: node.flags,
          title: node.title,
          children: outline(node.children),
        }
  );
}

// The publication validator reads the same cases, so the two parsers cannot drift apart.
describe("block grammar", () => {
  it.each(CASES.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    expect(outline(parseBlocks(c.markdown.join("\n")))).toEqual(c.tree);
  });
});

function renderDoc(lines: string[]) {
  return render(
    <MemoryRouter>
      <Markdown>{lines.join("\n")}</Markdown>
    </MemoryRouter>
  );
}

const NESTED = [
  "Opening paragraph.",
  "",
  ":::reveal Outer hint",
  "Outer text with $x^2$.",
  "",
  ":::reveal[open] Inner detail",
  "Inner text.",
  "",
  "```check",
  '{"id":"sample:quiz","title":"Check the inner step"}',
  "```",
  "",
  "```widget",
  '{"id":"sample:plot","caption":"Plot inside two blocks"}',
  "```",
  "",
  "```mermaid",
  "graph LR; A-->B",
  "```",
  ":::",
  ":::",
  "",
  "Closing paragraph.",
];

describe("nested blocks", () => {
  it("renders a block inside a block, each with its own toggle", () => {
    const { container } = renderDoc(NESTED);
    expect(screen.getByText("Opening paragraph.")).toBeTruthy();
    expect(screen.queryByText("Inner text.")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Outer hint" }));
    // The inner block starts open, as its flag says, and holds math and a check.
    expect(screen.getByText("Inner text.")).toBeTruthy();
    expect(container.querySelector(".reveal-body .reveal-body .inline-check")).not.toBeNull();
    expect(container.querySelector(".reveal-body .katex")).not.toBeNull();
    // A widget and a diagram are handed to their own components at this depth too.
    expect(container.querySelector(".reveal-body .reveal-body .widget-card")).not.toBeNull();
    expect(screen.getByText("Rendering diagram…")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Inner detail" }));
    expect(screen.queryByText("Inner text.")).toBeNull();
    expect(screen.getByText(/Outer text with/)).toBeTruthy();
  });

  it("opens and closes every depth at once", () => {
    renderDoc(NESTED);
    fireEvent.click(screen.getByRole("button", { name: "Show all sections" }));
    expect(screen.getByText("Inner text.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Collapse reveals" }));
    expect(screen.queryByText(/Outer text with/)).toBeNull();
  });

  it("shows text that opens no known block as written", () => {
    renderDoc(["Before.", "", ":::sidebar Extra", "", "Body stays readable.", "", ":::"]);
    expect(screen.getByText(":::sidebar Extra")).toBeTruthy();
    expect(screen.getByText("Body stays readable.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show all sections" })).toBeNull();
  });
});

const LIBRARY = [
  {
    id: "sample:jacobian",
    kind: "concept",
    title: "Jacobian",
    summary: "How a small change in each input moves each output, $J_{ij}$.",
    revision: 1,
  },
  { id: "sample:lesson", kind: "lesson", title: "A lesson", summary: "", revision: 1 },
];

describe("figures, drawings and definitions", () => {
  it("numbers figures in reading order and captions them", () => {
    const { container } = renderDoc([
      ":::figure[narrow] The **first** curve",
      "![A curve](https://example.org/curve.png)",
      ":::",
      ":::definition Slope",
      ":::figure",
      "```mermaid",
      "graph LR; A-->B",
      "```",
      ":::",
      ":::",
    ]);
    const captions = [...container.querySelectorAll("figcaption")].map((c) => c.textContent);
    expect(captions).toEqual(["Figure 1The first curve", "Figure 2"]);
    expect(container.querySelector(".figure-narrow img")?.getAttribute("alt")).toBe("A curve");
    expect(container.querySelector(".definition .figure")).not.toBeNull();
  });

  it("shows a drawing without anything that could run or restyle the page", () => {
    const { container } = renderDoc([
      "```svg",
      '<svg viewBox="0 0 10 10" onload="alert(1)">',
      "<style>body{display:none}</style>",
      "<script>alert(2)</script>",
      '<foreignObject><div onclick="x()">html</div></foreignObject>',
      '<circle cx="5" cy="5" r="4" fill="currentColor" onclick="alert(3)"/>',
      "<title>A dot</title>",
      "</svg>",
      "```",
    ]);
    const svg = container.querySelector(".drawing svg");
    expect(svg?.querySelector("circle")?.getAttribute("fill")).toBe("currentColor");
    expect(svg?.querySelector("title")?.textContent).toBe("A dot");
    expect(container.querySelector(".drawing")?.innerHTML).not.toMatch(
      /script|<style|foreignObject|onload|onclick|alert/i
    );
  });

  it("shows a drawing fence that holds no drawing as the text it is", () => {
    const { container } = renderDoc(["```svg", "not a drawing", "```"]);
    expect(container.querySelector(".drawing")).toBeNull();
    expect(screen.getByText("not a drawing")).toBeTruthy();
  });
});

describe("what a drawing keeps", () => {
  it("keeps the parts a drawing is made of", () => {
    const { container } = renderDoc([
      "```svg",
      '<svg viewBox="0 0 100 40" role="img" aria-label="An arrow">',
      '<defs><marker id="tip" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">',
      '<path d="M0,0 L6,3 L0,6 z"/></marker>',
      '<linearGradient id="fade"><stop offset="0" stop-color="#2a4a7f"/></linearGradient></defs>',
      '<line x1="0" y1="20" x2="90" y2="20" stroke="url(#fade)" marker-end="url(#tip)"/>',
      '<text x="50" y="12" text-anchor="middle">gradient <tspan font-style="italic">g</tspan></text>',
      '<use href="#tip"/><a href="https://example.org"><rect width="5" height="5"/></a>',
      "</svg>",
      "```",
    ]);
    const svg = container.querySelector(".drawing svg");
    expect(svg?.getAttribute("aria-label")).toBe("An arrow");
    expect(svg?.querySelector("marker path")).not.toBeNull();
    expect(svg?.querySelector("lineargradient stop, linearGradient stop")).not.toBeNull();
    expect(svg?.querySelector("line")?.getAttribute("marker-end")).toBe("url(#tip)");
    expect(svg?.querySelector("text")?.textContent).toBe("gradient g");
    // The vocabulary leaves these out, and publication reports them.
    expect(svg?.querySelector("use, a")).toBeNull();
  });

  it("sets a definition apart, with its term and math", () => {
    const { container } = renderDoc([
      ":::definition Directional derivative",
      "The rate of change of $f$ along $v$.",
      "",
      "$$D_v f(x)=\\nabla f(x)^\\top v$$",
      ":::",
    ]);
    const definition = container.querySelector(".definition");
    expect(definition?.querySelector(".definition-head")?.textContent).toBe(
      "DefinitionDirectional derivative"
    );
    expect(definition?.querySelector(".katex-display")).not.toBeNull();
  });
});

describe("concept previews", () => {
  beforeEach(() => {
    invalidateLibrary();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const body = url.endsWith("/search") ? LIBRARY : {};
        return new Response(JSON.stringify(body), {
          headers: { "content-type": "application/json" },
        });
      })
    );
  });

  const TEXT = [
    "The [Jacobian](pathiel:sample:jacobian) describes how perturbations propagate.",
    "",
    "Read [the lesson](pathiel:sample:lesson) and [an unknown item](pathiel:sample:missing).",
  ];

  it("explains a linked concept in place and offers its full page", async () => {
    renderDoc(TEXT);
    const term = await screen.findByRole("link", { name: "Jacobian", expanded: false });
    expect(term.getAttribute("href")).toBe("/knowledge/sample%3Ajacobian");
    expect(screen.queryByText("Open the full page")).toBeNull();

    fireEvent.click(term);
    const card = screen.getByRole("group", { name: "Jacobian" });
    expect(card.textContent).toContain("Concept");
    expect(card.textContent).toContain("How a small change in each input moves each output");
    expect(card.querySelector(".katex")).not.toBeNull();
    expect(screen.getByRole("link", { name: /Open the full page/ }).getAttribute("href")).toBe(
      "/knowledge/sample%3Ajacobian"
    );

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("group", { name: "Jacobian" })).toBeNull();
    expect(document.activeElement).toBe(term);
  });

  it("closes when the reader clicks elsewhere, and leaves a modified click to the browser", async () => {
    renderDoc(TEXT);
    const term = await screen.findByRole("link", { name: "Jacobian", expanded: false });
    fireEvent.click(term, { ctrlKey: true });
    expect(screen.queryByRole("group")).toBeNull();
    fireEvent.click(term);
    expect(screen.getByRole("group")).toBeTruthy();
    fireEvent.pointerDown(screen.getByText(/describes how perturbations/));
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("leaves links to other kinds, and to items it does not know, as plain links", async () => {
    renderDoc(TEXT);
    await screen.findByRole("link", { name: "Jacobian", expanded: false });
    for (const name of ["the lesson", "an unknown item"]) {
      const link = screen.getByRole("link", { name });
      expect(link.getAttribute("aria-expanded")).toBeNull();
      expect(link.className).toBe("");
    }
  });
});

describe("display formulas", () => {
  const displays = (container: HTMLElement) =>
    [...container.querySelectorAll(".katex-display annotation")].map((a) => a.textContent);

  it("sets a formula that has a line to itself as a display formula", () => {
    const { container } = renderDoc([
      "The variance of the mean is",
      "$$\\operatorname{Var}(\\bar X)=\\frac{\\sigma^2}{n}$$,",
      "where $n$ counts observations.",
      "",
      "$$a^2+b^2=c^2$$",
      "",
      "- $$x_1$$",
      "",
      "$$",
      "y = mx",
      "$$",
    ]);
    expect(displays(container)).toEqual([
      "\\operatorname{Var}(\\bar X)=\\frac{\\sigma^2}{n},",
      "a^2+b^2=c^2",
      "x_1",
      "y = mx",
    ]);
    const paragraphs = [...container.querySelectorAll(".prose > p")].map((p) => p.textContent);
    expect(paragraphs[0]).toBe("The variance of the mean is");
    expect(paragraphs[1]).toMatch(/^where .*counts observations\.$/);
    expect(container.querySelector("li .katex-display")).not.toBeNull();
  });

  it("leaves a formula inside a sentence, a table or a title in the line", () => {
    const { container } = renderDoc([
      "Here $$x^2$$ stays in the sentence, and so does $y$",
      "on the next line.",
      "",
      "| value |",
      "| --- |",
      "| $$z$$ |",
      "",
      ":::definition $$w$$",
      "$v$",
      ":::",
    ]);
    expect(displays(container)).toEqual([]);
    expect(container.querySelectorAll(".katex")).toHaveLength(5);
  });
});

describe("tables", () => {
  it("gives a table its own box to scroll in, so a wide one never widens the page", () => {
    const { container } = renderDoc([
      "| Station | Regime | Range |",
      "| --- | --- | --- |",
      "| East mole | semidiurnal | 3.1 m |",
    ]);
    const table = container.querySelector(".prose table");
    expect(table?.parentElement?.className).toBe("table-scroll");
    expect(table?.querySelectorAll("th")).toHaveLength(3);
  });
});
