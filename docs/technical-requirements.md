# Technical requirements specification

Version: 1.0 draft — 2026-12-04

Source: [assignment baseline](./assignment-baseline.md). Method: [Model Driven Development plan](./model-driven-development.md).

This specification translates business needs into implementable and verifiable requirements. Assignment requirements are mandatory. Items explicitly marked **proposed** are working design decisions, not confirmed user preferences. No implementation or performance results are implied.

## 1. Scope and architecture

**TR-ARCH-01:** Use React 18+, Node.js/Express, PostgreSQL, Redis, and Chart.js or Recharts. Maintain separate frontend and backend applications. All local services must run natively, without Docker.

**Proposed architecture:** A modular monolith with REST APIs. Express modules separate authentication, users, projects, cases, suites, execution, defects, and analytics. Route handlers invoke application services; services enforce business rules and transaction boundaries; repositories perform parameterized database operations. Redis is a cache and rate-limit store, never the authoritative store for test results.

```mermaid
flowchart LR
    Browser[React application] -->|HTTPS / JSON + Bearer token| API[Express REST API]
    API --> Auth[Authentication and authorization]
    Auth --> Services[Application services]
    Services --> DB[(PostgreSQL)]
    Services --> Cache[(Redis)]
    Services --> Files[Private attachment storage]
```

**Proposed choices:** TypeScript on frontend/backend, Recharts for charts, and a schema/migration tool selected during detailed design. Exact runtime and dependency versions must be checked and pinned during setup. These choices do not change the required stack.

## 2. Business-to-technical traceability

| Business need | Technical requirement | Acceptance evidence |
| --- | --- | --- |
| Secure team access | TR-AUTH-01–04: registration, login, JWT validation, role/project policies | Login and negative authorization tests |
| Manage projects and teams | TR-PROJ-01–03: project CRUD, membership, lifecycle | Project isolation and membership workflow tests |
| Maintain reusable test definitions | TR-CASE-01–04: case/step/tag models, filters, bulk commands | CRUD, validation, filtering, atomicity tests |
| Organize and execute suites | TR-SUITE-01–02: many-to-many membership and snapshot-based runs | Suite membership and execution tests |
| Execute, record evidence, report defects | TR-EXEC-01–05: assignments, attempts, comments/files, defects, audit | Execution/history/upload/concurrency tests |
| Understand quality and progress | TR-AN-01–03: defined metrics, scoped queries, three chart types | Fixed-data metric assertions and UI checks |
| Handle large datasets efficiently | TR-PERF-01–04: caching, limits, pagination, lazy rendering | Cache/rate-limit checks and measured benchmark |
| Prevent unsafe data access | TR-SEC-01–04: validation, query safety, browser defenses, uploads | Security-focused integration tests |
| Reproducible delivery | TR-DEL-01–03: native setup, documentation, seeded demo | Fresh setup and role-specific walkthrough |

## 3. Authentication and access control

**TR-AUTH-01:** Registration accepts name, email, and password. Store a password hash, never plaintext. Normalize email for uniqueness. New users receive `tester`; reject role fields supplied to public registration. Return no password/hash in any API response. Proposed: new accounts have no project access until added by an authorized manager.

**TR-AUTH-02:** Login returns a signed, expiring JWT. Protected API calls send `Authorization: Bearer <token>`. Validate signature, permitted algorithm, issuer, audience, and expiry. Return 401 for missing/invalid authentication.

**Proposed session policy:** 15-minute access tokens held in browser memory; reload/expiry requires login in the initial implementation. JWT claims contain subject, role, and authentication version. Validate current account status/version on protected requests so role changes, disabling accounts, and logout invalidate old tokens immediately. Logout increments the account authentication version and logs out all sessions. Refresh tokens and per-device sessions are outside the initial scope.

**TR-AUTH-03:** Every protected operation checks both role and project membership. Admin can access all projects. Other roles access only projects they belong to. Derive resource project IDs from stored records, not client claims. Nested resources and bulk IDs must all belong to the authorized project. Return 403 for prohibited actions within an accessible project; proposed: return 404 for inaccessible project resources to avoid revealing their existence.

**TR-AUTH-04:** Frontend protected routes and permission controls mirror backend policies. Read-only users must have no authoring, execution, upload, or defect-creation controls. Admin-only user management supports listing accounts, changing roles, and deactivating users. Proposed: prevent disabling/demoting the last active admin.

