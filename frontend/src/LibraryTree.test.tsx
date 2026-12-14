import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { forgetFolds } from "./folds";
import { KnowledgePage } from "./Knowledge";
import { invalidateLibrary, searchAll } from "./library";
import { LibraryTree } from "./LibraryTree";
import type { ContentKind, PathDetail, Summary, TopicData } from "./types";

type Call = { name: string; args: Record<string, unknown> };
type Routes = Record<string, (args: Record<string, unknown>) => unknown>;

/** Answer API requests by operation name and record what was asked. */
function stubApi(routes: Routes): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const name = url.split("/").at(-1) ?? "";
      const args = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      calls.push({ name, args });
      return new Response(JSON.stringify(routes[name]?.(args) ?? []), {
        headers: { "content-type": "application/json" },
      });
    })
  );
  return calls;
}

function item(id: string, kind: ContentKind, title: string, pkg = "sample"): Summary {
  return { id, package_id: pkg, kind, title, summary: "", revision: 1 };
}

function library(): Summary[] {
  return [
    item("s:path", "path", "Methods path"),
    item("s:alpha", "topic", "Alpha topic"),
    item("s:beta", "topic", "Beta topic"),
    item("s:lesson", "lesson", "Opening lesson"),
    item("s:idea", "concept", "Key idea"),
    item("s:source", "resource", "Field guide"),
    item("s:quiz", "assessment", "Topic check"),
    item("s:stray", "widget", "Loose widget"),
    item("o:topic", "topic", "Elsewhere", "other-notes"),
  ];
}

function topic(data: Partial<TopicData>): TopicData {
  return {
    type: "topic",
    depth: "core",
    objectives: [],
    materials: [],
    assessments: [],
    resources: [],
    ...data,
  };
}

/** Beta is studied first; Alpha is a branch. Beta lists a lesson, a concept, a source and a check. */
function path(): PathDetail {
  const beta = topic({
    materials: ["s:lesson"],
    objectives: [{ id: "o", text: "Goal", concept_ids: ["s:idea"] }],
    resources: [{ resource_id: "s:source", purpose: "", core: true }],
    assessments: ["s:quiz"],
  });
  return {
    revision: 1,
    document: {
      id: "s:path",
      title: "Methods path",
      summary: "",
      body: "",
      tags: [],
      links: [],
      data: {
        type: "path",
        goal: "",
        primary: ["s:beta"],
        branches: [{ id: "b", title: "Side", description: "", topics: ["s:alpha"] }],
      },
    },
    topics: [
      { id: "s:alpha", title: "Alpha topic", summary: "", data: topic({}) },
      { id: "s:beta", title: "Beta topic", summary: "", data: beta },
    ],
    pointer_titles: {},
    personal_branches: [],
    activity: [],
  };
}

function open(label: string) {
  const node = screen.getByText(label).closest("details");
  node!.open = true;
  fireEvent(node!, new Event("toggle"));
}

function renderTree(kind: ContentKind | "" = "") {
  return render(
    <MemoryRouter>
      <LibraryTree items={library()} kind={kind} />
    </MemoryRouter>
  );
}

let calls: Call[] = [];

