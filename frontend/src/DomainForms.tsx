import { useState, type FormEvent } from "react";
import { operation } from "./api";
import { useAction } from "./hooks";
import { Panel } from "./components";
import { FormFooter, TextAreaField, TextField } from "./FormFields";
import { formatSaved, parseObjectives, splitList, type SaveResp } from "./formUtils";
import type { ContentDetail, ResourceUse } from "./types";

const VALID_KNOWLEDGE_KINDS = ["lesson", "concept", "term", "article", "worked_example"];
const EMPTY_KNOWLEDGE = {
  id: "",
  kind: "concept",
  title: "",
  summary: "",
  body: "",
  tags: "",
  aliases: "",
  rationale: "",
};

function initKnowledge(initial?: ContentDetail | null) {
  if (!initial) {
    return EMPTY_KNOWLEDGE;
  }
  const doc = initial.document;
  const kind = VALID_KNOWLEDGE_KINDS.includes(doc.data.type) ? doc.data.type : "concept";
  return {
    id: doc.id,
    kind,
    title: doc.title,
    summary: doc.summary,
    body: doc.body,
    tags: doc.tags.join(", "),
    aliases: doc.data.type === "term" ? doc.data.aliases.join(", ") : "",
    rationale: "",
  };
}

function buildKnowledgePayload(form: typeof EMPTY_KNOWLEDGE, initial?: ContentDetail | null) {
  return {
    id: form.id.trim(),
    kind: form.kind,
    title: form.title.trim(),
    summary: form.summary,
    body: form.body,
    tags: splitList(form.tags),
    aliases: form.kind === "term" ? splitList(form.aliases) : [],
    expected_revision: initial && initial.document.id === form.id.trim() ? initial.revision : null,
    rationale: form.rationale.trim() || null,
    provider: "web",
  };
}

export function KnowledgeForm({ initial }: { initial?: ContentDetail | null }) {
  const [form, setForm] = useState(() => initKnowledge(initial));
  const [saved, setSaved] = useState("");
  const action = useAction();
  const bind = (key: keyof typeof EMPTY_KNOWLEDGE) => (val: string) =>
    setForm((f) => ({ ...f, [key]: val }));

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaved("");
    action.run(
      () => operation<SaveResp>("save_knowledge", buildKnowledgePayload(form, initial)),
      (res) => setSaved(formatSaved(res))
    );
  }

  return (
    <Panel
      title="Knowledge item"
      subtitle="Create or revise a lesson, concept, term, article, or worked example directly."
    >
      <form className="stack-form" onSubmit={onSubmit}>
        <div className="form-row">
          <TextField
            label="Stable ID"
            required
            placeholder="dl:new-concept"
            value={form.id}
            onChange={bind("id")}
          />
          <label>
            Kind
            <select value={form.kind} onChange={(e) => bind("kind")(e.target.value)}>
              <option value="lesson">Lesson</option>
              <option value="concept">Concept</option>
              <option value="term">Term</option>
              <option value="article">Article</option>
              <option value="worked_example">Worked example</option>
            </select>
          </label>
        </div>
        <TextField label="Title" required value={form.title} onChange={bind("title")} />
        <TextField label="Summary" value={form.summary} onChange={bind("summary")} />
        <TextAreaField
          label="Body (Markdown, KaTeX, Mermaid, pathiel: links)"
          rows={10}
          value={form.body}
          onChange={bind("body")}
        />
        <div className="form-row">
          <TextField label="Tags (comma-separated)" value={form.tags} onChange={bind("tags")} />
          {form.kind === "term" && (
            <TextField
              label="Aliases (comma-separated)"
              value={form.aliases}
              onChange={bind("aliases")}
            />
          )}
          <TextField
            label="Revision rationale (optional)"
            value={form.rationale}
            onChange={bind("rationale")}
          />
        </div>
        <FormFooter
          label="Save knowledge item"
          pending={action.pending}
          error={action.error}
          saved={saved}
        />
      </form>
    </Panel>
  );
}

type TopicState = {
  id: string;
  title: string;
  summary: string;
  depth: string;
  body: string;
  objectives: string;
  materials: string;
  prerequisites: string;
  assessments: string;
  resources: ResourceUse[];
};

const EMPTY_TOPIC: TopicState = {
  id: "",
  title: "",
  summary: "",
  depth: "graduate",
  body: "",
  objectives: "",
  materials: "",
  prerequisites: "",
  assessments: "",
  resources: [],
};

function initTopic(initial?: ContentDetail | null): TopicState {
  const doc = initial?.document;
  const data = doc?.data;
  if (!doc || !data || data.type !== "topic") {
    return EMPTY_TOPIC;
  }
  const prereqs = doc.links.filter((l) => l.relation === "prerequisite").map((l) => l.target_id);
  return {
    id: doc.id,
    title: doc.title,
    summary: doc.summary,
    depth: data.depth,
    body: doc.body,
    objectives: data.objectives.map((o) => `${o.id}: ${o.text}`).join("\n"),
    materials: data.materials.join(", "),
    prerequisites: prereqs.join(", "),
    assessments: data.assessments.join(", "),
    resources: data.resources,
  };
}