| Action | admin | test-lead | tester | read-only |
| --- | --- | --- | --- | --- |
| View cases, suites, history, analytics | All projects | Member projects | Member projects | Member projects |
| Create project | Yes | Yes | No | No |
| Modify/archive project; manage members | All projects | Member projects | No | No |
| Author cases/suites; bulk changes; assign tests | All projects | Member projects | No | No |
| Execute cases/suites; create defects | All projects | Member projects | Member projects | No |
| Manage global accounts/roles | Yes | No | No | No |

**Proposed boundaries:** Project creators become members automatically. Leads may add/remove existing accounts in their projects but cannot change global roles. A restricted member-candidate lookup returns only ID, name, and email to project managers; it does not expose the admin user-management endpoint. Testers may execute any case in a member project; assignment is planning metadata, not an additional access restriction. Testers update only their own execution work; leads/admins may correct any result within their scope, with audit history.

## 4. Project and test-definition behavior

**TR-PROJ-01:** Projects expose name, description, version, status, creator, and timestamps. Proposed statuses: `active`, `archived`. An archived project remains readable, while case/suite/run mutations are rejected; authorized managers may reactivate it.

**TR-PROJ-02:** Store membership independently of the global user role. Enforce unique `(project_id, user_id)` memberships. All membership mutations require manager authorization and an audit event.

**TR-PROJ-03:** Proposed deletion policy: archive projects and soft-delete cases/suites that have history. Existing execution evidence remains accessible; new runs cannot reference deleted definitions. Removing a suite never deletes its cases.

**TR-CASE-01:** Store title, description, priority, type, preconditions, postconditions, ordered steps with expected results, and project-local tags. Priority values: `low`, `medium`, `high`, `critical`. Type values: `functional`, `integration`, `regression`, `smoke`, `ui`, `api`. Only admins/leads author cases. Save a case and its steps/tags in one transaction.

**Proposed validation limits:** trimmed nonempty names/titles ≤200 characters; descriptions/conditions ≤10,000; 1–100 steps per case; step action/expected result ≤5,000 each; at most 20 tags of ≤50 characters each. Reject unknown fields and enum values. Store user text as plain text. Preserve legitimate punctuation rather than removing characters indiscriminately.

**TR-CASE-02:** Search title/description and filter by priority, type, tag, suite, assigned user, and latest outcome. Combine different filters with AND; multiple values of one filter use OR. Support allowlisted sort keys and a deterministic ID tie-breaker. Proposed pagination: `page=1`, `pageSize=25`, maximum 100, returning items and total count. Search/filter changes reset pagination.

**TR-CASE-03:** Bulk actions support delete, update priority, and add to suite. Proposed maximum: 100 unique case IDs per request. Validate scope, permissions, existence, and target suite before mutating. Apply all changes atomically; any invalid item rejects the entire command.

**TR-CASE-04:** Assign a default responsible tester to a case. Assignees must be active members with execution permission. Proposed: each case has zero or one default assignee; each run item also supports one assignee. Record changes in audit history. Use an integer revision on editable resources; stale updates return 409 rather than silently overwriting newer data.

**TR-SUITE-01:** A suite belongs to one project and has name/description. Cases may belong to multiple suites in the same project. Enforce unique membership and an explicit display order. Membership changes require manager permission.

**TR-SUITE-02:** Starting a suite run creates one run item for each current, non-deleted case in a transaction. An empty suite cannot start a run. Snapshot case content, steps, priority/type, and assignments; subsequent definition or suite changes must not alter the run. Suite reports expose run-level status totals and progress.

## 5. Execution and evidence model

**TR-EXEC-01:** Represent a run separately from its case items and execution attempts. A single-case run has one item; a suite run has multiple. Proposed run states: `in_progress`, `completed`. A run is completed when every item has a current outcome. Item display state is `pending` when there is no attempt, otherwise the latest outcome: `pass`, `fail`, `blocked`, or `skipped`.

**TR-EXEC-02:** Recording or correcting a result appends an immutable attempt with actor, timestamp, outcome, actual-result notes, and optional correction reason. Do not overwrite historical attempts. Proposed: corrections require a reason; retests use a new run. Use a run-item revision and transaction locking so concurrent submissions cannot silently replace each other. Support idempotency keys for run creation/result submission; same key and payload return the original result, conflicting payload returns 409.

**TR-EXEC-03:** Authorized executors can add comments and attachments to accessible run items/attempts. Readers may view/download evidence but cannot add it. Proposed: comments are append-only; each has an author and timestamp. Record file uploader, storage key, original display name, detected MIME type, size, and association. See upload controls below.

