# Redis automatic recovery implementation report

## Incident and root cause

On 2026-12-07, the operator reports Ubuntu unattended upgrades restarted production Redis 7.0.15. TCMS's explicit `reconnectStrategy: false` left its long-lived Redis client disconnected after Redis became available again. Login failed closed at the Redis-backed limiter with `503 RATE_LIMIT_UNAVAILABLE`. Restarting TCMS recreated the client and restored service.

The existing code also discarded limiter error details, used a liveness-only health endpoint, and relied on `quit()` during shutdown. Simply enabling retries would make initial `connect()` potentially wait forever. This fix addresses those lifecycle and observability gaps without changing rate policies or upgrading dependencies.

## Architecture review and decisions

| Consumer | Failure and recovery policy |
| --- | --- |
| Auth/general/case/execution/analytics limiters | Existing category keys, user/IP generators and limits preserved. Fail 503; never bypass or use a local fallback. Same stores reconnect through the same client |
| Project metadata / suite lists | Database read fallback when cache read/write fails; restored Redis is reused. Generation counters and 3600/1800-second TTLs unchanged |
| Analytics | Existing UNAVAILABLE state/database calculation fallback; generation invalidation and 900-second TTL unchanged |
| Native scheduler | PostgreSQL-only scheduling logic unchanged; shutdown still waits for current work |
| Liveness | `/api/health` unchanged and intentionally independent of dependencies |
| Readiness | New `/api/ready` tests PostgreSQL SELECT and Redis Lua counter writes with a separate one-second-expiry key; public responses contain only status |
| One-off tools | Service checks, benchmark and test/release cleanup clients keep intentional one-shot behavior; they must terminate rather than retry forever |

Installed implementations inspected: `redis` 6.4.0 command options, queue and socket implementation; `rate-limit-redis` 6.0.2 script loader and `retryableIncrement`/`get`; `express-rate-limit` 8.7.5 async initialization and configurable logger. Version 6.0.2 marks failed script uploads as NOSCRIPT, reloads scripts after restart/flush, and retries only NOSCRIPT. The built-in logger hook is used to sanitize initialization failures; no custom rate-store algorithm/subclass is needed.

## Lifecycle and bounds

- Keep connect timeout 5 seconds; total initial Redis connect/PING deadline 10 seconds. Initial PostgreSQL SELECT also has a deadline. Startup failure exits nonzero; the service retries after 5 seconds. `StartLimitIntervalSec=0` prevents systemd permanently suppressing retries during an extended dependency outage.
- Runtime backoff uses equal jitter, initially 250–500ms, capped at 2.5–5 seconds. Retries continue until service shutdown.
- `disableOfflineQueue: true`: offline work fails immediately and is never accumulated for replay. `commandsQueueMaxLength: 1000` bounds queued/in-flight work.
- `commandOptions.timeout=1500` plus `rejectInFlight=true` bounds pending replies as well as unsent work. This installed node-redis option is marked experimental; dependency versions remain pinned and real silent-peer behavior is tested. Do not remove it based on older node-redis examples where timeout only applies before sending.
- Heartbeat every second keeps healthy idle sockets active; a 5-second socket inactivity deadline drops silent sockets. Recovery can take the current backoff plus a connection attempt, not necessarily be instantaneous.
- A limiter request may perform several bounded operations during a NOSCRIPT reload. A timeout after an increment was sent can mean the increment executed: the request still fails closed; we do not blindly retry that uncertain increment.
- Shutdown immediately destroys Redis, stops incoming HTTP, drains HTTP/scheduler work and closes PostgreSQL. SIGINT and SIGTERM work during both startup and runtime. Hard deadline: 10 seconds.

## Logging and security

JSON events include time, event, component, safe error category, requestId when request-related, and suppressed-event counts. Lifecycle: `redis.connected`, `redis.ready`, `redis.error`, `redis.reconnecting`, `redis.restored`, `redis.closed`. Failures: `rate_limit.store_error`, `rate_limit.unavailable`, `cache.failed`, `readiness.failed`, `application.startup_failed`.

Repeated events for the same component are sampled once per 30 seconds; restored/ready/closed transitions remain visible. The next sample reports the suppressed count. The reporter retains at most 128 buckets. It classifies known error names/codes and nested causes instead of serializing arbitrary error objects/messages/stacks. It never logs URLs, passwords, tokens, authorization headers, keys or request bodies. Initialization failures have no request ID; request-time samples do.

Public rate-limit errors retain their existing response. Readiness is additive and exposes no credentials/internal errors. Do not disable unattended-upgrades, blacklist Redis packages, expose Redis ports, flush live Redis, weaken ACLs, or set `passOnStoreError: true`.

Redis data durability remains an operator concern: if a restart loses rate-limit keys, their windows restart with the new counters. SCRIPT FLUSH alone does not erase counters; tests confirm existing enforcement survives script reload. This change cannot preserve keys that Redis itself loses.

## Test design and evidence

