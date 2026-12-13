-- Shared-library author role grants. The platform owner (OWNER_SUBJECT) is always an author;
-- additional accounts granted here may author canonical content and paths.
CREATE TABLE author_roles (
    subject text PRIMARY KEY,
    granted_by text,
    created_at timestamptz NOT NULL DEFAULT now()
);
