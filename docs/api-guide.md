# API documentation

Interactive Swagger UI is served at `/api-docs`; the machine-readable contract is `/openapi.json`. Both use local assets and the relative `/api` base URL, so the same documentation works in development and behind the deployment proxy. The source of truth is [openapi.json](./models/openapi.json). These two documentation endpoints are public and contain no project data or credentials.

Use POST `/api/auth/login` with email/password, then supply the returned access token as `Authorization: Bearer <token>`. Swagger's Authorize control accepts that token and does not persist it across reloads. Tokens expire after 15 minutes. Logout revokes all account sessions; role changes and deactivation also revoke existing tokens. Public registration always creates a tester.

## Endpoint groups

| Group | Contract coverage | Access |
| --- | --- | --- |
| Authentication | register, login, current user, logout | Public register/login; authenticated session operations |
| Users | list and role/active update | Admin |
| Projects | list/create/detail/update/archive, members, candidate search, audit | Project members read; admin/lead manage; admin bypasses membership |
| Cases | CRUD, filters, bulk operations, assignment | Members read; admin/lead author |
| Suites | CRUD, ordered membership and reports | Members read; admin/lead author |
| Runs/results | start runs, items, assignment, results and history | Executors write; members read; managers assign |
| Evidence | comments, uploads, authenticated downloads | Executors add; members read/download |
| Defects | create from failure, list/detail/update | Executors create; tester reporter or manager updates |
| Analytics | project/run analytics and suite report | All authorized roles |

The contract describes all 60 business/liveness/readiness operations, exact schemas, enum values, bounds, required fields, responses and role metadata. Runtime validation rejects unknown request fields/query parameters. Backend project and ownership checks are authoritative.

## Client conventions

- JSON uses camelCase and ISO-8601 timestamps. Lists use `page` and `pageSize` (maximum 100), returning `items`, `page`, `pageSize` and `total`.
- Edits/deletes require the current revision. A 409 indicates a stale revision, invalid lifecycle transition or other explicit conflict; reload before changing the payload.
- Run creation and result submission require `Idempotency-Key`. Retain the same key/body when retrying an uncertain request; generate a new key for a new action. Keys expire after 24 hours.
- Attachments use multipart field `file`, plus optional `executionId`. They are not base64 JSON. Downloads require a Bearer token and force attachment disposition. See [the user guide](./user-guide.md) for accepted formats/limits.
- Encode query values, including spaces as `%20`. Date intervals are inclusive `from`, exclusive `to`; equivalent timezone offsets are normalized to UTC.
- Errors use `{error:{code,message,details,requestId}}`. Statuses distinguish validation (400), authentication (401), permission (403), unavailable resource (404), conflict (409), upload size/type (413/415), rate limit (429) and unavailable limiter (503). Stack traces/SQL are not returned.
- Auth requests share 5/15 minutes/IP; case requests 100/hour/user; execution writes 200/hour/user; analytics 50/hour/user. General authenticated requests have a separate 1,000/hour/user budget. Honor Retry-After rather than retrying in a loop.

Generate frontend types with `npm run generate:api` and validate the contract with `npm run validate:api`. Swagger's online validator is disabled; documentation does not send the schema or tokens to a third-party validator.

## Transfer, versioning, discussion and scheduling

See the [bonus model](./models/bonus-features.md) for semantics and the OpenAPI schemas for exact bounds.

| API | Permission / behavior |
| --- | --- |
| `GET /api/testcases/export?projectId=…&format=csv\|xlsx&page=1&template=false` | All project readers; binary attachment, up to 500 cases/page; total/page response headers |
| `POST /api/testcases/import` | Managers; JSON `{projectId,format,data}` where data is base64 file bytes; required `Idempotency-Key`; atomic create-new import |
| `GET /api/testcases/{id}/versions` | All project readers; paginated full immutable snapshots |
| `POST /api/testcases/{id}/versions/{revision}/restore` | Managers; body `{revision,reason}` uses current revision for concurrency; path revision selects history |
| `GET/POST /api/testcases/{id}/comments` | All can read; admin/lead/tester can post `{body}` |
| `GET/POST /api/schedules` | All can list by project; managers create `{projectId,suiteId,nextRunAt,recurrence}` |
| `POST /api/schedules/{id}/cancel` | Managers; body `{revision}` |

Case bonus APIs share the 100/hour case budget. Schedule writes share 200/hour execution budget; reads use the general budget. The internal native scheduler is not a public endpoint and uses database locking/authorization rather than HTTP tokens. Import rejects files above 512 KiB; the ordinary 1 MiB JSON request limit still applies.

`GET /api/ready` is an unauthenticated, coalesced dependency probe: 200 `{status:"ready"}` or 503 `{status:"unavailable"}`. It checks PostgreSQL and isolated Redis Lua counter writes without consuming authentication/application rate budgets. `/api/health` keeps its original liveness response. See [Redis recovery](./redis-recovery.md) for outage semantics.
