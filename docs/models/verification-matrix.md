# Requirement-to-verification matrix

The table below maps the verification plan to current executed evidence. See the [assignment checkpoint audit](../requirement-checkpoints.md) for every original requirement and delivery qualification. Requirement definitions live in [technical requirements](../technical-requirements.md). Models: [contract](./openapi.json), [schema](./schema.sql), [workflows](./workflows.md), [UI](./ui-model.md).

Executed evidence spans Phases 2–7 and the 2026-12-05 audit. The phase documents preserve historical results; the current row status below distinguishes representative coverage from exhaustive plan completion.

| Test ID | Requirements | Model / verification scenario | Level | Current evidence |
| --- | --- | --- | --- | --- |
| V01 | TR-ARCH-01, TR-DEL-01 | Native frontend/API/PostgreSQL/Redis startup; no Docker prerequisite | Fresh-environment smoke | Release native checks |
| V02 | TR-AUTH-01 | Register gives tester/no memberships; role injection rejected; email normalization unique; hash absent from responses | Integration | Phase 3 |
| V03 | TR-AUTH-02 | Correct login; wrong password; expired/tampered/wrong issuer/audience/algorithm token; logout/version revocation | Integration | Phase 3 |
| V04 | TR-AUTH-03–04 | Every operation exercised for four roles and outsider; guessed nested IDs cannot cross projects; user endpoints admin-only | Contract-driven integration | Partial: representative policies across Phases 3–6; not every operation/role combination |
| V05 | TR-AUTH-04 | Concurrent demotions/deactivations preserve one active admin; role changes invalidate tokens and clean future assignments | Integration concurrency | Phase 3 |
| V06 | TR-PROJ-01–03 | Creator membership; archive read-only behavior; reactivation; mutation/archive race; preserved history | Integration | Phase 3; archive/write behavior in Phases 4–5 |
| V07 | TR-PROJ-02, TR-CASE-04 | Member add/remove uniqueness; inactive/read-only/nonmember assignment rejected; removal cleans pending assignments | Integration | Phases 3–5 |
| V08 | TR-CASE-01 | All attributes round-trip; contiguous steps and tag bounds; rollback case/steps/tags after failure | Integration | Phase 4 |
| V09 | TR-CASE-02, TR-PERF-03 | Combined filters, literal wildcard search, stable sorting, bounded pages, last/empty page | Integration + browser | Phase 4 + browser 4 |
| V10 | TR-CASE-03–04 | Mixed-project/missing/stale bulk item rejects all; duplicate IDs rejected; successful bulk increments revisions; stale edit returns 409 | Integration concurrency | Phase 4 |
| V11 | TR-SUITE-01 | Same-project unique ordered mapping; replacing memberships atomically; deleting suite retains cases | Integration + FK checks | Phase 4 + database |
| V12 | TR-SUITE-02, TR-EXEC-01 | Empty suite rejected; run snapshots exact current population; later case/suite edits/deletion do not change run | Integration | Phase 5 |
| V13 | TR-EXEC-01–02 | All four outcomes; correct completion; simultaneous last results complete run; first attempt cannot have correction reason | Integration concurrency | Phase 5 + browser 5 |
| V14 | TR-EXEC-02 | Corrections append; tester ownership enforced; retest new run; SQL update/delete of history rejected | Integration + DB permissions | Phase 5 + database |
| V15 | TR-EXEC-02 | Duplicate concurrent idempotency submissions produce one run/attempt; mismatched hash 409; revoked access blocks replay | Integration concurrency | Phase 5 |
| V16 | TR-EXEC-03, TR-SEC-03 | Valid upload/download; spoofed MIME, traversal, over-limit bytes/count, cross-item execution reference and outsider denied; orphan cleanup | Integration + storage | Phase 5 + browser 5 |
| V17 | TR-EXEC-04 | Fail-only defect source; same-project constraint; ownership/transition rules; passing rerun does not close defect | Integration | Phase 5 + browser 5 |
| V18 | TR-EXEC-05 | Audit committed with mutation; rollback produces neither; actor/target/safe changes present; global account audit separated | Integration | Phases 3–5 + database; representative transaction checks |
| V19 | TR-AN-01, TR-AN-03 | Known counts/rates; zero denominators; UTC boundaries; repeated attempts/corrections; current versus snapshot population | Unit + integration | Phase 6 |
| V20 | TR-AN-02, TR-AUTH-04 | Pie/line/bar show fixture values and accessible text for each role; read-only has no mutation controls | Browser | Browser 6, all roles |
| V21 | TR-PERF-01 | Redis TTLs 900/1800/3600; hit/miss; each mutation advances correct generation; stale fill race cannot pollute new generation | Integration concurrency | Phases 3/4/6; TTLs + analytics late-fill race |
| V22 | TR-PERF-02 | Boundaries 5/100/200/50 then 429; Retry-After; key isolation; multiple API processes share budget; outage 503 | Integration | Phases 3–6; shared-instance boundary tests |
| V23 | TR-PERF-03 | Route chunks load on navigation; history loads on expansion; virtual row count bounded; no stale previous-project response | Browser | Build chunks + browsers 4/5; cancellation source inspection |
| V24 | TR-PERF-04 | Reproducible cold/warm benchmark, same results, timings/percentiles/hit rate/query counts | Benchmark report | Measured benchmark report |
| V25 | TR-SEC-01–02 | SQL-injection strings remain data; sort injection rejected; XSS rendered as text; error/log redaction; CORS/headers | Integration + browser | Phases 3/4 + browser 4 XSS; source/header review |
| V26 | TR-SEC-04 | Missing secrets prevent unsafe startup; no secret in frontend bundle; explicit demo seed opt-in | Build/configuration | Foundation + release verifier/source scan |
| V27 | TR-DEL-02–03 | Fresh migration/seed; API docs match implemented routes; role guides reproduce workflows; four demo accounts work | Release checklist | Release verifier + compiled browser; public hosting pending |

