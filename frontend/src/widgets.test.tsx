import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildWidgetCsp, buildWidgetSrcdoc } from "./widgetSandboxDoc";
import { parseBlocks, parseCheckEmbed, parseWidgetEmbed } from "./markdownBlocks";
import { WIDGET_CHANNEL, parseHostMessage, parseSandboxMessage } from "./widgetRuntime/protocol";
import { rewriteWidgetImports, type RuntimeShimUrls } from "./widgetRuntime/loader";
import {
  MAX_TICKS_PER_TURN,
  WidgetBudgetError,
  __tick,
  clamp,
  klDivergence,
  linspace,
  resetTickBudget,
  softmax,
} from "./widgetRuntime/math";
import * as widgetSdk from "./widgetRuntime/sdk";
import sdkV1Dts from "./widgetRuntime/sdk-v1.d.ts?raw";
import { WidgetFrame } from "./WidgetFrame";
import { WidgetInspector } from "./WidgetPreview";
import { Markdown } from "./MarkdownView";
import { LessonCheckBar, Materials } from "./ContentSections";
import type { Context, Document, TopicData, WidgetBuild, WidgetData } from "./types";

const SAMPLE_BUILD: WidgetBuild = {
  id: "dl:opt-lab",
  revision: 2,
  title: "Optimizer lab",
  summary: "Explore quadratic updates",
  runtime: "v1",
  build_hash: "abc123",
  bundle_js: "export default function W() { return null; }",
  byte_size: 44,
  default_props: { curvature: 2.0, lr: 0.5 },
  props_schema: { type: "object" },
  fallback: "Update multiplier m = 1 - eta * lambda controls oscillation vs divergence.",
};

const OVERRIDE_PROPS = { lr: 0.95 };
const CHECK_IDS = ["dl:check-1"];

const SHIMS: RuntimeShimUrls = {
  react: "blob:react-v1",
  jsxRuntime: "blob:jsx-v1",
  widget: "blob:widget-v1",
  revokeAll: () => undefined,
};

const SAMPLE_TOPIC: TopicData = {
  type: "topic",
  objectives: [],
  materials: ["dl:ref-lesson", "dl:mlu-osc"],
  resources: [],
  assessments: CHECK_IDS,
  depth: "core",
};

const SAMPLE_TOPIC_CONTEXT: Context = {
  content: {
    revision: 1,
    document: {
      id: "dl:opt",
      title: "Optimization",
      summary: "",
      body: "",
      tags: [],
      links: [],
      data: SAMPLE_TOPIC,
    },
    links: [],
    backlinks: [],
  },
  related: [
    {
      id: "dl:ref-lesson",
      kind: "lesson",
      title: "Comprehensive optimization notes",
      summary: "Full reading",
      revision: 1,
      tags: ["reference"],
      relation: "contains",
    },
    {
      id: "dl:mlu-osc",
      kind: "lesson",
      title: "Can a stable optimizer oscillate?",
      summary: "Focused interactive lab",
      revision: 1,
      tags: ["interactive", "microlearning"],
      relation: "contains",
    },
    {
      id: "dl:check-1",
      kind: "assessment",
      title: "Oscillation check",
      summary: "",
      revision: 1,
      tags: [],
      relation: "contains",
    },
  ],
  profile: { evidence: [], activity: [], understanding: [] },
  notes: [],
};

const INSPECTOR_DATA: WidgetData = {
  type: "widget",
  runtime: "v1",
  source: "export default function Demo() { return null; }",
  default_props: { lr: 0.5 },
  fallback: "Text summary.",
};

const INSPECTOR_DOC: Document = {
  id: "dl:opt-lab",
  title: "Optimizer lab",
  summary: "Explore steps",
  body: "",
  tags: ["interactive"],
  links: [],
  data: INSPECTOR_DATA,
};

function stubEmptyFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("[]", { headers: { "content-type": "application/json" } }))
  );
}

