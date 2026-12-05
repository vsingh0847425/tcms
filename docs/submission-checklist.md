# Assignment submission checklist

| Deliverable | Current evidence / status |
| --- | --- |
| Required native stack | React, Express, PostgreSQL, Redis and Recharts; no Docker |
| Authentication/RBAC/projects | Implemented; four-role API/browser checks |
| Cases/suites/execution/evidence/defects | Implemented with revisions, project scope and immutable history |
| Analytics/charts/performance | Implemented; [measured cache report](./performance-report.md) |
| MDD models and traceability | [Model package](./models/README.md), [technical requirements](./technical-requirements.md), phase validation records |
| Setup/environment examples | [README](../README.md), root/frontend examples and [deployment runbook](./deployment.md) |
| API documentation | [API guide](./api-guide.md), source OpenAPI and locally served Swagger UI |
| Database schema documentation | [Schema guide](./database-schema.md), ER model and numbered migrations |
| Role-specific user guide | [User guide](./user-guide.md) |
| Demo accounts/data | Four seeded roles, sample project/suite/cases; credentials retained privately |
| Source release | `npm run release:package`; archive/checksums/manifest exclude secrets and local data |
| Fresh release verification | Clean installation/build/migration/seed/production-browser checks passed; generated evidence tied to the archive checksum |
| Git history | Application baseline and native release preparation committed locally as Vishal Singh; no fabricated earlier history |
| GitHub repository | [vsingh0847425/tcms](https://github.com/vsingh0847425/tcms) published on `main` via SSH; SHA-256 history preserves source contents and commit metadata |
| Live HTTPS demo | Hosting/domain/operator access not yet supplied; deployment templates prepared |

The source archive remains a separately verified release snapshot; current publication status is recorded in this repository. Commit history must reflect actual work from initialization onward, without backdating or reconstructing fictitious earlier commits. Optional bonuses are not required for core completion.

For the current 122-item requirement mapping, audit fixes, executed checks and delivery qualifications, see [requirement checkpoints](./requirement-checkpoints.md). The locally verified release does not complete the public HTTPS demo or private reviewer credential handoff.