## Metric fixture for V19

Phase 4 evidence: [validation record](../phase-4-validation.md), [API scenarios](../../backend/test/phase4.integration.ts), and [browser workflows](../../scripts/browser-phase4.mjs) cover case authoring/filtering/bulk/revision/assignment portions of V07–V10, suite membership V11, snapshot-preserving deletion, suite-cache invalidation portions of V21, case-limit portions of V22, and case-list virtual rendering portions of V23. Execution/report/attachment evidence is recorded in the Phase 5/6 paragraphs below. The tests use disposable databases and isolated Redis keys.

One active project has five current cases: latest outcomes pass, fail, blocked, skipped, and no attempt. Expected summary: total 5; each status count 1. Completion = 80%; execution coverage = 60%; pass rate = 50%; fail rate = 50%. Two defects on the failed attempt give 2/3 × 100 = 66.666… defects per 100 executed cases. Display rounding is a UI concern; calculate without early rounding.

Correct the fail to pass on the same day: attempts remain immutable, latest summary becomes pass 2/fail 0/blocked 1/skipped 1/pending 1; pass rate 100%. Defects remain attached to the original failed attempt; density stays 66.666… for the same cohort. Daily trends retain only the last attempt per item/day. An empty project returns zero counts and null rates. Add a second run of one case to verify project distinct-case coverage differs from run-item completion.

## Model validation and implementation evidence

Phase 7 local delivery evidence: [release procedure](../phase-7-release.md), [API/schema/deployment guides](../submission-checklist.md) and generated `release/verification.json` address clean source installation, migration/seed repeatability, compiled serving and four-role browser checks for V01/V26/V27. GitHub main has been published. Public HTTPS deployment remains pending host/domain/access; see the current checkpoint audit.

Phase 6 evidence: [analytics validation](../phase-6-validation.md), [API scenarios](../../backend/test/phase6.integration.ts), [browser checks](../../scripts/browser-phase6.mjs) and the [measured benchmark](../performance-report.md) cover V19/V20 metrics and chart behavior, analytics-cache portions of V21, analytics-budget portions of V22 and V24's reproducible comparison. The report distinguishes measured service latency from end-to-end or deployment performance. Local release documentation/fresh-copy verification is recorded under Phase 7; external deployment remains pending.

Phase 5 evidence: [validation record](../phase-5-validation.md), [API tests](../../backend/test/phase5.integration.ts) and [browser checks](../../scripts/browser-phase5.mjs) exercise V12–V18 execution/evidence/defect behaviors, replay and revision concurrency, execution-limit portions of V22 and lazy history portions of V23. Upload checks cover supported formats, content/type mismatch, private permissions, active PDFs, size/count bounds, cross-project downloads and rollback/reconciliation. Analytics metric/chart evidence is recorded under Phase 6.

Model-level checks validate OpenAPI references, unique operation IDs, path parameters, schema references, response coverage, role/rate metadata and links. These checks do not prove the API works. SQL execution validation requires a disposable PostgreSQL database; never apply this design model to an existing project database merely to inspect it.

Evidence links above identify the phase suites and browser scripts; the audit records commands rerun against the current source. Do not infer untested scenarios or public delivery from passing local/model checks.

## Promoted bonus requirements

| Check | Model | Implementation | Verification |
| --- | --- | --- | --- |
| BON-NOTIFY | [Bonus UI/feedback model](./bonus-features.md) | React-Toastify root container, API feedback and transient notice replacement | [Bonus browser](../../scripts/browser-bonus.mjs): dark success and invalid-time error notifications |
| O01/O02 | Transfer schemas, eight-column interchange and atomicity | [Transfer codec](../../backend/src/case-transfer.ts), [case APIs](../../backend/src/case-bonuses.ts), lazy transfer page | [Bonus integration](../../backend/test/bonus.integration.ts): CSV/XLSX round trip, injection/size checks, role scope, rollback and replay; browser file uploads/downloads |
| O04 | Version/restore contract and deferred snapshot model | Migration 004, case bonus routes and collaboration UI | Bonus integration: immutable complete snapshots, actor, conflict-safe restore; browser preview and restore |
| O06 | Schedule contract and lifecycle | [Native scheduler](../../backend/src/schedules.ts), shared manual/scheduled run snapshot, schedules UI | Bonus integration: multi-worker exactly-once occurrence, recurrence, cancellation and revoked access; browser scheduling/cancel |
| O07 | Case discussion contract | Append-only scoped comments with author/timestamp | Bonus integration: permissions, pagination and immutability; browser multi-role collaboration |

## Redis runtime recovery

[Recovery lifecycle model](./workflows.md) and [readiness contract](./openapi.json) extend V01/V21/V22/V26/V27. [Redis unit tests](../../backend/test/redis.test.ts) verify backoff, bounds and safe diagnostics. [Isolated recovery integration](../../backend/test/redis-recovery.integration.ts) verifies real Redis 7.0.15 startup failure, restart/reconnect, 503/429 enforcement, failed initialization/NOSCRIPT recovery, caching, silent-peer timeouts, signal shutdown, connection/listener stability and unhandled rejection capture. [Operator evidence](../redis-recovery.md) records executed checks and the remaining production acceptance step.
