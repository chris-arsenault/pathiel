import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { validateDocument } from "volvelle/document";
import { embedVolvelleDocumentInPng } from "volvelle/viewer";
import { parseVolvelleEmbed } from "./markdownBlocks";
import { Markdown } from "./MarkdownView";
import { PinnedWidgetProvider } from "./PinnedWidgetDock";
import { parseVolvelleCueTarget, resetVolvelleCueBusForTests } from "./volvelleCueBus";

afterEach(() => {
  cleanup();
  resetVolvelleCueBusForTests();
  document.documentElement.classList.remove("embed-lesson-dark");
  document.documentElement.removeAttribute("data-theme");
  vi.unstubAllGlobals();
});

const SAMPLE_INLINE_DOC = {
  formatVersion: "1.0",
  id: "lead-the-moon",
  title: "Lead the Moon",
  state: {
    aimLeadDeg: {
      kind: "local",
      type: "number",
      initial: 0,
      min: -20,
      max: 75,
      step: 0.5,
      unit: "deg",
      label: "Aim Lead",
    },
  },
  presets: [{ id: "nominal", label: "Nominal Lead", values: { aimLeadDeg: 39.5 } }],
  layouts: {
    desktop: { columns: "1fr", gapPx: 12, frameOrder: ["orbit"] },
    compact: { columns: "1fr", gapPx: 12, frameOrder: ["orbit"] },
  },
  frames: {
    orbit: {
      kind: "polar",
      title: "Transfer Plane",
      angleDomain: [0, 360],
      radiusDomain: [0, 100],
    },
  },
  marks: {
    earthBody: {
      frame: "orbit",
      type: "point",
      angleExpr: "0",
      radiusExpr: "0",
      rPx: 10,
      label: "Earth",
    },
    moonArc: {
      frame: "orbit",
      type: "sweptArc",
      radiusExpr: "80",
      startAngleExpr: "20",
      endAngleExpr: "20 + aimLeadDeg",
      tone: "accent",
    },
  },
  presentation: {
    base: { frames: ["orbit"], show: ["earthBody", "moonArc"] },
    order: ["present", "lead"],
    scenes: {
      present: {
        title: "1 · Moon at Departure",
        captionExpr: "'Aim: ' + fmtNumber(aimLeadDeg, 1)",
      },
      lead: {
        title: "2 · Three-Day Motion",
        captionExpr: "'Lead: ' + fmtNumber(aimLeadDeg, 1)",
        emphasize: ["moonArc"],
      },
    },
  },
};

const SECOND_SUITE_DOC = {
  ...SAMPLE_INLINE_DOC,
  id: "entry-corridor",
  title: "Entry Corridor",
  marks: {
    corridorGate: {
      frame: "orbit",
      type: "sweptArc",
      radiusExpr: "70",
      startAngleExpr: "10",
      endAngleExpr: "45",
      tone: "nominal",
    },
  },
  presentation: {
    base: { frames: ["orbit"], show: ["corridorGate"] },
    order: ["corridor-open", "corridor-capture"],
    scenes: {
      "corridor-open": { title: "1 · Entry Interface" },
      "corridor-capture": { title: "2 · Corridor Capture", show: ["corridorGate"] },
    },
  },
};

const SAMPLE_INLINE_SUITE = {
  formatVersion: "1.0",
  id: "apollo-guidance-suite",
  title: "Apollo Guidance Suite",
  figures: [
    { id: "fig-tli", numberLabel: "Fig 1", shortLabel: "TLI Lead", document: SAMPLE_INLINE_DOC },
    {
      id: "fig-corridor",
      numberLabel: "Fig 2",
      shortLabel: "Entry Corridor",
      document: SECOND_SUITE_DOC,
    },
  ],
};

