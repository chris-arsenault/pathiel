import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Markdown } from "./MarkdownView";
import { naturalSize, zoomFor, zoomStep } from "./zoom";

type DialogMethods = { showModal?: () => void; close?: () => void };

// The test browser has the dialog element without its methods: stand in for the two the viewer uses.
beforeAll(() => {
  const dialog = HTMLDialogElement.prototype as DialogMethods & HTMLDialogElement;
  dialog.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  dialog.close = function close(this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

afterAll(() => {
  const dialog = HTMLDialogElement.prototype as DialogMethods;
  delete dialog.showModal;
  delete dialog.close;
});

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}", { headers: { "content-type": "application/json" } }))
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderDoc(lines: string[]) {
  return render(
    <MemoryRouter>
      <Markdown>{lines.join("\n")}</Markdown>
    </MemoryRouter>
  );
}

const DRAWING = [
  "```svg",
  '<svg viewBox="0 0 100 40"><text x="4" y="20">float</text></svg>',
  "```",
];

const viewer = () => document.querySelector("dialog.viewer[open]");
const stageWidth = () => document.querySelector<HTMLElement>(".viewer-stage")?.style.width;

describe("enlarging a visual", () => {
  it("opens a drawing in the viewer when it is pressed and puts it back on Close", () => {
    const { container } = renderDoc(DRAWING);
    expect(viewer()).toBeNull();

    fireEvent.click(container.querySelector(".zoom-content svg") as Element);
    expect(viewer()?.querySelector(".viewer-stage svg text")?.textContent).toBe("float");
    expect(viewer()?.querySelector(".viewer-title")?.textContent).toBe("Drawing");
    // One copy only: the page keeps the space, the viewer has the drawing.
    expect(container.querySelector(".zoom-content svg")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(viewer()).toBeNull();
    expect(container.querySelector(".zoom-content svg")).not.toBeNull();
  });

  it("gives the keyboard a button, named after the figure the visual sits in", () => {
    renderDoc([":::figure The *float* train", ...DRAWING, ":::"]);
    fireEvent.click(screen.getByRole("button", { name: "Enlarge Figure 1" }));
    const title = viewer()?.querySelector(".viewer-title");
    expect(title?.querySelector(".figure-label")?.textContent).toBe("Figure 1");
    expect(title?.querySelector("em")?.textContent).toBe("float");
  });

  it("leaves the drawing where it is on a modified click", () => {
    const { container } = renderDoc(DRAWING);
    fireEvent.click(container.querySelector(".zoom-content svg") as Element, { ctrlKey: true });
    expect(viewer()).toBeNull();
  });

  it("leaves a press on a drawing in an answer choice to the choice", () => {
    const { container } = render(
      <MemoryRouter>
        <label>
          <input type="radio" name="q" />
          <Markdown>{DRAWING.join("\n")}</Markdown>
        </label>
      </MemoryRouter>
    );
    fireEvent.click(container.querySelector(".zoom-content svg") as Element);
    expect(viewer()).toBeNull();
    // The button in its corner still enlarges it.
    fireEvent.click(screen.getByRole("button", { name: "Enlarge drawing" }));
    expect(viewer()).not.toBeNull();
  });

  it("opens a drawing at the size it was drawn and steps it larger and smaller", () => {
    renderDoc(DRAWING);
    fireEvent.click(screen.getByRole("button", { name: "Enlarge drawing" }));
    const zoomOut = screen.getByRole("button", { name: "Zoom out" }) as HTMLButtonElement;
    expect(stageWidth()).toBe("100px");
    expect(zoomOut.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(stageWidth()).toBe("150px");
    expect(zoomOut.disabled).toBe(false);
    fireEvent.click(zoomOut);
    expect(stageWidth()).toBe("100px");
  });

  it("enlarges a picture with a paragraph to itself, not one in a sentence or a link", () => {
    const { container } = renderDoc([
      "![A tide curve](https://example.org/curve.png)",
      "",
      "A mark ![mark](https://example.org/mark.png) inside a sentence.",
      "",
      "[![linked](https://example.org/linked.png)](https://example.org/)",
    ]);
    const images = container.querySelectorAll("img");
    expect(images).toHaveLength(3);
    // A picture that has not loaded has nothing to enlarge.
    expect(screen.queryByRole("button", { name: "Enlarge image" })).toBeNull();
    fireEvent.click(images[0]);
    expect(viewer()).toBeNull();

    images.forEach((img) => fireEvent.load(img));
    const buttons = screen.getAllByRole("button", { name: "Enlarge image" });
    expect(buttons).toHaveLength(1);

    fireEvent.click(buttons[0]);
    expect(viewer()?.querySelector(".viewer-title")?.textContent).toBe("A tide curve");
    expect(viewer()?.querySelector("img")?.getAttribute("src")).toBe(
      "https://example.org/curve.png"
    );
  });
});

describe("the size a visual opens at", () => {
  const phone = { width: 328, height: 600, shown: 324 };
  const desktop = { width: 1248, height: 700, shown: 700 };

  it("shows a drawing on a phone at the size it was drawn, so its text can be read", () => {
    const zoom = zoomFor({ width: 660, height: 300, vector: true }, phone);
    expect(zoom.width).toBe(660);
    // Zooming out stops where the whole drawing shows.
    expect(zoom.min).toBe(328);
    expect(zoomStep(zoomStep(zoom, -1), -1).width).toBe(328);
  });

  it("lets a drawing fill a window that is larger, or nearly as large", () => {
    expect(zoomFor({ width: 660, height: 300, vector: true }, desktop).width).toBe(1248);
    expect(zoomFor({ width: 1460, height: 320, vector: true }, desktop).width).toBe(1248);
    // A tall one stops at the window's height.
    expect(zoomFor({ width: 300, height: 600, vector: true }, desktop).width).toBe(350);
    // A small one grows to three times its size and no more.
    expect(zoomFor({ width: 200, height: 100, vector: true }, desktop).width).toBe(600);
  });

  it("fills a large window with a picture, and doubles it on a phone", () => {
    const photo = { width: 4000, height: 2500, vector: false };
    expect(zoomFor(photo, desktop).width).toBe(1120);
    expect(zoomFor(photo, phone).width).toBe(648);
  });

  it("keeps a picture within its own pixels until the reader zooms past them", () => {
    const small = zoomFor({ width: 400, height: 300, vector: false }, phone);
    expect(small.width).toBe(400);
    expect(small.min).toBe(328);
    expect(zoomStep(zoomStep(zoomStep(small, 1), 1), 1).width).toBe(800);
  });

  it("reads the size a drawing states and makes one without a viewBox scale", () => {
    const stage = document.createElement("div");
    stage.innerHTML = '<svg viewBox="0 0 660 300" width="330"></svg>';
    expect(naturalSize(stage)).toEqual({ width: 330, height: 150, vector: true });

    stage.innerHTML = '<svg width="200" height="80"></svg>';
    expect(naturalSize(stage)).toEqual({ width: 200, height: 80, vector: true });
    expect(stage.querySelector("svg")?.getAttribute("viewBox")).toBe("0 0 200 80");
  });
});
