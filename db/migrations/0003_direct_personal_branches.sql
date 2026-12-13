-- Allow direct personal branches without staging a path_proposal artifact,
-- and uniquely identify personal branches by (learner_id, path_id, branch_id) for upsert updates.

ALTER TABLE personal_path_branches
    ALTER COLUMN proposal_id DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS personal_path_branches_learner_path_branch_idx
    ON personal_path_branches (learner_id, path_id, (branch->>'id'));
