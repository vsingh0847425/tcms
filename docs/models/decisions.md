# Design decisions and model ownership

Status: working design baseline, 2026-12-04. These decisions resolve implementation details within the assignment; they are not additional user-confirmed requirements. Revisit them explicitly when product behavior changes.

## Sources of truth

- [Technical requirements](../technical-requirements.md): business-to-technical mapping and metric definitions.
- [OpenAPI JSON](./openapi.json): canonical transport contract, including request/response schemas, routes, role metadata, and rate-limit groups. JSON is an OpenAPI format; do not maintain a duplicate YAML copy.
- [SQL model](./schema.sql): historical initial persistence design. Phase 2 validated and adopted it into [numbered migrations](../../backend/migrations/), which are now authoritative for persistence changes.
- [Workflows](./workflows.md): transaction boundaries, state transitions, authorization and cache behavior.
- [UI model](./ui-model.md): page composition, permission visibility, state ownership.
- [Verification matrix](./verification-matrix.md): planned evidence, not completed tests.

Frontend request/response types are generated using the pinned openapi-typescript dependency with `npm run generate:api`; the shared authenticated request wrapper uses generated response models. Swagger Parser validates the contract via `npm run validate:api`. Phase 3 integrates express-openapi-validator for runtime request validation directly from the contract. Cross-field and database-dependent rules remain explicit service invariants. Do not hand-maintain a second competing transport schema.

## Working decisions

| ID | Decision | Consequence |
| --- | --- | --- |
| D01 | Global role plus project membership | Leads/testers/readers have no access until assigned; admins bypass membership |
| D02 | Register as tester only; creator joins new project | No self-service role escalation |
| D03 | 15-minute memory-only JWT; logout revokes all sessions | Reload requires login; active/auth-version/role are checked in PostgreSQL on each protected request |
| D04 | Archive projects; soft-delete all cases and suites | Historical data remains; no hard-delete application routes |
| D05 | Tester execution is allowed throughout member projects | Assignment determines planning, not access; corrections require ownership of latest attempt |
| D06 | Execution attempts and snapshots are immutable | Corrections append with a reason; retests start another run |
| D07 | PostgreSQL cache generations are transactionally incremented | Redis delete failures cannot expose stale generations |
| D08 | All editable resources use optimistic concurrency | Revision required on edits, deletes, assignments and each bulk item |
| D09 | Native services, modular Express backend, TypeScript, Recharts | No containers; exact versions chosen during native foundation |
| D10 | SQL migrations with parameterized queries | Avoid ORM-specific models; choose a migration runner and PostgreSQL driver during setup |
| D11 | At least 12 and at most 128 password characters | Hash using a password-hashing library selected during implementation; no password logging |
| D12 | Upload size is 5 MiB (5,242,880 bytes), maximum 10 files/item | Corrects the earlier ambiguous “5 MB” wording; total deployment quota remains open |
| D13 | Idempotency records retained for 24 hours | Repeat identical authorized commands return stored successful response; key reuse with different input returns 409 |
| D14 | Default general API limit is 1,000 requests/hour/user | Separate from required category limits; public liveness uses IP; category routes use their category budget, not two overlapping budgets |
| D15 | Case search is case-insensitive substring title/description search initially | Parameterized LIKE with escaped wildcards; evaluate trigram indexing with measured query plans later |
| D16 | Tag names normalize to lowercase trimmed text | Case-insensitive project-local uniqueness; JSON display uses the normalized value |
| D17 | Phase 3 mutation services take a shared database advisory authorization lock before account/project checks | Account changes, membership changes and project writes serialize across instances; future mutation services must participate until a tested narrower locking strategy replaces it |
| D18 | Suite editing reads a bounded ordered ID/revision snapshot from GET /testsuites/{id}/membership | Full case bodies remain paginated; membership replacement remains one optimistic transaction |
| D19 | Case list pages contain up to 100 cases; only the visible fixed-height rows plus overscan are mounted | Page-local bulk selection resets on filters/pages and mutations; no whole-project fetch is needed |
| D20 | Capture run title and immutable item positions | New runs retain source order; migration 003 gives older rows deterministic positions |
| D21 | Validate uploads in bounded memory and store only sanitized private files | PNG/JPEG re-encoding, passive PDF parsing, strict UTF-8 text, 5 MiB limits, ten-file transaction cap and authenticated attachment downloads |
| D22 | Run-item assignments can change only while pending | Recorded item assignment remains historical; correction creates another attempt without changing completion time |
| D23 | Result timestamps use insertion time after the authorization gate | Lock waiting cannot make a later correction sort before an earlier attempt solely because its transaction began earlier |
| D24 | Suite analytics use current eligible members and only runs started from that suite | Standalone executions do not change a suite's report; run reports remain the immutable historical view |
| D25 | Dates filter attempts, while project/suite populations use current definitions and tester progress uses all scoped items | Different denominators are explicitly labeled; empty rates are null/N/A |
| D26 | Analytics aggregate in one parameterized SQL statement and cache within a repeatable-read snapshot | Cached and uncached payloads are identical; delayed fills stay in their old generation |

