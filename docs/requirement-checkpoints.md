# Assignment checkpoints and MDD audit

Audit date: 2026-12-05. Source: the user's re-shared assignment and [preserved baseline](./assignment-baseline.md). This is the current acceptance checklist; earlier phase documents are historical records. Native services only; Docker is not used.

**Status key:** PASS = implementation inspected and supported by the linked executed checks; REVIEW = qualification or delivery action remains; PENDING = not delivered; OPTIONAL = not implemented and not required. A passing row does not imply exhaustive testing of every input, browser, attack or role/resource combination.

## Checkpoint totals

123 checkpoints: **118 PASS, 2 REVIEW, 1 PENDING, 2 OPTIONAL not implemented**. Five bonus features were promoted to required scope and completed, and a notification checkpoint was added. The passing rows include the dark-mode bonus. Repeated business/technical requirements are intentionally mapped separately; these counts are checklist entries, not automated test counts.

## Evidence index

| Key | Model → implementation → verification |
| --- | --- |
| M | [Technical requirements](./technical-requirements.md), [OpenAPI](./models/openapi.json), [workflow model](./models/workflows.md), [UI model](./models/ui-model.md), [decisions](./models/decisions.md), [V01–V27 traceability](./models/verification-matrix.md) |
| A | TR-AUTH / TR-PROJ → [authentication/project middleware](../backend/src/phase3.ts), [JWT security](../backend/src/security.ts), [React contexts](../frontend/src/state.tsx), [protected routes](../frontend/src/App.tsx) → [9 authentication/project tests](../backend/test/phase3.integration.ts) |
| C | TR-CASE / TR-SUITE → [case/suite backend](../backend/src/test-management.ts), [case form](../frontend/src/pages/CaseEditor.tsx), [case list](../frontend/src/pages/Cases.tsx), [suite detail](../frontend/src/pages/SuiteDetails.tsx) → [9 case/suite tests](../backend/test/phase4.integration.ts), [browser authoring checks](../scripts/browser-phase4.mjs) |
| E | TR-EXEC → [execution backend](../backend/src/execution.ts), [attachments](../backend/src/attachments.ts), [run UI](../frontend/src/pages/RunDetails.tsx) → [9 execution tests](../backend/test/phase5.integration.ts), [browser execution checks](../scripts/browser-phase5.mjs) |
| N | TR-AN / TR-PERF → [analytics service](../backend/src/analytics.ts), [dashboard](../frontend/src/pages/Dashboard.tsx) → [8 analytics tests](../backend/test/phase6.integration.ts), [browser charts/themes](../scripts/browser-phase6.mjs), [measured performance](./performance-report.md) |
| D | Persistence model → [numbered migrations](../backend/migrations/), [schema guide](./database-schema.md) → [13 constraint/permission checks](../scripts/test-database.mjs); migrations are authoritative, original schema model is a design baseline |
| R | TR-DEL → [README](../README.md), [native deployment](./deployment.md), [API guide](./api-guide.md), [role guide](./user-guide.md) → [release procedure](./phase-7-release.md), [clean-copy verifier](../scripts/verify-release.mjs), [compiled-browser checks](../scripts/browser-release.mjs) |

## Stack and architecture

| ID | Assignment requirement | Status | Checkpoint / evidence |
| --- | --- | --- | --- |
| S01 | React 18+ | PASS | React 19.3.1 pinned in [frontend manifest](../frontend/package.json); production build succeeds |
| S02 | Node.js with Express.js | PASS | Node 24.23.0; Express 5.3.0 in [backend manifest](../backend/package.json); A/C/E/N |
| S03 | PostgreSQL | PASS | Native PostgreSQL 18.6; relational constraints/migrations/runtime permissions; D |
| S04 | Redis | PASS | Native Redis 8.4.0; cache and shared limiter counters; A/C/N |
| S05 | Chart.js or Recharts | PASS | Recharts 3.11.3; real pie, line and bar charts; N |
| S06 | Run without Docker | PASS | [Native service scripts](../scripts/native-services.sh), local tool installer, systemd/nginx deployment templates; R |

## Authentication and permissions

