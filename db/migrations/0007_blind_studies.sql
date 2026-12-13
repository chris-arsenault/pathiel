-- Private author review evidence. Only the question identity and immutable revision
-- are copied from the library. Study rows never participate in learner queries.
CREATE TABLE blind_study_items (
    study_id uuid NOT NULL,
    number integer NOT NULL CHECK (number > 0),
    author_id text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    question_id text NOT NULL,
    revision integer NOT NULL,
    solution jsonb,
    inspection jsonb,
    decision jsonb,
    PRIMARY KEY (study_id, number),
    UNIQUE (study_id, question_id),
    FOREIGN KEY (question_id, revision) REFERENCES content_revisions(item_id, revision),
    CHECK (inspection IS NULL OR solution IS NOT NULL),
    CHECK (decision IS NULL OR inspection IS NOT NULL)
);
CREATE INDEX blind_studies_by_author ON blind_study_items(author_id, created_at DESC);
