-- Per-revision content provenance, idempotent sessions, multi-target draft bundles,
-- and targeted review attempts from reusable questions.

ALTER TABLE content_revisions
    ADD COLUMN IF NOT EXISTS provenance jsonb NOT NULL DEFAULT '{}';

CREATE OR REPLACE VIEW published_content AS
    SELECT i.id, i.package_id, i.kind, r.revision, r.document, r.search_vector, r.created_at, r.provenance
    FROM content_items i
    JOIN content_revisions r ON r.item_id = i.id AND r.revision = i.current_revision;

ALTER TABLE learning_sessions
    ADD COLUMN IF NOT EXISTS idempotency_key text;

CREATE UNIQUE INDEX IF NOT EXISTS learning_sessions_idempotency_idx
    ON learning_sessions (learner_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

ALTER TABLE learning_artifacts
    ADD COLUMN IF NOT EXISTS related_ids text[] NOT NULL DEFAULT '{}';

CREATE INDEX IF NOT EXISTS learning_artifacts_related_idx
    ON learning_artifacts USING gin (related_ids);

ALTER TABLE assessment_attempts
    ALTER COLUMN assessment_id DROP NOT NULL,
    ALTER COLUMN assessment_revision DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS custom_title text;

ALTER TABLE assessment_attempts
    DROP CONSTRAINT IF EXISTS assessment_attempts_source_check;

ALTER TABLE assessment_attempts
    ADD CONSTRAINT assessment_attempts_source_check CHECK (
        (assessment_id IS NOT NULL AND assessment_revision IS NOT NULL)
        OR (mode = 'review' AND custom_title IS NOT NULL)
    );
