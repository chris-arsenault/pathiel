import { afterEach, describe, expect, it, vi } from "vitest";
import {
  apiUrl,
  attemptHref,
  contentApi,
  displayKind,
  itemHref,
  operation,
  pathHref,
  setAccessToken,
  setApiAuthMode,
} from "./api";
import { isWorkspaceNavActive } from "./navState";

describe("api helpers", () => {
  afterEach(() => {
    setApiAuthMode("local");
    setAccessToken(null);
    window.__APP_CONFIG__ = undefined;
    vi.restoreAllMocks();
  });

  it("formats display labels and encoded routes", () => {
    expect(displayKind("worked_example")).toBe("Worked example");
    expect(itemHref("dl:moe")).toBe("/knowledge/dl%3Amoe");
    expect(itemHref("dl:moe", "dsp:path")).toBe("/knowledge/dl%3Amoe?path=dsp%3Apath");
    expect(pathHref("dl:advanced-path")).toBe("/paths/dl%3Aadvanced-path");
    expect(attemptHref("abc-123")).toBe("/assessments/attempt/abc-123");
    expect(attemptHref("abc-123", "dsp:path")).toBe("/assessments/attempt/abc-123?path=dsp%3Apath");
  });

  it("builds apiUrl without duplicate slashes", () => {
    window.__APP_CONFIG__ = { apiBaseUrl: "https://api.pathiel.ahara.io///" };
    expect(apiUrl("/api/packages")).toBe("https://api.pathiel.ahara.io/api/packages");
  });

  it("attaches bearer token and parses json errors", async () => {
    setAccessToken("tok-123");
    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ok: true }),
    });
    vi.stubGlobal("fetch", mockFetch);

    const data = await operation<{ ok: boolean }>("orient");
    expect(data.ok).toBe(true);
    expect(mockFetch).toHaveBeenCalledWith(
      "/api/operations/orient",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer tok-123" }),
      })
    );

    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 409,
      json: async () => ({ error: "revision conflict" }),
    });
    await expect(operation("submit_assessment", { attempt_id: "1" })).rejects.toThrow(
      "revision conflict"
    );
  });

  it("invokes domain-native operations like orient and save_knowledge", async () => {
    setAccessToken("tok-domain");
    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        saved: [{ id: "dl:new-concept", revision: 1, status: "created" }],
        changed: 1,
        unchanged: 0,
      }),
    });
    vi.stubGlobal("fetch", mockFetch);

    const res = await operation<{ changed: number }>("save_knowledge", {
      id: "dl:new-concept",
      kind: "concept",
      title: "New Concept",
    });
    expect(res.changed).toBe(1);
    expect(mockFetch).toHaveBeenCalledWith(
      "/api/operations/save_knowledge",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer tok-domain" }),
      })
    );
  });
});

describe("anonymous api mode", () => {
  afterEach(() => {
    setApiAuthMode("local");
    setAccessToken(null);
    vi.restoreAllMocks();
  });

  it("routes anonymous mode requests to /api/public without an Authorization header", async () => {
    setApiAuthMode("anonymous");
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ paths: [] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => [] });
    vi.stubGlobal("fetch", mockFetch);

    await operation("orient");
    await contentApi.packages();

    const firstInit = mockFetch.mock.calls[0]?.[1] as { headers?: Record<string, string> };
    expect(mockFetch.mock.calls[0]?.[0]).toBe("/api/public/operations/orient");
    expect(firstInit.headers?.Authorization).toBeUndefined();
    expect(mockFetch.mock.calls[1]?.[0]).toBe("/api/public/packages");
  });
});

describe("workspace rail navigation", () => {
  it("keeps Learning paths active when viewing topics or lessons within a path", () => {
    expect(isWorkspaceNavActive("/paths", "/paths/dsp-101", "")).toBe(true);
    expect(isWorkspaceNavActive("/paths", "/knowledge/oscillators", "?path=dsp-101")).toBe(true);
    expect(isWorkspaceNavActive("/knowledge", "/knowledge/oscillators", "?path=dsp-101")).toBe(
      false
    );
    expect(
      isWorkspaceNavActive(
        "/paths",
        "/knowledge/first-voice",
        "?topic=oscillators&section=s1&path=dsp-101"
      )
    ).toBe(true);
    expect(isWorkspaceNavActive("/knowledge", "/knowledge/oscillators", "")).toBe(true);
    expect(isWorkspaceNavActive("/paths", "/knowledge/oscillators", "")).toBe(false);
  });
});
