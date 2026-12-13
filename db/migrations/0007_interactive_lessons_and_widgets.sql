-- First-class reusable widgets and immutable per-revision compiled ESM build artifacts.
ALTER TABLE content_items
    DROP CONSTRAINT content_items_kind_check,
    ADD CONSTRAINT content_items_kind_check CHECK (
        kind IN (
            'path',
            'topic',
            'lesson',
            'concept',
            'term',
            'article',
            'worked_example',
            'resource',
            'question',
            'assessment',
            'widget'
        )
    );

CREATE TABLE widget_builds (
    item_id text NOT NULL,
    revision integer NOT NULL CHECK (revision > 0),
    runtime text NOT NULL,
    build_hash text NOT NULL,
    bundle_js text NOT NULL,
    diagnostics jsonb NOT NULL DEFAULT '[]',
    byte_size integer NOT NULL CHECK (byte_size >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (item_id, revision),
    FOREIGN KEY (item_id, revision) REFERENCES content_revisions(item_id, revision)
);