[Unit tests](../backend/test/redis.test.ts) check backoff/jitter bounds, bounded queue settings, listener installation, logging redaction and throttling. [Integration tests](../backend/test/redis-recovery.integration.ts) spawn a real Redis 7.0.15 child on an ephemeral loopback port with an isolated directory, plus a separate API child using a disposable PostgreSQL database. They never stop or flush the normal developer/production Redis server.

Six integration scenarios cover initial login/readiness, unavailable startup and SIGTERM during startup, two consecutive restarts, temporary 503 plus unchanged API PID, login and authenticated recovery, post-recovery 429, project/suite/analytics reads and analytics MISS/HIT recovery, database cache fallback, failed store initialization and later recovery, script-cache loss, a SIGSTOP silent-peer simulation, graceful stop during reconnect, offline command non-replay, unhandled-rejection capture, and stable connection/listener counts.

The tests assert Redis 7.0.15 explicitly. To reproduce, provide an isolated compatible binary:

```bash
export PATH="$PWD/.local/bin:$PATH"
REDIS_TEST_BINARY=/absolute/path/to/redis-7.0.15/src/redis-server npm run test:redis-recovery
```

Without the override, the test uses the ignored local build at `.local/redis-recovery-build/redis-7.0.15/src/redis-server`. The binary was built from the official release tarball, checked against the official redis-hashes SHA-256 entry. No binary or credentials are committed. The test runner requires the existing native test bootstrap setup described in the README. Do not run this destructive fault harness against production; it always starts and signals its own child.

Validation executed successfully on 2026-12-07:

| Command | Actual result |
| --- | --- |
| `npm ci --cache .local/npm-cache --offline --no-audit` | PASS: locked clean installation; no dependency upgrades |
| `npm run validate:api` | PASS: 60 operations |
| `npm run typecheck` | PASS: frontend and backend |
| `npm test` | PASS: 8 foundation/delivery/Redis unit tests |
| `npm run build` | PASS: frontend and backend production builds |
| `npm run test:redis-recovery` | PASS: 6 real Redis 7.0.15 fault scenarios, including two restarts and SIGINT/SIGTERM |
| `npm run test:phase3` / `test:phase4` / `test:phase5` / `test:phase6` / `test:bonus` | PASS: 9 + 9 + 9 + 8 + 9 integration tests |
| `npm run test:db` | PASS: 13 constraint/permission checks; fixtures rolled back |
| `npm run check:services` | PASS: PostgreSQL runtime connection and Redis PONG |
| `npm run test:browser4` / `test:browser5` / `test:browser6` / `test:browser-bonus` | PASS: 6 + 5 + 8 + 4 browser workflow groups |

Total: 58 automated unit/integration tests, 13 database checks, 23 browser workflow groups. The fresh release verifier additionally repeats clean installation/build/type/unit/database/compiled-browser checks; archive-specific results are written to ignored `release/verification.json` by `npm run release:verify`. No production restart or deployment is performed by this task. No changes are committed or pushed.

## Changed files

- Runtime: [redis.ts](../backend/src/redis.ts), [server.ts](../backend/src/server.ts), [observability.ts](../backend/src/observability.ts), [readiness.ts](../backend/src/readiness.ts), [app.ts](../backend/src/app.ts).
- Consumers: [phase3.ts](../backend/src/phase3.ts), [test-management.ts](../backend/src/test-management.ts), [analytics.ts](../backend/src/analytics.ts).
- Tests: [redis.test.ts](../backend/test/redis.test.ts), [redis-recovery.integration.ts](../backend/test/redis-recovery.integration.ts), [delivery.test.ts](../backend/test/delivery.test.ts).
- Tooling: [package.json](../package.json), [test-phase3.mjs](../scripts/test-phase3.mjs), [browser-release.mjs](../scripts/browser-release.mjs), [verify-release.mjs](../scripts/verify-release.mjs), [tcms.service](../deploy/tcms.service).
- Models/docs: [OpenAPI](./models/openapi.json), [workflows](./models/workflows.md), [verification matrix](./models/verification-matrix.md), [model index](./models/README.md), [API guide](./api-guide.md), [deployment guide](./deployment.md), [README](../README.md), and this report. Frontend API types were regenerated from the contract; that generated file remains ignored, as before.

No database migration, dependency version/lockfile, private environment file or frontend behavior changed. Existing performance benchmarks were not rerun because SQL aggregation and dataset behavior did not change. Ubuntu/systemd/Apache acceptance on EC2 is still required after an approved deployment; local tests cannot prove the remote service configuration or certificate setup.

## Manual deployment to the existing EC2 instance

Only proceed after reviewing/approving the changes and delivering a new source release to EC2. These instructions do not publish code automatically.

1. Record the current release path and service definition (`readlink -f /opt/tcms/current` and `sudo systemctl cat tcms`). Preserve a copy of the existing unit/drop-ins and existing database/upload backups. Adapt the paths below to the real installation; do not move a deployed checkout blindly.
2. Extract the approved source to a new release directory under `/opt/tcms/releases/`. From that directory, using the existing system-wide Node 24.23.0 installation, run:

   ```bash
   npm ci --include=dev
   npm run validate:api
   npm run typecheck
   npm test
   npm run build
   ```

