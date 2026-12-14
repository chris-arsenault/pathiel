-- The enum supplies one empty record per scope without seeding educational content.
CREATE TYPE guidance_scope AS ENUM (
    'north_star', 'path', 'topic', 'lesson', 'concept', 'term', 'article',
    'worked_example', 'widget', 'resource', 'question', 'assessment'
);

CREATE TABLE guidance_revisions (
    scope guidance_scope NOT NULL,
    revision integer NOT NULL CHECK (revision > 1),
    body text NOT NULL,
    exemplars text[] NOT NULL,
    actor text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (scope, revision)
);

CREATE VIEW guidance_history AS
    SELECT scope, 1 AS revision,
        CASE WHEN scope = 'north_star' THEN ''
             ELSE E'## Purpose\n\n## Shape\n\n## Done when\n\n## Anti-patterns\n'
        END AS body,
        ARRAY[]::text[] AS exemplars, NULL::text AS actor, NULL::timestamptz AS created_at
    FROM unnest(enum_range(NULL::guidance_scope)) AS scopes(scope)
    UNION ALL
    SELECT scope, revision, body, exemplars, actor, created_at FROM guidance_revisions;

-- Scope is the unique key of the current record. Earlier revisions stay immutable.
CREATE VIEW guidance AS
    SELECT DISTINCT ON (scope) * FROM guidance_history ORDER BY scope, revision DESC;
