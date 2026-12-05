# Model Driven Development plan

## Method

Treat explicit, versioned models as the source of implementation decisions. This is more than building database tables first. Establish domain relationships, permissions, workflows, API contracts, and UI behavior before implementing each feature. Derive migrations, validators, API types/clients, and test cases from machine-readable models where practical; document any manually maintained mappings. A dedicated modeling platform is not required.

The [assignment baseline](./assignment-baseline.md) defines required scope and constraints. Proposed tools and model details below remain design choices, not additional user requirements.

## Model layers

1. Requirements/use-case model: stable requirement IDs, actors, preconditions, success/error paths, and acceptance criteria.
2. Domain model: ER diagram, entity definitions, cardinalities, ownership, constraints, and deletion/retention rules.
3. Authorization model: role/action/resource matrix plus project scope, including negative access cases.
4. Behavior model: authentication, assignment, case/suite execution, defect creation, and audit workflows; explicit state transitions.
5. Contract model: OpenAPI operations, request/response schemas, validation, pagination/filtering, upload rules, and consistent errors.
6. UI model: route map, page states, context ownership, role-specific controls, and chart metric definitions.
7. Operational model: cache keys/TTLs/invalidation, rate limits, local configuration, migrations, seed data, and performance measurement.

Use Mermaid for diagrams and OpenAPI for API contracts. Choose a migration/schema approach during architecture work. Keep a traceability matrix connecting requirement IDs to models, implementation, and verification. Contract generation must have reproducible commands and a documented source of truth.

## Delivery phases and exit criteria

| Phase | Work | Exit criteria |
| --- | --- | --- |
| 0. Assignment analysis | Preserve requirements and constraints | Baseline and development approach recorded |
| 1. Requirements and models | Use cases, permissions, ERD, state transitions, metric definitions, initial OpenAPI and UI map | Ambiguities resolved or explicitly documented; requirements traced to models |
| 2. Native foundation | Separate frontend/backend, environment examples, PostgreSQL migrations, Redis setup, development scripts, seed design | Documented local startup works without Docker; database and Redis connectivity verified |
| 3. Authentication and projects | Registration/login, JWT, route guards, role enforcement, project membership, admin user management | Role matrix and project isolation pass positive and negative checks |
| 4. Cases and suites | Steps, tags, filters, pagination, virtual scrolling, bulk operations, assignments, suite membership | Core authoring workflows work and unauthorized mutations are rejected |
| 5. Execution and defects | Individual/suite runs, outcomes, comments, secure attachments, history, audit trail, defect creation | Historical integrity, scope checks, file restrictions, and run progress verified |
| 6. Analytics and performance | Three chart types, defined metrics, Redis TTLs/invalidation, endpoint limits, lazy loading | Analytics match fixtures; invalidation and rate limits verified; performance measured |
| 7. Delivery | Role guides, API/schema/setup docs, demo seed accounts, end-to-end checks, repository and hosting preparation | Native fresh setup verified; required workflows demonstrated; published/deployed status reported accurately |

## Verification approach

Use focused unit tests for meaningful logic such as metric calculations and permission decisions, integration tests against PostgreSQL/Redis for authorization and persistence/cache behavior, and browser end-to-end tests for representative role workflows. Test unauthorized role actions and cross-project access as well as successful requests. Verify failed bulk operations do not partially mutate data. Keep seed/demo credentials clearly limited to development/demo usage.

Each feature follows: update models → implement contract/schema/backend/UI → run relevant checks → update traceability and documentation. Keep commits incremental when repository write access is available and implementation work begins; do not fabricate earlier development history.

## Current status

- Phase 0 complete: assignment analyzed and persisted.
- Phase 1 initial model package authored: [models index](./models/README.md) links the OpenAPI contract, PostgreSQL schema model, design decisions, use cases/workflows, UI model, and requirement-to-verification matrix.
- Working decisions are explicitly recorded; unconfirmed deployment choices remain deferred. The [technical requirements](./technical-requirements.md) remain the requirements baseline, with detailed policy clarifications in [design decisions](./models/decisions.md).
- Phase 2 foundation complete: native Node.js/PostgreSQL/Redis setup, separate React and Express applications, exact dependency versions, environment examples, numbered migrations, restricted runtime role, generated API types and deterministic demo seed are available.
- Dedicated OpenAPI validation, builds/type checks, 13 database checks, three backend tests, repeat migration/seed checks and frontend-to-API browser startup passed. See [Phase 2 validation](./phase-2-validation.md) for evidence and limits.
- Phase 3 complete: registration/login, JWT lifecycle, role/project enforcement, project membership, metadata caching, audit history and admin user management are implemented with protected React screens.
- Nine integration scenarios, three foundation tests and browser workflows for all four roles passed; production builds, type checking and OpenAPI validation passed. See [Phase 3 validation](./phase-3-validation.md) and the [user guide](./user-guide.md).
- Phase 4 complete: case/suite authoring, ordered steps, tags, search/filtering, pagination/virtual scrolling, revision-protected bulk operations, assignments and suite caching are implemented. See [Phase 4 validation](./phase-4-validation.md) for the nine API scenarios, six browser workflow groups and regression evidence.
- Phase 5 complete: immutable case/suite runs, outcomes/corrections, idempotent retries, comments, private validated attachments, failed-attempt defects, lazy history and run/tester progress. Final checks passed: 30 automated tests, 13 database checks, five browser workflow groups, builds/type checks and OpenAPI validation. See [Phase 5 validation](./phase-5-validation.md).
- Phase 6 complete: project/suite/run analytics, pie/line/bar charts, metric tables, UTC filters, 15-minute analytics caching, shared 50/hour limits and a reproducible benchmark are implemented. Final verification passed 38 automated tests, 13 database checks, seven analytics browser checks, builds/type checks and OpenAPI validation. See [Phase 6 validation](./phase-6-validation.md) and the [performance report](./performance-report.md).
- Phase 7 local release preparation is complete: live Swagger UI, API/schema/deployment guides, compiled SPA serving, native proxy/service templates and source packaging are available. Clean archive verification has passed dependency installation, build/type checks, fresh migrations/seed/database checks and compiled four-role browser workflows. See [Phase 7 release evidence](./phase-7-release.md).
- Phase 7 repository publication complete: author Vishal Singh <vishalsingh0847425@gmail.com> and GitHub destination [vsingh0847425/tcms](https://github.com/vsingh0847425/tcms) are configured. Application baseline and release preparation were pushed to `main` via SSH after verified conversion to the remote’s SHA-256 object format, without fabricated history or force-pushing. Hosting/domain/operator details are still required and no public HTTPS deployment is claimed.

## Assignment re-audit

See the [full requirement checkpoints](./requirement-checkpoints.md) for the 2026-12-05 end-to-end review. The UI model was updated before implementing working theme state; execution memoization and case selection derivation were aligned with the hook requirements. The current verification matrix distinguishes executed coverage from broader unexercised scenarios.

## Bonus implementation extension

The user promoted O01/O02/O04/O06/O07 on 2026-12-05. The [bonus model](./models/bonus-features.md) and 59-operation contract define CSV/XLSX transfer, immutable case history/restore, collaborative comments and native scheduling before their implementation. React-Toastify replaces transient inline notifications. See [bonus validation](./bonus-validation.md) for executed checks and documented limits.