**TR-EXEC-04:** Defects require a failed attempt reference, title, description, reporter, project, timestamps, and status. Proposed statuses: `open`, `in_progress`, `resolved`, `closed`; severity uses low/medium/high/critical. Allow multiple defects per failed attempt. Managers may update project defects; testers may update their own reported defects. A later passing result does not automatically close a defect.

**TR-EXEC-05:** Append audit events for role/membership changes, project/case/suite changes, assignments, results/corrections, defects, and uploads. Capture actor, action, target, project, timestamp, request ID, and safe change details. Never include passwords/tokens. Write the event in the same database transaction as its business mutation. Paginate history and load it only when opened.

## 6. Logical data model

All entities use stable primary keys (proposed: UUID). Times are stored as timezone-aware UTC timestamps. Use foreign keys and database constraints in addition to request validation.

| Entity/table | Key data and relationships |
| --- | --- |
| users | name, normalized unique email, password_hash, role default tester, active, auth_version |
| projects | name, description, version, status, created_by, revision |
| project_members | project_id, user_id; unique pair |
| test_cases | project_id, title, description, priority, type, conditions, default_assignee_id, revision, deleted_at |
| test_steps | test_case_id, position, action, expected_result; unique case/position |
| tags / test_case_tags | project-scoped unique normalized tag name; unique case/tag mapping |
| test_suites | project_id, name, description, revision, deleted_at |
| test_suite_cases | suite_id, case_id, position; unique suite/case and suite/position |
| test_runs | project_id, optional suite_id, captured title, started_by, state, started_at, completed_at |
| test_run_items | run_id, case_id, assignee_id, immutable position and definition snapshot, revision; unique run/case and run/position |
| test_executions | run_item_id, attempt_number, outcome, actual_result, executed_by, executed_at, correction_reason |
| execution_comments | run_item_id, optional execution_id, author_id, body, created_at |
| attachments | run_item_id, optional execution_id, uploader_id, private storage key, MIME, size |
| defects | project_id, failed_execution_id, title, description, severity, status, reporter_id, revision |
| audit_events | project_id where applicable, actor_id, action, target_type/id, safe changes, request_id, timestamp |
| idempotency_records | user_id, operation, key, request hash, result reference, expiry; unique user/operation/key |

```mermaid
erDiagram
    USERS ||--o{ PROJECT_MEMBERS : joins
    PROJECTS ||--o{ PROJECT_MEMBERS : contains
    PROJECTS ||--o{ TEST_CASES : owns
    TEST_CASES ||--|{ TEST_STEPS : defines
    PROJECTS ||--o{ TEST_SUITES : owns
    TEST_SUITES ||--o{ TEST_SUITE_CASES : groups
    TEST_CASES ||--o{ TEST_SUITE_CASES : belongs
    PROJECTS ||--o{ TEST_RUNS : records
    TEST_SUITES o|--o{ TEST_RUNS : initiates
    TEST_RUNS ||--|{ TEST_RUN_ITEMS : contains
    TEST_CASES ||--o{ TEST_RUN_ITEMS : snapshots
    USERS o|--o{ TEST_RUN_ITEMS : assigned
    TEST_RUN_ITEMS ||--o{ TEST_EXECUTIONS : attempts
    TEST_EXECUTIONS ||--o{ DEFECTS : exposes
    TEST_RUN_ITEMS ||--o{ ATTACHMENTS : evidence
    TEST_RUN_ITEMS ||--o{ EXECUTION_COMMENTS : discussion
```

The ER diagram shows central relationships; the table inventory also includes supporting entities. Enforce same-project suite membership, assignments, tags, and defect references using composite foreign keys where practical and transactional service validation otherwise. Prevent hard deletion of referenced historical records. Index membership user/project lookups, case project/priority/type, suite mappings, run project/date, execution item/date, defect project/status, and audit project/date. Validate search indexes and query plans against representative data during implementation.

## 7. REST API requirements

Use `/api` as the base path and document every operation in OpenAPI. All routes except registration/login and minimal liveness require authentication. Project query parameters are required for collection operations on project-owned data; detail routes derive scope from the stored resource.

