# Phase 7: release preparation and verification

The release work adds locally served Swagger UI, a compiled frontend/backend serving mode, explicit loopback proxy trust, deployment-specific cache namespaces, native service/proxy/database templates, and a source archive with checksums. The [deployment runbook](./deployment.md) and [submission checklist](./submission-checklist.md) distinguish local completion from publication.

## Release artifacts

`npm run release:package` generates these ignored deliverables:

- `release/tcms-source.tar.gz`: source, models, docs, migrations, scripts and deployment templates.
- `release/source-manifest.json`: each packaged file's size and SHA-256.
- `release/SHA256SUMS`: archive checksum.

The archive excludes real environment files, dependencies, builds, private service data, uploads and Git metadata. Configured secret values are checked against source contents before packaging. The referenced read-only attachment was not edited; its path was unavailable in this session, so the preserved workspace baseline guided the deliverable audit.

## Clean verification procedure

`npm run release:verify` checks archive and file checksums, extracts into a new directory, installs locked dependencies without lifecycle scripts from the local npm cache, and regenerates/builds/type-checks from that source. It creates a separate database and upload directory, applies/repeats migrations and demo seeding, checks database permissions, then starts the compiled application with `NODE_ENV=production` and `SERVE_FRONTEND=true`.

The runtime process receives only its runtime database credential, not the migration owner credential or demo password. HTTP checks verify SPA routes, health, relative OpenAPI URLs and rejection of private filesystem paths. Browser checks render Swagger UI and exercise login/dashboard/authorization/logout for all four demo roles against the compiled application. The temporary database, uploads, cache namespace and extracted files are cleaned up afterward.

Results are recorded in `release/verification.json`, with the exact archive checksum and executed checks. Use that evidence for the packaged release rather than assuming an arbitrary later archive has been verified. Source-build and integration evidence from earlier phases remains linked in the [MDD plan](./model-driven-development.md).

The clean-copy procedure passed on 2026-12-05, including five foundation/delivery tests, 13 database checks, Swagger UI with all 50 operations and all four compiled-browser role workflows. It uncovered and resolved a hidden-parent-directory file-serving issue and inherited development build mode; explicit trusted file roots and production build mode are now tested by this procedure. The final archive's exact identity is recorded by its generated verification file.

## Publication status

A local Git repository contains the application baseline and native release preparation as separate commits, using an explicit source allowlist. The local author is Vishal Singh <vishalsingh0847425@gmail.com>, and `origin` is `git@github.com:vsingh0847425/tcms.git`. No commits were fabricated or backdated. SSH authentication now works, and the previously empty remote received `main` successfully on 2026-12-05. The remote requires SHA-256 objects; the local history was converted with every tracked file, author, message and timestamp verified against the original. Commit IDs consequently changed. Original SHA-1 Git metadata is retained in the ignored `.local/git-sha1-backup` directory. No force-push was used.

Native deployment templates are ready for a concrete host/domain, but no HTTPS public deployment, TLS setup or external-host verification has been performed. The published repository completes the code-publication deliverable. The live HTTPS demo remains pending hosting/domain and operator access details.