| ID | Assignment requirement | Status | Checkpoint / evidence |
| --- | --- | --- | --- |
| A01 | User registration | PASS | Name/email/password, normalized unique email, hashed password, default tester; A |
| A02 | Login | PASS | Correct/incorrect credentials and four seeded role logins; A/R |
| A03 | JWT authentication and token API calls | PASS | Bearer wrapper; signature, expiry, issuer, audience and algorithm checks; role/version revocation; A |
| A04 | Protected routes | PASS | Authenticated React shell; server checks before protected requests; A/R |
| A05 | RBAC middleware | PASS | Role checks and stored-resource project scope; admin bypass for project scope only; A/C/E/N |
| A06 | Admin full access and user management | PASS | Global account listing/role/status edits and all projects; last active admin protected; A |
| A07 | Test-lead manages cases/suites/assignments/reports | PASS | Manager permissions restricted to member projects; C/E/N |
| A08 | Tester execution/results/defects | PASS | Execution and evidence allowed; definition authoring denied; corrections require latest-executor ownership or manager; E |
| A09 | Read-only views, no data mutation | PASS | Views/downloads/reports allowed; authoring/execution/evidence controls absent; API rejects writes; C/E/N |
| A10 | Frontend conditional rendering | PASS | Role/project-status controls in case, suite, run and admin pages; C/E/R |
| A11 | Users.role defaults to tester | PASS | Database enum/default and registration role-injection rejection; A/D |
| A12 | GET /api/testcases for all roles | PASS | Membership-scoped case reads; C |
| A13 | POST/PUT/DELETE /api/testcases manager-only | PASS | Backend authoring checks, revisions and frontend controls; C |
| A14 | POST /api/testexecutions executor-only | PASS | Admin/lead/tester permitted, reader denied; E |
| A15 | GET /api/analytics for all roles | PASS | Exact fixture metrics checked for all four roles; N |
| A16 | GET /api/users admin-only | PASS | Other roles rejected; A |
| A17 | POST /api/projects admin/test-lead only | PASS | Role checks and creator membership; A |

Read-only means no project/test-data changes. Personal theme switching, login/logout, filtering and authorized downloads remain available.

## Project management

| ID | Assignment requirement | Status | Checkpoint / evidence |
| --- | --- | --- | --- |
| P01 | Multiple projects, creation and management | PASS | Scoped lists, creation, edits, archival/reactivation and pagination; A |
| P02 | Name, description, version, status | PASS | Project model, validated API and settings form; A |
| P03 | Assign team members | PASS | Existing-account search, membership add/remove, unique membership; removal clears pending assignments; A |
| P04 | Only admin/test-lead modify projects | PASS | Backend manager checks; nonmanager view controls; A/R |

## Test case management

| ID | Assignment requirement | Status | Checkpoint / evidence |
| --- | --- | --- | --- |
| C01 | Create/edit/delete cases, manager-only | PASS | API/UI, revision conflicts; soft deletion preserves history; C |
| C02 | Title and description | PASS | Validated strings, rendered as escaped text; C |
| C03 | Low/Medium/High/Critical priority | PASS | Enum, select, filters and bulk updates; C |
| C04 | Functional/Integration/Regression/Smoke/UI/API type | PASS | All six enum values in contract/schema/form; C |
| C05 | Pre-conditions and post-conditions | PASS | Form, API definition and immutable execution snapshot; C/E |
| C06 | Ordered steps and expected results | PASS | Contiguous positions, add/remove/reorder, validation; C |
| C07 | Tags/labels | PASS | Trimmed lowercase tags, duplicate rejection, tag filter; C |
| C08 | Organize into suites | PASS | Ordered many-to-many mapping with project constraints; C/D |
| C09 | Search and multiple filters | PASS | Search, priority, type, tag, suite, assignee and outcome; allowlisted sorting; C |
| C10 | Bulk delete | PASS | Atomic revision-aware soft deletion; browser and API; C |
| C11 | Bulk priority update | PASS | Atomic updates; stale/missing/cross-project IDs reject entire command; C |
| C12 | Bulk assign to suite | PASS | Same-project suite and case revisions checked; API test; C |
| C13 | Read-only case details | PASS | Full details accessible; edit/delete/bulk controls unavailable; C |

## Execution

| ID | Assignment requirement | Status | Checkpoint / evidence |
| --- | --- | --- | --- |
| E01 | Admin/lead/tester execute cases | PASS | Case runs, idempotent creation/results, project scope; E |
| E02 | Pass, Fail, Blocked, Skipped | PASS | All outcomes tested; pending exists before first result; E |
| E03 | Comments on runs | PASS | Comments attach to a run item and optionally an attempt; scoped create/list; E |
| E04 | Attachments on runs | PASS | Private run-item evidence, upload/download and content checks; E |
| E05 | Defects directly from failed tests | PASS | Failed-attempt FK/context, status transitions, tester ownership; E |
| E06 | Execution history | PASS | Append-only attempts/corrections and immutable definition snapshots; E/D |
| E07 | Audit trail | PASS | Actor/resource/request/time and safe changes written transactionally; project audit viewer; A/C/E/D |
| E08 | Assign tests to testers | PASS | Default case assignee and pending run-item assignee; active eligible project members only; C/E |
| E09 | Track execution progress | PASS | Completed/total, status summary, progress bar and tester breakdown; E/N |

