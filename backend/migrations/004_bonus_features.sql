CREATE TABLE case_versions (
  case_id uuid NOT NULL REFERENCES test_cases(id),
  revision integer NOT NULL CHECK (revision > 0),
  actor_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reason text NOT NULL DEFAULT '',
  snapshot jsonb NOT NULL,
  PRIMARY KEY (case_id, revision)
);
CREATE FUNCTION case_definition_snapshot(target uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('id',c.id,'projectId',c.project_id,'title',c.title,'description',c.description,'priority',c.priority,'type',c.type,'preconditions',c.preconditions,'postconditions',c.postconditions,'assigneeId',c.default_assignee_id,'revision',c.revision,'createdAt',c.created_at,'updatedAt',c.updated_at,'deletedAt',c.deleted_at,
    'steps',COALESCE((SELECT jsonb_agg(jsonb_build_object('position',s.position,'action',s.action,'expectedResult',s.expected_result) ORDER BY s.position) FROM test_steps s WHERE s.test_case_id=c.id),'[]'::jsonb),
    'tags',COALESCE((SELECT jsonb_agg(t.name ORDER BY t.name) FROM test_case_tags ct JOIN tags t ON t.id=ct.tag_id WHERE ct.case_id=c.id),'[]'::jsonb)) FROM test_cases c WHERE c.id=target;
$$;
INSERT INTO case_versions(case_id,revision,snapshot,reason) SELECT id,revision,case_definition_snapshot(id),'Baseline at versioning rollout; earlier revisions unavailable' FROM test_cases;
CREATE FUNCTION capture_case_version() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  INSERT INTO public.case_versions(case_id,revision,actor_id,snapshot,reason)
  SELECT c.id,c.revision,NULLIF(current_setting('tcms.actor_id',true),'')::uuid,public.case_definition_snapshot(c.id),COALESCE(current_setting('tcms.version_reason',true),'') FROM public.test_cases c WHERE c.id=NEW.id
  ON CONFLICT (case_id,revision) DO NOTHING;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER capture_case_version AFTER INSERT OR UPDATE ON test_cases DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION capture_case_version();
CREATE FUNCTION immutable_case_evidence() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Case history is immutable'; END; $$;
CREATE TRIGGER immutable_case_versions BEFORE UPDATE OR DELETE ON case_versions FOR EACH ROW EXECUTE FUNCTION immutable_case_evidence();
CREATE TABLE case_comments (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL REFERENCES test_cases(id),
  author_id uuid NOT NULL REFERENCES users(id),
  body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 10000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX case_comments_case_idx ON case_comments(case_id,created_at DESC,id);
CREATE TRIGGER immutable_case_comments BEFORE UPDATE OR DELETE ON case_comments FOR EACH ROW EXECUTE FUNCTION immutable_case_evidence();
CREATE TABLE run_schedules (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id),
  suite_id uuid NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  next_run_at timestamptz NOT NULL,
  recurrence text NOT NULL CHECK(recurrence IN ('once','daily','weekly')),
  state text NOT NULL DEFAULT 'active' CHECK(state IN ('active','completed','cancelled','failed')),
  revision integer NOT NULL DEFAULT 1 CHECK(revision > 0),
  last_run_id uuid REFERENCES test_runs(id),
  last_error text,
  FOREIGN KEY (project_id,suite_id) REFERENCES test_suites(project_id,id)
);
CREATE INDEX run_schedules_due_idx ON run_schedules(next_run_at,id) WHERE state='active';
CREATE INDEX run_schedules_project_idx ON run_schedules(project_id,next_run_at,id);
GRANT SELECT ON case_versions,case_comments,run_schedules TO tcms_app;
GRANT INSERT ON case_comments TO tcms_app;
GRANT INSERT,UPDATE ON run_schedules TO tcms_app;
REVOKE ALL ON FUNCTION capture_case_version() FROM PUBLIC;
