import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EmbedLessonPage } from "./EmbedLessonPage";
import { Markdown } from "./MarkdownView";
import {
  embedLessonHref,
  enrichVoltafloraUrl,
  parseVoltafloraOpenTarget,
  ReadingDocContext,
  type ReadingDocMeta,
} from "./readingDocContext";
import { SessionProvider } from "./SessionProvider";

vi.mock("./api", async (orig) => {
  const actual = await orig<typeof import("./api")>();
  return { ...actual, operation: vi.fn() };
});

import { operation } from "./api";

const mockedOp = vi.mocked(operation);

const STANDALONE_META: ReadingDocMeta = {
  docId: "synth:mlu-start-your-song",
  topicId: "synth:intro-first-sound",
  sectionId: "route",
  pathId: "synth:intro-path",
  embedded: false,
  theme: "light",
};

const EMBEDDED_META: ReadingDocMeta = {
  ...STANDALONE_META,
  embedded: true,
  theme: "dark",
};

const ANON_AUTH = { status: "signedOut" as const, username: "", isConfigured: false, error: null };
const EMBED_ENTRIES = [
  "/embed/lesson/synth%3Amlu-start-your-song?topic=synth%3Aintro-first-sound&section=route&path=synth%3Aintro-path&theme=dark",
];

const MOCK_READ = {
  content: {
    revision: 1,
    document: {
      id: "synth:mlu-start-your-song",
      title: "Start your song",
      summary: "Open the starter song and pin your first version.",
      body: "Try [Show Saved menu](vf:save-menu).",
      tags: [],
      data: { type: "lesson", assessments: [] },
    },
  },
  profile: { activity: [], notes: [] },
  titles: {},
};

const MOCK_INSTRUCTION = {
  owners: [
    {
      id: "synth:intro-first-sound",
      kind: "topic",
      title: "First Sound",
      objectives: [],
      assessments: [],
      resources: [],
      sections: [
        {
          id: "route",
          title: "Route",
          description: "",
          objective_ids: [],
          prerequisites: [],
          assessments: [],
          materials: [
            {
              item_id: "synth:mlu-start-your-song",
              role: "instruction",
              required: true,
              objective_ids: [],
            },
            {
              item_id: "synth:mlu-next-step",
              role: "instruction",
              required: true,
              objective_ids: [],
            },
          ],
        },
      ],
    },
  ],
  items: {
    "synth:mlu-start-your-song": { title: "Start your song", kind: "lesson", assessments: [] },
    "synth:mlu-next-step": { title: "Sculpt the bassline", kind: "lesson", assessments: [] },
  },
  activity: [],
};

afterEach(() => {
  cleanup();
  mockedOp.mockReset();
  vi.restoreAllMocks();
  document.documentElement.classList.remove("embed-lesson-dark");
});

describe("Voltaflora link enrichment and embedded lesson helpers", () => {
  it("attaches lesson coordinates to Voltaflora Studio links without touching other hosts", () => {
    const enriched = enrichVoltafloraUrl(
      "https://voltaflora.ahara.io/?open=your-song-start",
      STANDALONE_META
    );
    const parsed = new URL(enriched);
    expect(parsed.searchParams.get("open")).toBe("your-song-start");
    expect(parsed.searchParams.get("lesson")).toBe("synth:mlu-start-your-song");
    expect(parsed.searchParams.get("topic")).toBe("synth:intro-first-sound");
    expect(parsed.searchParams.get("section")).toBe("route");
    expect(parsed.searchParams.get("path")).toBe("synth:intro-path");

    const external = enrichVoltafloraUrl("https://example.org/?open=demo", STANDALONE_META);
    expect(external).toBe("https://example.org/?open=demo");

    const plainStudio = enrichVoltafloraUrl("https://voltaflora.ahara.io/", STANDALONE_META);
    const plainParsed = new URL(plainStudio);
    expect(plainParsed.searchParams.get("lesson")).toBe("synth:mlu-start-your-song");
    expect(plainParsed.searchParams.get("path")).toBe("synth:intro-path");
  });

  it("parses Seedbank open targets and formats embed lesson hrefs", () => {
    expect(
      parseVoltafloraOpenTarget("https://voltaflora.ahara.io/?open=your-song-start&target=project")
    ).toEqual({
      slug: "your-song-start",
      component: undefined,
      target: "project",
    });
    expect(
      embedLessonHref("synth:mlu-next", {
        topicId: "synth:intro-first-sound",
        sectionId: "route",
        pathId: "synth:intro-path",
        theme: "dark",
      })
    ).toBe(
      "/embed/lesson/synth%3Amlu-next?topic=synth%3Aintro-first-sound&section=route&path=synth%3Aintro-path&theme=dark"
    );
  });
});