## Dashboard and suites

| ID | Assignment requirement | Status | Checkpoint / evidence |
| --- | --- | --- | --- |
| N01 | Total/passed/failed/blocked/pending summary | PASS | Includes skipped; exact five-case fixture checked; N |
| N02 | Test coverage metrics | PASS | Defined as executed distinct cases / report population; not requirements/code coverage; N |
| N03 | Pass/fail trends over time | PASS | UTC daily latest attempt per run item; date filters and line chart; N |
| N04 | Priority distribution | PASS | Priority totals and outcomes table plus rate bars; N |
| N05 | Execution progress by tester | PASS | Assigned/completed/percentage table and run breakdown; N/E |
| N06 | Defect density | PASS | Defects per 100 executed cases; denominator and null empty state documented; N |
| N07 | Interactive charts | PASS | Tooltip, legend interactions, date/scope filtering, adjacent values; N |
| N08 | Dashboards for every role | PASS | Four-role API/browser checks; N/R |
| U01 | Create/manage suites | PASS | Manager CRUD, revisions, soft deletion; C |
| U02 | Add/remove suite cases | PASS | Ordered membership editor and atomic replace; C/D |
| U03 | Execute entire suite | PASS | Snapshot all current cases, reject empty suite, preserve history after edits; E |
| U04 | Suite reporting | PASS | Suite-specific analytics route/UI; includes runs started from that suite; N |

## React hooks, loading and performance

| ID | Assignment requirement | Status | Checkpoint / evidence |
| --- | --- | --- | --- |
| F01 | useContext authentication | PASS | AuthProvider exposes session/request and derived permissions; A |
| F02 | useContext theme management | PASS | Audit fixed static placeholder: working light/dark context, memoized value, preference persistence; N/browser |
| F03 | Global current project and permissions | PASS | ProjectProvider scoped to signed-in user; derived role permissions; A |
| F04 | useCallback case form handlers | PASS | Stable step/change/move/save handlers; C source inspection |
| F05 | useCallback execution and render optimization | PASS | Stable refresh/command/record callbacks; audit added memo boundary to run-item panel; E source/browser |
| F06 | useMemo statistics/pass rates/coverage | PASS | Memoized status/trend/priority datasets and run percentage; backend owns coverage denominator; N/E |
| F07 | Memoize filtered/sorted case lists | PASS | Server filters/sorts full collection; memoized visible page slice and filtered bulk selection. No incorrect client-only sort of a single page; C |
| F08 | React.lazy route splitting | PASS | Lazy page modules and separate emitted production chunks; build/App source |
| F09 | Suspense loading states | PASS | Route fallback and history boundary; App/run source |
| F10 | Virtual scrolling for large case lists | PASS | 100-row page renders at most 15 visible/overscan rows; browser scroll assertion; C |
| F11 | Lazy execution history | PASS | History chunk/import and API request deferred until expansion; E browser |
| F12 | Pagination | PASS | Bounded case pages and other growing collections; C/E/A |
| F13 | Pie status distribution | PASS | Recharts Pie, real fixture sectors and values; N |
| F14 | Line execution trends | PASS | Recharts Line, daily pass/fail rates; N |
| F15 | Bar pass/fail by priority/type | PASS | Recharts Bar by priority satisfies the requested alternative; N |
| F16 | Cache frequently used data | PASS | Redis project/suite/analytics entries; A/C/N |
| F17 | API rate limiting | PASS | Shared Redis-backed express-rate-limit middleware; A/C/E/N |
| F18 | React-Toastify notifications | PASS | One themed container, transient success/error feedback, persistent form errors; bonus browser checks |

## Backend cache, rate limits and security

