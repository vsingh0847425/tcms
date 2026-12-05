# Phase 3: authentication and project management

Implemented and verified on 2026-12-04. This phase builds on the [native foundation](./phase-2-validation.md) and follows the [API contract](./models/openapi.json).

## Implemented scope

- Registration with normalized unique email, asynchronous scrypt password hashing, tester-only role, and no initial project memberships.
- Login with 15-minute JWTs; signature/algorithm, issuer, audience, expiry and claims checked. Every protected request verifies the current account role, active status and authentication version.
- Logout invalidates all existing account sessions. Disabling an account or changing its role also revokes tokens. Tokens live only in React memory; reload requires login.
- Redis-backed express-rate-limit policies: five registration/login requests per 15 minutes per IP; 1,000 general authenticated requests per hour per user. Redis limiter failures return 503; limits are shared by API instances.
- OpenAPI-derived runtime request validation, including closed request shapes, UUIDs, limits, pagination and revisions. User-controlled text remains plain text; database access is parameterized.
- Admin account listing, role changes and activation/deactivation, with stale-revision rejection and concurrent last-active-admin protection.
- Scoped project list/detail, manager creation/edit/archive/reactivation, and automatic creator membership.
- Project member list/add/remove, manager-only minimal account search, assignment cleanup after member/account changes, and project audit history.
- Project metadata caching with one-hour TTL and database generation counters; membership is checked before cached reads.
- React auth/project/theme contexts, derived permissions, lazy routes, session guards, management forms, paginated lists and visible errors/conflicts.

There are **16 management operations** implemented in addition to health: four authentication, two user-management, five project, three membership, one member-candidate and one audit operation. The full 49-operation contract still includes future phases.

## Validation evidence

| Check | Result |
| --- | --- |
| OpenAPI validation | Passed for the full contract |
| Frontend/backend production build | Passed; separate lazy page chunks generated |
| TypeScript checks | Passed in both workspaces |
| Foundation tests | 3 passed |
| Phase 3 integration scenarios | 9 passed against a disposable PostgreSQL database and isolated Redis limiter keys |
| Browser role workflows | 4 passed: admin, test-lead, tester, read-only |

Integration scenarios in [phase3.integration.ts](../backend/test/phase3.integration.ts):

1. Registration validation, email normalization, role-injection rejection, password hashing, duplicate handling and empty initial project access.
2. Invalid login, five-request boundary, Retry-After and shared rate-limit behavior across two app instances.
3. Missing, malformed, expired, wrong-issuer, wrong-audience and wrong-algorithm JWT rejection.
4. Manager-only project creation, project isolation, four-role reads, protected edits, membership, pagination and minimal candidate responses.
5. Concurrent stale updates, metadata cache TTL/invalidation, archive/reactivation and manager-only audit.
6. Removal clears default/pending assignments and prevents access even when project metadata is cached.
7. Admin-only account APIs, stale revisions, role-change and inactive-account revocation, plus concurrent self-demotions preserving one active admin.
8. Logout revokes multiple tokens; login verifies the seed-compatible scrypt format.
9. Loss of the Redis limiter connection fails closed with 503.

The test runner creates a uniquely named database, applies real migrations and runtime grants, then drops only that generated test database. Demo data is not used by API integration tests.

[Browser checks](../scripts/browser-phase3.mjs) use the existing demo accounts without logging their password. Each role signed in, opened Customer Portal, viewed team membership, checked management-control visibility, signed out and was redirected from a protected URL. Admin additionally opened user management. These checks perform no project/account editing, but logout intentionally revokes demo sessions. Four login requests consume four of the shared five-request auth budget; allow the 15-minute window to reset before repeating.

## Design decisions applied

The Phase 3 mutation transaction uses one PostgreSQL advisory authorization lock before rechecking account state, project membership and resource revisions. This serializes account and membership changes with project writes and protects the last-admin invariant across instances. It is deliberately coarse for the initial application; later performance work can narrow locking only with equivalent concurrency tests.

The OpenAPI document stays the transport source of truth. express-openapi-validator validates incoming requests; generated frontend types supply response models to the shared authenticated request wrapper. Cross-record authorization and invariants remain in transactional services. No credentials were changed or printed from the existing local environment configuration.

## Remaining scope

Case/suite authoring and execution controls are not yet implemented. Test execution, defects, attachments, analytics charts, suite/analytics caching and their endpoint-specific limits remain for subsequent phases. The nine integration scenarios establish Phase 3 coverage, not complete coverage of every operation in the full contract. Public deployment and performance benchmarks remain outstanding.

Next: Phase 4 case and suite management, using the same authorization/revision/transaction conventions and model-driven validation.
