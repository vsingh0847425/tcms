# Behavior and transaction models

These models use the working policies in [decisions](./decisions.md), the [API contract](./openapi.json), and the [SQL model](./schema.sql). They describe intended behavior; no backend exists yet.

## Use cases

| ID | Actor and precondition | Success path | Failure/alternate path |
| --- | --- | --- | --- |
| UC01 Register/login | Public user | Validate input → normalize email → hash password → create tester; login validates credentials → issues token | Duplicate email 409; invalid credentials 401; sixth auth attempt within window 429 |
| UC02 Create project | Active admin/lead | Create active project + creator membership + audit in one transaction | Tester/reader 403; invalid data 400 |
| UC03 Manage members | Project manager | Add active account or remove member; adjust assignments and generations | Nonmember 404; wrong role 403; duplicate membership 409 |
| UC04 Author case/suite | Manager in active project | Validate revision and references → save definition/mappings + audit + generations | Invalid step 400; cross-project target 404; stale revision/deleted definition 409 |
| UC05 Bulk update | Manager, ≤100 distinct cases | Validate all IDs/revisions → atomically apply requested action | Any invalid item rejects all changes; no partial success |
| UC06 Start run | Executor, active project, available case/suite | Lock source definitions → snapshot → create run/items → audit → idempotent response | Empty suite/deleted source 409; inaccessible source 404 |
| UC07 Record result | Executor in active project | Check item revision → append first outcome or correction → update completion + audit + generations | Reader 403; other's correction by tester 403; stale revision 409 |
| UC08 Attach evidence | Executor in active project | Validate bytes → private file → metadata + audit; readers can download | Oversized 413; disallowed type 415; 10-file cap 409; unauthorized 403/404 |
| UC09 Create defect | Executor with accessible failed attempt | Validate fail outcome → create open defect + audit + generation | Non-fail source 409; inaccessible source 404 |
| UC10 View report | Any authorized role | Resolve population/filter → cache or aggregate → return labeled metrics | Invalid interval 400; inaccessible project 404; limiter unavailable 503 |
| UC11 Admin user change | Active admin | Serialize admin invariant → update role/status/auth version → clean assignments → audit | Last active admin removal 409; non-admin 403 |

## Authentication/session state

```mermaid
stateDiagram-v2
    [*] --> SignedOut
    SignedOut --> SignedIn: successful login
    SignedIn --> SignedOut: logout / expiry / reload
    SignedIn --> SignedOut: role change / disabled / auth version mismatch
    SignedOut --> SignedOut: invalid credentials
```

JWT claims: `sub`, `role`, `authVersion`, `iss`, `aud`, `iat`, `exp`. Compare version and role with the current account record. Return a generic invalid-credentials error for unknown email and wrong password. Frontend stores no token in localStorage and redirects to login on 401. No silent refresh exists in this baseline.

## Authorization request flow

```mermaid
flowchart TD
    Request[Incoming request] --> Token{Valid JWT and current account?}
    Token -->|No| Unauthorized[401]
    Token -->|Yes| Resource[Resolve resource and project from database]
    Resource --> Scope{Admin or current project member?}
    Scope -->|No| Hidden[404]
    Scope -->|Yes| Policy{Role and ownership permit action?}
    Policy -->|No| Forbidden[403]
    Policy -->|Yes| State{Allowed lifecycle state and revision?}
    State -->|No| Conflict[409]
    State -->|Yes| Perform[Execute scoped service operation]
```

Global user routes use an admin check instead of project membership. Nested IDs must agree with their parent resource even when the user can access both projects. Never trust the client's projectId to establish ownership. Recheck mutable authorization/state inside mutation transactions, including idempotent replay.

## Project and defect transitions

```mermaid
stateDiagram-v2
    [*] --> Active
    Active --> Archived: manager archive with revision
    Archived --> Active: manager reactivate with revision
```

Archive does not erase data or cancel unfinished runs. Those runs remain readable and can resume after reactivation.

