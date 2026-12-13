DROP INDEX IF EXISTS personal_path_branches_learner_path_branch_idx;
-- Note: restoring NOT NULL on proposal_id requires deleting rows where proposal_id IS NULL first.
DELETE FROM personal_path_branches WHERE proposal_id IS NULL;
ALTER TABLE personal_path_branches
    ALTER COLUMN proposal_id SET NOT NULL;
