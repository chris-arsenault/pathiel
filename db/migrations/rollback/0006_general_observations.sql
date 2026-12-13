-- Keep existing observations intact. The old constraint checks future writes.
ALTER TABLE learning_evidence
    DROP CONSTRAINT learning_evidence_dimension_check,
    ADD CONSTRAINT learning_evidence_dimension_check CHECK (
        dimension IN ('recognition','recall','explanation','application','derivation','implementation')
    ) NOT VALID;
