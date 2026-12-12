-- Published content is reusable. Personal records never participate in package export.
CREATE TABLE content_packages (
    id text PRIMARY KEY,
    title text NOT NULL,
    version text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE content_items (
    id text PRIMARY KEY,
    package_id text NOT NULL REFERENCES content_packages(id),
    kind text NOT NULL CHECK (kind IN ('path','topic','lesson','concept','term','article','worked_example','resource','question','assessment')),
    current_revision integer,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE content_revisions (
    item_id text NOT NULL REFERENCES content_items(id),
    revision integer NOT NULL CHECK (revision > 0),
    document jsonb NOT NULL,
    digest text NOT NULL,
    search_text text NOT NULL DEFAULT '',
    search_vector tsvector GENERATED ALWAYS AS (to_tsvector('english',search_text)) STORED,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (item_id, revision)
);
ALTER TABLE content_items ADD CONSTRAINT content_current_revision_fk
    FOREIGN KEY (id,current_revision) REFERENCES content_revisions(item_id,revision) DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX content_search_idx ON content_revisions USING gin(search_vector);
CREATE TABLE content_links (
    source_id text NOT NULL,
    source_revision integer NOT NULL,
    target_id text NOT NULL REFERENCES content_items(id),
    relation text NOT NULL,
    PRIMARY KEY (source_id,source_revision,target_id,relation),
    FOREIGN KEY (source_id,source_revision) REFERENCES content_revisions(item_id,revision)
);
CREATE INDEX backlinks_idx ON content_links(target_id,relation);
CREATE VIEW published_content AS
    SELECT i.id,i.package_id,i.kind,r.revision,r.document,r.search_vector,r.created_at
    FROM content_items i JOIN content_revisions r ON r.item_id=i.id AND r.revision=i.current_revision;

-- All personal state is scoped to the identity supplied by the trusted application boundary.
CREATE TABLE learning_sessions (
    id uuid PRIMARY KEY,
    learner_id text NOT NULL,
    title text NOT NULL,
    summary text NOT NULL,
    source jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (learner_id,id)
);
CREATE TABLE learning_artifacts (
    id uuid PRIMARY KEY,
    learner_id text NOT NULL,
    session_id uuid,
    target_id text REFERENCES content_items(id),
    kind text NOT NULL CHECK (kind IN ('note','gotcha','question','recommendation','path_proposal','content_draft')),
    title text NOT NULL,
    body text NOT NULL,
    payload jsonb NOT NULL DEFAULT '{}',
    source jsonb NOT NULL,
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed','accepted')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (learner_id,session_id) REFERENCES learning_sessions(learner_id,id)
);
CREATE INDEX learner_artifacts_idx ON learning_artifacts(learner_id,target_id,kind,status);
CREATE TABLE learning_activity (
    id uuid PRIMARY KEY,
    learner_id text NOT NULL,
    item_id text NOT NULL REFERENCES content_items(id),
    revision integer NOT NULL,
    event text NOT NULL CHECK (event IN ('opened','completed','skipped','bookmarked')),
    path_id text REFERENCES content_items(id),
    occurred_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (item_id,revision) REFERENCES content_revisions(item_id,revision)
);
CREATE INDEX learning_activity_idx ON learning_activity(learner_id,occurred_at DESC);
CREATE TABLE personal_path_branches (
    id uuid PRIMARY KEY,
    learner_id text NOT NULL,
    path_id text NOT NULL REFERENCES content_items(id),
    proposal_id uuid NOT NULL UNIQUE REFERENCES learning_artifacts(id),
    branch jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE assessment_attempts (
    id uuid PRIMARY KEY,
    learner_id text NOT NULL,
    assessment_id text NOT NULL,
    assessment_revision integer NOT NULL,
    mode text NOT NULL CHECK (mode IN ('diagnostic','practice','quiz','test','review')),
    started_at timestamptz NOT NULL DEFAULT now(),
    submitted_at timestamptz,
    FOREIGN KEY (assessment_id,assessment_revision) REFERENCES content_revisions(item_id,revision),
    UNIQUE (learner_id,id)
);
CREATE INDEX attempts_learner_idx ON assessment_attempts(learner_id,started_at DESC);
CREATE TABLE attempt_questions (
    attempt_id uuid NOT NULL REFERENCES assessment_attempts(id),
    question_id text NOT NULL,
    question_revision integer NOT NULL,
    position integer NOT NULL,
    answer jsonb,
    answered_at timestamptz,
    PRIMARY KEY (attempt_id,question_id),
    UNIQUE (attempt_id,position),
    FOREIGN KEY (question_id,question_revision) REFERENCES content_revisions(item_id,revision)
);
CREATE TABLE answer_evaluations (
    id uuid PRIMARY KEY,
    attempt_id uuid NOT NULL,
    question_id text NOT NULL,
    answer_digest text NOT NULL,
    score double precision NOT NULL CHECK (score >= 0 AND score <= 1),
    feedback text NOT NULL,
    criterion_results jsonb NOT NULL DEFAULT '[]',
    source jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (attempt_id,question_id) REFERENCES attempt_questions(attempt_id,question_id)
);
CREATE INDEX evaluations_question_idx ON answer_evaluations(attempt_id,question_id,created_at DESC);
CREATE TABLE learning_evidence (
    id uuid PRIMARY KEY,
    learner_id text NOT NULL,
    target_id text NOT NULL REFERENCES content_items(id),
    objective_id text,
    session_id uuid,
    evaluation_id uuid REFERENCES answer_evaluations(id),
    outcome text NOT NULL CHECK (outcome IN ('familiar','success','difficulty','correction')),
    dimension text NOT NULL CHECK (dimension IN ('recognition','recall','explanation','application','derivation','implementation')),
    detail text NOT NULL,
    source jsonb NOT NULL,
    supersedes_id uuid REFERENCES learning_evidence(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (learner_id,session_id) REFERENCES learning_sessions(learner_id,id)
);
CREATE INDEX learning_evidence_idx ON learning_evidence(learner_id,target_id,created_at DESC);