// Exact canonical Markdown example published in backend/src/guide_blocks.rs (`volvelle_guide()["example"]`).
const GUIDE_EXAMPLE_MARKDOWN =
  ':::figure Lunar transfer phase lead\n```volvelle\n{"formatVersion":"1.0","id":"lead-the-moon","title":"Lead the Moon","state":{},"layouts":{"desktop":{"columns":"1fr","gapPx":12,"frameOrder":["orbit"]},"compact":{"columns":"1fr","gapPx":12,"frameOrder":["orbit"]}},"frames":{"orbit":{"kind":"polar","title":"Transfer Plane","angleDomain":[0,360],"radiusDomain":[0,100]}},"marks":{"moonArc":{"frame":"orbit","type":"sweptArc","radiusExpr":"82","startAngleExpr":"22","endAngleExpr":"61.5"}},"presentation":{"base":{"frames":["orbit"],"show":[]},"order":["present","lead"],"scenes":{"present":{"title":"1 · Moon at Departure"},"lead":{"title":"2 · Three-Day Motion","show":["moonArc"]}}}}\n```\n:::\n\nInspect the [3-day swept arc](vv:highlight:moonArc), step to [Three-Day Motion](vv:scene:lead), or [Reset](vv:reset) and [Sync](vv:sync).';

const MINIMAL_1X1_PNG = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0,
  0, 31, 21, 196, 137, 0, 0, 0, 11, 73, 68, 65, 84, 120, 1, 99, 96, 0, 2, 0, 0, 5, 0, 1, 165, 246,
  69, 64, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
]);

describe("parseVolvelleEmbed", () => {
  it("parses direct inline v1.0 documents, suites, and descriptor configs", () => {
    const inline = parseVolvelleEmbed(JSON.stringify(SAMPLE_INLINE_DOC));
    expect("error" in inline).toBe(false);
    expect("error" in parseVolvelleEmbed(JSON.stringify(SAMPLE_INLINE_SUITE))).toBe(false);

    const descriptor = parseVolvelleEmbed(
      JSON.stringify({
        url: "https://media.pathiel.ahara.io/id/lead.volvelle",
        figure: "fig-tli",
        scene: "lead",
        height: 480,
        caption: "TLI phase lead",
        controls: false,
        preset: "nominal",
        initialState: { aimLeadDeg: 39.5 },
      })
    );
    expect(descriptor).toEqual({
      source: { kind: "url", url: "https://media.pathiel.ahara.io/id/lead.volvelle" },
      figure: "fig-tli",
      scene: "lead",
      height: 480,
      caption: "TLI phase lead",
      controls: false,
      preset: "nominal",
      initialState: { aimLeadDeg: 39.5 },
      inlineLabel: null,
    });
  });

  it("rejects empty blocks, bad JSON, unknown fields, missing layouts/base, and inline data:image blobs", () => {
    expect(parseVolvelleEmbed("   ")).toEqual({ error: "Empty volvelle visualization block." });
    expect(parseVolvelleEmbed("{bad")).toEqual({
      error: "Invalid JSON in volvelle visualization block.",
    });
    expect(parseVolvelleEmbed('{"url":"https://a.test/x.volvelle","extra":1}')).toEqual({
      error: "Unknown field 'extra' in volvelle embed block.",
    });
    expect(parseVolvelleEmbed('{"url":"ftp://a.test/x.volvelle"}')).toEqual({
      error: "Volvelle embed 'url' must be an https:// media address.",
    });
    expect(parseVolvelleEmbed('{"url":"https://a.test/x.volvelle","height":90}')).toEqual({
      error: "Volvelle embed 'height' must be between 160 and 1600.",
    });
    const missingLayouts = { ...SAMPLE_INLINE_DOC, layouts: undefined };
    expect("error" in parseVolvelleEmbed(JSON.stringify(missingLayouts))).toBe(true);
    const withRaster = {
      ...SAMPLE_INLINE_DOC,
      assets: { bg: { kind: "image-url", url: "data:image/png;base64,iVBORw0KGgo=" } },
    };
    const rasterRes = parseVolvelleEmbed(JSON.stringify(withRaster));
    expect("error" in rasterRes && rasterRes.error).toContain("data:image/");
  });
});

