# User guide: implemented workflows

## Sign in and registration

Open the local [application](http://127.0.0.1:5173). Use a demo account listed in [the README](../README.md) with the `DEMO_PASSWORD` from your local environment configuration. The application does not publish or display that password.

New users can choose Create an account and register with a name, email and password of 12–128 characters. Registration always creates a tester; an admin can change the role, and a project manager can add the user to a project. Registering does not grant access to existing projects.

Sessions expire after 15 minutes. Tokens are held in memory, so reloading the page requires another login. Sign out revokes all sessions for your account. Role changes and deactivation also end existing sessions. Login and registration share a limit of five requests per IP per 15 minutes; the interface displays the retry delay when reached.

## Admin

- Open Projects to view all projects; create a project with name, description and version.
- Open a project to edit its details/status, add or remove team members and view audit history.
- Open Users to change global roles or activate/deactivate accounts. Changes end that account's existing sessions.
- At least one active administrator must remain; the API rejects removing the final one even when changes arrive concurrently.

## Test lead

- Create new projects; you are automatically added as a member.
- View and manage projects to which you belong. A global test-lead role does not provide access to every project.
- Search for existing users by name/email and add them to a project. Remove a member when access is no longer needed; pending assignments are cleared.
- Change project metadata/status and view project audit history. You cannot change global account roles.

## Tester and read-only

Both roles can view their assigned projects, team membership, test cases, steps, tags, suites, runs, results and defects. Definition creation/editing/deletion, bulk actions, assignment and suite membership controls are unavailable. Testers can execute tests, add evidence and create defects; read-only users can view/download existing evidence but cannot change anything.

## Test cases

Open a project and select Test cases. Admins and test leads can create a case with a title, description, priority, type, conditions, tags and an assigned tester. Add steps with actions and expected results; use Move up/down to order them. At least one step is required. Tags are comma separated, trimmed and stored in lowercase; duplicate tags are rejected.

Open a case to inspect the full definition. Managers can edit, delete or change its assignment. A stale revision produces a conflict instead of overwriting someone else's changes; the editor preserves your draft and offers Reload saved definition. Deletion hides the case from normal lists while preserving historical references.

Use the filter form to combine title/description search, priority, type, tag, suite, assignee and latest outcome. Apply filters resets pagination. Lists load at most 100 cases per page and render only the rows around the current scroll position; scroll within the table or use keyboard scrolling while it is focused.

Managers can select cases on the current page and apply bulk priority changes, deletion or suite assignment. Selection clears on page/filter changes and after a successful operation. Every selected revision is checked; if any case is unavailable or stale, nothing changes. Case API requests share a 100/hour/user budget, including reads and bulk commands.

## Test suites

Select Test suites to create or open a collection. Managers can edit its name/description or delete it; deleting a suite does not delete its cases.

Open Manage cases to select membership across paginated search results. A selected case shows its position; change the number to reorder it within the entire suite. Save membership applies the complete ordered selection atomically. Unsaved membership is retained on a conflict; Reload saved membership explicitly discards it. The Saved suite cases list shows committed membership, not the draft. Suites may contain up to 10,000 cases.

Archived projects and deleted definitions remain readable but cannot be authored or used to start new runs. Reactivate the project before making changes.

## Execute cases and suites

Open a case and select Execute case, or open a suite and select Execute suite. Admins, test leads and testers can execute within their accessible projects. The run copies the current definition and suite order; editing the source afterward does not alter that run. An empty suite cannot be executed.

Select an item on the run page, choose pass/fail/blocked/skipped, enter the actual result and Save result. Progress counts every recorded outcome; an item with no result remains pending. A suite run is completed when all items have outcomes. The run page also shows progress by assigned tester. Project managers can assign pending items to active executors; assignment is a planning aid, not an access restriction.

If you need to correct a result, supply a correction reason. The previous attempt remains in history. A tester may correct only a latest result they own; a manager can correct any project result. Start another run for a retest. Use View execution history on a case or run item to load the paginated history on demand.

## Comments and attachments

Executors can add comments and evidence on run items in active projects. Comments are append-only. Files can be PNG/JPEG, passive PDF or UTF-8 `.txt`, at most 5 MiB each and ten files per item. Images are decoded and re-encoded (up to 40 megapixels). Encrypted/interactive PDFs and files with mismatched type/extension are rejected; PDFs are limited to 1,000 pages.

Evidence downloads require current project access. Files are stored privately and downloaded rather than embedded. Read-only users can download existing evidence. Archived projects retain readable history/evidence but block new results, comments, attachments and defects.

## Defects

After recording a failed result, use Create defect from failure to enter a title, description and severity. Open Defects from project navigation to inspect or update it. Testers can update defects they reported; project managers can update any defect in scope. Read-only users can inspect them.

Allowed transitions: open → in progress or resolved; in progress → resolved; resolved → closed or open; closed → open. A later passing result does not automatically close the defect. Revision conflicts preserve your draft and require reloading before another save.

Execution writes share a 200/hour/user budget. Run creation and result submissions use retry keys, so retrying the same uncertain request does not duplicate it. Viewing run lists/history uses a separate read budget.

## Dashboard and reports

Select Dashboard within a project. All four roles can view its metrics. Use From and Through dates to filter attempts by UTC day; Through includes the entire selected day. Leave dates blank for all time. Choose a suite in the filter or use View suite report from a suite. Use View run report on a run for its fixed historical population. All time clears dates while preserving the selected scope.

The pie chart shows current outcome distribution. The line chart shows daily pass/fail rates; hover for values and click a legend item to hide/show a series. The bar chart compares pass/fail rates by priority. Tables expose the priority counts, tester progress and daily trend values without relying on chart colors.

Completion includes any recorded outcome. Execution coverage excludes skipped and pending. Pass/fail rates divide by pass + fail only. N/A means that no valid denominator exists, not a zero-percent result. Defect density means defects per 100 executed cases; it can exceed 100 when a case exposes multiple defects.

Project reports use current non-deleted cases; suite reports use current membership and runs started from that suite. Run reports retain their snapshot definitions. Date filters affect attempts rather than recreating historical definitions. Tester progress counts run items, so its assigned total may exceed the unique-case summary when cases have been run more than once. Corrections do not erase previous defect links.

Analytics requests share a 50/hour/user budget across project, suite and run reports. Cached reports still require current project access. The normal demo is not filled with fabricated performance data: execute its cases to populate activity, or use the isolated test commands described in the README.

## Editing and conflicts

Open a project and change its settings, then Save settings. If another manager changed the same version first, your save is rejected and your draft remains visible. Use Reload saved data to load the current saved version before editing again; this intentionally discards that draft when the revision changes.

Archiving retains project data and history. Managers can select Active to reactivate the project. Project membership can still be maintained while archived.

Project lists, member lists, account search, audit history and admin users are paginated. Error messages identify missing access, validation issues, conflicts and temporary service failures. A project you cannot access appears as unavailable rather than revealing its contents.

## Theme preference

Use the Dark mode / Light mode button above the page to change the palette before or after login. The preference survives reload and stores only `tcms.theme` in browser storage. Authentication tokens remain in memory; changing the theme does not end your session or discard form drafts.