| Routes | Purpose / access |
| --- | --- |
| POST /auth/register, /auth/login | Public, auth rate limit |
| GET /auth/me; POST /auth/logout | Current user/session |
| GET /users; PATCH /users/:id | Admin account management |
| GET, POST /projects | Scoped list; manager creation |
| GET, PATCH, DELETE /projects/:id | Read; manager update/archive |
| GET, POST /projects/:id/members; DELETE /projects/:id/members/:userId | Scoped membership read; manager writes |
| GET /projects/:id/member-candidates | Manager-only minimal user lookup |
| GET, POST /testcases; GET, PUT, DELETE /testcases/:id | Scoped read; manager writes |
| POST /testcases/bulk; PUT /testcases/:id/assignment | Manager bulk updates and assignment |
| GET, POST /testsuites; GET, PUT, DELETE /testsuites/:id | Scoped read; manager writes |
| PUT /testsuites/:id/cases | Manager replaces ordered membership atomically |
| POST /testruns; GET /testruns; GET /testruns/:id | Executor starts case/suite run; scoped reads |
| PUT /testruns/:id/items/:itemId/assignment | Manager assigns run work |
| POST /testexecutions; GET /testexecutions | Executor appends result/correction; scoped history |
| POST /testruns/:id/items/:itemId/comments | Executor adds comment |
| POST /testruns/:id/items/:itemId/attachments | Executor multipart upload |
| GET /attachments/:id/download | Authorized evidence download |
| GET, POST /defects; GET, PATCH /defects/:id | Scoped read; executor creation; ownership/manager update policy |
| GET /analytics; GET /testsuites/:id/report | Scoped project and suite analytics |
| GET /projects/:id/audit-events | Proposed: manager-only audit view |

Run detail includes paginated item/evidence links; large comment/attachment collections need dedicated paginated GET operations in the detailed OpenAPI contract. Browser history uses paginated execution queries by case/run/item.

**Contract conventions:** JSON request/response bodies, ISO-8601 timestamps, bounded pagination, allowlisted filters/sorts, explicit schemas and required fields. Use 201 for creates, 200 for successful reads/updates, 204 for no-content deletes, 400 for invalid input, 401/403/404 as above, 409 for conflicts, 413 for upload size, 415 for unsupported media, and 429 for rate limits. Error shape: `{ error: { code, message, details, requestId } }`; no stack traces or SQL. OpenAPI must define Bearer security, multipart upload, rate-limit responses, examples, and all permission constraints.

## 8. Frontend requirements

| Page/route | Required behavior |
| --- | --- |
| /login, /register | Validated forms, authentication feedback |
| /projects | Accessible project list, manager create action |
| /projects/:id/dashboard | Summary cards, charts, date filters, tester progress |
| /projects/:id/testcases | Search/filter/sort, pagination, virtual rows, permitted bulk actions |
| /projects/:id/testcases/new and /:caseId/edit | Manager forms with ordered steps, tags, assignment |
| /projects/:id/testcases/:caseId | Definition, permitted execute action, lazy history |
| /projects/:id/suites and /suites/:suiteId | Suite authoring, membership, execution, reports |
| /projects/:id/runs and /runs/:runId | Run progress, result entry, comments, evidence, defect creation |
| /projects/:id/defects | Defect list and authorized edits |
| /projects/:id/settings | Manager metadata and membership controls |
| /admin/users | Admin-only account/role management |

Provide AuthContext, ThemeContext, ProjectContext, and a derived permission context/hook. Clear project-specific state on logout/project switches and ignore stale requests from previous selections. Apply `useCallback` to relevant form/execution callbacks and `useMemo` to derived lists/statistics. Backend results remain authoritative.

Use `React.lazy()` for page modules, `Suspense` loading fallbacks, and lazy-loaded execution history. Virtualize loaded case rows while fetching bounded pages. Provide loading, empty, error, forbidden, conflict, and expired-session states. Proposed usability requirements: keyboard-operable controls, labeled forms, accessible dialogs, and text/table alternatives to charts. Theme state is required; a visible dark-mode toggle remains optional.

## 9. Analytics definitions

**TR-AN-01:** Every report states its project, scope (project/suite/run), date range, timezone, and population. Proposed default: all-time project overview, with an optional UTC date range. For a project/suite overview, classify each eligible current case using its latest result in the selected period; no result means pending. Run reports use the run's immutable item population. Historical run reports must not change when cases are deleted or edited.

