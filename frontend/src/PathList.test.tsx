import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it } from "vitest";
import { ConnectedPaths, PathList } from "./PathList";
import type { OrientPath, PathConnection } from "./types";

afterEach(cleanup);

function path(title: string, connections: PathConnection[] = []): OrientPath {
  return { id: title, title, summary: "", completed_topics: 0, total_topics: 2, connections };
}

const to = (id: string, position: PathConnection["position"]) => ({ id, title: id, position });

const LISTED = [
  path("Advanced", [to("Beginner", "before"), to("Theory", "related")]),
  path("Beginner", [to("Advanced", "after")]),
  path("Cooking"),
  path("Theory", [to("Advanced", "related")]),
];

const NEIGHBOURS = [to("Beginner", "before"), to("Expert", "after")];

it("numbers a sequence, keeps its companion with it and leaves other paths alone", () => {
  render(
    <MemoryRouter>
      <PathList anonymous paths={LISTED} />
    </MemoryRouter>
  );
  const group = screen.getByText("2 paths in order").closest("li")!;
  expect(
    within(group)
      .getAllByRole("link")
      .map((a) => a.textContent)
  ).toEqual(["Beginner", "Advanced", "Theory"]);
  expect(within(group).getByText("Beginner").closest("li")!.textContent).toMatch(/^1/);
  expect(screen.getAllByRole("link", { name: "Theory" })).toHaveLength(1);
  expect(screen.getByText("Cooking").closest(".path-group")).toBeNull();
});

it("names the path to take first and the one to continue with", () => {
  render(
    <MemoryRouter>
      <ConnectedPaths connections={NEIGHBOURS} />
    </MemoryRouter>
  );
  expect(screen.getByText("Take first").nextSibling?.textContent).toBe("Beginner");
  expect(screen.getByText("Continue with").nextSibling?.textContent).toBe("Expert");
  expect(screen.queryByText("Related")).toBeNull();
});
