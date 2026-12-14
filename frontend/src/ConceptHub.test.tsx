import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it } from "vitest";
import { ConceptHub, ConceptRemediation } from "./ConceptHub";
import type { Instruction } from "./instruction";

afterEach(cleanup);
const DATA: Instruction = {
  activity: [],
  understanding: [
    {
      target_id: "c",
      dimension: "application",
      state: "demonstrated",
      last_evidence: "2026-01-02",
    },
  ],
  owners: [
    {
      id: "t",
      title: "Topic",
      kind: "topic",
      assessments: [],
      resources: [],
      sections: [],
      objectives: [
        { id: "same", text: "First objective", concept_ids: ["c"] },
        { id: "other", text: "Other objective", concept_ids: ["d"] },
      ],
    },
  ],
  items: {
    c: { kind: "concept", title: "Whole", assessments: [] },
    d: { kind: "concept", title: "Part", assessments: [] },
    l: { kind: "lesson", title: "First lesson", assessments: [] },
    x: { kind: "worked_example", title: "Example", assessments: [] },
    r: { kind: "resource", title: "Course", assessments: [] },
    a: { kind: "assessment", title: "Check", assessments: [] },
  },
  concept_links: [
    { relation: "part_of", source_id: "d", target_id: "c" },
    { relation: "teaches", source_id: "l", target_id: "c" },
    { relation: "demonstrates", source_id: "x", target_id: "d" },
    { relation: "covers", source_id: "r", target_id: "c", locator: "Chapter 4" },
    {
      relation: "covers",
      source_id: "r",
      target_id: "c",
      start_seconds: 72,
      end_seconds: 118,
      explanation: "Key segment",
    },
  ],
  practice: [{ concept_id: "c", assessment_id: "a" }],
};

it("shows the direction of decomposition, practice, direct evidence and each individual passage", () => {
  render(
    <MemoryRouter>
      <ConceptHub id="c" data={DATA} />
    </MemoryRouter>
  );
  expect(screen.getByText("Constituent concepts")).toBeTruthy();
  expect(screen.getByText("Demonstrated")).toBeTruthy();
  expect(screen.getByText("Check").getAttribute("href")).toBe("/knowledge/a");
  expect(screen.getByText("Chapter 4")).toBeTruthy();
  expect(screen.getByText("Key segment")).toBeTruthy();
  expect(screen.getByText("1:12–1:58").getAttribute("href")).toBe("/knowledge/r?start=72&end=118");
  expect(screen.queryByText("Example")).toBeNull();
});

it("limits remediation to concepts of the assessed objective", () => {
  render(
    <MemoryRouter>
      <ConceptRemediation data={DATA} id="t" objective="same" />
    </MemoryRouter>
  );
  expect(screen.getByText("Whole")).toBeTruthy();
  expect(screen.getByText("First lesson")).toBeTruthy();
  expect(screen.queryByText("Example")).toBeNull();
});

it("follows a concept target without requiring an objective or section", () => {
  render(
    <MemoryRouter>
      <ConceptRemediation data={DATA} id="d" />
    </MemoryRouter>
  );
  expect(screen.getByText("Example")).toBeTruthy();
  expect(screen.queryByText("First lesson")).toBeNull();
});