beforeEach(() => {
  resetTickBudget();
  stubEmptyFetch();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("widget sandbox document", () => {
  it("builds a strict opaque-origin CSP blocking network, forms, and inline scripts", () => {
    const csp = buildWidgetCsp("https://pathiel.ahara.io");
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("form-action 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("frame-src 'none'");
    expect(csp).toContain("script-src https://pathiel.ahara.io blob:");
    expect(csp).not.toContain("'unsafe-eval'");

    const srcdoc = buildWidgetSrcdoc({
      token: "tok-123",
      runtime: "v1",
      origin: "https://pathiel.ahara.io",
    });
    expect(srcdoc).toContain('name="pathiel-widget-token" content="tok-123"');
    expect(srcdoc).toContain("https://pathiel.ahara.io/widget-runtime/v1/runtime.js");
    expect(srcdoc).toContain("https://pathiel.ahara.io/widget-runtime/v1/runtime.css");
  });

  it("loads the production shell as classic static assets without requiring CORS in the opaque frame", () => {
    vi.stubEnv("WIDGET_RUNTIME_BASE", "/assets/widget-runtime/v1/abc123");
    const srcdoc = buildWidgetSrcdoc({
      token: "tok-123",
      runtime: "v1",
      origin: "https://pathiel.ahara.io",
    });
    const base = "https://pathiel.ahara.io/assets/widget-runtime/v1/abc123";
    expect(srcdoc).toContain(`<script defer src="${base}/runtime.js"></script>`);
    expect(srcdoc).toContain(`<link rel="stylesheet" href="${base}/runtime.css">`);
  });
});

describe("loader allowlist, protocol, and loop budget", () => {
  it("rewrites only allowlisted v1 imports and fails closed on disallowed modules", () => {
    const source = [
      'import { useState } from "react";',
      'import { jsx as _jsx } from "react/jsx-runtime";',
      'import { Slider, __tick as __pathielTick } from "@pathiel/widget";',
      "export default function W() { return null; }",
    ].join("\n");
    const rewritten = rewriteWidgetImports(source, SHIMS);
    expect(rewritten).toContain('from "blob:react-v1"');
    expect(rewritten).toContain('from "blob:jsx-v1"');
    expect(rewritten).toContain('from "blob:widget-v1"');

    expect(() => rewriteWidgetImports('import evil from "https://evil.test/x.js";', SHIMS)).toThrow(
      /Disallowed widget import/
    );
  });

  it("validates channel tokens and clamps resize heights", () => {
    expect(
      parseSandboxMessage(
        { channel: WIDGET_CHANNEL, token: "wrong", type: "resize", height: 500 },
        "expected"
      )
    ).toBeNull();
    expect(
      parseSandboxMessage(
        { channel: WIDGET_CHANNEL, token: "tok", type: "resize", height: 99_999 },
        "tok"
      )
    ).toEqual({ channel: WIDGET_CHANNEL, token: "tok", type: "resize", height: 2400 });
    expect(
      parseHostMessage({ channel: WIDGET_CHANNEL, token: "tok", type: "ping", seq: 4 }, "tok")
    ).toEqual({ channel: WIDGET_CHANNEL, token: "tok", type: "ping", seq: 4 });
  });

  it("stops runaway loops via __tick budget and computes curated math utilities accurately", () => {
    expect(clamp(5, 0, 2)).toBe(2);
    expect(linspace(0, 1, 3)).toEqual([0, 0.5, 1]);
    const probs = softmax([1, 1]);
    expect(probs[0]).toBeCloseTo(0.5, 6);
    expect(klDivergence([0.5, 0.5], [0.5, 0.5])).toBeCloseTo(0, 6);
    expect(klDivergence([0.5, 0.5], [1, 0])).toBe(Number.POSITIVE_INFINITY);

    expect(() => {
      for (let i = 0; i <= MAX_TICKS_PER_TURN + 5; i += 1) {
        __tick();
      }
    }).toThrow(WidgetBudgetError);
  });
});

describe("widget SDK contract parity", () => {
  it("keeps sdk.ts runtime exports in exact 1-to-1 parity with sdk-v1.d.ts", () => {
    const internal = new Set([
      "MAX_TICKS_PER_TURN",
      "WidgetBudgetError",
      "__tick",
      "resetTickBudget",
    ]);
    const runtimeExports = Object.keys(widgetSdk)
      .filter((name) => !internal.has(name))
      .sort((a, b) => a.localeCompare(b));
    const dtsExports = sdkV1Dts
      .split("\n")
      .map((line) => /^export declare function (\w+)/.exec(line.trim())?.[1] ?? "")
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
    expect(runtimeExports).toEqual(dtsExports);
  });
});

describe("WidgetFrame isolation and mount handshake", () => {
  it("mounts inside sandbox='allow-scripts' without allow-same-origin and merges props", () => {
    render(
      <MemoryRouter>
        <WidgetFrame preloadedBuild={SAMPLE_BUILD} props={OVERRIDE_PROPS} />
      </MemoryRouter>
    );
    const iframe = screen.getByTitle("Optimizer lab") as HTMLIFrameElement;
    expect(iframe.getAttribute("sandbox")).toBe("allow-scripts");
    expect(iframe.getAttribute("sandbox")).not.toContain("allow-same-origin");

    const token = /pathiel-widget-token" content="([^"]+)"/.exec(iframe.srcdoc)?.[1] ?? "";
    expect(token.length).toBeGreaterThan(0);

    const postSpy = vi.fn();
    Object.defineProperty(iframe, "contentWindow", {
      value: { postMessage: postSpy },
      configurable: true,
    });
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          source: iframe.contentWindow,
          data: { channel: WIDGET_CHANNEL, token, type: "ready" },
        })
      );
    });
    expect(postSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: WIDGET_CHANNEL,
        token,
        type: "mount",
        code: SAMPLE_BUILD.bundle_js,
        props: { curvature: 2.0, lr: 0.95 },
      }),
      "*"
    );
  });
});

