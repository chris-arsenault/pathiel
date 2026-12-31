import { fireEvent, render, screen } from "@testing-library/react";
import { useCallback, useRef } from "react";
import { MemoryRouter } from "react-router-dom";
import { useVolvelleMount } from "volvelle/react";
import { VolvelleFigure, type SceneDef } from "volvelle/viewer";
import { describe, expect, it } from "vitest";
import { MarkdownChunk } from "./MarkdownProse";

const SCENES: readonly SceneDef[] = [
  { id: "intro", title: "Intro" },
  { id: "arrival", title: "Arrival" },
];

const VIEWBOX: readonly [number, number, number, number] = [0, 0, 200, 100];

function LunarFigureHost() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mount = useCallback((el: HTMLElement) => {
    const figure = new VolvelleFigure(el, { id: "lunar", scenes: SCENES });
    figure.svgPanel({
      id: "orbit",
      viewBox: VIEWBOX,
      svg: '<circle id="moonNode" cx="80" cy="40" r="10" />',
    });
    return figure;
  }, []);
  useVolvelleMount(hostRef, mount);
  return <div ref={hostRef} />;
}

describe("MarkdownProse vv: Volvelle cue bus links", () => {
  it("routes vv: prose links through Volvelle's core cue bus to mounted figures", () => {
    const { container } = render(
      <MemoryRouter>
        <LunarFigureHost />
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
