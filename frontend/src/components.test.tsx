import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { ContentRow, ErrorMessage, PageHeading, UnderstandingRow } from "./components";
import { AuthoringPage } from "./Authoring";
import { ContentHeader } from "./ContentHeader";
import { DiagnosticSummary } from "./AssessmentFeedback";
import { SessionsPanel } from "./SessionsPanel";
import type { AttemptDetail, Context, SessionSummary, Summary, Understanding } from "./types";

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
  rationale: "Demonstrated through evaluated derivation.",
  has_conflict: true,
  detail: "Derived auxiliary loss gradient.",
  last_evidence: "2026-12-12T00:00:00Z",
};

const SAMPLE_SESSION: SessionSummary = {
  id: "sess-1",
  title: "MoE Routing Deep Dive",
  summary: "Discussed router collapse and load balancing.",
  source: { kind: "tutor_observation", provider: "Claude" },
  created_at: "2026-12-12T00:00:00Z",
  artifacts: [],
  evidence: [
    {
      id: "ev-1",
      target_id: "dl:moe",
      outcome: "difficulty",
      dimension: "derivation",
      detail: "Confused load-balance term sign.",
    },
  ],
};

const SAMPLE_DIAGNOSTIC: AttemptDetail = {
  attempt: {
    id: "att-1",
    assessment_id: "dl:diag",
    assessment_revision: 1,
    mode: "diagnostic",
    started_at: "2026-12-12T00:00:00Z",
    submitted_at: "2026-12-12T00:10:00Z",
  },
  questions: [
    {
      question: {
        id: "dl:q1",
        title: "Q1",
        summary: "",
        body: "Prompt",
        tags: [],
        links: [],
        data: { type: "question", question_kind: "single_choice", choices: [], targets: [] },
      },
      revision: 1,
      answer: "a",
      evaluation: {
        id: "e1",
        score: 0.0,
        feedback: "Missed.",
        criterion_results: [],
        source: { kind: "deterministic" },
        created_at: "2026-12-12T00:10:00Z",
      },
    },
  ],
};

const SAMPLE_SESSIONS: SessionSummary[] = [SAMPLE_SESSION];
const NOOP = () => undefined;

const SAMPLE_CONTEXT: Context = {
  content: {
    package_id: "deep-learning",
    revision: 2,
    provenance: { kind: "agent_authored", provider: "Claude" },
    document: {
      id: "dl:moe",
      title: "Mixture of Experts",
      summary: "Conditional computation",
      body: "Body",
      tags: ["scaling"],
      links: [],
      data: { type: "concept" },
    },
    links: [],
    backlinks: [],
  },
  related: [],
  profile: { evidence: [], activity: [], understanding: [] },
  notes: [],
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
    expect(screen.getByText("Conflicting")).toBeTruthy();
    expect(screen.getByText("Demonstrated through evaluated derivation.")).toBeTruthy();
  });

  it("renders DiagnosticSummary and SessionsPanel", () => {
    render(
      <MemoryRouter>
        <DiagnosticSummary detail={SAMPLE_DIAGNOSTIC} />
        <SessionsPanel sessions={SAMPLE_SESSIONS} />
      </MemoryRouter>
    );
    expect(screen.getByText(/1 question flagged gaps/i)).toBeTruthy();
    expect(screen.getByText("MoE Routing Deep Dive")).toBeTruthy();
    expect(screen.getByText("Claude")).toBeTruthy();
  });

  it("renders domain authoring tabs and inline Edit without draft UI", () => {
    render(
      <MemoryRouter>
        <AuthoringPage />
        <ContentHeader
          ctx={SAMPLE_CONTEXT}
          topic={null}
          path={null}
          pending={false}
          onMark={NOOP}
        />
      </MemoryRouter>
    );
    expect(screen.getByRole("button", { name: "Knowledge" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Branch" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Bulk & Backup" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Edit/i }).getAttribute("href")).toBe(
      "/authoring?edit=dl%3Amoe"
    );
    expect(screen.queryByText(/Private draft/i)).toBeNull();
    expect(screen.queryByText(/Publish draft/i)).toBeNull();
  });
});