describe("WidgetFrame crash, hang watchdog, and reset recovery", () => {
  it("recovers from unresponsive hangs with fallback and resets with a fresh token", () => {
    vi.useFakeTimers();
    const onErr = vi.fn();
    render(
      <MemoryRouter>
        <WidgetFrame
          preloadedBuild={SAMPLE_BUILD}
          heartbeatMs={50}
          hangTimeoutMs={50}
          onRuntimeError={onErr}
        />
      </MemoryRouter>
    );
    const iframe = screen.getByTitle("Optimizer lab") as HTMLIFrameElement;
    const token = /pathiel-widget-token" content="([^"]+)"/.exec(iframe.srcdoc)?.[1] ?? "";
    const fakeWin = { postMessage: vi.fn() };
    Object.defineProperty(iframe, "contentWindow", { value: fakeWin, configurable: true });

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          source: fakeWin as unknown as Window,
          data: { channel: WIDGET_CHANNEL, token, type: "mounted" },
        })
      );
    });
    act(() => {
      vi.advanceTimersByTime(120);
    });
    expect(screen.getByRole("alert").textContent).toContain("stopped responding");
    expect(screen.getByText(/Update multiplier/)).toBeTruthy();
    expect(onErr).toHaveBeenCalledWith(expect.objectContaining({ kind: "hang" }));

    fireEvent.click(screen.getByRole("button", { name: /Reset widget/ }));
    expect(screen.queryByRole("alert")).toBeNull();
    const freshIframe = screen.getByTitle("Optimizer lab") as HTMLIFrameElement;
    const freshToken =
      /pathiel-widget-token" content="([^"]+)"/.exec(freshIframe.srcdoc)?.[1] ?? "";
    expect(freshToken).not.toBe(token);
  });
});

describe("Markdown reveals and embeds", () => {
  it("parses widget/check embeds and preserves code fences inside reveal blocks", () => {
    expect(parseWidgetEmbed('{"id":"dl:opt-lab","props":{"lr":0.9},"height":400}')).toEqual({
      id: "dl:opt-lab",
      props: { lr: 0.9 },
      caption: undefined,
      height: 400,
    });
    expect(parseCheckEmbed("dl:oscillation-check")).toEqual({ id: "dl:oscillation-check" });

    const md = [
      "Intro paragraph.",
      "",
      ":::reveal Formal derivation",
      "```python",
      "# ::: inside code fence is ignored",
      "```",
      ":::",
    ].join("\n");
    const nodes = parseBlocks(md);
    expect(nodes).toHaveLength(2);
    expect(nodes[1]).toMatchObject({
      type: "block",
      name: "reveal",
      title: "Formal derivation",
      flags: [],
    });
  });

  it("renders advisory progressive disclosure and keeps prose/checks usable if a widget fails", () => {
    const md = [
      "Surrounding explanation stays readable.",
      "",
      "```widget",
      "{ invalid json",
      "```",
      "",
      ":::reveal Hint",
      "Hidden hint content.",
      ":::",
      "",
      "```check",
      '{"id":"dl:check-1","title":"Verify oscillation condition"}',
      "```",
    ].join("\n");
    render(
      <MemoryRouter>
        <Markdown>{md}</Markdown>
      </MemoryRouter>
    );
    expect(screen.getByText("Surrounding explanation stays readable.")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Invalid JSON");
    expect(screen.queryByText("Hidden hint content.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show all sections" }));
    expect(screen.getByText("Hidden hint content.")).toBeTruthy();
    expect(screen.getByText("Verify oscillation condition")).toBeTruthy();
  });
});

describe("Topic material tag separation, lesson checks, and WidgetInspector", () => {
  it("separates topic materials by tag and offers direct lesson checks", () => {
    render(
      <MemoryRouter>
        <Materials ctx={SAMPLE_TOPIC_CONTEXT} topic={SAMPLE_TOPIC} />
        <LessonCheckBar ctx={SAMPLE_TOPIC_CONTEXT} assessmentIds={CHECK_IDS} />
      </MemoryRouter>
    );
    expect(screen.getByText("Comprehensive optimization notes")).toBeTruthy();
    expect(screen.getByText("Can a stable optimizer oscillate?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "interactive" }));
    expect(screen.queryByText("Comprehensive optimization notes")).toBeNull();
    expect(screen.getByText("Can a stable optimizer oscillate?")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Jump to check/ })).toBeTruthy();
  });

  it("lets authors inspect and validate custom props JSON in WidgetInspector", () => {
    render(
      <MemoryRouter>
        <WidgetInspector doc={INSPECTOR_DOC} data={INSPECTOR_DATA} />
      </MemoryRouter>
    );
    const area = screen.getByLabelText("Preview props JSON");
    fireEvent.change(area, { target: { value: "not json" } });
    fireEvent.click(screen.getByRole("button", { name: /Apply props/ }));
    expect(screen.getByText(/not valid JSON|Unexpected token/i)).toBeTruthy();

    fireEvent.change(area, { target: { value: '{"lr": 0.9}' } });
    fireEvent.click(screen.getByRole("button", { name: /Apply props/ }));
    expect(screen.getByText(/```widget/).textContent).toContain('"lr": 0.9');
  });
});
