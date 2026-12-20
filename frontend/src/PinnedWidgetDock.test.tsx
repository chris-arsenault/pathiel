import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { PinnableEmbed, PinnedWidgetProvider } from "./PinnedWidgetDock";

afterEach(cleanup);

it("pins a widget to the right workbench and switches pins without remounting the child DOM node", () => {
  const { container } = render(
    <PinnedWidgetProvider className="page page-reading">
      <PinnableEmbed label="First Voice">
        <div data-testid="live-synth">Synth Canvas</div>
      </PinnableEmbed>
      <PinnableEmbed label="Filter Sweep">
        <div data-testid="second-synth">Filter Canvas</div>
      </PinnableEmbed>
    </PinnedWidgetProvider>
  );

  const page = container.querySelector(".page-reading")!;
  const liveNodeBefore = screen.getByTestId("live-synth");
  expect(page.classList.contains("has-pinned-widget")).toBe(false);

  const pinButtons = screen.getAllByRole("button", { name: /Pin to side/i });
  fireEvent.click(pinButtons[0]);

  expect(page.classList.contains("has-pinned-widget")).toBe(true);
  expect(screen.getByTestId("pinned-widget-workbench")).toBeTruthy();
  expect(screen.getByText(/Pinned to side/i)).toBeTruthy();
  // Exact same live DOM instance is preserved so WebAudio/iframes never restart.
  expect(screen.getByTestId("live-synth")).toBe(liveNodeBefore);

  // Pinning the second widget automatically unpins the first.
  fireEvent.click(screen.getByRole("button", { name: /Pin to side/i }));
  expect(screen.getByTestId("pinned-widget-workbench").textContent).toContain("Filter Sweep");

  // Unpin returns the page to normal flow while still keeping the exact DOM node alive.
  fireEvent.click(screen.getAllByRole("button", { name: /Unpin/i })[0]);
  expect(page.classList.contains("has-pinned-widget")).toBe(false);
  expect(screen.getByTestId("live-synth")).toBe(liveNodeBefore);
});
