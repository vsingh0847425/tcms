# Bonus features and notifications: validation record

Implemented 2026-12-05 against the [bonus model](./models/bonus-features.md), [59-operation OpenAPI contract](./models/openapi.json) and migration 004. The attachment snapshot path supplied in chat was unavailable; the explicit requested feature list was used. No environment secrets or demo passwords are reproduced here.

## Delivered behavior

| Requirement | Model/code evidence | Validation |
| --- | --- | --- |
| React-Toastify | Root themed container, API success/error feedback, transient notice replacement | Dark success/error toasts in browser; inline validation stays actionable |
| O01 CSV/Excel export | Reader-authorized CSV/XLSX pages and templates; formula-leading CSV escaping | Both formats downloaded; text/steps/tags/unicode round trip; outsider denied |
| O02 CSV/Excel import | Bounded eight-column files, atomic new-case creation, 24-hour retry keys | Manager-only; malformed/oversize/formula files and invalid rows rejected; concurrent retry returns same IDs |
| O04 Case versioning | Deferred immutable full-definition snapshots and optimistic restore | Final steps/tags and actor captured; restore makes revision 3; concurrent restores give 200/409; DB history tampering denied |
| O06 Scheduled runs | Native poller, shared snapshot service, authorization gate and atomic advancement | Concurrent workers create one pending run; recurring missed intervals skip flood; cancellation and creator revocation enforced |
| O07 Collaborative case comments | Append-only author/time discussion on case definitions | Lead/tester conversation visible to reader; reader/outsider writes denied; pagination and DB immutability |

Implementation: [case bonus APIs](../backend/src/case-bonuses.ts), [transfer codec](../backend/src/case-transfer.ts), [scheduler](../backend/src/schedules.ts), [migration](../backend/migrations/004_bonus_features.sql), [transfer UI](../frontend/src/pages/CaseTransfer.tsx), [version/discussion UI](../frontend/src/pages/CaseCollaboration.tsx), [schedule UI](../frontend/src/pages/Schedules.tsx).

## Executed checks

- `npm run test:bonus`: nine integration scenarios passed on disposable PostgreSQL/Redis data.
- `npm test` plus `test:phase3`, `test:phase4`, `test:phase5`, `test:phase6`: existing 40 tests passed after shared snapshot refactoring and migration addition.
- `npm run test:browser-bonus`: four workflow groups passed (notifications/version/discussion, both transfer formats, schedule/errors, tester/reader controls).
- `npm run test:browser4` and `npm run test:browser5`: six authoring and five execution groups passed with Toastify.
- `npm run test:browser6`: eight dashboard/theme workflow groups passed for all roles. Final clean-release results are recorded by the checksum-bound generated release evidence.
- Type checks, 59-operation OpenAPI validation and production build passed.
- Native local demo migration 004 applied successfully; prior records and the private environment configuration were retained.
- Final installed dependencies reported zero vulnerabilities at installation. The initially evaluated spreadsheet dependency was replaced before delivery; pinned runtime libraries are `read-excel-file`, `write-excel-file`, `csv-parse`, `fflate` and `react-toastify`.

The browser pass found and fixed accessible names for suite/recurrence selectors and a global section-style conflict affecting Toastify. Backend tests verify correctness without waiting for wall-clock scheduling intervals; the native server starts the same tested polling function.

## Scope and operational limits

- CSV and `.xlsx`, not legacy `.xls`; imports are create-new, up to 500 cases / 512 KiB, one worksheet and bounded expansion. Exports are explicit pages of up to 500 cases. Large definitions may need smaller manually prepared import files.
- Version history begins at the rollout baseline; prior unsaved versions cannot be reconstructed. Restore requires a valid current assignment and does not restore suite membership or revive deleted cases.
- Comments refresh on demand, are immutable, and do not include mentions or live push.
- Schedules create pending manual runs, not automated test results. Recurrences are fixed UTC intervals; API/PostgreSQL/Redis must be running. Revoked/invalid business state fails visibly, infrastructure failures retry, and downtime does not create a catch-up flood.
- Public HTTPS hosting and private reviewer credential handoff remain pending. Email notifications and hosted CI/CD are the only unimplemented optional bonuses.

Library integration references: [React-Toastify installation](https://fkhadra.github.io/react-toastify/installation/), [XLSX reading](https://github.com/catamphetamine/read-excel-file), [XLSX writing](https://github.com/catamphetamine/write-excel-file), [CSV parser limits](https://csv.js.org/parse/options/max_record_size/).
