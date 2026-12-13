-- Rolling back the schema must not republish withdrawn questions.
DROP TABLE IF EXISTS content_deletions;
