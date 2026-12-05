# Phase 4: test case and suite management

Implemented 2026-12-04, following the [technical requirements](./technical-requirements.md) and [OpenAPI contract](./models/openapi.json).

Final validation resumed and completed on 2026-12-05 after the session interruption. The local PostgreSQL/Redis services and development task were restarted. OpenAPI validation, frontend/backend builds, both type checks, nine Phase 4 integration scenarios, nine Phase 3 regression scenarios and three foundation tests all passed. The six browser workflow groups below had passed before the interruption. Existing environment credentials and project data were retained.

## Delivered behavior

- Case create/read/edit/soft-delete with priority, type, description, pre/postconditions, normalized tags, contiguous ordered steps and expected results.
- Assignment to active project members with an execution-capable role; read-only/inactive/nonmember assignments are rejected.
- Server-side literal substring search and combined priority/type/tag/suite/assignee/latest-outcome filters, allowlisted sorting and bounded pagination. Multiple values of a filter use OR; different criteria use AND.
- Atomic bulk deletion, priority changes and suite assignment with per-case revisions and target-suite revision checks. Duplicate, missing, deleted, cross-project or stale items reject the whole request.
- Suite CRUD, ordered membership replacement, paginated suite cases and a lightweight membership snapshot used by the editor.
- Project/member/role checks on reads and writes. Admin and assigned test leads author definitions; tester and read-only roles only view them. Archived projects reject authoring.
- Soft deletion retains historical references and run snapshots. Deleting a case removes current suite mappings and compacts their positions; deleting a suite retains its cases.
- Suite list Redis caching for 1,800 seconds with transactionally updated generation keys. Relevant case/suite/assignment mutations invalidate affected suite and analytics generations.
- A dedicated Redis-backed case API budget of 100 requests/hour/user, shared across API instances and separate from the general budget.
- Lazy React case/suite routes, step form callbacks, revision conflict feedback, project navigation, URL filters, page-local bulk selection and fixed-height virtual rows over a maximum 100-case page.

## Model changes

Added `GET /testsuites/{id}/membership` with the `SuiteMembership` schema. It returns ordered case IDs (maximum 10,000) and the matching suite revision from one database snapshot. This bounded command-editing snapshot avoids downloading every case body to make an atomic membership edit; normal case/suite collections remain paginated.

The complete contract now has **50 operations and 54 schemas**. Phase 4 implements 15 new operations; combined with Phase 3 and health, 32 operations are available. No new database tables or migrations were required. The existing schema and shared authorization transaction gate support these workflows.

## Verification

[API integration tests](../backend/test/phase4.integration.ts) cover nine scenarios:

1. Role/project restrictions and full definition round-trip.
2. Invalid steps, normalized duplicate tags and invalid assignees, without partial writes.
3. Combined/repeated filters, literal wildcard search, URL-encoded spaces, sort validation and bounded pagination.
4. Concurrent stale updates and assignment permissions.
5. Ordered suite membership, same-project references, cache TTL and invalidation.
6. Atomic bulk actions, stale revisions, duplicate IDs and cross-project input.
7. History-preserving soft deletion, bulk deletion, compacted suite ordering and suite deletion retaining cases.
8. Archived-project mutation rejection and permitted reads.
9. Exactly 100 case requests/hour, then 429 with retry information; shared counters and independent suite reads.

[Browser verification](../scripts/browser-phase4.mjs) passed six workflow groups using a disposable database, isolated Redis namespaces, a separate API on port 3002 and the existing frontend on port 5173:

- Pagination and virtual scrolling over a 125-case fixture, with fewer than 25 DOM rows.
- Case creation/editing, two steps, reordering, tags and tester assignment.
- Suite creation and case membership add/remove.
- Search, bulk priority update and bulk deletion.
- Tester view-only authoring controls and case/suite details.
- Read-only view-only authoring controls and case/suite details.

Browser tests identified and resolved ambiguous repeated-step labels, `+` versus `%20` query-space encoding rejected by the strict validator, and the need to disable bulk submission until refreshed revisions are loaded. Failed checks were rerun after correction; the listed browser groups passed afterward.

Commands: `npm run validate:api`, `npm run build`, `npm run typecheck`, `npm run test:phase4`, `npm run test:phase3`, `npm test`, and `npm run test:browser4`. Integration fixtures and browser fixture data are removed after testing. The existing local environment file and demo project are preserved. Failed browser screenshots, when needed, remain ignored scratch data under `.local/`.

## Remaining work

Phase 5 will implement execution runs, outcomes/corrections, comments, attachments, defects, progress and lazy execution history. Phase 6 will implement analytics charts, analytics caching, remaining endpoint budgets and performance measurements. Outcome filtering already understands existing execution records, but execution entry is not yet available through the application. Full performance benchmarks and live deployment are still outstanding.
