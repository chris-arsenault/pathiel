import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import * as api from "./api";
import type { IndexEntry, StudioIndex } from "./authoringIndex";
import { PathForm } from "./DomainForms";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const existing: IndexEntry = {
  collection: "library",
  revision: 3,
  document: {
    id: "test:middle",
    title: "Middle",
    summary: "",
    body: "",
    tags: [],
    links: [
      { relation: "prerequisite", target_id: "test:first" },
      { relation: "related", target_id: "test:theory" },
      { relation: "reference", target_id: "test:source" },
    ],
    data: { type: "path", goal: "Learn.", primary: ["test:topic"], branches: [] },
  },
};
const option = (id: string, title: string) => ({ id, title, kind: "path" as const });
const index: StudioIndex = {
  loading: false,
  refreshing: false,
  error: null,
  entries: [existing],
  collections: [],
  options: [
    option("test:first", "First"),
    option("test:last", "Last"),
    option("test:theory", "Theory"),
  ],
  byId: new Map([[existing.document.id, existing]]),
  reload: vi.fn(),
};

it("edits the paths around this one and keeps its other links", async () => {
  const save = vi
    .spyOn(api, "operation")
    .mockResolvedValue({ saved: [{ id: "test:middle", revision: 4 }] });
  const onSaved = vi.fn();
  render(<PathForm index={index} existing={existing} onSaved={onSaved} />);
  const next = screen.getByRole("combobox", { name: /Continue with/ });
  fireEvent.focus(next);
  fireEvent.change(next, { target: { value: "Last" } });
  fireEvent.keyDown(next, { key: "Enter" });
  fireEvent.click(screen.getByRole("button", { name: "Remove Theory" }));
  fireEvent.change(screen.getByLabelText(/Department/), { target: { value: " Music " } });
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(save).toHaveBeenCalledWith(
    "save_path",
    expect.objectContaining({
      department: "Music",
      links: [
        { relation: "reference", target_id: "test:source" },
        { relation: "prerequisite", target_id: "test:first" },
        { relation: "progression", target_id: "test:last" },
      ],
    })
  );
});