describe("parseVolvelleCueTarget", () => {
  it("parses unscoped and document-scoped vv: cue link targets", () => {
    expect(parseVolvelleCueTarget("highlight:moonArc")).toEqual({
      kind: "highlight",
      docId: null,
      markIds: ["moonArc"],
    });
    expect(parseVolvelleCueTarget("orbital:lead-the-moon:highlight:moonArc,earthBody")).toEqual({
      kind: "highlight",
      docId: "orbital:lead-the-moon",
      markIds: ["moonArc", "earthBody"],
    });
    expect(parseVolvelleCueTarget("lead-the-moon:scene:lead")).toEqual({
      kind: "scene",
      docId: "lead-the-moon",
      sceneId: "lead",
    });
    expect(parseVolvelleCueTarget("reset")).toEqual({ kind: "reset", docId: null });
    expect(parseVolvelleCueTarget("lead-the-moon:sync")).toEqual({
      kind: "sync",
      docId: "lead-the-moon",
    });
  });
});

describe("fenced volvelle embeds and vv: prose cues in Markdown", () => {
  it("renders an inline v1.0 figure, syncs dark theme, and drives highlights/scenes/reset via vv: links", async () => {
    document.documentElement.classList.add("embed-lesson-dark");
    const { container } = render(
      <MemoryRouter>
        <PinnedWidgetProvider>
          <Markdown>
            {[
              ":::figure Lunar transfer phase lead",
              "```volvelle",
              JSON.stringify(SAMPLE_INLINE_DOC),
              "```",
              ":::",
              "",
              "Inspect the [swept arc](vv:highlight:moonArc), step to [Three-Day Motion](vv:scene:lead), or [Reset](vv:reset).",
            ].join("\n")}
          </Markdown>
        </PinnedWidgetProvider>
      </MemoryRouter>
    );

    const viewer = await screen.findByRole("region", { name: "Lead the Moon" }, { timeout: 5000 });
    expect(viewer.getAttribute("data-volvelle-theme")).toBe("dark");
    expect(viewer.getAttribute("data-volvelle-scene")).toBe("present");
    expect(screen.getByRole("button", { name: /Pin to side/i })).toBeTruthy();

    const highlightBtn = screen.getByRole("button", { name: "swept arc" });
    fireEvent.mouseEnter(highlightBtn);
    await waitFor(() => {
      expect(
        container.querySelector(".volvelle-mark--sweptArc")?.classList.contains("is-highlighted")
      ).toBe(true);
    });
    fireEvent.mouseLeave(highlightBtn);
    await waitFor(() => {
      expect(
        container.querySelector(".volvelle-mark--sweptArc")?.classList.contains("is-highlighted")
      ).toBe(false);
    });

    fireEvent.click(highlightBtn);
    expect(highlightBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Three-Day Motion" }));
    await waitFor(() => {
      expect(viewer.getAttribute("data-volvelle-scene")).toBe("lead");
    });
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    await waitFor(() => {
      expect(highlightBtn.getAttribute("aria-pressed")).toBe("false");
    });
  });

  it("renders the exact MCP volvelle_guide() example fence with zero diagnostics or error alerts", async () => {
    const jsonLine = GUIDE_EXAMPLE_MARKDOWN.split("```volvelle\n")[1].split("\n```")[0];
    const docCheck = validateDocument(JSON.parse(jsonLine));
    expect(docCheck.ok).toBe(true);
    expect(docCheck.diagnostics).toEqual([]);

    render(
      <MemoryRouter>
        <Markdown>{GUIDE_EXAMPLE_MARKDOWN}</Markdown>
      </MemoryRouter>
    );
    const viewer = await screen.findByRole("region", { name: "Lead the Moon" }, { timeout: 5000 });
    expect(viewer.getAttribute("data-volvelle-scene")).toBe("present");
    expect(screen.queryAllByRole("alert")).toHaveLength(0);
  });
});

describe("fenced volvelle suites and cross-figure vv: tab switching", () => {
  it("switches suite tabs and replays pending scene and highlight cues when targeting figure 2 from tab 1", async () => {
    const { container } = render(
      <MemoryRouter>
        <Markdown>
          {[
            "```volvelle",
            JSON.stringify(SAMPLE_INLINE_SUITE),
            "```",
            "",
            "Jump to [Corridor Capture](vv:fig-corridor:scene:corridor-capture) and highlight [Corridor Gate](vv:entry-corridor:highlight:corridorGate), or return to [TLI Motion](vv:fig-tli:scene:lead).",
          ].join("\n")}
        </Markdown>
      </MemoryRouter>
    );

    const tab1 = await screen.findByRole("tab", { name: /Fig 1 · TLI Lead/ }, { timeout: 5000 });
    const tab2 = screen.getByRole("tab", { name: /Fig 2 · Entry Corridor/ });
    expect(tab1.getAttribute("aria-selected")).toBe("true");
    expect(tab2.getAttribute("aria-selected")).toBe("false");

    // Click vv:<secondFigureId>:scene:<sceneId> while tab 1 is active -> switches to tab 2 & jumps to corridor-capture!
    fireEvent.click(screen.getByRole("button", { name: "Corridor Capture" }));
    const fig2Viewer = await screen.findByRole(
      "region",
      { name: "Entry Corridor" },
      { timeout: 5000 }
    );
    await waitFor(() => {
      expect(tab2.getAttribute("aria-selected")).toBe("true");
      expect(fig2Viewer.getAttribute("data-volvelle-scene")).toBe("corridor-capture");
    });

    // Switch back to tab 1 first, then click vv:<secondDocId>:highlight:<markId> -> switches to tab 2 & pins highlight!
    fireEvent.click(screen.getByRole("button", { name: "TLI Motion" }));
    await screen.findByRole("region", { name: "Lead the Moon" }, { timeout: 5000 });
    expect(tab1.getAttribute("aria-selected")).toBe("true");

    const gateBtn = screen.getByRole("button", { name: "Corridor Gate" });
    fireEvent.click(gateBtn);
    await screen.findByRole("region", { name: "Entry Corridor" }, { timeout: 5000 });
    await waitFor(() => {
      expect(tab2.getAttribute("aria-selected")).toBe("true");
      expect(gateBtn.getAttribute("aria-pressed")).toBe("true");
      expect(
        container.querySelector(".volvelle-mark--sweptArc")?.classList.contains("is-highlighted")
      ).toBe(true);
    });
  });
});

describe("fenced volvelle remote URLs and error alerts", () => {
  it("fetches portable Volvelle PNG and .volvelle JSON URLs and renders alerts on invalid JSON", async () => {
    const validated = validateDocument(SAMPLE_INLINE_DOC);
    expect(validated.ok).toBe(true);
    if (!validated.ok) {
      return;
    }
    const portablePng = embedVolvelleDocumentInPng(MINIMAL_1X1_PNG, validated.document);
    const pngBuffer = portablePng.buffer.slice(
      portablePng.byteOffset,
      portablePng.byteOffset + portablePng.byteLength
    ) as ArrayBuffer;
    const fetchMock = vi.fn(async (url: string) =>
      url.endsWith(".png")
        ? new Response(pngBuffer, { status: 200, headers: { "content-type": "image/png" } })
        : new Response(JSON.stringify(SAMPLE_INLINE_DOC), {
            status: 200,
            headers: { "content-type": "application/vnd.volvelle+json" },
          })
    );
    vi.stubGlobal("fetch", fetchMock);

    render(
      <MemoryRouter>
        <Markdown>
          {[
            "```volvelle",
            JSON.stringify({
              url: "https://media.pathiel.ahara.io/id/lead-portable.png",
              scene: "lead",
              preset: "nominal",
              caption: "Uploaded portable PNG figure",
            }),
            "```",
            "",
            "```volvelle",
            JSON.stringify({
              url: "https://media.pathiel.ahara.io/id/lead.volvelle",
              initialState: { aimLeadDeg: 42 },
            }),
            "```",
            "",
            "```volvelle",
            "{invalid json",
            "```",
          ].join("\n")}
        </Markdown>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Lead: 39.5")).toBeTruthy();
      expect(screen.getByText("Aim: 42.0")).toBeTruthy();
    });
    expect(screen.getByText("Uploaded portable PNG figure")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Invalid JSON");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
