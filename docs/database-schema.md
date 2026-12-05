# Database schema and operations

PostgreSQL is the authoritative store. [Numbered migrations](../backend/migrations/) are the persistence source of truth; the [initial logical ER model](./technical-requirements.md) and [historical SQL model](./models/schema.sql) explain the design. UUID primary keys identify domain records and timestamps use `timestamptz`.

| Table | Purpose and relationships |
| --- | --- |
| users | Unique normalized email, password hash, role default tester, active/auth version/revision |
| projects | Metadata, lifecycle, creator, revisions and three cache generation counters |
| project_members | Unique project/user membership; global role remains on users |
| test_cases | Project-owned definitions, priority/type, conditions, assignment, revision and soft deletion |
| test_steps | Ordered actions and expected results; unique case/position |
| tags | Project-local normalized unique names |
| test_case_tags | Case/tag join with same-project foreign keys |
| test_suites | Project-owned collections, revision and soft deletion |
| test_suite_cases | Ordered many-to-many membership; same-project foreign keys |
| test_runs | Captured title, optional suite, creator, state and completion timestamps |
| test_run_items | Fixed case snapshot and order, current planning assignee, revision; unique run/case and run/position |
| test_executions | Append-only attempt sequence, outcome, notes, actor and correction reason |
| execution_comments | Append-only item comments, optionally linked to an attempt in that item |
| attachments | Private storage key, safe display name, detected MIME, size, uploader and same-item attempt link |
| defects | Failed-attempt reference, reporter, severity, status and revision |
| audit_events | Append-only actor/action/target/project/change records and request IDs |
| idempotency_records | User/operation/key uniqueness, request hash, successful response and expiry |
| schema_migrations | Migration runner bookkeeping: filename, checksum and application time |

There are 17 domain/support tables plus migration bookkeeping. Foreign keys prevent broken references; composite project keys prevent cross-project suite/tag/run/defect associations. Indexes cover memberships, active project case lists/priority/type/assignee, suite mappings, run dates, attempt dates, defects, audit history and idempotency expiry.

## Integrity boundaries

Database checks constrain enums, lengths, positive revisions, ordered uniqueness and correction reason presence. Triggers reject execution/comment/audit edits and changes to a run item's snapshot, identity or position. Application transactions additionally validate roles, project membership/state, assignability, nonempty/contiguous definitions, failed defect sources and workflow transitions.

All mutations participate in a shared PostgreSQL advisory authorization gate, recheck current account state, and commit related rows/audit/cache counters atomically. Bulk case operations either succeed entirely or roll back. Revisions prevent stale overwrites. The coarse gate is intentional for this initial implementation; concurrency tests must accompany any later narrowing.

Project archival and definition soft deletion preserve history. Run snapshots remain unchanged by later case/suite edits. Completed assignments remain historical; pending assignments are cleared when access is removed. Files live outside the database and public web root; metadata and orphan reconciliation coordinate their lifecycle.

## Roles and migrations

`tcms_owner` owns schema/migrations. `tcms_app` is the runtime role and cannot create schema objects, access migration bookkeeping, or update/delete append-only history. The deployment runtime environment must not contain the owner or bootstrap credential.

For the native development setup, run `npm run db:migrate`. For an operator environment with variables already loaded, run `node scripts/migrate.mjs`. The runner holds a migration advisory lock, wraps each migration in a transaction and records its SHA-256 checksum. Re-running skips unchanged migrations; modifying an applied migration is rejected. Add a new numbered migration instead.

Migration 001 establishes the schema; 002 applies runtime grants; 003 adds captured run titles and immutable item positions, assigning deterministic positions to pre-existing items. No destructive down-migration/reset command is provided.

Use PostgreSQL-native backups and preserve the private uploads directory alongside database backups. Before a migration in deployment, take and verify a restorable backup. Recovery should restore a consistent database/file pair; do not delete database-referenced uploads as part of cleanup. See [deployment instructions](./deployment.md).
