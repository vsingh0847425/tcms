# Phase 1 model package

This package converts the [technical requirements](../technical-requirements.md) into the initial models used to guide implementation. It contains design artifacts, not a running application.

Update after Phase 2: the [native foundation validation](../phase-2-validation.md) records successful dedicated OpenAPI validation, migration execution and database checks. The original Phase 1 observations below remain a historical record. Numbered migrations now supersede the SQL design file as the persistence source of truth.

| Artifact | Purpose |
| --- | --- |
| [OpenAPI contract](./openapi.json) | 60 operations across 41 paths, 66 schemas, request/response shapes, pagination, security, role and rate-limit metadata; includes Phase 4 membership snapshot and Phase 5 run fields |
| [PostgreSQL schema model](./schema.sql) | 17 tables, enum types, foreign keys, indexes, revision/cache counters and history-protection triggers |
| [Design decisions](./decisions.md) | Working defaults, source-of-truth rules, service invariants and deferred deployment choices |
| [Behavior models](./workflows.md) | 11 use cases, session/project/run/defect states, authorization, transactions, idempotency, uploads and caching |
| [UI model](./ui-model.md) | Route-to-operation map, wireframes, context/state ownership, loading/error and role-specific behavior |
| [Verification matrix](./verification-matrix.md) | 27 planned verification scenarios mapped to requirements, including a concrete analytics fixture |

## Model validation performed

On 2026-12-04:

- Parsed the persisted OpenAPI document as JSON successfully.
- Checked all internal schema/response references, unique operation IDs, declared path parameters, and required-property definitions; no errors found.
- Checked role/rate-limit metadata on the authored operations and local Markdown links; no errors found.
- PostgreSQL client is available, but `pg_isready` reported no responding local server. The SQL model has **not** been executed.
- Node.js/npm are not available through the current shell PATH. A standards-complete OpenAPI validator and code generation have **not** been run.
- No application behavior, database constraints, runtime permissions, or performance has been tested yet.

## Phase 2 handoff

Historical handoff below: implementation has since reached Phase 6. All 50 modeled operations are implemented. See the [current MDD status](../model-driven-development.md), [Phase 6 verification](../phase-6-validation.md) and [measured benchmark](../performance-report.md). Numbered migrations are authoritative, including captured run titles and immutable item positions.

1. Inspect available native services and select/pin supported Node.js, React, Express, Redis and tooling versions.
2. Establish separate frontend/backend foundations and environment examples without Docker.
3. Validate this OpenAPI contract with a dedicated validator and generate client/types using a documented, pinned command.
4. Validate the SQL model in a new disposable PostgreSQL database, including negative FK/constraint/trigger cases; then introduce its numbered migration and least-privilege database roles.
5. Create a deterministic demo seed for four roles and a sample project, and verify native connectivity/startup.
6. Begin authentication/project implementation against these contracts and the verification matrix.

Keep the distinction between authored models and executed verification visible. Public hosting, storage quota and performance thresholds remain environment-dependent decisions, documented in the decision register.

## Promoted bonus feature model

[Bonus features](./bonus-features.md) extends the contract with CSV/XLSX transfer, case versions/restore, case discussion and native scheduled runs. Migration 004 is authoritative for the added persistence model; the initial SQL model remains a historical baseline. React-Toastify supplies themed notifications.
