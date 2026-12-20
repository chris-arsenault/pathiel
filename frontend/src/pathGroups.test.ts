import { expect, it } from "vitest";
import { groupPaths } from "./pathGroups";
import type { PathConnection } from "./types";

type Links = Partial<Record<PathConnection["position"], string[]>>;

function path(id: string, links: Links = {}) {
  const connections = Object.entries(links).flatMap(([position, ids]) =>
    ids.map((target) => ({
      id: target,
      title: target,
      position: position as PathConnection["position"],
    }))
  );
  return { id, connections };
}

function shape(paths: ReturnType<typeof path>[]) {
  return groupPaths(paths).map((g) => ({
    steps: g.steps.map((s) => `${s.step}:${s.path.id}`),
    related: g.related.map((p) => p.id),
  }));
}

it("lists successors in study order with their companion, where the first of them stood", () => {
  expect(
    shape([
      path("algebra"),
      path("graduate", { before: ["undergraduate"], related: ["theory"] }),
      path("school", { after: ["undergraduate"] }),
      path("theory", { related: ["graduate"] }),
      path("undergraduate", { before: ["school"], after: ["graduate"] }),
      path("zoology"),
    ])
  ).toEqual([
    { steps: ["1:algebra"], related: [] },
    { steps: ["1:school", "2:undergraduate", "3:graduate"], related: ["theory"] },
    { steps: ["1:zoology"], related: [] },
  ]);
});

it("gives alternatives after the same path the same step", () => {
  expect(
    shape([
      path("a", { after: ["b", "c"] }),
      path("b", { before: ["a"] }),
      path("c", { before: ["a"] }),
    ])
  ).toEqual([{ steps: ["1:a", "2:b", "2:c"], related: [] }]);
});

it("keeps related single paths and related sequences apart", () => {
  expect(
    shape([
      path("a", { after: ["b"], related: ["c"] }),
      path("b", { before: ["a"] }),
      path("c", { after: ["d"], related: ["a"] }),
      path("d", { before: ["c"] }),
      path("e", { related: ["f"] }),
      path("f", { related: ["e"] }),
    ])
  ).toEqual([
    { steps: ["1:a", "2:b"], related: [] },
    { steps: ["1:c", "2:d"], related: [] },
    { steps: ["1:e"], related: [] },
    { steps: ["1:f"], related: [] },
  ]);
});

it("survives contradictory order and links to paths that are not listed", () => {
  const groups = groupPaths([
    path("a", { before: ["b"] }),
    path("b", { before: ["a"] }),
    path("c", { before: ["withdrawn"] }),
  ]);
  expect(groups.map((g) => g.steps.length)).toEqual([2, 1]);
});
