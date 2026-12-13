import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it } from "vitest";
import { BeyondPath, LearningOutcomes } from "./PathScope";
import type { PathDetail, PathData } from "./types";

afterEach(cleanup);

function pathDetail(scope: Partial<PathData>): PathDetail {
  return {
    revision: 1,
    document: {
      id: "sample:path",
      title: "Methods",
      summary: "",
      body: "",
      tags: [],
      links: [],
      data: {
        type: "path",
        goal: "Compare methods",
        primary: ["sample:a"],
        branches: [],
        ...scope,
      },
    },
    topics: [
      {
        id: "sample:a",
        title: "First method",
        summary: "",
        data: {
          type: "topic",
          depth: "",
          objectives: [],
          materials: [],
          assessments: [],
          resources: [],
        },
      },
    ],
    pointer_titles: { "sample:r": "Further study" },
    personal_branches: [],
    activity: [],
  };
}

function renderScope(scope: Partial<PathData>) {
  const detail = pathDetail(scope);
  return render(
    <MemoryRouter>
      <LearningOutcomes path={detail.document.data} />
      <BeyondPath detail={detail} />
    </MemoryRouter>
  );
}

it("leaves the page unchanged when the path has no recorded scope", () => {
  expect(renderScope({}).container.childElementCount).toBe(0);
});

it("shows outcomes and keeps further reading separate from the related topic", () => {
  renderScope({
    outcomes: [{ id: "compare", text: "Choose between methods." }],
    exclusions: [
      {
        id: "history",
        title: "History",
        reason: "The comparison is independent of chronology.",
        near: "sample:a",
        pointers: ["sample:r"],
      },
      { id: "tools", title: "Tools", reason: "The comparison is conceptual.", pointers: [] },
    ],
  });
  expect(screen.getByText("Choose between methods.")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Beyond this path" })).toBeTruthy();
  expect(screen.getByText("The comparison is conceptual.")).toBeTruthy();
  expect(screen.getByRole("link", { name: "First method" }).getAttribute("href")).toBe(
    "/knowledge/sample%3Aa?path=sample%3Apath"
  );
  expect(screen.getByRole("link", { name: "Further study" }).getAttribute("href")).toBe(
    "/knowledge/sample%3Ar"
  );
});
