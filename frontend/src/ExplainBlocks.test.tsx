import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { linkedIds, treeMarkdown } from "./conceptTree";
import { invalidateLibrary } from "./library";
import { parseBlocks, type Block } from "./markdownBlocks";
import { Markdown } from "./MarkdownView";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderDoc(lines: string[]) {
  return render(
    <MemoryRouter>
      <Markdown>{lines.join("\n")}</Markdown>
    </MemoryRouter>
  );
}

describe("tabs", () => {
  const TABS = [
    ":::tabs Three views of a line",
    ":::tab Equation",
    "$y=mx+b$",
    ":::",
    ":::tab Table",
    "| x | y |",
    "| - | - |",
    "| 0 | 1 |",
    ":::",
    ":::tab In words",
    "Start at $b$ and rise $m$ for each step right.",
    ":::",
    ":::",
  ];
  const selected = () => screen.getByRole("tab", { selected: true }).textContent;

  it("shows the first view and switches on click", () => {
    const { container } = renderDoc(TABS);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Equation",
      "Table",
      "In words",
    ]);
    expect(selected()).toBe("Equation");
    expect(screen.getByRole("tabpanel").querySelector(".katex")).not.toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Table" }));
    expect(selected()).toBe("Table");
    expect(container.querySelector(".tabs-panel table")).not.toBeNull();
    expect(container.querySelector(".tabs-panel .katex")).toBeNull();
    const panel = screen.getByRole("tabpanel");
    expect(panel.getAttribute("aria-labelledby")).toBe(
      screen.getByRole("tab", { name: "Table" }).id
    );
  });

  it("moves along the row with the arrow, Home and End keys, taking focus with it", () => {
    renderDoc(TABS);
    const press = (key: string) =>
      fireEvent.keyDown(screen.getByRole("tab", { selected: true }), { key });
    press("ArrowRight");
    expect(selected()).toBe("Table");
    expect(document.activeElement?.textContent).toBe("Table");
    press("ArrowRight");
    press("ArrowRight");
    expect(selected()).toBe("Equation");
    press("ArrowLeft");
    expect(selected()).toBe("In words");
    press("Home");
    expect(selected()).toBe("Equation");
    press("End");
    expect(selected()).toBe("In words");
    // Only the selected tab is in the tab order.
    expect(screen.getAllByRole("tab").map((t) => t.tabIndex)).toEqual([-1, -1, 0]);
  });
});

const INDEX = [
  { id: "sample:whole", kind: "concept", title: "Matrix differentiation", summary: "The whole." },
  { id: "sample:b", kind: "concept", title: "Jacobians", summary: "A part." },
  { id: "sample:a", kind: "concept", title: "Differentials", summary: "Another part." },
  { id: "sample:leaf", kind: "concept", title: "Product [rule]", summary: "A part of a part." },
].map((item) => ({ ...item, revision: 1 }));

const LINKS = [
  { relation: "part_of", source_id: "sample:b", target_id: "sample:whole" },
  { relation: "part_of", source_id: "sample:a", target_id: "sample:whole" },
  { relation: "prerequisite", source_id: "sample:whole", target_id: "sample:other" },
  { relation: "part_of", source_id: "sample:leaf", target_id: "sample:a" },
  { relation: "part_of", source_id: "sample:whole", target_id: "sample:outside" },
];