```mermaid
stateDiagram-v2
    [*] --> Open: failed attempt creates defect
    Open --> InProgress
    Open --> Resolved
    InProgress --> Resolved
    Resolved --> Closed
    Resolved --> Open: reopen
    Closed --> Open: reopen
```

Defect changes require the current revision and the permitted ownership/manager role. Reject other transitions with 409. Metadata edits that do not change status are allowed. Passing a subsequent execution does not transition a defect automatically.

## Run and item states

```mermaid
stateDiagram-v2
    [*] --> InProgress: snapshot nonempty case population
    InProgress --> InProgress: some items still pending
    InProgress --> Completed: every item has an outcome
    Completed --> Completed: authorized result correction or evidence
```

```mermaid
stateDiagram-v2
    [*] --> Pending
    Pending --> Pass: first result
    Pending --> Fail: first result
    Pending --> Blocked: first result
    Pending --> Skipped: first result
    Pass --> Recorded: correction with reason
    Fail --> Recorded: correction with reason
    Blocked --> Recorded: correction with reason
    Skipped --> Recorded: correction with reason
    Recorded --> Recorded: further correction with reason
```

`Recorded` in the diagram means one of pass/fail/blocked/skipped, not a fifth API enum. No correction clears an outcome back to pending. A retest creates another run with fresh snapshots. Attempt number orders corrections; timestamps and IDs break ties across different runs in project reports.

## Atomic result submission

```mermaid
sequenceDiagram
    participant UI as React client
    participant API as Express service
    participant DB as PostgreSQL
    UI->>API: POST result + revision + Idempotency-Key
    API->>API: Validate JWT, shape, category rate limit
    API->>DB: BEGIN; serialize user and project authorization
    API->>DB: Lock idempotency key for user/operation
    API->>DB: Check authorized existing replay
    alt Same key and same request already succeeded
        DB-->>API: Stored status and response
        API->>DB: COMMIT
    else New command
        API->>DB: Lock project, run, item; validate revision/ownership
        API->>DB: Append execution; increment item revision
        API->>DB: Complete run if no pending items remain
        API->>DB: Insert audit; increment analytics generation
        API->>DB: Insert idempotency response; COMMIT
    end
    API-->>UI: Execution or explicit error
```

Phase 3 uses a shared transaction-level authorization advisory lock before account checks and row locks. This serializes user/membership/project mutations and prevents concurrent last-admin removal; integration tests exercise it. Future writers must participate in this gate. Within the gate, retain consistent ordering for idempotency locks, sorted project IDs, run IDs, suite IDs, case IDs and item IDs. If the coarse authorization gate is later narrowed, introduce explicit account lock ordering and equivalent concurrency tests before changing the behavior.

Project mutation services lock the project row, check archive state and current membership, then perform writes. This intentionally serializes project mutations for a simple initial implementation. Run creation locks the source suite and cases before snapshotting. Result recording locks the run before the item so simultaneous final results cannot leave an incorrect completion state.

Use a transaction-scoped advisory lock keyed by user/operation/idempotency key to serialize duplicate submissions. Hash the validated canonical request. A replay with a different hash returns 409; a matching replay still requires current authorization and active project state. Store only successful responses, in the business transaction. Expired records can be replaced after the same lock; cleanup deletes only expired records. Retain records for 24 hours.

## Bulk transaction

1. Authenticate and validate the action-specific body and maximum size.
2. Lock project, target suite where applicable, and all affected cases in stable order.
3. Validate membership, active state, revisions, unique IDs, and same-project references.
4. Apply all changes. For suite assignment, ignore already-present membership rather than duplicating it; append new positions deterministically.
5. Increment affected revisions/generations, append audit events, commit.
6. Return affectedCount (actual changed cases). Any validation/conflict error rolls back all writes.

## Attachments and filesystem consistency

