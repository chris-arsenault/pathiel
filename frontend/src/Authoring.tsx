import { useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { contentApi, operation } from "./api";
import { useLoad } from "./hooks";
import { ErrorMessage, Loading, PageHeading } from "./components";
import { KnowledgeForm, ResourceForm, TopicForm } from "./DomainForms";
import { AssessmentForm, BranchForm, QuestionForm } from "./AssessmentForms";
import { BulkTransferTab } from "./BulkTransferTab";
import type { ContentDetail, Context } from "./types";

type AuthorTab = "knowledge" | "topic" | "resource" | "question" | "assessment" | "branch" | "bulk";

const TABS: { id: AuthorTab; label: string }[] = [
  { id: "knowledge", label: "Knowledge" },
  { id: "topic", label: "Topic" },
  { id: "resource", label: "Resource" },
  { id: "question", label: "Question" },
  { id: "assessment", label: "Assessment" },
  { id: "branch", label: "Branch" },
  { id: "bulk", label: "Bulk & Backup" },
];

function tabForContentType(kind: string): AuthorTab {
  if (kind === "topic") {
    return "topic";
  }
  if (kind === "resource") {
    return "resource";
  }
  if (kind === "question") {
    return "question";
  }
  if (kind === "assessment") {
    return "assessment";
  }
  if (kind === "path") {
    return "branch";
  }
  return "knowledge";
}

async function loadEditableItem(editId: string): Promise<ContentDetail> {
  const res = await operation<Context>("read", { id: editId, include_personal: false });
  if (res.content.document.data.type !== "question" || !res.content.package_id) {
    return res.content;
  }
  // Load full question with answer key via explicit authoring export so ordinary read() stays redacted.
  const pkg = await contentApi.export(res.content.package_id);
  const full = pkg.entries.find((e) => e.document.id === editId);
  return full ? { ...res.content, document: full.document } : res.content;
}

const TAB_RENDERERS: Record<AuthorTab, (initial?: ContentDetail | null) => ReactNode> = {
  knowledge: (initial) => (
    <KnowledgeForm key={`k-${initial?.document.id ?? "new"}`} initial={initial} />
  ),
  topic: (initial) => <TopicForm key={`t-${initial?.document.id ?? "new"}`} initial={initial} />,
  resource: (initial) => (
    <ResourceForm key={`r-${initial?.document.id ?? "new"}`} initial={initial} />
  ),
  question: (initial) => (
    <QuestionForm key={`q-${initial?.document.id ?? "new"}`} initial={initial} />
  ),
  assessment: (initial) => (
    <AssessmentForm key={`a-${initial?.document.id ?? "new"}`} initial={initial} />
  ),
  branch: (initial) => {
    const pathId = initial?.document.data.type === "path" ? initial.document.id : undefined;
    return <BranchForm key={`b-${pathId ?? "new"}`} initialPathId={pathId} />;
  },
  bulk: () => <BulkTransferTab />,
};

function ActiveAuthorTab({ tab, initial }: { tab: AuthorTab; initial?: ContentDetail | null }) {
  return TAB_RENDERERS[tab](initial);
}

export function AuthoringPage() {
  const [params] = useSearchParams();
  const editId = params.get("edit") ?? "";
  const loaded = useLoad(
    () => (editId ? loadEditableItem(editId) : Promise.resolve(null)),
    `author-edit:${editId}`
  );
  const [selectedTab, setSelectedTab] = useState<AuthorTab | null>(null);
  const inferredTab = loaded.data ? tabForContentType(loaded.data.document.data.type) : "knowledge";
  const tab = selectedTab ?? inferredTab;

  return (
    <>
      <PageHeading
        eyebrow="Domain authoring"
        title="Authoring"
        description="Create or revise knowledge items, topics, resources, questions, assessments, and branches directly — at full parity with MCP."
      />
      <div className="tabs">
        {TABS.map((t) => (
          <button
            type="button"
            key={t.id}
            className={tab === t.id ? "active" : ""}
            onClick={() => setSelectedTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <ErrorMessage error={loaded.error} />
      {loaded.loading ? <Loading /> : <ActiveAuthorTab tab={tab} initial={loaded.data} />}
    </>
  );
}
