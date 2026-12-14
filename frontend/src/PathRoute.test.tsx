import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it } from "vitest";
import { PathAbout } from "./Curriculum";
import { forgetFolds } from "./folds";
import { splitSections } from "./markdownBlocks";
import { PathRoute } from "./PathRoute";
import type { Branch, PathDetail } from "./types";

beforeEach(forgetFolds);
afterEach(cleanup);

const TOPICS = ["Alpha", "Side one", "Side two", "Other side", "Gamma"];

function branch(id: string, title: string, topics: string[]): Branch {
  return {
    id,
    title,
    description: `About ${title}`,
    from_topic: "t:alpha",
    rejoin_topic: "t:gamma",
    topics,
  };
}

function detail(extra: Partial<PathDetail> = {}): PathDetail {
  return {
    revision: 1,
    document: {
      id: "t:path",
      title: "Methods",
      summary: "",
      body: "",
      tags: [],
      links: [],
      data: {
        type: "path",
        goal: "",
        primary: ["t:alpha", "t:gamma"],
        branches: [
          branch("first", "First branch", ["t:side-one", "t:side-two"]),
          branch("second", "Second branch", ["t:other-side"]),
        ],
      },
    },
    topics: TOPICS.map((title) => ({
      id: `t:${title.toLowerCase().replace(" ", "-")}`,
      title,
      summary: "",
      data: {
        type: "topic",
        depth: "",
        objectives: [],
        materials: [],
        assessments: [],
        resources: [],
      },
    })),
    pointer_titles: {},
    personal_branches: [],
    activity: [],
    ...extra,
  };
}

function renderRoute(path: PathDetail) {
  return render(
    <MemoryRouter>
      <PathRoute detail={path} next="t:alpha" />
    </MemoryRouter>
  );
}

function openBranches(container: HTMLElement) {
  return [...container.querySelectorAll<HTMLDetailsElement>(".branch > details")].map(
    (d) => d.open
  );
}

it("shows the core route with each branch closed and summarised", () => {
  const { container } = renderRoute(detail());
  expect(openBranches(container)).toEqual([false, false]);
  expect(screen.getByText("2 topics · rejoins at Gamma")).toBeTruthy();
  expect(screen.getByText("1 topic · rejoins at Gamma")).toBeTruthy();
  expect(screen.getByText("About First branch")).toBeTruthy();
  // Branch topics stay in the page, so find-in-page and links still reach them.
  expect(screen.getByText("Side one").getAttribute("href")).toBe(
    "/knowledge/t%3Aside-one?path=t%3Apath"
  );

  fireEvent.click(screen.getByRole("button", { name: "Expand branches" }));
  expect(openBranches(container)).toEqual([true, true]);
  fireEvent.click(screen.getByRole("button", { name: "Collapse branches" }));
  expect(openBranches(container)).toEqual([false, false]);
});

it("opens a branch the reader has started, and their own branches", () => {
  const started = detail({
    activity: [{ item_id: "t:side-one", event: "completed", occurred_at: "2026-01-01" }],
    personal_branches: [branch("mine", "My detour", ["t:other-side"])],
  });
  const { container } = renderRoute(started);
  expect(openBranches(container)).toEqual([true, false, true]);
  expect(screen.getByText("2 topics · 1 studied · rejoins at Gamma")).toBeTruthy();
  expect(screen.getByText("Your branch")).toBeTruthy();
});

it("keeps the branches a reader opened when they return to the path", () => {
  const first = renderRoute(detail());
  const second = first.container.querySelectorAll<HTMLDetailsElement>(".branch > details")[1];
  second.open = true;
  fireEvent(second, new Event("toggle"));
  first.unmount();
  expect(openBranches(renderRoute(detail()).container)).toEqual([false, true]);
});

const BODY = [
  "Opening words.",
  "",
  "## Where to **start**",
  "Begin [here](/knowledge/a).",
  "",
  "```md",
  "## not a heading",
  "```",
  "",
  "## Core sequence",
  "Then [this](/knowledge/b).",
].join("\n");

it("splits prose at its second-level headings, outside code", () => {
  const { lead, sections } = splitSections(BODY);
  expect(lead).toBe("Opening words.");
  expect(sections.map((s) => s.title)).toEqual(["Where to start", "Core sequence"]);
  expect(sections[0].content).toContain("## not a heading");
  expect(splitSections("Just prose.")).toEqual({ lead: "Just prose.", sections: [] });
});

function renderAbout(body: string) {
  return render(
    <MemoryRouter>
      <PathAbout body={body} />
    </MemoryRouter>
  );
}

it("folds a path's text under its headings", () => {
  const { container } = renderAbout(BODY);
  expect(screen.getByText("Opening words.")).toBeTruthy();
  const folds = [...container.querySelectorAll<HTMLDetailsElement>("details.fold")];
  expect(folds.map((f) => f.querySelector("summary")?.textContent)).toEqual([
    "Where to start",
    "Core sequence",
  ]);
  expect(folds.map((f) => f.open)).toEqual([false, false]);
  expect(screen.getByText("this").getAttribute("href")).toBe("/knowledge/b");
});

it("opens the first section of a text that has no lead", () => {
  const { container } = renderAbout("## Where to start\nBegin.\n\n## Core sequence\nThen.");
  const folds = [...container.querySelectorAll<HTMLDetailsElement>("details.fold")];
  expect(folds.map((f) => f.open)).toEqual([true, false]);
});

it("keeps every change when several branches toggle at once", () => {
  const { container } = renderRoute(detail());
  const all = [...container.querySelectorAll<HTMLDetailsElement>(".branch > details")];
  fireEvent.click(screen.getByRole("button", { name: "Expand branches" }));
  act(() => {
    for (const branch of all) {
      branch.open = false;
      branch.dispatchEvent(new Event("toggle"));
    }
  });
  expect(openBranches(container)).toEqual([false, false]);
  expect(screen.getByRole("button", { name: "Expand branches" })).toBeTruthy();
});
