-- Rollback 0002_provenance_and_bundles.sql

ALTER TABLE assessment_attempts
    DROP CONSTRAINT IF EXISTS assessment_attempts_source_check;

DELETE FROM assessment_attempts WHERE assessment_id IS NULL;

ALTER TABLE assessment_attempts
    DROP COLUMN IF EXISTS custom_title,
    ALTER COLUMN assessment_id SET NOT NULL,
    ALTER COLUMN assessment_revision SET NOT NULL;

DROP INDEX IF EXISTS learning_artifacts_related_idx;
ALTER TABLE learning_artifacts DROP COLUMN IF EXISTS related_ids;

DROP INDEX IF EXISTS learning_sessions_idempotency_idx;
ALTER TABLE learning_sessions DROP COLUMN IF EXISTS idempotency_key;

DROP VIEW IF EXISTS published_content;
CREATE VIEW published_content AS
    SELECT i.id, i.package_id, i.kind, r.revision, r.document, r.search_vector, r.created_at
    FROM content_items i
    JOIN content_revisions r ON r.item_id = i.id AND r.revision = i.current_revision;

ALTER TABLE content_revisions DROP COLUMN IF EXISTS provenance;