| ID | Assignment requirement | Status | Checkpoint / evidence |
| --- | --- | --- | --- |
| B01 | Analytics cache 15 minutes | PASS | Redis EX 900; hit/miss/TTL and mutation tests; N |
| B02 | Suite list cache 30 minutes | PASS | Redis EX 1800; membership mutation invalidation; C |
| B03 | Project metadata cache 1 hour | PASS | Redis EX 3600; update and revoked membership tests; A |
| B04 | Cache invalidation on updates | PASS | PostgreSQL generation counters advance in write transaction; late fill stays obsolete; A/C/E/N |
| B05 | express-rate-limit middleware | PASS | Pinned dependency and shared Redis store; backend middleware |
| B06 | Auth: 5 per 15 minutes | PASS | Login/register share per-IP budget; 6th returns 429; A |
| B07 | Case CRUD: 100 per hour | PASS | Includes list/detail/bulk/assignment; shared per-user budget; C |
| B08 | Execution: 200 per hour | PASS | Execution mutations/evidence/defects; history reads use general policy; E |
| B09 | Analytics: 50 per hour | PASS | Project/suite reports share per-user budget; N |
| B10 | XSS defenses | PASS | React text escaping, Helmet/CSP, no untrusted HTML; browser verifies literal injected markup is not executed; C |
| B11 | SQL injection defenses | PASS | Parameterized values, allowlisted dynamic sort, hostile-string tests; C |
| B12 | Input validation/sanitization | PASS | OpenAPI request validators, bounds/enums, trimmed strings, tag normalization and DB constraints; A/C/D |
| B13 | Token-based calling | PASS | In-memory JWT with Authorization header; no token in storage or URL; A/R |
| B14 | Secure file upload | PASS | Content/type inspection, size/count limits, private paths, authorized downloads, rollback/reconciliation; E |

Security checks establish tested defenses, not a claim of immunity or a penetration-test certification. Production TLS, storage capacity/quota and host operations still require deployment decisions.

## Database and delivery

