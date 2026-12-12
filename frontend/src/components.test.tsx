import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { ContentRow, ErrorMessage, PageHeading, UnderstandingRow } from "./components";
import type { Summary, Understanding } from "./types";

const SAMPLE_TOPIC: Pick<Summary, "id" | "kind" | "title" | "summary"> = {
  id: "dl:moe",
  kind: "topic",
  title: "Mixture of Experts",
  summary: "Conditional computation",
};

const SAMPLE_UNDERSTANDING: Understanding = {
  target_id: "dl:moe",
  title: "Mixture of Experts",
  dimension: "derivation",
  state: "demonstrated",
  detail: "Derived auxiliary loss gradient.",
  last_evidence: "2026-12-12T00:00:00Z",
};

describe("core UI components", () => {
  it("renders PageHeading and ErrorMessage", () => {
    render(
      <>
        <PageHeading eyebrow="Curriculum" title="Deep learning" description="Graduate path" />
        <ErrorMessage error="Something failed" />
      </>
    );
    expect(screen.getByRole("heading", { name: "Deep learning" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Something failed");
  });

  it("links ContentRow and renders UnderstandingRow state", () => {
    render(
      <MemoryRouter>
        <ContentRow item={SAMPLE_TOPIC} />
        <UnderstandingRow item={SAMPLE_UNDERSTANDING} />
      </MemoryRouter>
    );
    expect(screen.getByText("Conditional computation")).toBeTruthy();
    expect(screen.getByText("Demonstrated")).toBeTruthy();
  });
});