function buildTopicPayload(form: TopicState, initial?: ContentDetail | null) {
  return {
    id: form.id.trim(),
    title: form.title.trim(),
    summary: form.summary,
    depth: form.depth,
    body: form.body,
    objectives: parseObjectives(form.objectives),
    materials: splitList(form.materials),
    prerequisites: splitList(form.prerequisites),
    assessments: splitList(form.assessments),
    resources: form.resources,
    expected_revision: initial && initial.document.id === form.id.trim() ? initial.revision : null,
    provider: "web",
  };
}

export function TopicForm({ initial }: { initial?: ContentDetail | null }) {
  const [form, setForm] = useState(() => initTopic(initial));
  const [saved, setSaved] = useState("");
  const action = useAction();
  const bind = (key: Exclude<keyof TopicState, "resources">) => (val: string) =>
    setForm((f) => ({ ...f, [key]: val }));

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaved("");
    action.run(
      () => operation<SaveResp>("save_topic", buildTopicPayload(form, initial)),
      (res) => setSaved(formatSaved(res))
    );
  }

  return (
    <Panel
      title="Topic"
      subtitle="Create or revise a reusable topic with objectives, materials, and prerequisites."
    >
      <form className="stack-form" onSubmit={onSubmit}>
        <div className="form-row">
          <TextField
            label="Topic ID"
            required
            placeholder="dl:new-topic"
            value={form.id}
            onChange={bind("id")}
          />
          <TextField label="Depth" value={form.depth} onChange={bind("depth")} />
        </div>
        <TextField label="Title" required value={form.title} onChange={bind("title")} />
        <TextField label="Summary" value={form.summary} onChange={bind("summary")} />
        <TextAreaField
          label="Objectives (one per line as id: objective text)"
          rows={3}
          value={form.objectives}
          onChange={bind("objectives")}
        />
        <div className="form-row">
          <TextField
            label="Prerequisites (comma-separated)"
            value={form.prerequisites}
            onChange={bind("prerequisites")}
          />
          <TextField
            label="Materials (comma-separated)"
            value={form.materials}
            onChange={bind("materials")}
          />
          <TextField
            label="Assessments (comma-separated)"
            value={form.assessments}
            onChange={bind("assessments")}
          />
        </div>
        <TextAreaField
          label="Overview body (Markdown)"
          rows={6}
          value={form.body}
          onChange={bind("body")}
        />
        <FormFooter
          label="Save topic"
          pending={action.pending}
          error={action.error}
          saved={saved}
        />
      </form>
    </Panel>
  );
}

const EMPTY_RESOURCE = {
  id: "",
  title: "",
  url: "",
  resourceType: "paper",
  authors: "",
  publication: "",
  summary: "",
};

function initResource(initial?: ContentDetail | null) {
  const doc = initial?.document;
  const data = doc?.data;
  if (!doc || !data || data.type !== "resource") {
    return EMPTY_RESOURCE;
  }
  return {
    id: doc.id,
    title: doc.title,
    url: data.url,
    resourceType: data.resource_type,
    authors: data.authors.join(", "),
    publication: data.publication ?? "",
    summary: doc.summary,
  };
}

export function ResourceForm({ initial }: { initial?: ContentDetail | null }) {
  const [form, setForm] = useState(() => initResource(initial));
  const [saved, setSaved] = useState("");
  const action = useAction();
  const bind = (key: keyof typeof EMPTY_RESOURCE) => (val: string) =>
    setForm((f) => ({ ...f, [key]: val }));

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaved("");
    const rev = initial && initial.document.id === form.id.trim() ? initial.revision : null;
    action.run(
      () =>
        operation<SaveResp>("save_resource", {
          id: form.id.trim(),
          title: form.title.trim(),
          url: form.url.trim(),
          resource_type: form.resourceType.trim(),
          authors: splitList(form.authors),
          publication: form.publication.trim() || null,
          summary: form.summary,
          expected_revision: rev,
          provider: "web",
        }),
      (res) => setSaved(formatSaved(res))
    );
  }

  return (
    <Panel
      title="External resource"
      subtitle="Add a reusable paper, lecture, course, book, video, or repository."
    >
      <form className="stack-form" onSubmit={onSubmit}>
        <div className="form-row">
          <TextField
            label="Resource ID"
            required
            placeholder="dl:res-paper"
            value={form.id}
            onChange={bind("id")}
          />
          <TextField
            label="Resource type"
            required
            value={form.resourceType}
            onChange={bind("resourceType")}
          />
        </div>
        <TextField label="Title" required value={form.title} onChange={bind("title")} />
        <TextField
          label="URL (HTTP/S)"
          required
          type="url"
          value={form.url}
          onChange={bind("url")}
        />
        <div className="form-row">
          <TextField
            label="Authors (comma-separated)"
            value={form.authors}
            onChange={bind("authors")}
          />
          <TextField label="Publication" value={form.publication} onChange={bind("publication")} />
        </div>
        <TextAreaField label="Summary" rows={3} value={form.summary} onChange={bind("summary")} />
        <FormFooter
          label="Save resource"
          pending={action.pending}
          error={action.error}
          saved={saved}
        />
      </form>
    </Panel>
  );
}
