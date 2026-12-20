import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it } from "vitest";
import { ContentAside } from "./ContentAside";
import { Objectives } from "./ContentSections";
import { InstructionRoute } from "./InstructionRoute";
import type { Instruction, Owner } from "./instruction";
import type { Context, Document, TopicData } from "./types";

afterEach(cleanup);
// jsdom has no layout, so following a section link has nowhere to scroll.
Element.prototype.scrollIntoView = () => undefined;

/** Two sections with one required lesson each; the first lesson is already studied. */
function topic(id: string): Owner {
  return {
    id,
    title: "Sample",
    kind: "topic",
    resources: [],
    assessments: [],
    objectives: [
      { id: "a", text: "First goal", concept_ids: ["idea"] },
      { id: "b", text: "Next goal" },
      { id: "c", text: "Unplaced goal", concept_ids: ["idea"] },
    ],
    sections: [
      {
        id: "one",
        title: "First section",
        description: "Why the first section exists",
        objective_ids: ["a"],
        prerequisites: [],
        assessments: [],
        materials: [
          { item_id: "first", role: "instruction", required: true, objective_ids: ["a"] },
          { item_id: "ref", role: "reference", required: false, objective_ids: [] },
        ],
      },
      {
        id: "two",
        title: "Next section",
        description: "",
        objective_ids: ["b"],
        prerequisites: ["one"],
        assessments: ["quiz"],
        materials: [
          { item_id: "second", role: "instruction", required: true, objective_ids: ["b"] },
        ],
      },
    ],
  };
}

function instruction(owner: Owner): Instruction {
  return {
    owners: [owner],
    items: {
      first: { title: "First lesson", kind: "lesson", assessments: [] },
      second: { title: "Next lesson", kind: "lesson", assessments: [] },
      ref: { title: "Reference", kind: "term", assessments: [] },
      idea: { title: "An idea", kind: "concept", assessments: [] },
      quiz: { title: "Check", kind: "assessment", assessments: [] },
    },
    activity: [{ item_id: "first", event: "completed", occurred_at: "2026-01-01" }],
    understanding: [],
  };
}

function topicData(owner: Owner): TopicData {
  return {
    type: "topic",
    objectives: owner.objectives,
    materials: [],
    resources: [],
    assessments: [],
    depth: "core",
    sections: owner.sections,
  };
}

function topicFixture(id: string, hash: string) {
  const owner = topic(id);
  const doc: Document = {
    id,
    title: "Sample",
    summary: "",
    body: "",
    links: [],
    tags: [],
    data: topicData(owner),
  };
  return { doc, data: instruction(owner), entries: ["/knowledge/" + id + "?path=p" + hash] };
}

function showTopic(id: string, hash = "") {
  const { doc, data, entries } = topicFixture(id, hash);
  return render(
    <MemoryRouter initialEntries={entries}>
      <InstructionRoute doc={doc} data={data}>
        <p>Overview</p>
      </InstructionRoute>
    </MemoryRouter>
  );
}

function openSections(container: HTMLElement) {
  return [...container.querySelectorAll<HTMLDetailsElement>("details.study-section")].map(
    (d) => d.open
  );
}

it("opens the first unfinished section and offers its lesson before the overview", () => {
  const { container } = showTopic("unfinished");
  expect(openSections(container)).toEqual([false, true]);
  const next = screen.getByRole("link", { name: /Continue/ });
  expect(next.getAttribute("href")).toBe("/knowledge/second?topic=unfinished&section=two&path=p");
  expect(screen.getByText(/Lesson 2 of 2/)).toBeTruthy();
  expect(
    next.compareDocumentPosition(screen.getByText("Overview")) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
});

it("places lessons ahead of back-seat objectives, concepts, and supporting material", () => {
  const { container } = showTopic("contents");
  expect(screen.getByText("Why the first section exists")).toBeTruthy();
  expect(screen.getByText("1 lesson · 1 supporting item")).toBeTruthy();
  expect(screen.getByText("1 lesson · 1 assessment")).toBeTruthy();
  const folds = [...container.querySelectorAll("details.fold")].map(
    (d) => d.querySelector("summary")?.textContent
  );
  expect(folds).toEqual([
    "Objectives & concepts1",
    "Concepts1",
    "Supporting material1",
    "Objectives & concepts1",
  ]);
  expect(container.querySelectorAll("details.fold[open]").length).toBe(0);
  const nextLessonLink = screen.getByRole("link", { name: "Next lesson" });
  const nextGoal = screen.getByText("Next goal");
  expect(
    nextLessonLink.compareDocumentPosition(nextGoal) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  expect(screen.getByRole("link", { name: "An idea", hidden: true })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Reference", hidden: true })).toBeTruthy();
});

it("opens the section a link points at and every section on request", () => {
  showTopic("linked").unmount();
  const { container } = showTopic("linked", "#section-one");
  expect(openSections(container)).toEqual([true, false]);
  fireEvent.click(screen.getByRole("button", { name: "Expand all" }));
  expect(openSections(container)).toEqual([true, true]);
  fireEvent.click(screen.getByRole("button", { name: "Collapse all" }));
  expect(openSections(container)).toEqual([false, false]);
});

it("reopens what the reader left open when they return to the topic", () => {
  const first = showTopic("revisited");
  const section = first.container.querySelector<HTMLDetailsElement>("#section-one");
  section!.open = true;
  fireEvent(section!, new Event("toggle"));
  expect(openSections(first.container)).toEqual([true, true]);
  first.unmount();
  expect(openSections(showTopic("revisited").container)).toEqual([true, true]);
});

const NOOP = () => undefined;
const CONTEXT = {
  content: { revision: 1, backlinks: [], links: [], guidance_backlinks: [] },
  related: [],
  profile: { understanding: [], evidence: [], activity: [] },
  notes: [],
} as unknown as Context;

it("lists only the objectives no section states", () => {
  const owner = topic("objectives");
  const data = instruction(owner);
  render(
    <MemoryRouter>
      <Objectives ctx={CONTEXT} topic={topicData(owner)} items={data.items} />
    </MemoryRouter>
  );
  expect(screen.getByRole("heading", { name: "Other objectives" })).toBeTruthy();
  expect(screen.getByText("Unplaced goal")).toBeTruthy();
  expect(screen.queryByText("First goal")).toBeNull();
  expect(screen.getByRole("link", { name: "An idea", hidden: true })).toBeTruthy();
});

it("folds a long list of connections in the margin after the first few", () => {
  const backlinks = Array.from({ length: 9 }, (_, i) => ({
    id: "use-" + i,
    kind: "lesson",
    relation: "related",
    title: "Use " + i,
  }));
  const ctx = {
    ...CONTEXT,
    content: {
      ...CONTEXT.content,
      backlinks,
      document: { id: "doc", data: { type: "lesson" } },
    },
  } as unknown as Context;
  const { container } = render(
    <MemoryRouter>
      <ContentAside ctx={ctx} topic={null} onReload={NOOP} />
    </MemoryRouter>
  );
  const fold = container.querySelector("details.fold");
  expect(fold?.querySelector("summary")?.textContent).toBe("4 more");
  expect(fold?.querySelectorAll("a").length).toBe(4);
  expect(container.querySelectorAll(".link-list a").length).toBe(9);
});
