# Phase 6: analytics and measured caching

Implemented 2026-12-05 using the [technical requirements](./technical-requirements.md), [OpenAPI contract](./models/openapi.json) and the [analytics service](../backend/src/analytics.ts).

Final verification passed 38 automated tests (eight Phase 6, nine each for Phases 3–5 and three foundation tests), 13 database checks, seven analytics browser checks, builds, type checks and OpenAPI validation. The final benchmark ran after the other checks: median service latency was 308.89 ms bypassed, 315.88 ms on a cache miss and 2.24 ms on a hit; p95 was 396.00, 437.06 and 3.45 ms respectively. All 72 measured payloads matched, warm hits avoided all aggregate queries, and post-mutation invalidation was verified. Detailed scope and raw values are recorded in the generated report.

## Delivered scope

- Project analytics, current-suite reports and immutable-population run reports, available to all four authorized roles.
- Total/pass/fail/blocked/skipped/pending summaries, completion, execution coverage, pass/fail rates, priority distribution, progress by assigned tester and defect density.
- Interactive Recharts pie, line and bar charts; tooltips, legends, UTC date filters and accessible underlying tables. The dashboard route and chart bundle load lazily.
- A 900-second Redis cache with canonical scope/date keys and transactional project generation counters. Authorization is checked before every cache read.
- A shared 50/hour/user analytics budget across project and suite-report endpoints, separate from general reads.
- A reproducible service benchmark with 10,000 cases and 50,000 attempts, identical-payload checks, invalidation verification, query counts, p50/p95 and environment metadata.

All **50 OpenAPI operations are now implemented**. Phase 7 remains for final delivery documentation, demo/repository preparation and deployment verification; this is not a claim that public deployment is complete.

## Final metric interpretation

Project reports use current non-deleted cases. Suite reports use current non-deleted suite members and attempts from runs started from that suite. Run reports use the run's fixed item population and snapshot priorities even when the source cases are edited or deleted.

Date bounds apply to attempts: start inclusive, end exclusive. The UI's Through date includes that UTC day by sending the next midnight as the exclusive end. Reports do not reconstruct historical case definitions for project/suite views; use a run report for an immutable population.

- Summary and coverage use each population member's latest outcome in the period. Coverage excludes skipped/pending. Completion includes every recorded outcome.
- Pass/fail rates use only pass + fail as their denominator. Empty denominators return null and display N/A.
- Trends retain the last outcome per run item per UTC day; days with no attempts are omitted. Daily rates use pass + fail, separately from the unique-case summary population.
- Priority counts include all current cases/items, not just pass/fail outcomes. The bar chart displays pass/fail rates within each priority, alongside a count table.
- Tester progress covers all scoped run items grouped by assignee; an item counts completed if it has an attempt in the selected period. Date filters do not restrict run creation, and the denominator differs from unique-case summary totals. The UI labels this explicitly.
- Density counts distinct defects linked to failed attempts in the period per 100 distinct cases attempted with pass/fail/blocked in that period. A correction does not erase an earlier failure's defect links; density can exceed 100.

## Cache consistency and observability

The service opens a repeatable-read snapshot, rechecks account state/role/version and project membership, reads the generation, then checks Redis. A miss aggregates within that same snapshot and writes only under that generation. A concurrent writer can advance the generation while the older request finishes; subsequent readers use the new key, so an old fill cannot replace new-generation data.

Relevant case, suite, run, result, assignment and defect mutations already advance analytics generations inside their mutation transaction. Membership is always checked independently of cache contents. Invalid or inaccessible resources return a generic not-found response.

Cache GET/SET failure falls back to database aggregation when the request reaches the analytics service. A complete Redis outage still fails at the shared rate limiter with 503 under the existing policy. No public cache-bypass parameter is exposed.

Responses carry private/no-store browser-cache policy plus `X-Analytics-Cache`, service SQL statement count and Server-Timing headers. These diagnostics are not displayed as product metrics. Statement counts include the analytics service's transaction and authorization statements, not earlier middleware queries.

## Automated evidence

[Eight integration scenarios](../backend/test/phase6.integration.ts) cover:

1. Known five-case summary/rate/density values for admin, lead, tester and read-only.
2. Empty populations, empty/partial date windows, exclusive UTC boundaries and invalid ranges.
3. Same-day and later-day corrections, distinct daily outcomes and retained defect evidence.
4. Suite-versus-standalone execution scope and historical run populations after deletion.
5. Cache TTL, canonical timezone-equivalent dates, result/defect mutation invalidation and revoked membership.
6. Delayed old-generation cache fills and cache read/write failure fallback.
7. Cross-project run mismatches and outsider denial.
8. A shared 50-request boundary across two app instances, with unaffected general reads.

[Seven browser checks](../scripts/browser-phase6.mjs) passed: known values and all three chart types for each of four roles; tooltips/date filtering/invalid ranges/empty periods; suite and run reports; and empty-project N/A behavior. The browser fixture is isolated from normal demo data.

## Performance evidence and reproduction

See [the measured report](./performance-report.md) and [raw measurements](./performance-report.json). The benchmark compares bypassed caching, Redis misses and warm hits with identical authorized reports, 24 measured calls per mode, concurrency four, and PostgreSQL buffers already warm. It verifies invalidation after a priority mutation and compares the new report with an uncached read.

```bash
npm run validate:api
npm run build
npm run typecheck
npm run test:phase6
npm run test:browser6
npm run benchmark:analytics
```

The native services must be running. Browser checks additionally need the frontend on port 5173 and port 3002 available. Tests and benchmarking use disposable PostgreSQL databases, isolated Redis namespaces and generated accounts, then clean up. The benchmark overwrites the two performance-report files with new measurements. No credentials or normal project data are included in them.

The measurement covers service-level wall time and SQL activity, not HTTP/JWT/rate-limiter/browser overhead or production capacity. No numerical SLA was specified by the assignment, and no deployment benchmark has been claimed.
