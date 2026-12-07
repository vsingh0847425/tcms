# Test Case Management System

A Model Driven Development assignment using React, Express, PostgreSQL and Redis. Native development only: no Docker is required.

Current implementation: all 60 modeled API operations, dashboards and required local workflows are implemented. **Phase 7 release preparation** adds Swagger UI, clean source packaging and native deployment templates. See the [user guide](./docs/user-guide.md), [release verification procedure](./docs/phase-7-release.md), [submission checklist](./docs/submission-checklist.md) and [measured caching report](./docs/performance-report.md). The source is published on the `main` branch of [vsingh0847425/tcms](https://github.com/vsingh0847425/tcms). The public HTTPS demo still needs hosting/domain and operator details.

## Local startup

Prerequisites: Linux x86_64 for the optional local-tool installer, PostgreSQL 18 binaries, Bash, curl, tar/xz, make and a C compiler. The installer pins Node.js 24.23.0 and Redis 8.4.0 under the ignored `.local/` directory and verifies published archive checksums. Existing compatible native installations can be used instead.

```bash
bash scripts/install-local-tools.sh
export PATH="$PWD/.local/bin:$PATH"
npm ci
npm run services:start
npm run db:migrate
npm run db:seed
npm run generate:api
npm run dev
```

Open [the frontend](http://127.0.0.1:5173). The backend listens at [the health endpoint](http://127.0.0.1:3000/api/health). Keep the dev command running. A VS Code development task is provided when task setup is available.

Interactive [Swagger UI](http://127.0.0.1:3000/api-docs) and the [OpenAPI document](http://127.0.0.1:3000/openapi.json) are served by the backend. See the [API guide](./docs/api-guide.md) and [database schema guide](./docs/database-schema.md).

Native PostgreSQL uses port **55432**, Redis **56379**. Neither service uses the default system ports. `PG_BIN` can override `/usr/lib/postgresql/18/bin`. The service command creates a new project-owned database cluster, private socket directory and generated local credentials. It preserves an existing `.env`; for an externally managed database, configure from [.env.example](./.env.example) and create the `tcms_owner`/`tcms_app` roles separately.

Stop the application with Ctrl+C, then:

```bash
npm run services:stop
```

This is a loopback-only development setup. Do not serve the repository root through Apache/Nginx: it contains private local configuration and development service data. Production deployment will serve only the frontend build and the API, with HTTPS and separately configured services. Attachments use `UPLOAD_DIR`, which must be an absolute private directory outside the repository/public web root, with mode 0700. Local bootstrap uses temporary storage; configure a persistent private directory for deployment.

## Checks

```bash
npm run validate:api
npm run build
npm run typecheck
npm run check:services
npm run test:db
npm test
npm run test:phase3
npm run test:phase4
npm run test:phase5
npm run test:phase6
```

The migration runner uses a database advisory lock, one transaction per migration and recorded SHA-256 checksums. Re-running it skips unchanged migrations and rejects modifications to applied files. The API uses a restricted runtime role; the migration owner is kept separate. Database checks roll back their temporary fixtures and exercise constraints/history protection and runtime access restrictions.

Phase 3 integration tests use a disposable database created through the native bootstrap socket, apply real migrations and clean up afterward. To run browser checks with the development task running:

```bash
npm run browser:install
npm run test:browser
npm run test:browser4
npm run test:browser5
npm run test:browser6
```

The browser test reads local demo credentials without printing them, signs in/out with all four roles and checks permission-specific controls. It consumes four of the five allowed auth requests for the current IP/window; avoid repeating it until the 15-minute window resets. A compatible installed browser can be selected with `CHROMIUM_PATH`.

`test:browser4` instead creates disposable seeded data and 120 extra cases, starts an isolated API on port 3002, and routes browser API calls there. It exercises authoring and virtual scrolling without modifying the normal demo or consuming its auth/case budget. Keep the frontend running on port 5173 and port 3002 available. The generated database and isolated Redis keys are cleaned up afterward.

`test:browser5` uses the same isolation mechanism plus private temporary upload storage to verify execution, attachments, defects and read-only access. Both test runners preserve normal project data and files. Apply new migrations with `npm run db:migrate` after updates. Run `npm run uploads:reconcile` when needed to remove unreferenced attachment files older than one hour; it preserves referenced and recently created files.

`test:browser6` verifies dashboard metrics, three chart types, filters and scoped reports against a known isolated fixture. `npm run benchmark:analytics` creates a disposable 10,000-case/50,000-attempt dataset and writes measured results to [performance-report.md](./docs/performance-report.md) and [performance-report.json](./docs/performance-report.json). Run it separately from other checks for a cleaner measurement; it does not bypass any public HTTP rate limit.

## Release and deployment

```bash
npm run release:package
npm run release:verify
```

These commands create a secret-free source archive and verify it from a clean extraction with a disposable database and compiled production-mode server. The verifier needs native services, the installed test browser and port 3003 available. Read [deployment.md](./docs/deployment.md) before configuring a host. `.npmrc` disables dependency lifecycle scripts; the clean verifier checks the pinned build with that policy.

For a local compiled preview after stopping the development task, run `SERVE_FRONTEND=true npm run start:local-release`. For a supervised deployment with environment variables already injected, use `npm run start:production`. Do not put the migration-owner credential in the runtime service environment.

## Demo seed

Development-only seeding requires `ALLOW_DEMO_SEED=true` and `DEMO_PASSWORD` in local `.env`. Native bootstrap generates both; it never prints passwords. The four accounts are:

| Role | Email |
| --- | --- |
| admin | admin@tcms.demo |
| test-lead | test-lead@tcms.demo |
| tester | tester@tcms.demo |
| read-only | read-only@tcms.demo |

Use the local `DEMO_PASSWORD` value to sign in. Seeding creates one Customer Portal project, one suite and five cases. A repeat run preserves existing demo records and passwords. No execution results are fabricated. Login verifies the seed's scrypt password-hash format. Existing accounts are not reset by setup or tests.

## Project organization

- [frontend](./frontend/): React/Vite/TypeScript and generated OpenAPI types.
- [backend](./backend/): Express/TypeScript foundation and numbered SQL migrations.
- [scripts](./scripts/): native services, migrations, seed, model validation and database checks.
- [MDD plan](./docs/model-driven-development.md): phases and current status.
- [Technical requirements](./docs/technical-requirements.md) and [model package](./docs/models/README.md): contracts and behavior definitions.

Generate client types with `npm run generate:api`; do not edit generated output. The OpenAPI document remains the transport source of truth and supplies backend request validation. The frontend's shared authenticated request wrapper uses generated response models. [Numbered migrations](./backend/migrations/) are authoritative for persistence; the original SQL model is a retained design reference. Package versions are exact and [package-lock.json](./package-lock.json) pins the complete dependency tree. TypeScript 5.9.3 is retained for the OpenAPI generator's declared compatibility.

Node.js 24 is an LTS release line; runtime selection was checked against the [official release information](https://nodejs.org/en/blog/release/v24.23.0). Redis archive integrity was checked against the [official checksum list](https://github.com/redis/redis-hashes).

## Assignment acceptance checkpoints

The [requirement-by-requirement MDD audit](./docs/requirement-checkpoints.md) maps the original assignment to models, code and executed checks, with explicit delivery qualifications and optional-feature status. Theme management includes a persistent light/dark toggle, and the requested bonus extension adds transfer, versions, discussion and scheduling. Public HTTPS deployment remains outstanding.

## Transfer, collaboration and scheduled runs

CSV/XLSX import/export, complete case version history from rollout with restore, case discussions, and once/daily/weekly scheduled suite runs are implemented. React-Toastify follows the light/dark theme. See the [user guide](./docs/user-guide.md), [bonus model](./docs/models/bonus-features.md) and [validation record](./docs/bonus-validation.md). Run `npm run test:bonus` and `npm run test:browser-bonus` for focused checks. Native setup must apply migration 004 using `npm run db:migrate`; the API runs the scheduler automatically.

## Redis outage recovery

The API now reconnects to Redis automatically with bounded jitter, offline/in-flight command limits, fail-closed rate limiting, safe logs and bounded startup/shutdown. `/api/health` is liveness; `/api/ready` checks dependency readiness. See the [implementation report and EC2/Apache deployment/rollback guide](./docs/redis-recovery.md). Run `npm run test:redis-recovery` with an isolated Redis 7.0.15 binary as documented there. Ubuntu unattended security updates remain enabled.
