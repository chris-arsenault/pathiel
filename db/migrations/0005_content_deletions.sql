-- Keep the author and rationale separate from the original publication.
CREATE TABLE content_deletions (
    item_id text PRIMARY KEY,
    revision integer NOT NULL,
    provenance jsonb NOT NULL,
    deleted_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (item_id, revision) REFERENCES content_revisions(item_id, revision)
);
