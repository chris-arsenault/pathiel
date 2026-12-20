import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { AuthoringPage } from "./Authoring";
import { DEFAULT_SESSION, SessionContext } from "./sessionContext";
import type { ContentData, PackageEntry } from "./types";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
});
afterAll(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function item(id: string, title: string, data: ContentData): PackageEntry {
  return {
    expected_revision: 3,
    document: { id, title, data, tags: [], links: [], summary: "", body: "" },
  };
}

const entries = [
  item("s:p", "Old route", {
    type: "path",
    primary: ["s:t"],
    goal: "Study",
    branches: [],
    assessments: ["s:q"],
  }),
  item("s:t", "Topic A", {
    type: "topic",
    materials: ["s:l"],
    objectives: [],
    depth: "core",
    resources: [],
    assessments: ["s:q"],
    sections: [
      {
        id: "one",
        title: "Section",
        description: "",
        objective_ids: [],
        prerequisites: [],
        assessments: [],
        materials: [{ item_id: "s:l", role: "instruction", required: true, objective_ids: [] }],
      },
    ],
  }),
  item("s:l", "Lesson A", { type: "lesson", assessments: ["s:q"] }),
  item("s:q", "Practice A", { type: "assessment", mode: "practice", questions: [] }),
];

const admin = { ...DEFAULT_SESSION, role: "admin" as const };
const route = (id: string) => [`/authoring?edit=${id}`];

function studio(id: string, role: "admin" | "author" = "admin", conflict = false) {
  const calls: unknown[] = [];
  let published = entries;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith("/packages")) return Response.json([{ id: "sample", title: "Sample" }]);
      if (url.endsWith("/packages/sample"))
        return Response.json({ id: "sample", entries: published });
      const payload = JSON.parse(String(init.body));
      calls.push([url, payload]);
      if (conflict) {
        return Response.json(
          { code: "content_in_use", references: [{ source_id: "s:t", target_id: "s:l" }] },
          { status: 409 }
        );
      }
      const ids = payload.items?.map((i: { id: string }) => i.id) ?? [payload.id];
      published = published.filter((e) => !ids.includes(e.document.id));
      return Response.json({ deleted: ids, changed: ids.length });
    })
  );
  render(
    <MemoryRouter initialEntries={route(id)}>
      <SessionContext.Provider value={role === "admin" ? admin : DEFAULT_SESSION}>
        <AuthoringPage />
      </SessionContext.Provider>
    </MemoryRouter>
  );
  return calls;
}

async function click(name: string) {
  fireEvent.click(await screen.findByRole("button", { name }));
}

it("keeps curriculum deletion out of a granted author's editor", async () => {
  studio("s:p", "author");
  await screen.findByRole("heading", { name: "Old route" });
  expect(screen.queryByRole("button", { name: "Delete path" })).toBeNull();
});

it("cancels without a write, then deletes just the guarded path and refreshes the index", async () => {
  const calls = studio("s:p");
  await click("Delete path");
  await click("Cancel");
  expect(calls).toEqual([]);
  await click("Delete path");
  await click("Delete path only");
  await screen.findByText("Deleted Old route.");
  expect(calls).toEqual([["/api/operations/delete_path", { id: "s:p", expected_revision: 3 }]]);
  await waitFor(() => expect(screen.queryByRole("button", { name: "Old route" })).toBeNull());
  expect(screen.getByRole("button", { name: "Topic A" })).toBeTruthy();
});

it("batches selected topics and lessons once and keeps practice sets", async () => {
  const calls = studio("s:p");
  await click("Delete path");
  await click("Select all 2");
  await click("Delete 3 items");
  await screen.findByText("Deleted 3 items.");
  expect(calls).toEqual([
    [
      "/api/operations/batch_delete",
      {
        items: [
          { kind: "path", id: "s:p", expected_revision: 3 },
          { kind: "topic", id: "s:t", expected_revision: 3 },
          { kind: "lesson", id: "s:l", expected_revision: 3 },
        ],
      },
    ],
  ]);
  expect(screen.getByRole("button", { name: "Practice A" })).toBeTruthy();
});

it("links to the item that still uses a lesson and keeps the editor open", async () => {
  studio("s:l", "admin", true);
  await click("Delete lesson");
  await click("Delete lesson only");
  await screen.findByText(/Nothing was deleted/);
  expect(screen.getByRole("link", { name: "Topic A" }).getAttribute("href")).toContain(
    "edit=s%3At"
  );
  expect(screen.getByRole("dialog")).toBeTruthy();
});
