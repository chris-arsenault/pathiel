import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { SvgPanel, VolvelleFigure, type SceneDef } from "volvelle/viewer";
import { describe, expect, it } from "vitest";
import { MarkdownChunk } from "./MarkdownProse";

const SCENES: readonly SceneDef[] = [
  { id: "intro", title: "Intro" },
  { id: "arrival", title: "Arrival" },
];

const VIEWBOX: readonly [number, number, number, number] = [0, 0, 200, 100];

describe("MarkdownProse vv: Volvelle cue bus links", () => {
  it("routes vv: prose links through Volvelle's core cue bus to mounted figures", () => {
    const { container } = render(
      <MemoryRouter>
        <VolvelleFigure id="lunar" scenes={SCENES}>
          <SvgPanel
            id="orbit"
            viewBox={VIEWBOX}
            svg='<circle id="moonNode" cx="80" cy="40" r="10" />'
          />
        </VolvelleFigure>
        <MarkdownChunk content="See [arrival](vv:lunar:scene:arrival) and [Moon](vv:lunar:highlight:moonNode)." />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("button", { name: "arrival" }));
    expect(container.querySelector("[data-volvelle-scene='arrival']")).not.toBeNull();

    const moonBtn = screen.getByRole("button", { name: "Moon" });
    fireEvent.mouseEnter(moonBtn);
    const moonCircle = container.querySelector("[data-volvelle-raw-id='moonNode']");
    expect(moonCircle?.getAttribute("class") ?? "").toContain("is-highlighted");
  });
});
