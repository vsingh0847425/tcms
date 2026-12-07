# Native release and deployment runbook

No Docker is used. The supplied templates target a Linux host running native Node.js 24, PostgreSQL and Redis, with Nginx terminating HTTPS. They are templates, not proof of a public deployment. A GitHub repository, host/domain, TLS certificate and operator access must be supplied before publication.

## Build and release

```bash
export PATH="$PWD/.local/bin:$PATH"   # when using the optional local runtime
npm ci
npm run validate:api
npm run build
npm run typecheck
npm test
npm run release:package
npm run release:verify
```

The source archive and manifest are written under ignored `release/`. Packaging uses an explicit allowlist, excludes real environment files, service data, dependencies, builds and Git metadata, and rejects occurrences of configured secret values. It includes environment examples. `.npmrc` disables dependency install scripts; the clean release check verifies that the pinned dependencies build without them.

The verifier extracts the archive to a new temporary directory, verifies every manifest checksum, performs `npm ci` from the local npm cache, regenerates types/builds, runs tests, provisions a disposable database, checks repeat migrations/seeding, and starts the compiled application in production mode. Browser checks exercise local Swagger UI and all four role workflows. Ports 3003 and the native database/Redis services must be available. Verification output is `release/verification.json`, tied to the archive SHA-256. The verifier does not publish anything.

## Host preparation

1. Install native Node.js matching [.nvmrc](../.nvmrc), PostgreSQL (18 tested), Redis (8.4 tested), Nginx and the operating-system libraries required by Node/sharp. Source archives include no runtime binaries or database files.
2. Create an unprivileged `tcms` service account and a private upload directory such as `/var/lib/tcms/uploads`, owned by that account and mode 0700. Choose persistent storage with a deployment-specific quota and backups.
3. On a new database cluster, run [provision-database.sql](../deploy/provision-database.sql) with `psql` as a cluster administrator. Passwords are entered interactively. If roles already exist, review/reuse their configuration; the script stops rather than resetting existing credentials.
4. Keep PostgreSQL/Redis on loopback or private network interfaces. Configure Redis authentication/TLS when using a remote provider. The application accepts connection URLs from its environment.
5. Extract the source archive into a release directory such as `/opt/tcms/releases/<release-id>`, then run `npm ci` and `npm run build` there. Point `/opt/tcms/current` at the chosen release. Keep dependencies available to the compiled backend, including Swagger UI assets.
6. Configure a separate operator environment containing `MIGRATION_DATABASE_URL` and run `node scripts/migrate.mjs` from the release root. The operator credential is not required by the running API.
7. Copy and configure [api.env.example](../deploy/api.env.example) as `/etc/tcms/api.env`, mode 0600. Supply runtime database/Redis URLs (URL-encode credentials), a unique JWT secret, issuer/audience, the exact HTTPS origin and persistent upload path. Use a unique cache namespace for this deployment.
8. Install [tcms.service](../deploy/tcms.service), adjust the absolute Node executable path and verify the paths/account. The service inherits its environment directly and starts `backend/dist/server.js`; it does not read a repository `.env` file. `SERVE_FRONTEND=true` serves the built React app and SPA routes from the same process.
9. Configure the hostname and actual certificate paths in [nginx.conf.example](../deploy/nginx.conf.example). Validate it with `nginx -t` before enabling/reloading it. The backend binds to 127.0.0.1:3000. Nginx replaces forwarding headers; `TRUST_PROXY=loopback` trusts only that local proxy. Do not set blanket proxy trust or expose the backend port publicly.
10. Start the service, verify `/api/health`, `/api-docs`, deep frontend routes, all role workflows, an evidence upload/download and cache invalidation through the actual HTTPS domain. Verify auth limits distinguish client IPs through the proxy. Record the live URL and verification evidence before declaring deployment complete.

Swagger UI and the OpenAPI document are public documentation routes; project data still requires JWT authorization. Swagger uses a relative `/api` server and does not persist authorized tokens. The repository root is never a static file root: only built assets and the SPA entry point are served.

## Demo accounts and admin bootstrap

The development seed requires `ALLOW_DEMO_SEED=true`, a `DEMO_PASSWORD` of at least 12 characters, an owner connection and `NODE_ENV` other than production. It creates four role accounts, a sample project/suite and cases without overwriting existing records. For a dedicated demo database, run this explicit initialization before starting the production-mode service; keep demo credentials out of the repository and provide them privately with the submission.

The runtime environment must not contain `DEMO_PASSWORD`, `ALLOW_DEMO_SEED=true` or owner/bootstrap credentials. Do not seed a non-demo production database automatically. Registration creates testers, so an initial admin must be provisioned deliberately by the operator before opening user management.

## Operations and rollback

- Run the process under systemd (or equivalent native supervisor) and retain its logs with secret redaction. Secrets are not passed in command-line arguments or printed by setup scripts.
- Take PostgreSQL backups using an operator service/credential file rather than embedding passwords in commands. Test restores on an isolated database and retain a consistent backup of upload files.
- `npm run uploads:reconcile` is available locally; an operator with injected runtime variables can run `node --import tsx scripts/reconcile-uploads.mjs`. It removes only old, unreferenced generated files. Schedule it only after choosing operational ownership and retention policy.
- Before switching a release, verify its build, migrations and health on an isolated target. Roll back application files by switching the release pointer only when the database schema is compatible. Otherwise restore the tested database/upload backup pair; do not edit migration checksums or invent destructive down migrations.
- Local Redis caches are disposable; PostgreSQL and referenced upload files are durable data. Redis outage currently returns 503 at the rate limiter rather than bypassing limits.

Public hosting, domain/TLS, storage quota, backup destination, commit identity and GitHub destination are environment-specific choices. They remain pending until supplied and verified; the local release package alone does not satisfy the assignment's public live-demo/repository requirements.

## Native scheduler operation

The API process runs the schedule poller at startup and every 30 seconds (disabled for ordinary `NODE_ENV=test` fixtures). No Docker, cron service or additional worker credential is needed. Apply migration 004 before deploying this API version. Multiple API processes share a PostgreSQL authorization lock; a schedule occurrence and its run commit together. Shutdown waits for current polling work before closing the database pool.

Observe failed schedules in the Schedules page and the safe `Schedule polling failed; pending work will retry.` server message for infrastructure problems. Keep API/PostgreSQL/Redis supervised using the native service templates. Recurrences use UTC intervals, skip accumulated downtime occurrences after one catch-up, and create pending work rather than executing external test automation.

## Redis recovery and EC2/Apache acceptance

See the [Redis recovery implementation and operator guide](./redis-recovery.md) for the incident analysis, startup/shutdown bounds, structured log events, safe isolated fault tests, manual EC2 deployment, unchanged-PID restart verification and rollback. Ubuntu unattended security updates must remain enabled. This change uses the existing Apache HTTPS proxy; it does not require replacing Apache with the earlier Nginx example.

Use `/api/ready` for deployment readiness (200 ready / 503 unavailable); `/api/health` remains liveness only. The readiness probe checks PostgreSQL plus isolated Redis Lua/write capability without consuming user limits. One-second coalescing/caching bounds probe overhead. It is not a full feature acceptance check.

Startup retries Redis for at most 10 seconds, then exits nonzero for systemd to retry. During normal operation, reconnect indefinitely with capped jitter, reject offline work immediately, bound in-flight deadlines/queues, and recover the existing limiter/cache clients automatically. Redis outages remain fail-closed with `503 RATE_LIMIT_UNAVAILABLE`. One-time build/test/cleanup tools intentionally keep one-shot Redis connection behavior.
