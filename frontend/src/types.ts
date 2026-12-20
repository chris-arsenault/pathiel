import type { InstructionalDesign } from "./instructionalDesign";
import type { LinkRef, Relation } from "./concepts";
export type { LinkRef, Relation };
import type { Objective, TopicData } from "./instruction";
export type { Objective, TopicData };
export type ContentKind =
  | "path"
  | "topic"
  | "lesson"
  | "concept"
  | "term"
  | "article"
  | "worked_example"
  | "resource"
  | "question"
  | "assessment"
  | "widget";
export type Branch = {
  id: string;
  title: string;
  description: string;
  from_topic?: string | null;
  rejoin_topic?: string | null;
  topics: string[];
  compatible?: boolean;
};
export type ResourceUse = {
  resource_id: string;
  purpose: string;
  core: boolean;
  locator?: string | null;
  start_seconds?: number | null;
  end_seconds?: number | null;
};
export type Dimension =
  "recognition" | "recall" | "explanation" | "application" | "derivation" | "implementation";
export type Target = { item_id: string; objective_id?: string | null; dimension: Dimension };
export type Mode = "diagnostic" | "practice" | "quiz" | "test" | "review";
export type QuestionKind =
  | "single_choice"
  | "multiple_choice"
  | "short_answer"
  | "mathematical"
  | "scenario"
  | "explanation"
  | "practical";
export type Choice = { id: string; text: string };
export type Criterion = { id: string; description: string; weight: number };
export type AnswerKey =
  | { type: "choices"; ids: string[] }
  | { type: "exact"; accepted: string[] }
  | { type: "rubric"; criteria: Criterion[]; model_answer: string };
export type Exclusion = {
  id: string;
  title: string;
  reason: string;
  near?: string | null;
  pointers: string[];
};
export type PathData = {
  type: "path";
  goal: string;
  primary: string[];
  branches: Branch[];
  outcomes?: Objective[];
  exclusions?: Exclusion[];
  authoring_emphasis?: string;
  assessments?: string[];
  department?: string;
};
export type ResourceData = {
  type: "resource";
  url: string;
  resource_type: string;
  authors: string[];
  publication?: string | null;
};
export type Difficulty = "foundational" | "intermediate" | "advanced" | "expert";
export type Draw = {
  count: number;
  difficulty?: Difficulty | null;
  tags?: string[];
  target_id?: string | null;
  objective_id?: string | null;
  dimension?: Dimension | null;
  question_ids?: string[];
  selection?: "random" | "review";
};
export type QuestionData = {
  difficulty?: Difficulty | null;
  type: "question";
  question_kind: QuestionKind;
  choices: Choice[];
  targets: Target[];
  answer?: AnswerKey;
  explanation?: string;
};
export type AssessmentData = {
  type: "assessment";
  mode: Mode;
  questions: string[];
  draws?: Draw[];
  shuffle?: boolean;
};
export type LessonData = {
  type: "lesson";
  assessments?: string[];
  instructional_design?: InstructionalDesign;
};
export type WidgetData = {
  type: "widget";
  runtime: string;
  source: string;
  props_schema?: Record<string, unknown> | null;
  default_props?: Record<string, unknown> | null;
  fallback?: string;
};
export type WidgetDiagnostic = {
  severity: string;
  code: string;
  message: string;
  line?: number;
  column?: number;
};
export type WidgetCheckResult = {
  ok: boolean;
  runtime: string;
  error?: string;
  build_hash?: string;
  byte_size?: number;
  imports?: string[];
  diagnostics: WidgetDiagnostic[];
};
export type WidgetBuild = {
  id: string;
  revision: number;
  title: string;
  summary: string;
  runtime: string;
  build_hash: string;
  bundle_js: string;
  byte_size: number;
  props_schema?: Record<string, unknown> | null;
  default_props?: Record<string, unknown> | null;
  fallback: string;
};
export type ContentData =
  | PathData
  | TopicData
  | LessonData
  | ResourceData
  | QuestionData
  | AssessmentData
  | WidgetData
  | { type: "concept" | "article" | "worked_example" }
  | { type: "term"; aliases: string[] };
