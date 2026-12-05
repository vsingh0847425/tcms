REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO tcms_app;
GRANT SELECT ON users, projects, project_members, test_cases, test_steps, tags,
  test_case_tags, test_suites, test_suite_cases, test_runs, test_run_items,
  test_executions, execution_comments, attachments, defects, audit_events,
  idempotency_records TO tcms_app;
GRANT INSERT, UPDATE ON users, projects, test_cases, test_suites, test_runs,
  test_run_items, defects TO tcms_app;
GRANT INSERT ON test_executions, execution_comments, attachments, audit_events TO tcms_app;
GRANT INSERT, UPDATE, DELETE ON project_members, test_steps, tags, test_case_tags,
  test_suite_cases, idempotency_records TO tcms_app;
REVOKE ALL ON schema_migrations FROM tcms_app;
