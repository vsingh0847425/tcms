# Assignment baseline

Recorded: 2026-12-04. This document preserves the user's assignment and agreed constraints for future implementation sessions. Implementation has not started.

## Confirmed direction

- Build a full stack Test Case Management System using Model Driven Development (MDD).
- Frontend: React 18 or newer.
- Backend: Node.js with Express.js.
- Database: PostgreSQL.
- Cache: Redis.
- Charts: Chart.js or Recharts; choose during architecture design.
- Run without Docker. Install and run Node.js, PostgreSQL, and Redis directly on the development machine. Do not introduce Docker or Docker Compose as setup requirements.
- Keep frontend and backend in separate folders.
- The initial request is to analyze and retain the assignment, then develop it through models and staged implementation.

## Required functionality

### Authentication and authorization

Registration, login, JWT authentication, protected frontend routes, backend role middleware, and permission-aware UI. Users have one of four roles; the database default is `tester`.

| Capability | admin | test-lead | tester | read-only |
| --- | --- | --- | --- | --- |
| View project test data, history, dashboards, and reports | Yes | Assigned projects | Assigned projects | Assigned projects |
| Create projects | Yes | Yes | No | No |
| Modify projects and manage team membership | Yes | Assigned projects | No | No |
| Create/edit/delete cases and suites, bulk changes, assign tests | Yes | Assigned projects | No | No |
| Execute cases/suites and record results | Yes | Assigned projects | Assigned projects | No |
| Create defects from failed tests | Yes | Assigned projects | Assigned projects | No |
| Manage users and roles | Yes | No | No | No |

Project scoping for non-admin roles and lead-managed project membership are proposed interpretations to formalize in the authorization model. Public registration must not allow selection of privileged roles. Role checks do not replace project membership checks. Backend enforcement is authoritative; hidden or disabled UI controls are only usability measures.

### Projects

Multiple projects with name, description, version, status, and team membership. Only admins and test leads create/modify projects.

### Test cases

- Title, description, priority (Low/Medium/High/Critical), type (Functional/Integration/Regression/Smoke/UI/API), preconditions, postconditions, tags/labels.
- Ordered steps with expected results.
- Organization into suites, assignment to testers, multi-criteria search/filtering, pagination, and virtual scrolling for large lists.
- Bulk deletion, priority update, and suite assignment, with authorization for every affected item.
- Read-only users can view details but cannot mutate or execute cases.

### Suites and execution

- Suite CRUD, add/remove cases, whole-suite execution, and suite-level reporting.
- Results: Pass, Fail, Blocked, Skipped. Pending represents work without a recorded result, rather than a completed execution outcome.
- Comments and attachments on test runs; create defects directly from failed executions.
- Execution history, audit trail, tester assignment, and execution progress.
- Preserve historical results when test definitions change; model immutable execution snapshots or version references.

### Dashboard

- Total, passed, failed, blocked, and pending counts; account for skipped tests explicitly.
- Coverage metrics, pass/fail trends, priority distribution, progress by tester, defect density.
- Interactive pie chart for status distribution, line chart for execution trends, and bar chart for pass/fail by priority or type.
- Accessible to all roles within their authorized scope.
- Define formulas and denominators before implementation. Execution coverage can be measured from cases executed; requirements coverage needs a requirements model that the assignment does not otherwise specify.

## Technical acceptance requirements

### Frontend

- React contexts for authentication, theme, current project, and user permissions.
- `useCallback` for relevant form handlers and execution component callbacks.
- `useMemo` for derived statistics, pass rates, coverage, and filtered/sorted lists where useful.
- `React.lazy()` route splitting, `Suspense` loading states, and lazy-loaded execution history.
- Pagination plus virtual scrolling; virtualization must not require loading all database records.
- Authenticated API calls, validation feedback, and loading/empty/error states.

### Backend performance

| Cached data | TTL |
| --- | --- |
| Execution analytics | 15 minutes |
| Suite lists | 30 minutes |
| Project metadata | 1 hour |

Invalidate affected cache entries after successful mutations. Cache keys must respect project and authorization scope. Document and measure cache hits/misses and cached versus uncached response times using a reproducible workload; do not fabricate performance results.

Use `express-rate-limit` with separate policies:

| Endpoint group | Limit |
| --- | --- |
| Authentication | 5 requests / 15 minutes |
| Test case CRUD | 100 requests / hour |
| Test execution | 200 requests / hour |
| Analytics | 50 requests / hour |

### Security

Hash passwords; validate JWTs and enforce roles and project membership. Define token expiry and logout behavior. Validate/sanitize inputs, use parameterized database queries, avoid unsafe HTML rendering, and configure appropriate HTTP security headers and CORS. Protect attachments with authorization, upload size/type validation, safe generated names, private storage, and controlled download endpoints. Prevent cross-project references and unauthorized access by ID. Keep secrets out of source control.

### Database

Required tables: users (role default `tester`), projects, test cases, test suites, suite-case mapping, test executions, test steps. Add supporting models for project members, assignments, tags, defects, attachments, and audit events as needed. Model suite execution runs explicitly for suite-level history and progress. Use foreign keys, constraints, migrations, transactions for related writes, and indexes on frequently filtered/joined fields.

## Deliverables

- Well-organized GitHub repository, clear README, separate frontend/backend, environment examples, and incremental meaningful commits.
- OpenAPI/Swagger API documentation, native local setup instructions, database schema documentation, and role-specific user guide.
- Working live demo, demo accounts for all four roles, sample project/cases, and measured caching effectiveness.
- Hosting target and repository destination remain unspecified; do not claim deployment or publication until completed.
- Optional bonuses: CSV/Excel import/export, assignment email notifications, test case versioning, CI/CD integration, scheduling, collaborative case comments, and dark mode. Required theme context does not by itself make the optional dark-mode toggle mandatory.

## Open design decisions

Resolve during modeling: registration/invitation and project access workflow, project statuses, membership management boundaries, run/assignment lifecycle, execution correction rules, dashboard formulas, suite membership changes during runs, deletion/retention behavior, JWT lifecycle, attachment limits/types, ORM/query library, chart library, and deployment environment. These decisions must preserve the required role permissions and native setup constraint.

## Continuity

Read this baseline, [the technical requirements](./technical-requirements.md), and [the MDD plan](./model-driven-development.md) before implementing a phase. Update design decisions and implementation status as work progresses. These files provide durable project context; they are not a claim of automatic memory outside this workspace.