## Reconciliations and boundary rules

- Project archive blocks project-data writes including evidence and defects. Manager membership changes and project reactivation remain allowed. Archive and writes serialize on the project row so a racing write cannot bypass archival.
- Case/suite reads after soft deletion remain available by ID for history; normal list results exclude deleted definitions. Authoring/executing deleted definitions returns 409.
- Project archive uses a revision query parameter; case/suite deletion does likewise. Bulk input includes each case's revision; suite assignment also checks the suite revision. Successful changes increment each affected resource revision once.
- Suite membership replacement and case-list saves run in one transaction. Soft-deleting a case removes its current suite mappings and increments those suite revisions; earlier runs remain untouched.
- A suite may contain up to 10,000 cases in the initial contract. Starting it creates at most 10,000 run items synchronously; measure transaction cost before claiming this is performant. No partial run is visible.
- Assignment requires an active project member with role admin, test-lead, or tester. Admin's global access does not automatically make them a project assignee. Removing a member, disabling a user, or changing them to read-only clears default case assignments and assignments on unfinished run items, increments revisions/generations and records audit events. Completed item assignments remain historical labels. Authorization always checks current membership independently.
- A run item snapshot contains the original definition and default assignment; its mutable assignee can change for planning without rewriting the snapshot.
- A completed run accepts authorized corrections and evidence. Corrections always leave an outcome, so the run stays completed; its completed timestamp remains the time the last pending item first received an outcome.
- A read-only user cannot write project data, but may log in/out; session operations are not project mutations.
- Daily trend `total` is the number of run items with an attempt on that day; `pending` is zero in those buckets. Summary population and trend event populations must be labeled separately.
- Optional run analytics date filters classify the fixed run population using attempts inside the window; unrepresented items appear pending for that report. Actual run completion state does not change with a report filter.
- Audit target references are polymorphic UUIDs, validated by services. Audit records for global user changes have null project ID; the initial API exposes only project audit history.

## Database versus service invariants

The SQL model enforces enum domains, foreign keys, same-project relations, uniqueness, text lengths, correction-reason presence and historical update/delete restrictions. Services must additionally enforce:

1. Roles, account state, project membership, active project state and last-admin protection.
2. At least one contiguous step per case, at most 20 tags, and contiguous suite positions.
3. Active assignable membership and assignment cleanup on membership/role changes.
4. Snapshot validation against the OpenAPI Snapshot schema and no hard deletion of run items.
5. A nonempty run, exactly one item for single-case runs, and completion derived from item outcomes.
6. Defect source outcome is fail, correction ownership, and permitted defect transitions.
7. Upload content inspection, 10-file cap, private filesystem lifecycle, and quotas.
8. Revision increment, updated_at, audit insert and cache-generation increments in mutation transactions.
9. Stable sorting, filter allowlists, same-project resource nesting, and idempotency replay authorization.

Use a separate migration owner and limited runtime database role. Runtime grants must deny UPDATE/DELETE on executions/comments/audit, DELETE on historical tables, and schema DDL. SQL triggers are defense in depth; they are not a substitute for runtime permissions. Application-level rules require integration tests, since a valid SQL schema alone cannot establish them.

## Deferred decisions

Phase 2 pinned dependencies and introduced a PostgreSQL migration runner with advisory locking, transactional application and checksums. See [validation evidence](../phase-2-validation.md). Public hosting, repository destination, absolute persistent private upload location, total storage quota, and numeric performance targets depend on the deployment environment. Optional bonuses remain deferred. No deployment has been performed.