| Metric | Proposed precise definition |
| --- | --- |
| Total and outcome summary | Eligible case/item count; pass + fail + blocked + skipped + pending must equal total |
| Completion progress | Items with any recorded outcome / total × 100, including blocked/skipped |
| Execution coverage | Cases/items whose latest outcome in the period is pass, fail, or blocked / eligible total × 100; skipped excluded |
| Pass/fail rate | Pass / (pass + fail) and fail / (pass + fail) × 100; label denominator explicitly |
| Daily trends | Last outcome per run item per UTC day; corrections that day replace the earlier outcome for that day's bucket |
| Priority distribution | Eligible cases/items grouped by priority; use snapshot priority for run reports |
| Pass/fail by priority | Latest pass/fail outcomes grouped by applicable priority |
| Progress by tester | All scoped run items per assignee, plus unassigned group; completed means an attempt exists in the selected period. Date filters apply to attempts, not run creation. Executor identity remains on execution records. |
| Defect density | Distinct defects linked to qualifying failed attempts / distinct executed cases with pass/fail/blocked × 100; label “defects per 100 executed cases” |

Return zero counts and `null`/“N/A” for rates with zero denominators. Defect density may exceed 100. For filtered density, use attempts in the selected scope/time period and defects linked to those attempts; label this cohort definition. Requirements coverage and defects per lines of code are outside scope without additional source data.

Phase 6 clarification: suite reports restrict attempts to runs started from that suite and use current non-deleted membership. Run reports retain their fixed snapshot population. Project/suite reports use current definitions even for historical date windows. Daily charts omit days without attempts; the UI explains this. These interpretations are verified in [Phase 6 tests](./phase-6-validation.md).

**TR-AN-02:** Render an interactive pie chart for status distribution, line chart for daily trends, and bar chart for pass/fail by priority or type. Include legends, tooltips, and filters.

**TR-AN-03:** Perform aggregation in the backend/database and return chart-ready datasets with definitions and filter metadata. Test with known fixtures covering repeated executions, corrections, skipped cases, empty projects, and deleted definitions.

## 10. Performance and caching

**TR-PERF-01:** Cache analytics for 900 seconds, suite lists for 1,800 seconds, and project metadata for 3,600 seconds. Authorize requests before reading cached data. Include project ID, normalized query/filter values, schema version, and any user-specific visibility in cache keys.

| Mutation | Invalidate |
| --- | --- |
| Project metadata/status or membership | Project metadata, affected lists and user-dependent cached views |
| Case/steps/tags/assignment/bulk changes | Case-dependent analytics and suite lists/details containing summaries |
| Suite or suite membership | Suite lists, suite reports, related analytics |
| Run/result/correction/run assignment | Analytics, suite reports, progress summaries |
| Defect create/update | Defect metrics and analytics |

**Proposed consistency approach:** Store per-project cache generation counters in PostgreSQL and increment relevant generations in the mutation transaction. Include generations in Redis keys and resolve them after authorization. Concurrent old computations can only populate obsolete keys. Old entries expire by TTL. Redis failure falls back to PostgreSQL reads; do not claim caching is active during fallback. This avoids relying on a successful post-commit delete for correctness.

**TR-PERF-02:** Use `express-rate-limit` with shared Redis counters. Auth registration/login: 5 requests/15 minutes by client IP. Test case CRUD including list/detail/bulk/assignment: 100/hour per authenticated user. Execution mutations including run creation/results/comments/uploads/defects: 200/hour per user. Analytics including suite reports: 50/hour per user. Counter namespaces must be separate. Proposed: execution history reads use a separate general read policy, not the mutation budget. Return 429 with retry information. Validate trusted-proxy configuration before using forwarded client IPs. Proposed: return 503 for rate-limited operations when the shared limiter is unavailable; cache reads may still fall back independently.

**TR-PERF-03:** Paginate all growing collections, including history, audit, runs, defects, users, and suite lists. Avoid unbounded database queries and N+1 fetching. Case list virtual scrolling and route/history lazy loading must be observable in browser checks.

**TR-PERF-04:** Produce a benchmark with documented machine/service versions, dataset size, request mix, concurrency, cold/warm cache behavior, hit ratio, database query counts, and p50/p95 response times. Proposed fixture: 10,000 cases and 50,000 execution attempts. Compare the same authorized queries with and without cache and verify identical results. Performance thresholds will be set against the actual demo environment; no numerical SLA is currently confirmed.

## 11. Security and integrity

**TR-SEC-01:** Validate request bodies/query/path parameters at the API boundary. Use parameterized SQL or parameterized ORM methods; allowlist dynamic sort columns. Enforce database constraints and transaction boundaries for related writes.

