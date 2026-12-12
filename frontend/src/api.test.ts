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
} from "./api";

describe("api helpers", () => {
  afterEach(() => {
    setAccessToken(null);
    window.__APP_CONFIG__ = undefined;
    vi.restoreAllMocks();
  });

  it("formats display labels and encoded routes", () => {
    expect(displayKind("worked_example")).toBe("Worked example");
    expect(itemHref("dl:moe")).toBe("/knowledge/dl%3Amoe");
    expect(pathHref("dl:advanced-path")).toBe("/paths/dl%3Aadvanced-path");
    expect(attemptHref("abc-123")).toBe("/assessments/attempt/abc-123");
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

    const data = await operation<{ ok: boolean }>("get_recommendations");
    expect(data.ok).toBe(true);
    expect(mockFetch).toHaveBeenCalledWith(
      "/api/operations/get_recommendations",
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

  it("posts explicit draft publication requests to /api/drafts/{id}/publish", async () => {
    setAccessToken("tok-pub");
    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        published: true,
        draft_id: "draft-1",
        package_id: "deep-learning",
        changed: 2,
        unchanged: 0,
      }),
    });
    vi.stubGlobal("fetch", mockFetch);

    const res = await contentApi.publishDraft("draft-1", { rationale: "Reviewed citations" });
    expect(res.published).toBe(true);
    expect(res.changed).toBe(2);
    expect(mockFetch).toHaveBeenCalledWith(
      "/api/drafts/draft-1/publish",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer tok-pub" }),
      })
    );
  });
});
