import { describe, expect, it } from "vitest";
import { departmentsOf } from "./pathDepartments";
import type { PathConnection } from "./types";

const path = (id: string, connections: PathConnection[] = []) => ({ id, connections });
const link = (id: string, position: PathConnection["position"]): PathConnection => ({
  id,
  title: id,
  position,
});

describe("departmentsOf", () => {
  it("names each group by its collections and lists departments by name", () => {
    const paths = [
      path("geo:path"),
      path("synth:intro", [link("synth:design", "after"), link("sound:path", "related")]),
      path("synth:design", [link("synth:intro", "before")]),
      path("sound:path", [link("synth:intro", "related")]),
      path("dl:path"),
    ];
    const collectionOf = new Map([
      ["geo:path", "geo"],
      ["synth:intro", "synth"],
      ["synth:design", "synth"],
      ["sound:path", "sound"],
      ["dl:path", "deep-learning"],
    ]);
    const packages = [
      { id: "deep-learning", title: "Advanced Deep Learning", version: "1" },
      { id: "geo", title: "geo", version: "1" },
    ];
    const found = departmentsOf(paths, collectionOf, packages);
    expect(found.map((d) => d.name)).toEqual(["Advanced Deep Learning", "Geo", "Synth and Sound"]);
    const music = found[2].groups[0];
    expect(music.steps.map((s) => s.path.id)).toEqual(["synth:intro", "synth:design"]);
    expect(music.related.map((p) => p.id)).toEqual(["sound:path"]);
  });

  it("lists a group under the department its author named", () => {
    const paths = [
      { ...path("sound:path", [link("synth:intro", "related")]) },
      { ...path("synth:intro", [link("synth:design", "after")]), department: "" },
      { ...path("synth:design", [link("synth:intro", "before")]), department: " Music " },
      { ...path("theory:path"), department: "Music" },
      path("geo:path"),
    ];
    const collectionOf = new Map([["geo:path", "geo"]]);
    const found = departmentsOf(paths, collectionOf, []);
    expect(found.map((d) => [d.name, d.groups.length])).toEqual([
      ["Geo", 1],
      ["Music", 2],
    ]);
  });

  it("shares a department between unconnected paths of one collection", () => {
    const paths = [path("geo:a"), path("geo:b"), path("loose")];
    const collectionOf = new Map([
      ["geo:a", "geo"],
      ["geo:b", "geo"],
    ]);
    const found = departmentsOf(paths, collectionOf, []);
    expect(found.map((d) => [d.name, d.groups.length])).toEqual([
      ["Geo", 2],
      ["Other paths", 1],
    ]);
  });
});
