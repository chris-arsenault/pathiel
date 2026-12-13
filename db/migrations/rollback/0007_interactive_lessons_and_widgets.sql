DROP TABLE IF EXISTS widget_builds;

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
            'assessment'
        )
    ) NOT VALID;
