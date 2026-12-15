import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { Markdown } from "./MarkdownView";

afterEach(cleanup);

function renderDoc(lines: string[]) {
  return render(
    <MemoryRouter>
      <Markdown>{lines.join("\n")}</Markdown>
    </MemoryRouter>
  );
}

describe("asides", () => {
  it("labels an aside by its kind and reads an unmarked one as a note", () => {
    const { container } = renderDoc([
      ":::aside[intuition] Why it works",
      "Think of a ball rolling downhill.",
      ":::",
      ":::aside[caveat]",
      "Only for $\\eta$ small enough.",
      ":::",
      ":::aside",
      "Plain.",
      ":::",
    ]);
    const asides = [...container.querySelectorAll("aside")];
    expect(asides.map((a) => a.className)).toEqual([
      "aside aside-intuition",
      "aside aside-caveat",
      "aside aside-note",
    ]);
    expect(asides[0].querySelector(".aside-head")?.textContent).toBe("IntuitionWhy it works");
    expect(asides[1].querySelector(".aside-head")?.textContent).toBe("Caveat");
    expect(asides[1].querySelector(".katex")).not.toBeNull();
    expect(asides[2].querySelector(".aside-label")?.textContent).toBe("Note");
  });
});

describe("columns and comparison panels", () => {
  const SIDE_BY_SIDE = [
    ":::columns",
    ":::column Formal",
    ":::definition Slope",
    "$m=\\Delta y/\\Delta x$",
    ":::",
    ":::",
    ":::column",
    "The picture.",
    ":::",
    ":::",
  ];

  it("lays columns out as siblings, each holding its own content", () => {
    const { container } = renderDoc(SIDE_BY_SIDE);
    const columns = [...container.querySelectorAll(".columns > .column")];
    expect(columns).toHaveLength(2);
    expect(columns[0].querySelector(".column-title")?.textContent).toBe("Formal");
    expect(columns[0].querySelector(".definition .katex")).not.toBeNull();
    expect(columns[1].querySelector(".column-title")).toBeNull();
    expect(columns[1].textContent).toBe("The picture.");
  });

  it("shows titled panels under the comparison's own title", () => {
    const { container } = renderDoc([
      ":::compare Batch against stochastic",
      ":::panel Batch",
      "One exact step.",
      ":::",
      ":::panel Stochastic",
      "Many noisy steps.",
      ":::",
      ":::",
    ]);
    expect(container.querySelector(".compare-title")?.textContent).toBe("Batch against stochastic");
    const panels = [...container.querySelectorAll(".compare-panels > .panel")];
    expect(panels.map((p) => p.querySelector(".panel-title")?.textContent)).toEqual([
      "Batch",
      "Stochastic",
    ]);
    expect(panels[1].querySelector(".panel-body")?.textContent).toBe("Many noisy steps.");
  });

  it("still shows text written loose inside a container", () => {
    const { container } = renderDoc([
      ":::columns",
      "Loose words.",
      ":::column",
      "A.",
      ":::",
      ":::",
    ]);
    expect(screen.getByText("Loose words.")).toBeTruthy();
    expect(container.querySelectorAll(".columns > .column")).toHaveLength(1);
    expect(container.querySelector(".columns")?.textContent).toBe("A.");
  });
});

const STEPS = [
  ":::steps Deriving the update",
  ":::step Start",
  "Write the loss.",
  ":::",
  ":::step Differentiate",
  "Take $f'(x)$.",
  ":::",
  ":::step",
  "Step against it.",
  ":::",
  ":::",
];

describe("stepped sequences", () => {
  const position = () => screen.getByText(/^Step \d of \d$/).textContent;
  const shown = (container: HTMLElement) =>
    [...container.querySelectorAll(".steps-body .step")].map((s) => s.textContent);

  it("shows one step at a time and moves by button", () => {
    const { container } = renderDoc(STEPS);
    expect(container.querySelector(".steps-title")?.textContent).toBe("Deriving the update");
    expect(position()).toBe("Step 1 of 3");
    expect(shown(container)).toEqual(["StartWrite the loss."]);
    const previous = screen.getByRole("button", { name: "Previous" });
    const next = screen.getByRole("button", { name: "Next" });
    expect(previous.getAttribute("aria-disabled")).toBe("true");

    fireEvent.click(previous);
    expect(position()).toBe("Step 1 of 3");
    fireEvent.click(next);
    expect(position()).toBe("Step 2 of 3");
    expect(container.querySelector(".steps-body .katex")).not.toBeNull();
    fireEvent.click(next);
    fireEvent.click(next);
    expect(position()).toBe("Step 3 of 3");
    expect(shown(container)).toEqual(["Step against it."]);
    expect(next.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(previous);
    expect(position()).toBe("Step 2 of 3");
  });

  it("moves with the arrow keys, from either button and at either end", () => {
    renderDoc(STEPS);
    const next = screen.getByRole("button", { name: "Next" });
    fireEvent.keyDown(next, { key: "ArrowRight" });
    fireEvent.keyDown(next, { key: "ArrowRight" });
    fireEvent.keyDown(next, { key: "ArrowRight" });
    expect(position()).toBe("Step 3 of 3");
    fireEvent.keyDown(screen.getByRole("button", { name: "Previous" }), { key: "ArrowLeft" });
    expect(position()).toBe("Step 2 of 3");
  });

  it("shows every step on request and returns to the step it was on", () => {
    const { container } = renderDoc(STEPS);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Show all steps" }));
    expect(shown(container)).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "One step at a time" }));
    expect(position()).toBe("Step 2 of 3");
  });

  it("keeps two sequences in one document apart", () => {
    const { container } = renderDoc([...STEPS, "", ...STEPS]);
    const [first, second] = [...container.querySelectorAll<HTMLElement>(".steps")];
    fireEvent.click(within(second).getByRole("button", { name: "Next" }));
    expect(within(first).getByText(/^Step \d of \d$/).textContent).toBe("Step 1 of 3");
    expect(within(second).getByText(/^Step \d of \d$/).textContent).toBe("Step 2 of 3");
  });
});

describe("reveals that follow one another", () => {
  it("are joined into one list, and a lone reveal stands by itself", () => {
    const { container } = renderDoc([
      ":::reveal Intuition",
      "A.",
      ":::",
      "",
      ":::reveal Formal derivation",
      "B.",
      ":::",
      ":::reveal Worked example",
      "C.",
      ":::",
      "",
      "A paragraph between.",
      "",
      ":::reveal Alone",
      "D.",
      ":::",
    ]);
    const groups = [...container.querySelectorAll(".reveal-group")];
    expect(groups).toHaveLength(1);
    expect([...groups[0].querySelectorAll(".reveal-toggle")].map((b) => b.textContent)).toEqual([
      "Intuition",
      "Formal derivation",
      "Worked example",
    ]);
    const alone = screen.getByRole("button", { name: "Alone" });
    expect(alone.closest(".reveal-group")).toBeNull();
    // Each still opens by itself, and the bar still opens them all.
    fireEvent.click(screen.getByRole("button", { name: "Formal derivation" }));
    expect(screen.getByText("B.")).toBeTruthy();
    expect(screen.queryByText("A.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show all sections" }));
    expect(screen.getByText("A.")).toBeTruthy();
    expect(screen.getByText("D.")).toBeTruthy();
  });
});
