import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import * as api from "./api";
import { AssessmentForm } from "./AssessmentForms";
import type { IndexEntry, StudioIndex } from "./authoringIndex";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const original = { count: 2, tags: ["core"], difficulty: "foundational" as const };
const existing: IndexEntry = {
  collection: "library",
  revision: 3,
  document: {
    id: "test:quiz",
    title: "Review",
    summary: "",
    body: "",
    tags: [],
    links: [],
    data: { type: "assessment", mode: "quiz", questions: ["test:fixed"], draws: [original] },
  },
};
const index: StudioIndex = {
  loading: false,
  refreshing: false,
  error: null,
  entries: [existing],
  collections: [],
  options: [],
  byId: new Map([[existing.document.id, existing]]),
  reload: vi.fn(),
};

it("keeps fixed questions and existing draws when editing a difficulty distribution", async () => {
  const save = vi
    .spyOn(api, "operation")
    .mockResolvedValue({ saved: [{ id: "test:quiz", revision: 4 }] });
  const onSaved = vi.fn();
  render(<AssessmentForm index={index} existing={existing} onSaved={onSaved} />);
  fireEvent.click(screen.getByRole("button", { name: "Add draw" }));
  fireEvent.change(screen.getAllByRole("spinbutton")[1], { target: { value: "4" } });
  fireEvent.change(screen.getAllByRole("combobox", { name: "Difficulty" })[1], {
    target: { value: "advanced" },
  });
  fireEvent.click(screen.getByRole("checkbox", { name: /Shuffle/ }));
  expect(screen.getByText(/7 questions per attempt/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(save).toHaveBeenCalledWith(
    "save_assessment",
    expect.objectContaining({
      expected_revision: 3,
      questions: ["test:fixed"],
      shuffle: true,
      draws: [original, { count: 4, difficulty: "advanced" }],
    })
  );
});