describe("trees", () => {
  beforeEach(() => {
    invalidateLibrary();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const asked = (JSON.parse(String(init?.body ?? "{}")).item_ids ?? []) as string[];
        const body = url.endsWith("/search")
          ? INDEX
          : { concept_links: LINKS.filter((l) => asked.includes(l.target_id)), items: {} };
        return new Response(JSON.stringify(body), {
          headers: { "content-type": "application/json" },
        });
      })
    );
  });

  it("draws a nested list as a tree and keeps concept links previewable", async () => {
    const { container } = renderDoc([
      ":::tree How the ideas fit",
      "- Calculus of matrices",
      "  - [Jacobians](pathiel:sample:b)",
      "  - Differentials with $dX$",
      ":::",
    ]);
    expect(container.querySelector(".block-tree-title")?.textContent).toBe("How the ideas fit");
    expect(container.querySelectorAll(".block-tree-body > ul > li > ul > li")).toHaveLength(2);
    expect(container.querySelector(".block-tree-body .katex")).not.toBeNull();
    fireEvent.click(await screen.findByRole("link", { name: "Jacobians", expanded: false }));
    expect(screen.getByRole("group", { name: "Jacobians" }).textContent).toContain("A part.");
  });

  it("reads the ids a block links to, in order and once each", () => {
    const [block] = parseBlocks(
      ":::tree[parts]\n[A](pathiel:x:a) and [B](pathiel:x:b), then [A again](pathiel:x:a).\n:::"
    );
    expect(linkedIds(block as Block)).toEqual(["x:a", "x:b"]);
  });

  it("writes the tree as a nested list of links, parts in title order", () => {
    const parts = { w: ["b", "a"], a: ["leaf"], leaf: ["w"] };
    const titles: Record<string, string> = { w: "Whole", a: "Alpha", b: "Beta", leaf: "L [x]" };
    expect(treeMarkdown(["w"], parts, (id) => titles[id]).split("\n")).toEqual([
      "- [Whole](pathiel:w)",
      "  - [Alpha](pathiel:a)",
      "    - [L \\[x\\]](pathiel:leaf)",
      // A loop in the links ends where it would repeat.
      "      - [Whole](pathiel:w)",
      "  - [Beta](pathiel:b)",
    ]);
  });

  it("shows a linked concept's parts from the library, level by level", async () => {
    const { container } = renderDoc([
      ":::tree[parts] What it is made of",
      "[Matrix differentiation](pathiel:sample:whole)",
      ":::",
    ]);
    // What the author wrote stands until the parts arrive.
    expect(screen.getByText("Matrix differentiation")).toBeTruthy();
    await screen.findByRole("link", { name: "Product [rule]", expanded: false });
    const labels = (selector: string) =>
      [...container.querySelectorAll(selector)].map((a) => a.textContent);
    expect(labels(".block-tree-body > ul > li > .preview > a")).toEqual(["Matrix differentiation"]);
    expect(labels(".block-tree-body > ul > li > ul > li > .preview > a")).toEqual([
      "Differentials",
      "Jacobians",
    ]);
    expect(labels(".block-tree-body > ul > li > ul > li > ul > li a")).toEqual(["Product [rule]"]);
    // A part_of link that points away from the root adds nothing above it.
    expect(container.querySelectorAll(".block-tree-body > ul > li")).toHaveLength(1);
  });
});

describe("annotated equations", () => {
  const EQUATION = [
    ":::annotate Cross-entropy splits in two",
    "$$\\term{1}{H(P,Q)}=\\term{2}{H(P)}+\\term{3}{D_{\\mathrm{KL}}(P\\,\\|\\,Q)}$$",
    "",
    "1. $H(P,Q)$ is the cross-entropy.",
    "2. $H(P)$ is the entropy of $P$.",
    "3. The divergence is the extra cost.",
    ":::",
  ];

  it("marks each term of the formula and lists its explanation", () => {
    const { container } = renderDoc(EQUATION);
    const terms = [...container.querySelectorAll(".annotate .katex-display [data-term]")];
    expect(terms.map((t) => t.getAttribute("data-term"))).toEqual(["1", "2", "3"]);
    expect(container.querySelector(".annotate-title")?.textContent).toBe(
      "Cross-entropy splits in two"
    );
    const lines = [...container.querySelectorAll(".annotate-body > ol > li")];
    expect(lines).toHaveLength(3);
    expect(lines.every((line) => line.getAttribute("tabindex") === "0")).toBe(true);
  });

  it("picks out a term and its explanation together, from either side", () => {
    const { container } = renderDoc(EQUATION);
    const block = container.querySelector(".annotate") as HTMLElement;
    const lines = [...container.querySelectorAll(".annotate-body > ol > li")];
    expect(block.dataset.active).toBeUndefined();
    fireEvent.pointerOver(container.querySelector('[data-term="2"] *') as Element);
    expect(block.dataset.active).toBe("2");
    fireEvent.pointerOver(lines[2].querySelector("p") ?? lines[2]);
    expect(block.dataset.active).toBe("3");
    fireEvent.pointerLeave(container.querySelector(".annotate-body") as Element);
    expect(block.dataset.active).toBeUndefined();
    fireEvent.focusIn(lines[0]);
    expect(block.dataset.active).toBe("1");
    fireEvent.focusOut(lines[0]);
    // A tap holds the pair until it is tapped again.
    fireEvent.click(lines[1]);
    expect(block.dataset.active).toBe("2");
    fireEvent.click(lines[1]);
    expect(block.dataset.active).toBeUndefined();
  });

  it("keeps a formula's own macro definitions out of other formulas", () => {
    const { container } = renderDoc(["$$\\gdef\\term#1#2{#2}\\term{1}{x}$$", "", ...EQUATION]);
    expect(container.querySelectorAll(".annotate [data-term]")).toHaveLength(3);
  });

  it("trusts a formula to set nothing but the term marker", () => {
    const { container } = renderDoc([
      "$$\\htmlData{evil=1}{x}+\\htmlClass{reveal-bar}{y}+\\href{javascript:alert(1)}{z}$$",
    ]);
    expect(container.querySelector("[data-evil], .katex .reveal-bar, .katex a")).toBeNull();
  });
});
