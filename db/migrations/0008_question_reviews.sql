-- Shared author feedback, independent of publication and learner records.
CREATE TABLE question_reviews (
    id uuid PRIMARY KEY,
    author_id text NOT NULL,
    reviewer text,
    notes text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE question_review_items (
    review_id uuid NOT NULL REFERENCES question_reviews(id),
    question_id text NOT NULL,
    revision integer NOT NULL,
    disposition text NOT NULL CHECK (disposition IN ('accept', 'revise', 'reject')),
    notes text NOT NULL CHECK (btrim(notes) <> ''),
    PRIMARY KEY (review_id, question_id),
    FOREIGN KEY (question_id, revision) REFERENCES content_revisions(item_id, revision)
);
CREATE INDEX question_review_history ON question_review_items(question_id, revision);
