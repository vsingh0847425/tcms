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
| GitHub repository | `git@github.com:vsingh0847425/tcms.git` configured; remote check blocked by SSH `Permission denied (publickey)`, publication unverified |
| Live HTTPS demo | Hosting/domain/operator access not yet supplied; deployment templates prepared |

The source archive is a reviewable delivery alternative while publication is pending; it is not presented as an already-published GitHub repository. Commit history must reflect actual work from initialization onward, without backdating or reconstructing fictitious earlier commits. Optional bonuses are not required for core completion.