**TR-SEC-02:** Render user content as escaped text; do not render untrusted HTML. Configure security headers, a restrictive production content security policy, explicit allowed CORS origins, request body limits, and HTTPS in deployment. Never place credentials/tokens in URLs or logs.

**TR-SEC-03:** Proposed attachments: up to 5 MB per file and 10 files per run item; allow PNG, JPEG, PDF, and UTF-8 plain text. Inspect actual content/type, reject mismatches and active formats, generate storage names, prevent traversal, and store outside the public web root. Downloads require project authorization and use attachment disposition plus no-sniff headers. Coordinate metadata/file writes and clean orphaned temporary files after failure. Define total storage quota before public deployment.

**TR-SEC-04:** Read database credentials, JWT secrets, Redis settings, allowed origins, and upload location from environment configuration. Supply examples without real secrets. Redact sensitive logs and use request IDs. Demo seed accounts must be explicitly enabled for demo/development, never automatically provisioned in an unrelated production database.

## 12. Native development and deliverables

**TR-DEL-01:** Provide separate frontend/backend manifests and scripts for development, production build, startup, migrations, seed, lint/type checks, and relevant tests. Document direct PostgreSQL/Redis setup and connection checks. Proposed environment names: `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, `PORT`, `CORS_ORIGIN`, `UPLOAD_DIR`, and frontend API base URL. Frontend configuration must contain no backend secrets.

**TR-DEL-02:** Deliver README, OpenAPI/Swagger documentation, schema/data dictionary, native setup guide, role-based user guide, sample project, accounts for four roles, and a measured cache performance report. Record meaningful incremental commits when repository access is available. Live hosting and GitHub destination remain to be specified.

**TR-DEL-03:** Definition of done: migrations and seed work on a fresh local database; native frontend/backend/PostgreSQL/Redis startup succeeds; required role workflows pass; unauthorized and cross-project requests fail; cache TTLs/invalidation and rate policies are verified; three chart types render correct values; build and relevant checks pass; documentation matches implementation. A live demo is complete only when deployment has actually been verified.

## 13. MDD outputs and next steps

This specification supplies requirement IDs, a logical domain model, proposed permissions/workflows, API inventory, and acceptance criteria. It does not replace the detailed executable contracts.

The initial [model package](./models/README.md) now supplies the following artifacts. Detailed policies and clarifications are recorded in [design decisions](./models/decisions.md); validation status is documented in the package index.

1. OpenAPI contract with full request/response schemas and operation-level security.
2. Database schema/migrations with concrete types, indexes, constraints, and retention behavior.
3. Execution/session state diagrams and sequence diagrams for transactions and cache reads.
4. Frontend page wireframes and model-to-component mappings.
5. Requirement-to-test matrix linked to actual implementation and verification evidence.

Generate frontend API types/client bindings from the OpenAPI source where practical. Define whether request validators derive from OpenAPI or are checked against it; do not maintain contradictory schema sources. Keep database constraints as persistence invariants and document their mapping to API validation. Application behavior changes must update the corresponding model and tests.

Working policies for role/membership interaction, sessions, archival, tester ownership, definition limits, and metric interpretation are now documented in the model package. Deployment storage quotas and benchmark thresholds remain open. Optional assignment bonuses remain outside mandatory scope; execution snapshots preserve history without requiring a full case-versioning product feature.

## 14. Promoted bonus requirements (2026-12-05)

The user has now requested O01, O02, O04, O06 and O07 as implementation scope, plus React-Toastify notifications. These supersede the earlier statement that all bonuses remain optional. The [bonus model](./models/bonus-features.md) defines limits and acceptance rules; the generated OpenAPI frontend types cover the new endpoints.

- **BON-NOTIFY:** Theme-aware React-Toastify success/error messages, with persistent inline validation context and no notifications for cancelled requests.
- **BON-TRANSFER:** Project-authorized CSV and XLSX export; manager-only atomic create-new imports with strict data/file bounds, portable definitions and retry protection.
- **BON-VERSIONS:** Immutable committed case definitions with actor/time/reason; role-protected preview and restore into a new optimistic revision; honest rollout baseline.
- **BON-COMMENTS:** Shared case discussion, append-only plain-text comments, author/time, pagination and project/role enforcement.
- **BON-SCHEDULE:** Native once/daily/weekly suite schedules, UTC intervals, permission checks at execution time, safe cancellation, visible failures and transactionally unique run creation. Scheduled runs require manual test execution afterward.

Email notifications and hosted CI/CD remain optional and unimplemented. No Docker is introduced.
