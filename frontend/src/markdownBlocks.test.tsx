import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CASES from "./markdownBlocks.fixtures.json";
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
