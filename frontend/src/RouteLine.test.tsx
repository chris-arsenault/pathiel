import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { RouteLine } from "./RouteLine";
import type { Branch, PathDetail } from "./types";

afterEach(cleanup);

function detail(primary: string[], branches: Branch[], studied: string[] = []): PathDetail {
  const ids = [...primary, ...branches.flatMap((b) => b.topics)];
  return {
    revision: 1,
    document: {
      id: "s:path",
      title: "Methods",
      summary: "",
      body: "",
      tags: [],
      links: [],
      data: { type: "path", goal: "", primary, branches },
    },
    topics: ids.map((id) => ({
      id,
      title: `Topic ${id}`,
      summary: "",
      data: {
        type: "topic",
        depth: "",
        objectives: [],
        materials: [],
        assessments: [],
        resources: [],
      },
    })),
    pointer_titles: {},
    personal_branches: [],
    activity: studied.map((item_id) => ({ item_id, event: "completed", occurred_at: "" })),
  };
}

const branch = (id: string, from: string, back: string | null, topics: string[]): Branch => ({
  id,
  title: id,
  description: "",
  from_topic: from,
  rejoin_topic: back,
  topics,
});

function stops(container: HTMLElement) {
  return [...container.querySelectorAll("circle")].map((c) => ({
    title: c.textContent,
    x: Number(c.getAttribute("cx")),
    y: Number(c.getAttribute("cy")),
    className: c.getAttribute("class") ?? "",
  }));
}

it("draws every topic as a stop, fills what was studied and rings the next one", () => {
  const { container, getByRole } = render(
    <RouteLine detail={detail(["a", "b", "c"], [], ["a"])} next="b" />
  );
  expect(getByRole("img").getAttribute("aria-label")).toBe("3 topics on the main route, 1 studied");
  expect(stops(container).map((s) => s.className.trim())).toEqual([
    "route-stop route-studied",
    "route-stop route-open route-next",
    "route-stop route-open",
  ]);
});

it("widens a gap until its branch fits and puts the shorter branch above the longer", () => {
  const route = detail(
    ["a", "b", "c", "d"],
    [branch("long", "a", "d", ["l1", "l2"]), branch("short", "b", "c", ["s1", "s2", "s3"])]
  );
  const { container } = render(<RouteLine detail={route} />);
  const at = new Map(stops(container).map((s) => [s.title, s]));
  const main = ["a", "b", "c", "d"].map((id) => at.get(`Topic ${id}`)!.x);
  expect(main[2] - main[1]).toBeGreaterThan(main[1] - main[0]);
  const short = at.get("Topic s1")!;
  const long = at.get("Topic l1")!;
  expect(short.y).toBeLessThan(long.y);
  expect(short.x).toBeGreaterThan(main[1]);
  expect(at.get("Topic s3")!.x).toBeLessThan(main[2]);
});
