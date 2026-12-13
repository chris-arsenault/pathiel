-- A tutor can describe an observation without claiming a specific assessed skill.
ALTER TABLE learning_evidence
    DROP CONSTRAINT learning_evidence_dimension_check,
    ADD CONSTRAINT learning_evidence_dimension_check CHECK (
        dimension IN ('recognition','recall','explanation','application','derivation','implementation')
        OR (dimension = 'general' AND evaluation_id IS NULL)
    );
