ALTER TABLE test_runs ADD COLUMN title varchar(200) NOT NULL DEFAULT 'Test run';
ALTER TABLE test_run_items ADD COLUMN position integer;
WITH ordered AS (
  SELECT id, row_number() OVER (PARTITION BY run_id ORDER BY id)::integer AS position
  FROM test_run_items
)
UPDATE test_run_items i SET position=o.position FROM ordered o WHERE i.id=o.id;
ALTER TABLE test_run_items ALTER COLUMN position SET NOT NULL;
ALTER TABLE test_run_items ALTER COLUMN position SET DEFAULT 1;
ALTER TABLE test_run_items ADD CONSTRAINT run_item_position_positive CHECK (position > 0);
ALTER TABLE test_run_items ADD CONSTRAINT run_item_position_unique UNIQUE (run_id, position);
CREATE OR REPLACE FUNCTION protect_run_item_definition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.snapshot IS DISTINCT FROM OLD.snapshot OR NEW.project_id <> OLD.project_id
    OR NEW.run_id <> OLD.run_id OR NEW.case_id <> OLD.case_id OR NEW.id <> OLD.id
    OR NEW.position IS DISTINCT FROM OLD.position THEN
    RAISE EXCEPTION 'Run item definition is immutable';
  END IF;
  RETURN NEW;
END;
$$;