| ID | Assignment requirement | Status | Checkpoint / evidence |
| --- | --- | --- | --- |
| D01 | Users with role | PASS | users, user_role enum, tester default; D |
| D02 | Projects | PASS | projects plus project_members; D |
| D03 | Test cases | PASS | test_cases with revision and soft deletion; D |
| D04 | Test suites | PASS | test_suites; D |
| D05 | Suite-case mapping | PASS | test_suite_cases ordered many-to-many; D |
| D06 | Executions | PASS | test_executions plus test_runs/test_run_items; D |
| D07 | Steps | PASS | test_steps with positions and expected_result; D |
| D08 | Proper foreign keys | PASS | Same-project composite references and immutable evidence constraints; D |
| D09 | Query indexes | PASS | Project/time, priority/type/assignee, mapping, execution, defects and audit indexes; D |
| L01 | Organized GitHub repository and README | PASS | [Published repository](https://github.com/vsingh0847425/tcms); root README and separated model/source/docs/scripts |
| L02 | Proper development commit history | REVIEW | Baseline, release and publication commits exist. Earlier development was staged before author/remote became available; a per-feature history from the beginning cannot truthfully be reconstructed. New audit work is a real follow-up commit |
| L03 | Separate frontend/backend | PASS | [Frontend](../frontend/) and [backend](../backend/) workspaces |
| L04 | Environment examples | PASS | [Root example](../.env.example), [frontend example](../frontend/.env.example), [production example](../deploy/api.env.example); actual secrets ignored |
| L05 | Swagger/OpenAPI | PASS | 59 modeled operations, generated frontend types, request validation, locally served Swagger UI; M/R |
| L06 | Local setup instructions | PASS | Native scripts, README, fresh installation and migration procedure; R |
| L07 | Schema documentation | PASS | Schema guide, original model, authoritative migrations; D |
| L08 | Role user guide | PASS | Admin/lead/tester/reader workflows in guide; R |
| L09 | Working application | PASS | Native local development and compiled production-mode app; browser/core workflows; R/C/E/N |
| L10 | Public live demo | PENDING | No host/domain/HTTPS deployment verified. Need hosting access, domain/TLS and live smoke checks |
| L11 | Four-role demo credentials | REVIEW | Four accounts seeded and login tested; password stays private in local environment. Reviewer must receive credentials through a private handoff and public-demo URL once available |
| L12 | Sample project/test cases | PASS | Idempotent opt-in seed: Customer Portal, Release smoke checks, five cases and four roles; R |
| L13 | Measured cache effectiveness | PASS | Existing measured report: 10k cases/50k attempts; identical payloads; bypass p50 308.89ms vs hit 2.24ms. Service-level synthetic result, not HTTP/UI SLA; N |

## Requested bonuses and remaining optional features

| ID | Assignment requirement | Status | Checkpoint |
| --- | --- | --- | --- |
| O01 | CSV/Excel export | PASS | CSV/XLSX export for project readers, templates and bounded pages; bonus integration/browser checks |
| O02 | CSV/Excel import | PASS | Atomic manager-only CSV/XLSX create-new imports, row validation, file bounds and replay protection; bonus checks |
| O03 | Email assignment notifications | OPTIONAL | Not implemented |
| O04 | Test case versioning | PASS | Immutable complete case revisions from migration baseline, preview and conflict-safe restore creating a new revision; bonus checks |
| O05 | CI/CD integration | OPTIONAL | Local repeatable verification scripts exist; no hosted pipeline configuration |
| O06 | Scheduled runs | PASS | Native once/daily/weekly suite scheduling, concurrent-worker safety, permission recheck and cancellation; bonus checks |
| O07 | Collaborative case comments | PASS | Paginated case discussion with author/timestamp; admin/lead/tester post and readers view; bonus checks |
| O08 | Dark mode toggle | PASS | Implemented during audit, with context, palette and reload-persistence browser checks |

## MDD closure and remaining actions

1. Requirements map to TR IDs, OpenAPI/persistence/UI models, implementation and V01–V27 evidence. The requirement table above covers repeated business and technical demands explicitly.
2. Audit findings fixed: static theme context, missing execution memo boundary, memoized bulk selection, stale verification statuses. Added browser checks for theme changes/persistence and literal XSS rendering. Models were updated before theme behavior.
3. MDD is partial code generation, not a claim that every source file is generated: OpenAPI generates frontend types and drives request validation; SQL migrations enforce persistence invariants; UI/services are handwritten against those models.
4. Coverage means execution coverage, not source-code or requirement coverage. Defect density is per 100 executed cases. These interpretations are recorded in the decisions and shown in the UI.
5. V04's aspiration to exercise every operation for every role/outsider is broader than the current representative integration suite. The middleware/route policies were inspected and negative cases span each feature, but there is no complete generated 59-operation × role × resource test report. Likewise, browser testing covers Chromium, not all browsers or mobile devices.
6. Core local behavior can be accepted with the evidence below. Final assignment delivery remains open for public HTTPS hosting, private reviewer credential handoff and the historical commit-history qualification. Optional bonuses are not silently counted as mandatory failures.

## Executed verification

Results for this audit are recorded after execution; historical benchmark results remain explicitly dated in their report.

| Command / check | Result |
| --- | --- |
| `npm run check:services` | PASS: native PostgreSQL runtime connection and Redis PONG |
| `npm run validate:api` | PASS: 59 operations |
| `npm run typecheck` | PASS: frontend and backend |
| `npm test` | PASS: 5 foundation/delivery tests |
| `npm run test:phase3` | PASS: 9 integration tests |
| `npm run test:phase4` | PASS: 9 integration tests |
| `npm run test:phase5` | PASS: 9 integration tests |
| `npm run test:phase6` | PASS: 8 integration tests |
| `npm run test:bonus` | PASS: 9 integration scenarios for transfer, versions, discussion and scheduling |
| `npm run build` | PASS: compiled backend and frontend with route/history chunks |
| `npm run test:browser4` | PASS: 6 workflow groups, including virtual scrolling, bulk actions, role controls and XSS escaping |
| `npm run test:browser5` | PASS: 5 execution/evidence/history/suite/reader workflow groups |
| `npm run test:browser6` | PASS: 8 groups including four-role charts, theme persistence, scopes and empty states |
| `npm run release:package` / `npm run release:verify` | PASS: 104 source files; clean offline install/build/typecheck, fresh/repeated migrations/seed, 13 DB checks, compiled Swagger and four-role browser workflows |

No credential values are included in this report. Integration/browser fixtures use disposable databases and isolated Redis namespaces rather than changing the normal demo project.

The generated `release/verification.json` records the exact verified archive checksum and time. A final packaging pass includes this completed checkpoint report; rely on the generated evidence for archive identity.

## Promoted bonuses and notifications follow-up

The 2026-12-05 extension implements O01/O02/O04/O06/O07 and React-Toastify. See the [bonus model](./models/bonus-features.md), [bonus validation](./bonus-validation.md) and updated role guide. The original 104-file release record above is historical; current package contents and checksums are in generated release evidence. Only O03 email and O05 hosted CI/CD remain unimplemented optional bonuses.
