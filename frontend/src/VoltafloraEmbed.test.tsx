import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseVoltafloraEmbed } from "./markdownBlocks";
import { Markdown } from "./MarkdownView";

async function makeSeedbankBundleFixture(name = "Low-Pass Exercise"): Promise<{
  bundle: Record<string, unknown>;
  sha256: string;
}> {
  const agentText = [
    `Voltaflora patch 1 "${name}"`,
    "Voices 2",
    "Add osc as osc",
    "Set osc.Wave to Saw",
    "Add filter as filter",
    "Set filter.Cutoff to 950",
    "Set filter.Res to 0.3",
    "Add vca as vca",
    "Set vca.Level to 0.7",
    "Connect note.Pitch to osc.Pitch",
    "Connect osc.Out to filter.In",
    "Connect filter.Out to vca.In",
    "Connect vca.Out to instrument",
  ].join("\n");

  const rawBytes = new TextEncoder().encode(agentText);
  const digest = await crypto.subtle.digest("SHA-256", rawBytes);
  const sha256 = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join(
    ""
  );

  const cs = new CompressionStream("gzip");
  const writer = cs.writable.getWriter();
  const gzPromise = new Response(cs.readable).arrayBuffer();
  await writer.write(rawBytes);
  await writer.close();
  const gzBuf = await gzPromise;
  const gzBytes = new Uint8Array(gzBuf);
  let bin = "";
  for (const byte of gzBytes) bin += String.fromCharCode(byte);
  const ownBytesB64 = btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

  return {
    sha256,
    bundle: {
      version: 2,
      rootSha256: sha256,
      name,
      components: [
        {
          sha256,
          kind: "patch",
          ownBytesB64,
          rawSize: rawBytes.byteLength,
          refs: [],
        },
      ],
    },
  };
}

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

    const sha = "a".repeat(64);
    const parsed = parseVoltafloraEmbed(
      JSON.stringify({
        seedbank: "subtractive-lowpass",
        sha256: sha,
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
      sha256: sha,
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
  it("fetches a pinned Seedbank bundle, renders unlocked vs locked controls, and links to Voltaflora", async () => {
    const { bundle, sha256 } = await makeSeedbankBundleFixture("Low-Pass Filter Lab");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(bundle), {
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
              sha256,
              modules: ["osc", "filter", "vca"],
              editable: {
                params: { "filter.Cutoff": [0.2, 0.8] },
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
      `https://api.voltaflora.ahara.io/api/public/components/${sha256}/bundle`,
      expect.objectContaining({ method: "GET" })
    );

    const openLink = await screen.findByTestId("vf-open-link", {}, { timeout: 10000 });
    expect(openLink.getAttribute("href")).toBe(
      `https://voltaflora.ahara.io/?open=lowpass-filter-lab&component=${sha256}`
    );

    expect(screen.getByTestId("vf-policy-tag").textContent).toBe("1 unlocked control");
    expect(
      screen.getByRole("slider", { name: "filter Cutoff" }).getAttribute("aria-disabled")
    ).toBe("false");
    expect(screen.getByRole("slider", { name: "osc Wave" }).getAttribute("aria-disabled")).toBe(
      "true"
    );
  }, 15000);
});
