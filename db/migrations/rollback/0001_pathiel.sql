-- Rollback initial Pathiel schema in reverse dependency order.
DROP TABLE IF EXISTS learning_evidence;
DROP TABLE IF EXISTS answer_evaluations;
DROP TABLE IF EXISTS attempt_questions;
DROP TABLE IF EXISTS assessment_attempts;
DROP TABLE IF EXISTS personal_path_branches;
DROP TABLE IF EXISTS learning_activity;
DROP TABLE IF EXISTS learning_artifacts;
DROP TABLE IF EXISTS learning_sessions;
DROP VIEW IF EXISTS published_content;
DROP TABLE IF EXISTS content_links;
ALTER TABLE IF EXISTS content_items DROP CONSTRAINT IF EXISTS content_current_revision_fk;
DROP TABLE IF EXISTS content_revisions;
DROP TABLE IF EXISTS content_items;
DROP TABLE IF EXISTS content_packages;