beforeEach(() => {
  invalidateLibrary();
  forgetFolds();
  calls = stubApi({
    packages: () => [
      { id: "sample", title: "Sample collection", version: "1" },
      { id: "other-notes", title: "other-notes", version: "1" },
    ],
    get_path: path,
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("reads the whole index, a page at a time", async () => {
  const pages = [200, 3];
  const asked = stubApi({
    search: ({ offset }) =>
      Array.from({ length: pages.shift() ?? 0 }, (_, i) =>
        item(`i:${Number(offset) + i}`, "concept", "Item")
      ),
  });
  expect((await searchAll({ tag: "x" })).length).toBe(203);
  expect(asked.map((c) => c.args)).toEqual([
    { tag: "x", offset: 0 },
    { tag: "x", offset: 200 },
  ]);
});

it("stops reading when a full page brings nothing new", async () => {
  const same = Array.from({ length: 200 }, (_, i) => item(`i:${i}`, "concept", "Item"));
  const asked = stubApi({ search: () => same });
  expect((await searchAll()).length).toBe(200);
  expect(asked.length).toBe(2);
});

function entries(url: string) {
  return [url];
}

function renderPage(url: string) {
  return render(
    <MemoryRouter initialEntries={entries(url)}>
      <KnowledgePage />
    </MemoryRouter>
  );
}

it("browses the index as a tree and lists what a search finds", async () => {
  calls = stubApi({
    search: ({ query }) => (query ? [item("s:lesson", "lesson", "Opening lesson")] : library()),
  });
  const browse = renderPage("/knowledge");
  expect(await screen.findByText("Methods path")).toBeTruthy();
  expect(browse.container.querySelectorAll(".tree-collection").length).toBe(2);
  expect(screen.getByRole("button", { name: "All 9" })).toBeTruthy();
  browse.unmount();

  const search = renderPage("/knowledge?q=opening");
  expect(await screen.findByText("Opening lesson")).toBeTruthy();
  expect(search.container.querySelector(".tree")).toBeNull();
  expect(calls.at(-1)?.args).toEqual({ query: "opening", tag: null, offset: 0 });
});

it("opens as closed collections that say what they hold", async () => {
  renderTree();
  expect(await screen.findByText("Sample collection")).toBeTruthy();
  // A collection published without a name of its own is named from its identifier.
  expect(screen.getByText("Other notes")).toBeTruthy();
  expect(
    screen.getByText("2 topics · 1 lesson · 1 concept · 1 widget · 1 source · 1 assessment")
  ).toBeTruthy();
  expect(screen.queryByText("Beta topic")).toBeNull();
  expect(calls.some((c) => c.name === "get_path")).toBe(false);
});

it("lists a collection's topics in study order and what each topic holds", async () => {
  const { container } = renderTree();
  open("Methods path");
  const first = await screen.findByText("Beta topic");
  const topics = [...container.querySelectorAll(".tree-path .tree-text a")];
  expect(topics.map((a) => a.textContent)).toEqual(["Beta topic", "Alpha topic"]);
  expect(first.getAttribute("href")).toBe("/knowledge/s%3Abeta?path=s%3Apath");
  expect(screen.getByText("Core · 1 lesson · 1 concept · 1 source · 1 assessment")).toBeTruthy();
  expect(screen.queryByText("Opening lesson")).toBeNull();

  open("Beta topic");
  const shown = ["Opening lesson", "Key idea", "Field guide", "Topic check"];
  expect(shown.map((t) => screen.getByText(t).getAttribute("href"))).toEqual([
    "/knowledge/s%3Alesson",
    "/knowledge/s%3Aidea",
    "/knowledge/s%3Asource",
    "/knowledge/s%3Aquiz",
  ]);
});

it("keeps what no topic lists reachable under its collection", async () => {
  renderTree();
  open("Methods path");
  await screen.findByText("Beta topic");
  expect(screen.queryByText("Loose widget")).toBeNull();
  open("Not listed under a topic");
  expect(screen.getByText("Loose widget").getAttribute("href")).toBe("/knowledge/s%3Astray");
});

it("narrows each collection to one kind without loading its path", () => {
  const { container } = renderTree("topic");
  expect(container.querySelectorAll(".tree-collection").length).toBe(2);
  open("Methods path");
  expect(screen.getByText("Alpha topic")).toBeTruthy();
  expect(screen.queryByText("Opening lesson")).toBeNull();
  expect(calls.some((c) => c.name === "get_path")).toBe(false);
});

it("opens a kind that only one collection holds", () => {
  const { container } = renderTree("lesson");
  expect(container.querySelectorAll(".tree-collection[open]").length).toBe(1);
  expect(screen.getByText("Opening lesson")).toBeTruthy();
});
