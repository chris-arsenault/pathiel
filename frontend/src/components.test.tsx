import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorMessage, PageHeader, StateLabel } from "./components";
import { AuthoringPage } from "./Authoring";
import { ContentHeader } from "./ContentHeader";
import { ContentPicker } from "./ContentPicker";
import { DiagnosticSummary } from "./AssessmentFeedback";
import { SessionsTimeline } from "./SessionsPanel";
import { CrumbProvider } from "./CrumbProvider";
import { SessionProvider } from "./SessionProvider";
import type { SessionContextValue } from "./sessionContext";
import { groupByTarget } from "./understandingData";
import type { AttemptDetail, Context, SessionSummary, TopicData, Understanding } from "./types";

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

const PICKER_OPTIONS = [
  { id: "dl:softmax", title: "Softmax", kind: "concept" },
  { id: "dl:attention", title: "Attention", kind: "topic" },
];
const NONE: string[] = [];

const SAMPLE_TOPIC_DATA: TopicData = {
  type: "topic",
  objectives: [],
  materials: [],
  resources: [],
  assessments: [],
  depth: "core",
};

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

beforeEach(() => {
  // Views load titles and the authoring index over HTTP; answer with an empty library.
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("[]", { headers: { "content-type": "application/json" } }))
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("core UI components", () => {
  it("renders PageHeader and ErrorMessage", () => {
    render(
      <>
        <PageHeader title="Deep learning" meta="12 topics" />
        <ErrorMessage error="Something failed" />
      </>
    );
    expect(screen.getByRole("heading", { name: "Deep learning" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Something failed");
  });

  it("names understanding states in learner terms and groups records per target", () => {
    render(<StateLabel state="review_needed" />);
    expect(screen.getByText("Review due")).toBeTruthy();

    const weaker: Understanding = {
      ...SAMPLE_UNDERSTANDING,
      dimension: "recall",
      state: "developing",
    };
    const groups = groupByTarget([SAMPLE_UNDERSTANDING, weaker]);
    expect(groups).toHaveLength(1);
    expect(groups[0].state).toBe("developing");
    expect(groups[0].records).toHaveLength(2);
  });

  it("renders DiagnosticSummary and the tutor session timeline", () => {
    render(
      <MemoryRouter>
        <DiagnosticSummary detail={SAMPLE_DIAGNOSTIC} />
        <SessionsTimeline sessions={SAMPLE_SESSIONS} />
      </MemoryRouter>
    );
    expect(screen.getByText(/1 question flagged gaps/i)).toBeTruthy();
    expect(screen.getByText("MoE Routing Deep Dive")).toBeTruthy();
    expect(screen.getByText("Claude")).toBeTruthy();
    expect(screen.getByText(/Confused load-balance term sign/)).toBeTruthy();
  });
});

describe("authoring and reading controls", () => {
  it("offers studying and editing from the content header, never raw identifiers", () => {
    const onMark = vi.fn();
    render(
      <MemoryRouter>
        <ContentHeader
          ctx={SAMPLE_CONTEXT}
          topic={SAMPLE_TOPIC_DATA}
          pathId={null}
          pending={false}
          onMark={onMark}
        />
      </MemoryRouter>
    );
    expect(screen.getByRole("heading", { name: "Mixture of Experts" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Mark as studied/ }));
    expect(onMark).toHaveBeenCalledWith("completed");
    fireEvent.click(screen.getByRole("button", { name: /More/ }));
    expect(screen.getByRole("menuitem", { name: "Edit content" })).toBeTruthy();
    expect(screen.queryByText("dl:moe")).toBeNull();
  });

  it("picks content by title", () => {
    const onChange = vi.fn();
    render(
      <ContentPicker
        label="Prerequisites"
        options={PICKER_OPTIONS}
        value={NONE}
        onChange={onChange}
        multiple
      />
    );
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "soft" } });
    fireEvent.mouseDown(screen.getByRole("option", { name: /Softmax/ }));
    expect(onChange).toHaveBeenCalledWith(["dl:softmax"]);
  });

  it("opens the authoring studio with a New menu and no draft workflow", () => {
    render(
      <MemoryRouter>
        <CrumbProvider>
          <AuthoringPage />
        </CrumbProvider>
      </MemoryRouter>
    );
    expect(screen.getByRole("button", { name: "Import & export" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /New/ }));
    expect(screen.getByRole("menuitem", { name: "Interactive widget" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Learning path" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Branch on a path" })).toBeTruthy();
    expect(screen.queryByText(/Private draft/i)).toBeNull();
    expect(screen.queryByText(/Publish draft/i)).toBeNull();
  });
});

const NOOP = () => undefined;
const LEARNER_SESSION: SessionContextValue = {
  status: "signedIn",
  username: "bob",
  error: null,
  isAnonymous: false,
  isAuthenticated: true,
  role: "learner",
  canAuthor: false,
  signIn: NOOP,
  signOut: NOOP,
};
const GUEST_SESSION: SessionContextValue = {
  ...LEARNER_SESSION,
  status: "signedOut",
  username: "",
  isAnonymous: true,
  isAuthenticated: false,
  role: "anonymous",
};

describe("role-based and anonymous controls", () => {
  it("hides authoring actions for regular learners and personal actions for guests", () => {
    const onMark = vi.fn();
    const { rerender } = render(
      <MemoryRouter>
        <SessionProvider override={LEARNER_SESSION}>
          <ContentHeader
            ctx={SAMPLE_CONTEXT}
            topic={SAMPLE_TOPIC_DATA}
            pathId={null}
            pending={false}
            onMark={onMark}
          />
        </SessionProvider>
      </MemoryRouter>
    );
    expect(screen.getByRole("button", { name: /Mark as studied/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /More/ }));
    expect(screen.queryByRole("menuitem", { name: "Edit content" })).toBeNull();

    rerender(
      <MemoryRouter>
        <SessionProvider override={GUEST_SESSION}>
          <ContentHeader
            ctx={SAMPLE_CONTEXT}
            topic={SAMPLE_TOPIC_DATA}
            pathId={null}
            pending={false}
            onMark={onMark}
          />
        </SessionProvider>
      </MemoryRouter>
    );
    expect(screen.queryByRole("button", { name: /Mark as studied/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /More/ })).toBeNull();
  });

  it("blocks the authoring studio for non-author learners", () => {
    render(
      <MemoryRouter>
        <CrumbProvider>
          <SessionProvider override={LEARNER_SESSION}>
            <AuthoringPage />
          </SessionProvider>
        </CrumbProvider>
      </MemoryRouter>
    );
    expect(screen.getByText(/Author access is required/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Import & export" })).toBeNull();
  });
});
