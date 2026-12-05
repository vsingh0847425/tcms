-- Historical PostgreSQL design model; backend/migrations is now authoritative.
-- Application supplies UUIDs. Execute only in a new, disposable database for validation.
BEGIN;

CREATE TYPE user_role AS ENUM ('admin', 'test-lead', 'tester', 'read-only');
CREATE TYPE project_status AS ENUM ('active', 'archived');
CREATE TYPE test_priority AS ENUM ('low', 'medium', 'high', 'critical');
CREATE TYPE test_type AS ENUM ('functional', 'integration', 'regression', 'smoke', 'ui', 'api');
CREATE TYPE execution_outcome AS ENUM ('pass', 'fail', 'blocked', 'skipped');
CREATE TYPE run_state AS ENUM ('in_progress', 'completed');
CREATE TYPE defect_status AS ENUM ('open', 'in_progress', 'resolved', 'closed');

CREATE TABLE users (
  id uuid PRIMARY KEY,
  name varchar(200) NOT NULL CHECK (length(btrim(name)) > 0),
  email varchar(254) NOT NULL UNIQUE CHECK (email = lower(btrim(email))),
  password_hash text NOT NULL,
  role user_role NOT NULL DEFAULT 'tester',
  active boolean NOT NULL DEFAULT true,
  auth_version integer NOT NULL DEFAULT 1 CHECK (auth_version > 0),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE projects (
  id uuid PRIMARY KEY,
  name varchar(200) NOT NULL CHECK (length(btrim(name)) > 0),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 10000),
  version varchar(100) NOT NULL DEFAULT '',
  status project_status NOT NULL DEFAULT 'active',
  created_by uuid NOT NULL REFERENCES users(id),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  metadata_generation bigint NOT NULL DEFAULT 1 CHECK (metadata_generation > 0),
  suites_generation bigint NOT NULL DEFAULT 1 CHECK (suites_generation > 0),
  analytics_generation bigint NOT NULL DEFAULT 1 CHECK (analytics_generation > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE project_members (
  project_id uuid NOT NULL REFERENCES projects(id),
  user_id uuid NOT NULL REFERENCES users(id),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, user_id)
);
CREATE INDEX project_members_user_idx ON project_members(user_id, project_id);

CREATE TABLE test_cases (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id),
  title varchar(200) NOT NULL CHECK (length(btrim(title)) > 0),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 10000),
  priority test_priority NOT NULL,
  type test_type NOT NULL,
  preconditions text NOT NULL DEFAULT '' CHECK (length(preconditions) <= 10000),
  postconditions text NOT NULL DEFAULT '' CHECK (length(postconditions) <= 10000),
  default_assignee_id uuid REFERENCES users(id),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  UNIQUE (project_id, id)
);
CREATE INDEX test_cases_project_idx ON test_cases(project_id, created_at DESC, id) WHERE deleted_at IS NULL;
CREATE INDEX test_cases_priority_idx ON test_cases(project_id, priority) WHERE deleted_at IS NULL;
CREATE INDEX test_cases_type_idx ON test_cases(project_id, type) WHERE deleted_at IS NULL;
CREATE INDEX test_cases_assignee_idx ON test_cases(project_id, default_assignee_id) WHERE deleted_at IS NULL;

CREATE TABLE test_steps (
  id uuid PRIMARY KEY,
  test_case_id uuid NOT NULL REFERENCES test_cases(id),
  position integer NOT NULL CHECK (position BETWEEN 1 AND 100),
  action text NOT NULL CHECK (length(btrim(action)) BETWEEN 1 AND 5000),
  expected_result text NOT NULL CHECK (length(btrim(expected_result)) BETWEEN 1 AND 5000),
  UNIQUE (test_case_id, position) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE tags (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id),
  name varchar(50) NOT NULL CHECK (length(btrim(name)) > 0 AND name = lower(btrim(name))),
  UNIQUE (project_id, name),
  UNIQUE (project_id, id)
);
CREATE TABLE test_case_tags (
  project_id uuid NOT NULL REFERENCES projects(id),
  case_id uuid NOT NULL,
  tag_id uuid NOT NULL,
  PRIMARY KEY (case_id, tag_id),
  FOREIGN KEY (project_id, case_id) REFERENCES test_cases(project_id, id),
  FOREIGN KEY (project_id, tag_id) REFERENCES tags(project_id, id)
);
CREATE INDEX test_case_tags_tag_idx ON test_case_tags(tag_id, case_id);

CREATE TABLE test_suites (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id),
  name varchar(200) NOT NULL CHECK (length(btrim(name)) > 0),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 10000),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  UNIQUE (project_id, id)
);
CREATE INDEX test_suites_project_idx ON test_suites(project_id, created_at DESC, id) WHERE deleted_at IS NULL;
CREATE TABLE test_suite_cases (
  project_id uuid NOT NULL REFERENCES projects(id),
  suite_id uuid NOT NULL,
  case_id uuid NOT NULL,
  position integer NOT NULL CHECK (position > 0),
  PRIMARY KEY (suite_id, case_id),
  UNIQUE (suite_id, position) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (project_id, suite_id) REFERENCES test_suites(project_id, id),
  FOREIGN KEY (project_id, case_id) REFERENCES test_cases(project_id, id)
);
CREATE INDEX test_suite_cases_case_idx ON test_suite_cases(case_id, suite_id);