Phase 5 authorizes the run/item before multipart parsing, applies a 5 MiB streaming limit into memory and validates/sanitizes content before persistence. Under the shared mutation gate, it rechecks authorization, active state, optional attempt linkage and the ten-file cap, writes a generated private file, and inserts metadata/audit before committing. If a write fails, check the database before deleting the file because a lost COMMIT acknowledgement may still indicate success. A manual reconciliation command removes unreferenced generated files older than one hour under the same gate; recent and referenced files are retained. Return metadata only after commit. Downloads authorize via the stored item's project and never expose a storage key as a public URL.

Phase 5 uses file-type signatures, sharp decoding/re-encoding (40-megapixel limit) and pdf-lib parsing with active-content rejection (1–1,000 pages). UTF-8 text must use .txt and contain no binary controls. MIME, extension and detected content must agree. Downloads use attachment disposition and no-sniff headers. Total deployment storage quota remains a deployment decision.

## Cache read sequence

```mermaid
sequenceDiagram
    participant API as Authorized API request
    participant DB as PostgreSQL
    participant Redis
    API->>DB: BEGIN REPEATABLE READ read-only; check account/scope; read generation
    API->>Redis: GET namespace/project/generation/normalized-query
    alt Hit
        Redis-->>API: Cached payload
    else Miss or cache unavailable
        API->>DB: Aggregate within same snapshot
        DB-->>API: Dataset
        API->>Redis: SET with required TTL (best effort)
    end
    API->>DB: COMMIT
```

The generation and aggregation share one database snapshot. A concurrent writer may advance the generation while this request completes; this response represents its authorized snapshot, and later requests use the new key. Authorization is never inferred from a cached response. Project metadata TTL is 3,600 seconds; suite list TTL 1,800; analytics TTL 900.

The Redis-backed category rate limiter executes before this cache sequence. If its store is unavailable, return 503 under the working fail-closed policy; cache fallback is reachable when the limiter succeeds but the later cache operation fails, or for uncategorized read paths with a healthy limiter. Do not describe a fully unavailable Redis as transparent for rate-limited endpoints.

## Redis recovery and readiness (2026-12-07)

One Redis client per API process owns all limiter/cache/probe commands. Initial connection has a 10-second total deadline; connection attempts retain a 5-second connect timeout. If startup dependencies fail, the process closes resources and exits nonzero for systemd to retry. HTTP listening starts only after the initial database/Redis checks succeed.

At runtime, an unexpected socket close starts indefinite exponential retries with equal jitter (initial 250–500ms, capped 2.5–5s). Offline commands reject immediately. Pending commands are bounded to 1,000 and commands have a 1.5-second queue/read deadline. A 1-second heartbeat and 5-second socket inactivity timeout recover silent peers as well as explicit disconnects. Uncertain sent commands are not automatically retried as new increments. All rate-limit thresholds, prefixes, key generators and `passOnStoreError: false` remain unchanged.

`rate-limit-redis` 6.0.2 owns Lua reload: `NOSCRIPT` reloads the script and retries; failed initial uploads also remain recoverable. No replacement store/client is created on reconnect. Failed rate-limit commands return the existing `503 RATE_LIMIT_UNAVAILABLE` envelope; cache failures retain the existing authorized database fallback. PostgreSQL generation keys still control cache invalidation. A wholly disconnected Redis blocks rate-limited API requests before cache fallback.

`GET /api/health` retains `{status:"ok"}` liveness. Additive `GET /api/ready` returns 200 `{status:"ready"}` or 503 `{status:"unavailable"}`. Its coalesced, one-second-cached probe checks PostgreSQL SELECT plus isolated Redis limiter scripts/writes under `<cache namespace>:readiness:`; it does not consume user limits or expose dependency details. Redis-not-ready returns 503 immediately. Readiness is a dependency check, not proof of every permission, migration or workflow.

SIGTERM/SIGINT handlers are installed before initialization. Shutdown stops accepting HTTP work, destroys the Redis connection (cancelling future reconnects), drains HTTP and scheduler work, closes PostgreSQL, and exits. A 10-second forced-shutdown ceiling fits within systemd's 15-second stop timeout. No QUIT is queued while reconnecting.
