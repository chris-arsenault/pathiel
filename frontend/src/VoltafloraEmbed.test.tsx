import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseVoltafloraEmbed } from "./markdownBlocks";
import { Markdown } from "./MarkdownView";

const PINNED_HASH = "a".repeat(64);

const EXERCISE_TEXT = [
  'Voltaflora patch 1 "Low-Pass Filter Lab"',
  'From "lowpass-filter-lab"',
  "Voices 2",
  "Add osc",
  "Add osc as osc2",
  "Add filter",
  "Set filter.Cutoff to 950",
  "Add env as fenv",
  "Add env",
  "Add vca",
  "Connect note.Pitch to osc.Pitch",
  "Connect note.Pitch to osc2.Pitch",
  "Connect note.Gate to fenv.Gate",
  "Connect note.Gate to env.Gate",
  "Connect osc.Out to filter.In",
  "Connect filter.Out to vca.In",
  "Connect env.Env to vca.CV",
  "Connect vca.Out to instrument",
  "Map fenv.Env to filter.Cutoff by 0.4",
].join("\n");

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("parseVoltafloraEmbed", () => {
  it("parses plain Seedbank slugs and full default-locked exercise policies", () => {
    expect(parseVoltafloraEmbed("subtractive-lowpass")).toEqual({
      seedbank: "subtractive-lowpass",
      policy: {},
    });

    const parsed = parseVoltafloraEmbed(
      JSON.stringify({
        seedbank: "subtractive-lowpass",
        sha256: PINNED_HASH,
        modules: ["osc", "filter", "vca"],
        editable: {
          params: { "filter.Cutoff": [0.15, 0.9], "filter.Res": true },
          analog: ["filter"],
        },
        inspect: ["scope", "spectrum"],
        style: "Bass",
        height: 520,
        caption: "Sweep the cutoff",
      })
    );
    expect(parsed).toEqual({
      seedbank: "subtractive-lowpass",
      policy: {
        modules: ["osc", "filter", "vca"],
        editable: {
          params: { "filter.Cutoff": [0.15, 0.9], "filter.Res": true },
          wires: undefined,
          mods: undefined,
          analog: ["filter"],
          bypass: undefined,
        },
        inspect: ["scope", "spectrum"],
        style: "Bass",
      },
      height: 520,
      title: undefined,
      caption: "Sweep the cutoff",
    });
  });

  it("rejects malformed JSON, invalid slugs, bad sha256 digests, and inverted clamps", () => {
    expect(parseVoltafloraEmbed("  ")).toEqual({
      error: "Empty voltaflora synthesizer exercise block.",
    });
    expect(parseVoltafloraEmbed("Not A Slug!")).toEqual({
      error: "Invalid Voltaflora Seedbank slug 'Not A Slug!'.",
    });
    expect(parseVoltafloraEmbed("{bad")).toEqual({
      error: "Invalid JSON in voltaflora embed block.",
    });
    expect(parseVoltafloraEmbed('{"seedbank":"ok-slug","unknown":1}')).toEqual({
      error: "Unknown field 'unknown' in voltaflora embed block.",
    });
    expect(parseVoltafloraEmbed('{"seedbank":"ok-slug","sha256":"123"}')).toEqual({
      error: "Voltaflora embed 'sha256' must be a 64-character lowercase hex digest.",
    });
    expect(
      parseVoltafloraEmbed(
        '{"seedbank":"ok-slug","editable":{"params":{"filter.Cutoff":[0.9,0.2]}}}'
      )
    ).toEqual({
      error:
        "Voltaflora 'editable.params' must be an array of 'node.Param' strings or an object of booleans / [min, max] ranges.",
    });
  });
});

describe("fenced voltaflora embeds in Markdown", () => {
  it("loads the Seedbank item as text, finds modules by their written names, renders unlocked vs locked controls, and links to Voltaflora", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ agentText: EXERCISE_TEXT }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(
      <MemoryRouter>
        <Markdown>
          {[
            ":::figure Resonant filter exercise",
            "```voltaflora",
            JSON.stringify({
              seedbank: "lowpass-filter-lab",
              sha256: PINNED_HASH,
              modules: ["osc", "osc2", "filter", "fenv", "vca"],
              editable: {
                params: { "osc2.Fine": true },
              },
              inspect: ["scope"],
              height: 500,
            }),
            "```",
            ":::",
          ].join("\n")}
        </Markdown>
      </MemoryRouter>
    );

    const rack = await screen.findByTestId("voltaflora-embedded-rack", {}, { timeout: 10000 });
    expect(rack).toBeTruthy();
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://api.voltaflora.ahara.io/api/public/items/lowpass-filter-lab/document",
      expect.objectContaining({ method: "GET" })
    );

    const openLink = await screen.findByTestId("vf-open-link", {}, { timeout: 10000 });
    expect(openLink.getAttribute("href")).toBe(
      "https://voltaflora.ahara.io/?open=lowpass-filter-lab"
    );

    expect(screen.getByTestId("vf-policy-tag").textContent).toBe("1 unlocked control");
    expect(screen.getByRole("slider", { name: "osc2 Fine" }).getAttribute("aria-disabled")).toBe(
      "false"
    );
    expect(screen.getByRole("slider", { name: "osc Wave" }).getAttribute("aria-disabled")).toBe(
      "true"
    );
  }, 15000);
});
