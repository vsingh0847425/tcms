# Phase 2 foundation validation

Recorded 2026-12-04 against this workspace's native development environment.

## Installed environment

| Component | Verified version / configuration |
| --- | --- |
| Node.js | 24.23.0, local official binary archive, SHA-256 verified |
| React | 19.3.1 |
| Express | 5.3.0 |
| PostgreSQL | 18.6, existing native binaries, new isolated development cluster |
| Redis server | 8.4.0, compiled locally from official checksum-verified source |
| TypeScript | 5.9.3, compatible with OpenAPI generator peer requirement |
| Vite | 8.4.1 |
| Recharts | 3.11.3 installed; charts are not implemented yet |

Exact package versions and transitive dependencies are recorded in [the lockfile](../package-lock.json). Local runtime archives, builds, service data and credentials are ignored by Git. External network and local socket operations required sandbox permission; service data was created only for this project.

## Executed checks

| Command/check | Result |
| --- | --- |
| `npm run validate:api` | Passed Swagger Parser validation for 49 operations |
| `npm run generate:api` | Generated frontend types from the OpenAPI source |
| `npm run build` | Frontend production bundle and backend compilation passed |
| `npm run typecheck` | Both TypeScript workspaces passed |
| `npm run services:start` | PostgreSQL 55432 and Redis 56379 started on loopback |
| `npm run db:migrate` | Initial 17-table schema and runtime grants applied |
| `npm run db:seed` | Four role accounts, one project, one suite, five cases and seed audit created |
| `npm run check:services` | Runtime role `tcms_app` queried project data; Redis returned PONG |
| `npm run test:db` | 13 constraint/permission checks passed; temporary fixtures rolled back |
| `npm test` | Three backend foundation tests passed |
| Repeat migration/seed | Passed; existing migrations and demo data preserved |
| Shell syntax | Native service/tool scripts passed `bash -n` |
| Development task/browser | Frontend opened at 127.0.0.1:5173 and displayed “API connected” |

Database checks cover default tester role, cross-project suite/defect foreign keys, invalid step positions, immutable execution/snapshot updates, required correction reasons, permitted runtime reads and denied runtime DDL/history deletion/migration access. These are real database checks, not full application authorization tests.

## Source-of-truth handoff

[Numbered migrations](../backend/migrations/) now own persistence changes. Do not edit an applied migration: add another migration. [The original SQL model](./models/schema.sql) remains a historical initial design reference and is not the migration command input.

[OpenAPI JSON](./models/openapi.json) continues to own the transport contract. Generated declarations are ignored and rebuilt through `npm run generate:api`; the frontend uses `openapi-fetch` against those types. Runtime request validation for business operations will be integrated as the routes are implemented. Only `/api/health` is implemented today.

## Limits and next phase

No login UI, JWT issuance, project endpoints, role enforcement, authoring, execution, analytics, upload feature, or application Redis cache is implemented yet. Redis connectivity is verified, not cache effectiveness. Foundation tests do not satisfy the business-flow verification matrix. No GitHub publication or live deployment was performed; the workspace's Git metadata was not usable for commits.

Phase 3 will implement authentication and project management, including JWT validation, current account/version checks, role/project authorization, admin account management and frontend route guards. Use the existing scrypt hash format in [the seed script](../scripts/seed.mjs), and add timing-safe password verification. New request validators must match the OpenAPI contract, including required user revisions.
