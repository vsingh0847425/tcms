# Phase 5: execution, evidence and defects

Implemented 2026-12-05 against the [OpenAPI contract](./models/openapi.json), [workflow model](./models/workflows.md) and numbered migrations.

## Delivered behavior

- Start a single-case run or snapshot every current case in a suite, preserving definition content, title, default assignment and suite order. Empty/deleted suites and archived projects cannot start runs.
- Record pass, fail, blocked and skipped outcomes. All recorded outcomes count toward completion; pending means no result exists. Run detail provides status counts and progress by assigned tester.
- Append corrections with a required reason; never overwrite attempts. Testers can correct only the latest result they own, while project managers can correct any result in scope. Retests start a new run.
- Idempotency keys for run creation and result submission prevent duplicate writes on concurrent retries. Matching keys return the original successful response; changed payloads conflict. Authorization and active project state are checked on replay. Keys expire after 24 hours.
- Manager assignment of pending run items with active-member/executor checks and optimistic revisions. Once a result exists, its assignment remains a historical planning label.
- Paginated run, item, execution-history, comment, attachment and defect reads, with project scope checks and lazy-loaded execution history in React.
- Append-only comments and private evidence attachments on run items, optionally linked to an attempt in that same item.
- Defects linked to immutable failed attempts; tester reporter/manager edit policy, revisions and explicit open/in-progress/resolved/closed transitions. A passing correction does not close linked defects automatically.
- Transactional audit events and analytics-generation invalidation after relevant mutations. The execution-write budget is 200 requests/hour/user, shared across instances and separate from history reads.

Phase 5 adds 16 implemented operations. **48 of the 50 contract operations are now implemented**, including health. Project analytics and suite aggregate reports are the remaining two Phase 6 operations; per-run outcome/progress reports are already available.

## Model and persistence changes

[Migration 003](../backend/migrations/003_run_order_and_titles.sql) adds a captured run title and immutable positive run-item position. Existing items receive deterministic positions by ID within their runs. New application runs preserve source suite order. The history-protection trigger now also rejects position changes.

The Run schema includes title, outcome counts and tester progress. RunItem includes position, latest execution ID and latest executor so the client can present correction permissions accurately. The server remains authoritative. Result timestamps use the time of insertion so waiting for the shared transaction gate cannot make a later correction appear older than the previous attempt.

## Attachment policy

- At most 5 MiB per input and validated output, one file per request, and ten files per run item. Counts are checked transactionally, including concurrent uploads.
- PNG/JPEG: signature, MIME and extension must agree; decode with a 40-megapixel limit, apply orientation, and re-encode without original metadata.
- PDF: parse successfully, reject encryption/active actions, forms, embedded files and unsupported active content; permit 1–1,000 pages and reserialize the validated document.
- Text: `.txt`, declared text/plain, valid UTF-8 and no binary control characters. HTML extensions and disguised binary files are rejected.
- Storage: configured absolute private directory outside the repository/public web root, mode 0700; generated file keys, exclusive writes and mode 0600. User filenames are display metadata only.
- Downloads: current project authorization, attachment disposition, no-sniff and private/no-store caching. No storage key or public filesystem URL appears in API responses.
- Rollback: after an upload write fails, check whether metadata committed before removing the file. Ambiguous database failures leave it for reconciliation rather than risk deleting committed evidence.
- `npm run uploads:reconcile` removes only unreferenced generated files older than one hour, under the same mutation gate. Recent files and referenced attachments are preserved. This maintenance command is manual; no scheduler was installed.

## Verification evidence

Final verification on 2026-12-05 passed: 30 automated tests (nine each for Phases 3, 4 and 5 plus three foundation tests), 13 database constraint/permission checks, five Phase 5 browser workflow groups, OpenAPI validation, frontend/backend builds and both TypeScript checks. The configured normal upload directory was initialized and its private permissions verified without printing credentials. Migration 003 was applied to the local development database; existing environment values and normal demo data were preserved.

[Phase 5 API tests](../backend/test/phase5.integration.ts) contain nine integration scenarios using real PostgreSQL, Redis and private temporary file storage:

1. Scoped/role-protected run creation, ordered population and concurrent idempotent retries.
2. Immutable snapshots after definition edits, pending assignment checks and tester progress.
3. All four outcomes, duplicate submission protection, stale writes, correction ownership/reasons, preserved history and concurrent final completion.
4. Comment validation and cross-item/project/read-only access denial.
5. Failed-attempt defects, reporter ownership, transitions, revision conflicts and retained source links.
6. Valid PNG/JPEG/PDF/text, spoofed/invalid/active/oversized files, optional attempt linkage, private permissions, scoped downloads, rollback cleanup and concurrent ten-file cap.
7. Orphan reconciliation preserving referenced/recent files.
8. Archived-project and revoked-membership rejection, including replay authorization.
9. The shared 200/hour execution budget, with independent read access.

[Browser tests](../scripts/browser-phase5.mjs) passed five workflow groups on a disposable database/API and isolated Redis namespace:

- Tester starts a case and records a failure.
- Comments, private upload/download, defect creation and resolution.
- Correction preserves attempts and execution history is fetched only when expanded.
- A test lead executes all five suite cases, assigns pending work and records all outcome types with completion/tester progress.
- Read-only users inspect history/evidence/defects and download evidence without mutation controls.

Run `npm run test:phase5` for the API scenarios and `npm run test:browser5` for the browser workflows. The browser runner needs the frontend on port 5173 and an available port 3002; it removes its database and temporary uploads afterward. It does not modify normal demo runs, files or rate-limit counters.

## Next phase

Phase 6 supplies project/suite analytics, the required pie/line/bar charts, analytics caching and limits, and measured performance evidence. CSV import/export, notifications and scheduling remain optional bonuses. Public deployment is still outstanding.