describe("Markdown vf: studio cues and embedded links", () => {
  it("posts pathiel:vf-spotlight and pathiel:vf-open to parent when embedded", () => {
    const postMessage = vi.fn();
    Object.defineProperty(window, "parent", { configurable: true, value: { postMessage } });

    render(
      <MemoryRouter>
        <ReadingDocContext.Provider value={EMBEDDED_META}>
          <Markdown>
            {
              "Open [Your Song – Start](https://voltaflora.ahara.io/?open=your-song-start), continue [Your Song](https://voltaflora.ahara.io/), and click [Show Piano Roll](vf:roll)."
            }
          </Markdown>
        </ReadingDocContext.Provider>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("button", { name: /Show Piano Roll/i }));
    expect(postMessage).toHaveBeenCalledWith(
      { type: "pathiel:vf-spotlight", target: "roll", label: "Show Piano Roll" },
      "*"
    );

    fireEvent.click(screen.getByRole("link", { name: /Your Song – Start/i }));
    expect(postMessage).toHaveBeenCalledWith(
      {
        type: "pathiel:vf-open",
        slug: "your-song-start",
        component: undefined,
        target: undefined,
        workspace: "synth:intro-path",
      },
      "*"
    );

    fireEvent.click(screen.getByRole("link", { name: /^Your Song$/i }));
    expect(postMessage).toHaveBeenCalledWith(
      {
        type: "pathiel:vf-workspace",
        workspace: "synth:intro-path",
      },
      "*"
    );
  });
});

describe("EmbedLessonPage", () => {
  it("renders a slim dark lesson view with prev/next embed navigation and no workspace chrome", async () => {
    const postMessage = vi.fn();
    Object.defineProperty(window, "parent", { configurable: true, value: { postMessage } });
    vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);

    mockedOp.mockImplementation(async (name) => {
      if (name === "read") return MOCK_READ;
      if (name === "get_instruction") return MOCK_INSTRUCTION;
      return {};
    });

    const { container } = render(
      <MemoryRouter initialEntries={EMBED_ENTRIES}>
        <SessionProvider auth={ANON_AUTH} signIn={vi.fn()} signOut={vi.fn()}>
          <Routes>
            <Route path="/embed/lesson/:id" element={<EmbedLessonPage />} />
          </Routes>
        </SessionProvider>
      </MemoryRouter>
    );

    expect(await screen.findByRole("heading", { name: "Start your song" })).toBeTruthy();
    expect(screen.getByText("Lesson 1 of 2")).toBeTruthy();
    expect(container.querySelector(".embed-lesson-shell.is-dark")).toBeTruthy();
    expect(document.documentElement.classList.contains("embed-lesson-dark")).toBe(true);
    expect(container.querySelector(".rail")).toBeNull();

    const nextLink = screen.getByRole("link", { name: /Sculpt the bassline/i });
    expect(nextLink.getAttribute("href")).toContain("/embed/lesson/synth%3Amlu-next-step");
    expect(nextLink.getAttribute("href")).toContain("theme=dark");

    // The page tells its host after it has drawn.
    await waitFor(() =>
      expect(postMessage).toHaveBeenCalledWith(
        {
          type: "pathiel:lesson-changed",
          id: "synth:mlu-start-your-song",
          title: "Start your song",
          topic: "synth:intro-first-sound",
          section: "route",
          path: "synth:intro-path",
        },
        "*"
      )
    );
  });
});