3. Preserve `/etc/tcms/api.env` and the existing database, Redis and upload configuration. There are **no new migrations or secrets** for this change. No database reset or seeding is required. Keep Apache forwarding to loopback port 3000 and the existing HTTPS configuration. Ensure Apache permits `/api/ready` through the same proxy mapping.
4. Add the startup retry policy without replacing your server-specific unit settings:

   ```bash
   sudo systemctl edit tcms
   ```

   Add:

   ```ini
   [Unit]
   StartLimitIntervalSec=0

   [Service]
   Restart=on-failure
   RestartSec=5
   TimeoutStopSec=15
   ```

5. Point the deployment's existing `current` release symlink to the built release using your release procedure. If it is an actual directory rather than a symlink, keep that layout and use your established deployment process instead. Reload and restart TCMS **once to install the new code**:

   ```bash
   sudo systemctl daemon-reload
   sudo systemctl reset-failed tcms
   sudo systemctl restart tcms
   sudo systemctl status tcms --no-pager
   curl --fail --silent --show-error http://127.0.0.1:3000/api/ready
   curl --fail --silent --show-error https://3.108.155.84/api/ready
   ```

   Expected readiness body: `{"status":"ready"}`. Do not use `curl -k`; resolve certificate trust issues separately. The one-time deployment restart is not an operational recovery workaround.

## Controlled post-deployment acceptance

In a maintenance window, with permission to interrupt dev Redis briefly:

```bash
tcms_pid_before=$(sudo systemctl show tcms --property=MainPID --value)
sudo systemctl restart redis-server
redis-cli -h 127.0.0.1 -p 6379 ping
curl --silent --show-error -i http://127.0.0.1:3000/api/ready
sudo journalctl -u tcms --since '5 minutes ago' --no-pager
sudo systemctl show tcms --property=MainPID
```

Use your existing secure authentication method if Redis requires credentials; never paste a password into shell history or output. Readiness may briefly return 503 and should return 200 after reconnection. Expect reconnect/error then ready/restored events. A very fast restart may finish before a manual HTTP probe can observe the 503 interval.

Once readiness is 200, compare PIDs:

```bash
tcms_pid_after=$(sudo systemctl show tcms --property=MainPID --value)
test "$tcms_pid_before" -gt 0 && test "$tcms_pid_before" = "$tcms_pid_after"
```

Sign in through HTTPS using the browser (credentials are not placed in curl arguments), then open a project and dashboard and refresh the report. Confirm all return normally. To test the public auth budget from a dedicated test IP/window, send six invalid empty login bodies **only if that IP has no existing auth requests in the window**:

```bash
for attempt in 1 2 3 4 5 6; do
  curl --silent --show-error --output /dev/null --write-out '%{http_code}\n' \
    -H 'Content-Type: application/json' --data '{}' \
    https://3.108.155.84/api/auth/login
done
```

With a fresh counter: five 400s, then 429. Existing usage can produce 429 earlier; respect Retry-After instead of clearing keys. This intentionally consumes that IP's login budget; perform normal login verification first or use a different test IP. Check the public error response contains no internal Redis messages. Recheck the Node PID after all requests; no TCMS restart should be needed.

Keep `unattended-upgrades` enabled. No scheduled TCMS restarts are added. Confirm the service configuration still includes OS security updates using your existing Ubuntu update policy checks.

## Troubleshooting and rollback

For persistent `RATE_LIMIT_UNAVAILABLE`, inspect `redis.error`, `rate_limit.unavailable` and `rate_limit.store_error` categories and request IDs. Check the Redis service, configured loopback endpoint, credentials/ACLs, disk space/persistence errors and memory. PONG alone does not prove Lua/write permission; readiness tests those paths. `NOPERM`, `NOAUTH`/`WRONGPASS`, `READONLY`, `MISCONF`, `OOM` and connection categories distinguish remediation directions. Fix the underlying service/ACL/storage problem without bypassing rate limiting. Do not broaden ACLs indiscriminately; existing limiter commands require SCRIPT LOAD, EVALSHA, GET, SET, INCR and PTTL (DECR/DEL for library maintenance), plus connection/heartbeat permissions.

If automatic recovery fails despite healthy Redis/permissions, collect redacted logs and PID, verify the deployed release contains this fix, then use `sudo systemctl restart tcms` as an emergency recovery action and investigate. It is not the normal recovery strategy.

Rollback: restore the previous application release pointer and only the unit/drop-in changes made for this deployment, run `sudo systemctl daemon-reload`, then restart TCMS and check liveness/login. No database rollback is necessary because no migrations changed. The previous release lacks readiness and automatic Redis recovery; a later Redis restart would require the old manual TCMS recovery. Do not alter PostgreSQL data, uploads, Redis data or Ubuntu update settings during rollback.

Suggested commit message: `fix: recover Redis connections and fail-closed rate limiting after outages`
