import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it } from "vitest";
import { InstructionRoute } from "./InstructionRoute";
import { StudyLinks } from "./InstructionFeedback";
import { alignedMaterials, assessmentScopes, type Instruction, type Owner } from "./instruction";
import type { Document } from "./types";

afterEach(cleanup);

const TOPIC: Owner = {
  id: "t",
  title: "Sample",
  kind: "topic",
  resources: [],
  assessments: ["quiz"],
  objectives: [
    { id: "a", text: "First goal" },
    { id: "b", text: "Next goal" },
  ],
  sections: [
    {
      id: "one",
      title: "First section",
      description: "Purpose",
      objective_ids: ["a", "b"],
      prerequisites: [],
      assessments: ["quiz"],
      materials: [
        { item_id: "first", role: "instruction", required: true, objective_ids: ["a"] },
        {
          item_id: "ref",
          role: "reference",
          required: false,
          lesson_id: "first",
          objective_ids: [],
        },
        { item_id: "second", role: "instruction", required: true, objective_ids: ["b"] },
      ],
    },
    {
      id: "two",
      title: "Next section",
      description: "",
      objective_ids: ["b"],
      prerequisites: ["one"],
      assessments: [],
      materials: [{ item_id: "first", role: "instruction", required: true, objective_ids: [] }],
    },
  ],
};
const DATA: Instruction = {
  owners: [TOPIC],
  items: {
    first: { title: "First lesson", kind: "lesson", assessments: [] },
    second: { title: "Next lesson", kind: "lesson", assessments: [] },
    ref: { title: "Reference", kind: "term", assessments: [] },
    quiz: { title: "Check", kind: "assessment", assessments: [] },
  },
  activity: [{ item_id: "first", event: "completed", occurred_at: "2026-01-01" }],
  understanding: [],
};

function routeFixture(id: string, section: string) {
  const doc: Document = {
    id,
    title: id,
    summary: "",
    body: "",
    links: [],
    tags: [],
    data: { type: "lesson" },
  };
  const entries = ["/knowledge/" + id + "?topic=t&section=" + section + "&path=p"];
  return { doc, entries };
}

function show(id: string, section: string) {
  const { doc, entries } = routeFixture(id, section);
  return render(
    <MemoryRouter initialEntries={entries}>
      <InstructionRoute doc={doc} data={DATA}>
        Body
      </InstructionRoute>
    </MemoryRouter>
  );
}

it("narrows objective links by both topic and local objective and inherits a lesson's alignment", () => {
  expect(alignedMaterials(DATA, "other", "a")).toEqual([]);
  expect(alignedMaterials(DATA, "t", "b").map((p) => p.material.item_id)).toEqual([
    "second",
    "first",
  ]);
  render(
    <MemoryRouter>
      <StudyLinks data={DATA} id="t" objective="a" />
    </MemoryRouter>
  );
  expect(screen.getByText("First lesson")).toBeTruthy();
  expect(screen.getByText("Reference")).toBeTruthy();
  expect(screen.queryByText("Next lesson")).toBeNull();
  expect(screen.queryByText("Next section")).toBeNull();
});

it("connects a direct term gap only to its associated lesson", () => {
  render(
    <MemoryRouter>
      <StudyLinks data={DATA} id="ref" />
    </MemoryRouter>
  );
  expect(screen.getByText("First lesson")).toBeTruthy();
  expect(screen.queryByText("Next lesson")).toBeNull();
});

it("keeps support in a new tab and preserves the path across steps without implying mastery", () => {
  show("first", "one");
  expect(screen.getByRole("link", { name: /Reference/ }).getAttribute("target")).toBe("_blank");
  expect(screen.getByText("Not assessed")).toBeTruthy();
  expect(screen.getByRole("link", { name: /Next lesson/ }).getAttribute("href")).toBe(
    "/knowledge/second?topic=t&section=one&path=p"
  );
});

it("uses the selected placement of a reused lesson for goals and previous steps", () => {
  show("first", "two");
  expect(screen.getByText("Next goal")).toBeTruthy();
  expect(screen.queryByText("First goal")).toBeNull();
  expect(screen.queryByText("Reference")).toBeNull();
  expect(screen.getByText("Previous")).toBeTruthy();
});

it("resolves scope at every level without assigning an assessment to only one owner", () => {
  const lesson: Owner = { ...TOPIC, id: "first", kind: "lesson", sections: [] };
  const path: Owner = { ...lesson, id: "p", kind: "path" };
  const scopes = assessmentScopes({ ...DATA, owners: [TOPIC, lesson, path] }, "quiz");
  expect(scopes.map((s) => s.href)).toEqual([
    "/knowledge/t#section-one",
    "/knowledge/t",
    "/knowledge/first",
    "/paths/p",
  ]);
});