CREATE TABLE test_runs (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id),
  suite_id uuid,
  started_by uuid NOT NULL REFERENCES users(id),
  state run_state NOT NULL DEFAULT 'in_progress',
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (project_id, id),
  FOREIGN KEY (project_id, suite_id) REFERENCES test_suites(project_id, id),
  CHECK ((state = 'completed') = (completed_at IS NOT NULL)),
  CHECK (completed_at IS NULL OR completed_at >= started_at)
);
CREATE INDEX test_runs_project_idx ON test_runs(project_id, started_at DESC, id);
CREATE INDEX test_runs_suite_idx ON test_runs(suite_id, started_at DESC, id);

CREATE TABLE test_run_items (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id),
  run_id uuid NOT NULL,
  case_id uuid NOT NULL,
  assignee_id uuid REFERENCES users(id),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  UNIQUE (run_id, case_id),
  UNIQUE (project_id, id),
  FOREIGN KEY (project_id, run_id) REFERENCES test_runs(project_id, id),
  FOREIGN KEY (project_id, case_id) REFERENCES test_cases(project_id, id)
);
CREATE INDEX test_run_items_case_idx ON test_run_items(case_id, run_id);
CREATE INDEX test_run_items_assignee_idx ON test_run_items(project_id, assignee_id, run_id);

CREATE TABLE test_executions (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id),
  run_item_id uuid NOT NULL,
  attempt_number integer NOT NULL CHECK (attempt_number > 0),
  outcome execution_outcome NOT NULL,
  actual_result text NOT NULL DEFAULT '' CHECK (length(actual_result) <= 10000),
  executed_by uuid NOT NULL REFERENCES users(id),
  executed_at timestamptz NOT NULL DEFAULT now(),
  correction_reason varchar(1000),
  UNIQUE (run_item_id, attempt_number),
  UNIQUE (project_id, id),
  UNIQUE (run_item_id, id),
  FOREIGN KEY (project_id, run_item_id) REFERENCES test_run_items(project_id, id),
  CHECK ((attempt_number = 1 AND correction_reason IS NULL) OR
    (attempt_number > 1 AND correction_reason IS NOT NULL AND length(btrim(correction_reason)) > 0))
);
CREATE INDEX test_executions_project_time_idx ON test_executions(project_id, executed_at DESC, id);

CREATE TABLE execution_comments (
  id uuid PRIMARY KEY,
  run_item_id uuid NOT NULL REFERENCES test_run_items(id),
  execution_id uuid,
  author_id uuid NOT NULL REFERENCES users(id),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 10000),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (run_item_id, execution_id) REFERENCES test_executions(run_item_id, id)
);
CREATE INDEX execution_comments_item_idx ON execution_comments(run_item_id, created_at, id);

CREATE TABLE attachments (
  id uuid PRIMARY KEY,
  run_item_id uuid NOT NULL REFERENCES test_run_items(id),
  execution_id uuid,
  uploader_id uuid NOT NULL REFERENCES users(id),
  storage_key text NOT NULL UNIQUE,
  original_name varchar(255) NOT NULL,
  mime_type text NOT NULL CHECK (mime_type IN ('image/png','image/jpeg','application/pdf','text/plain')),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 5242880),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (run_item_id, execution_id) REFERENCES test_executions(run_item_id, id)
);
CREATE INDEX attachments_item_idx ON attachments(run_item_id, created_at, id);

CREATE TABLE defects (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id),
  failed_execution_id uuid NOT NULL,
  title varchar(200) NOT NULL CHECK (length(btrim(title)) > 0),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 10000),
  severity test_priority NOT NULL,
  status defect_status NOT NULL DEFAULT 'open',
  reporter_id uuid NOT NULL REFERENCES users(id),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id, failed_execution_id) REFERENCES test_executions(project_id, id)
);
CREATE INDEX defects_project_status_idx ON defects(project_id, status, created_at DESC, id);
CREATE INDEX defects_execution_idx ON defects(failed_execution_id);

CREATE TABLE audit_events (
  id uuid PRIMARY KEY,
  project_id uuid REFERENCES projects(id),
  actor_id uuid NOT NULL REFERENCES users(id),
  action varchar(100) NOT NULL,
  target_type varchar(100) NOT NULL,
  target_id uuid NOT NULL,
  changes jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(changes) = 'object'),
  request_id varchar(100) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_events_project_idx ON audit_events(project_id, created_at DESC, id);

CREATE TABLE idempotency_records (
  user_id uuid NOT NULL REFERENCES users(id),
  operation varchar(100) NOT NULL,
  key varchar(128) NOT NULL,
  request_hash char(64) NOT NULL,
  response_status integer NOT NULL CHECK (response_status BETWEEN 200 AND 299),
  response_body jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, operation, key)
);
CREATE INDEX idempotency_expiry_idx ON idempotency_records(expires_at);

CREATE FUNCTION reject_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Historical records are append-only';
END;
$$;
CREATE TRIGGER execution_immutable BEFORE UPDATE OR DELETE ON test_executions
  FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();
CREATE TRIGGER comment_immutable BEFORE UPDATE OR DELETE ON execution_comments
  FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();

CREATE FUNCTION protect_run_item_definition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.snapshot IS DISTINCT FROM OLD.snapshot OR NEW.project_id <> OLD.project_id
    OR NEW.run_id <> OLD.run_id OR NEW.case_id <> OLD.case_id OR NEW.id <> OLD.id THEN
    RAISE EXCEPTION 'Run item definition is immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER run_item_snapshot_immutable BEFORE UPDATE ON test_run_items
  FOR EACH ROW EXECUTE FUNCTION protect_run_item_definition();

COMMIT;