export type Document = {
  id: string;
  title: string;
  summary: string;
  body: string;
  tags: string[];
  links: LinkRef[];
  data: ContentData;
};
export type Summary = {
  id: string;
  package_id?: string;
  kind: ContentKind;
  title: string;
  summary: string;
  revision: number;
  tags?: string[];
};
export type Related = Summary & { relation: Relation };
export type GuidanceScope = "north_star" | ContentKind;
export type GuidanceRevision = { scope: GuidanceScope; revision: number };
export type RevisionProvenance = {
  guidance?: Partial<Record<GuidanceScope, number>>;
  actor?: string;
  kind?: string;
  provider?: string | null;
  rationale?: string | null;
  citations?: string[];
  draft_id?: string | null;
};
export type ContentDetail = {
  guidance_backlinks?: GuidanceRevision[];
  revision: number;
  package_id?: string;
  provenance?: RevisionProvenance;
  document: Document;
  backlinks: (Pick<Summary, "id" | "title" | "kind"> & { relation: Relation })[];
  links: LinkRef[];
};
export type Source = { kind: string; provider?: string; reference?: string; excerpt?: string };
export type ArtifactKind = "note" | "gotcha" | "question" | "recommendation";
export type ArtifactStatus = "open" | "resolved" | "dismissed";
export type Artifact = {
  id: string;
  target_id: string | null;
  kind: ArtifactKind;
  title: string;
  body: string;
  status: ArtifactStatus;
  payload: unknown;
  source: Source;
  session_id?: string;
  created_at: string;
  updated_at: string;
};
export type Activity = {
  id: string;
  item_id: string;
  event: "opened" | "completed" | "skipped" | "bookmarked";
  revision: number;
  path_id?: string;
  occurred_at: string;
};
export type Evidence = {
  id: string;
  target_id: string;
  objective_id?: string;
  outcome: string;
  dimension: Dimension | "general";
  detail: string;
  source: Source;
  created_at: string;
  evaluation_id?: string;
};
export type Understanding = {
  target_id: string;
  objective_id?: string;
  title: string;
  dimension: Dimension | "general";
  state: "familiar" | "developing" | "demonstrated" | "review_needed";
  rationale?: string;
  evidence_count?: number;
  difficulty_count?: number;
  has_conflict?: boolean;
  detail: string;
  last_evidence: string;
};
export type Profile = {
  evidence: Evidence[];
  activity: Activity[];
  understanding: Understanding[];
};
export type Context = {
  content: ContentDetail;
  related: Related[];
  profile: Profile;
  notes: Artifact[];
};
/** Where another path stands relative to this one. */
export type PathConnection = {
  id: string;
  title: string;
  position: "before" | "after" | "related";
};
export type OrientPath = {
  id: string;
  title: string;
  summary: string;
  department?: string;
  completed_topics: number;
  total_topics: number;
  next_topic?: { id: string; title: string } | null;
  connections?: PathConnection[];
};
export type ActorRole = "anonymous" | "learner" | "author" | "admin";
export type ActorInfo = {
  authenticated: boolean;
  role: ActorRole;
  can_author: boolean;
};
export type OrientData = {
  north_star_revision: number;
  guidance_scopes: GuidanceRevision[];
  actor?: ActorInfo;
  paths: OrientPath[];
  review_gaps: Understanding[];
  pending_evaluations: PendingEvaluation[];
  recommended_assessments: Summary[];
  open_notes: Artifact[];
  recent_sessions: SessionSummary[];
  recent_activity: Activity[];
  understanding_count: number;
};
export type PathUnderstanding = {
  target_id: string;
  objective_id?: string | null;
  dimension: Dimension | "general";
  state: Understanding["state"];
  last_evidence: string;
};
export type PathDetail = {
  guidance_backlinks?: GuidanceRevision[];
  revision: number;
  document: Document & { data: PathData };
  topics: (Pick<Document, "id" | "title" | "summary"> & { data: TopicData })[];
  pointer_titles: Record<string, string>;
  connections?: PathConnection[];
  personal_branches: Branch[];
  activity: Pick<Activity, "item_id" | "event" | "occurred_at">[];
  understanding?: PathUnderstanding[];
};
export type Evaluation = {
  id: string;
  score: number;
  feedback: string;
  criterion_results: unknown;
  source: Source;
  created_at: string;
};
export type Attempt = {
  id: string;
  assessment_id: string | null;
  assessment_revision: number | null;
  mode: Mode;
  started_at: string;
  submitted_at: string | null;
  title?: string;
  local?: boolean;
};
export type Answer = string | string[];
export type AttemptQuestion = {
  question: Omit<Document, "data"> & {
    data: Omit<QuestionData, "targets"> & { targets?: Target[] };
  };
  revision: number;
  answer: Answer | null;
  evaluation: Evaluation | null;
  answer_key?: AnswerKey;
  explanation?: string;
};
export type AttemptDetail = { attempt: Attempt; questions: AttemptQuestion[] };
export type AssessmentPreview = {
  assessment: {
    id: string;
    revision: number;
    title: string;
    summary: string;
    mode: Mode;
  };
  questions: AttemptQuestion[];
};
export type PracticeCheckResult = {
  targets?: Target[];
  question_id: string;
  revision: number;
  answer: Answer;
  evaluation: Evaluation | null;
  answer_key: AnswerKey;
  explanation: string;
};
export type PendingEvaluation = {
  attempt_id: string;
  attempt_title: string;
  mode: Mode;
  submitted_at: string;
  question_id: string;
  question_title: string;
};
export type Recommendations = {
  artifacts: Artifact[];
  gaps: Understanding[];
  assessments?: Summary[];
  pending_evaluations?: PendingEvaluation[];
};
export type SessionSummary = {
  id: string;
  title: string;
  summary: string;
  source: Source;
  created_at: string;
  artifacts: {
    id: string;
    kind: ArtifactKind;
    title: string;
    status: ArtifactStatus;
    target_id: string | null;
  }[];
  evidence: {
    id: string;
    target_id: string;
    objective_id?: string | null;
    outcome: string;
    dimension: Dimension | "general";
    detail: string;
  }[];
};
export type PackageEntry = { expected_revision?: number | null; document: Document };
export type ContentPackage = {
  schema_version: number;
  id: string;
  title: string;
  version: string;
  entries: PackageEntry[];
};
export type PackageSummary = { id: string; title: string; version: string; item_count?: number };
