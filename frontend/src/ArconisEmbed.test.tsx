import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseArconisEmbed } from "./markdownBlocks";
import { Markdown } from "./MarkdownView";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("parseArconisEmbed", () => {
  it("parses inline canvas statements and JSON url or source configurations", () => {
    const inline = parseArconisEmbed('node x "$x[n]$"\nnode y "$y[n]$" right of x\nx -> y');
    expect(inline).toEqual({
      source: 'node x "$x[n]$"\nnode y "$y[n]$" right of x\nx -> y',
    });

    const uploaded = parseArconisEmbed(
      JSON.stringify({
        url: "https://media.pathiel.ahara.io/id/biquad.arconis",
        height: 440,
        focus: "df2",
        caption: "Direct Form II",
        grid: true,
      })
    );
    expect(uploaded).toEqual({
      url: "https://media.pathiel.ahara.io/id/biquad.arconis",
      source: undefined,
      height: 440,
      focus: "df2",
      caption: "Direct Form II",
      grid: true,
    });
  });

  it("reports empty blocks, unknown fields, and invalid heights or URLs", () => {
    expect(parseArconisEmbed("   ")).toEqual({ error: "Empty arconis diagram block." });
    expect(parseArconisEmbed("{bad")).toEqual({ error: "Invalid JSON in arconis diagram block." });
    expect(parseArconisEmbed('{"url":"https://a.test/x.arconis","extra":1}')).toEqual({
      error: "Unknown field 'extra' in arconis embed block.",
    });
    expect(parseArconisEmbed('{"url":"ftp://a.test/x.arconis"}')).toEqual({
      error: "Arconis embed 'url' must be an https:// media address.",
    });
    expect(parseArconisEmbed('{"url":"https://a.test/x.arconis","height":80}')).toEqual({
      error: "Arconis embed 'height' must be between 160 and 1600.",
    });
  });
});

describe("fenced arconis embeds in Markdown", () => {
  it("renders an inline arconis diagram inside a numbered figure with zoom controls", async () => {
    render(
      <MemoryRouter>
        <Markdown>
          {[
            ":::figure First-order delay",
            "```arconis",
            'node x "$x[n]$" at 0,0 size 100,50',
            'node z "$z^{-1}$" right of x gap 60 size 100,50',
            "x -> z",
            "```",
            ":::",
          ].join("\n")}
        </Markdown>
      </MemoryRouter>
    );

    const viewer = await screen.findByTestId("arconis-viewer", {}, { timeout: 5000 });
    expect(viewer).toBeTruthy();
    expect(screen.getByRole("button", { name: "Zoom in" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Zoom out" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Fit diagram to view" })).toBeTruthy();
    expect(screen.getByText("First-order delay")).toBeTruthy();
  });

  it("fetches and renders an uploaded .arconis file referenced by url", async () => {
    const body = 'arconis 1\ntitle "Biquad"\nnode sum "Summing junction" at 0,0 size 120,60\n';
    const fetchMock = vi.fn(
      async () => new Response(body, { status: 200, headers: { "content-type": "text/plain" } })
    );
    vi.stubGlobal("fetch", fetchMock);

    render(
      <MemoryRouter>
        <Markdown>
          {[
            "```arconis",
            '{"url":"https://media.pathiel.ahara.io/id/biquad.arconis","caption":"Uploaded biquad","height":400}',
            "```",
          ].join("\n")}
        </Markdown>
      </MemoryRouter>
    );

    const viewer = await screen.findByTestId("arconis-viewer", {}, { timeout: 5000 });
    expect(viewer).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Uploaded biquad")).toBeTruthy();
  });
});
