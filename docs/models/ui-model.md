# Frontend page and state model

Source: [technical requirements](../technical-requirements.md), [API contract](./openapi.json), [decisions](./decisions.md).

## Layout and wireframes

Authenticated shell: top bar with current project, current user/role, and logout; navigation for dashboard, cases, suites, runs, and defects. Project settings appears for managers; user administration appears only for admins. Each project URL is checked against accessible projects. A user with no projects sees an explanatory empty state; only managers see Create project.

```text
Dashboard
┌ Project selector                         Account / Logout ┐
│ Navigation │ Project name      Date range       Apply     │
│            │ Total | Pass | Fail | Blocked | Skip | Pending│
│            │ Status pie        Execution trend line       │
│            │ Pass/fail by priority bar                    │
│            │ Tester progress table | Coverage / Defects   │
└────────────┴─────────────────────────────────────────────┘

Case list
┌ Title       [Create case: managers]                       ┐
│ Search | Priority | Type | Tag | Suite | Tester | Outcome  │
│ [Bulk action: managers]                                  │
│ Select | Title | Priority | Type | Assignee | Status       │
│ Virtualized rows within the selected bounded page        │
│ Total count                 Previous | Page | Next        │
└──────────────────────────────────────────────────────────┘

Run detail
┌ Suite/case run name    State    Completed/Total            ┐
│ Case items with current status │ Immutable case steps     │
│                                │ Expected results         │
│                                │ Outcome + actual result  │
│                                │ [Save: executor]         │
│                                │ Comments / Attachments   │
│                                │ [Create defect: failure] │
│                                │ History (load on expand) │
└──────────────────────────────────────────────────────────┘
```

## Route-to-contract mapping

| Route/page | Contract operations | Main components and rules |
| --- | --- | --- |
| /login, /register | login, register | AuthForm; never accept role at registration |
| /projects | listProjects, createProject | ProjectCards, CreateProjectDialog |
| /projects/:id/dashboard | getAnalytics | SummaryCards, StatusPie, TrendLine, PriorityBar, TesterProgress |
| /projects/:id/testcases | listTestCases, bulkUpdateCases | CaseFilters, VirtualCaseTable, Pagination, BulkToolbar |
| /projects/:id/testcases/new | createTestCase | CaseForm, StepEditor, TagInput, AssigneePicker |
| /projects/:id/testcases/:caseId/edit | getTestCase, updateTestCase | Same form, revision conflict handling |
| /projects/:id/testcases/:caseId | getTestCase, createRun, listExecutions | CaseDetails, lazy ExecutionHistory |
| /projects/:id/suites | listSuites, createSuite | SuiteList, SuiteForm |
| /projects/:id/suites/:suiteId | getSuite, listSuiteCases, replaceSuiteCases, updateSuite, deleteSuite, createRun, getSuiteReport | OrderedCasePicker, SuiteReport |
| /projects/:id/runs | listRuns | RunList, pagination |
| /projects/:id/runs/:runId | getRun, listRunItems, recordExecution, assignRunItem, listComments, createComment, listAttachments, createAttachment, downloadAttachment, createDefect | RunProgress, ExecutionPanel, EvidencePanel |
| /projects/:id/defects | listDefects, getDefect, updateDefect | DefectList, DefectDetailDialog |
| /projects/:id/settings | getProject, updateProject, archiveProject, listMembers, listMemberCandidates, addMember, removeMember, listAuditEvents | ProjectForm, MembershipTable, AuditPanel |
| /admin/users | listUsers, updateUser | UserTable, RoleControl, DeactivateAction |

Case delete/assignment actions call deleteTestCase/assignCase from the list/detail. No public link to private file storage is rendered: downloadAttachment is fetched with the Bearer token, then exposed as a temporary browser blob URL that is revoked after use.

## State ownership

| State | Owner | Lifetime |
| --- | --- | --- |
| User, memory-only access token, expiry | AuthContext | Until logout/reload/expiry |
| Current accessible project | ProjectContext | Derived from URL; cleared on logout/project removal |
| Permissions | Derived hook/context from role and project | Recompute on account/project changes; backend remains authoritative |
| Theme | ThemeContext | Light/dark state, default light; persist only `tcms.theme` in browser storage, tolerate unavailable storage; apply on login and authenticated pages |
| List query/filter/page | URL search parameters | Shareable navigation; reset page when filters change |
| Form values and base revision | Local form state | Until successful save/cancel; preserve draft on conflict |
| Server collections and request state | Scoped data hooks | Keys include account/project/filter; cancel or ignore stale responses |

## Loading and error states

Every page module uses React.lazy and a route Suspense fallback. Execution history has its own lazy boundary. Fetching data still needs loading state independently of code loading. Charts and tables show empty states rather than misleading zero-percent rates for an empty denominator.

- 401: clear token and project data, go to login; preserve only a safe internal return path.
- 403: permission explanation; no automatic retry.
- 404: resource unavailable; avoid revealing another project's existence.
- 409 revision conflict: preserve local draft, offer reload/compare; never silently resubmit with a new revision.
- 429: display Retry-After and disable automatic retry until the window permits.
- 503/network: retry action with feedback. Reuse the same idempotency key when retrying the same uncertain run/result request.
- File rejection: show size/type/count reason without discarding other form values.

Manager-only controls include authoring, bulk actions, and assignments. Executor-only controls include results/evidence/defect creation. Tester correction controls appear only for the latest attempt they own; manager overrides remain scoped to the project. Read-only users retain report filters, pagination, history expansion and authorized downloads.

## Hook and rendering requirements

Use useCallback for case step-edit handlers and execution submission callbacks passed to memoized children. Use useMemo for derived UI statistics, chart datasets, selections, and local sorting of already-loaded data. Do not replace server-wide filtering/sorting with calculations over only one page. Virtual rows must preserve stable case IDs, selection state and keyboard navigation. Clear bulk selection when project/filter/page changes in the initial implementation so hidden pages are never mutated unexpectedly.

The backend defines statistics; the frontend formats them and uses the same documented denominators. Chart tooltips, legends and adjacent tables expose exact values. Form controls have labels; dialogs restore focus; status uses text as well as color. Theme switching is implemented as the optional dark-mode bonus and makes the required theme context functional. A global toggle is available before and after login; changing it must not reset authentication or drafts. Browser checks verify both palettes and persistence across reload.
