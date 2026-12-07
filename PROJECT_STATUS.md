# Project Status

## Current status

- **QA2 MariaDB recovery correction — 2026-12-07 (current):** Owner read-only inspection of crm_nusrv, MariaDB 11.4.7: six QA2 migrations finished; 009000 failed; both issuer live pointers/indexes and original CASCADE/RESTRICT FKs present, both new CHECKs absent; 126 customers and 7 invoices, zero detached/mismatched/orphaned. First recovery SQL failed errno 121 on customers because MariaDB cannot drop and re-add the same named FK in a single ALTER (MDEV-30416). Corrected failed 009000, recovery suffix and unapplied currency pin migration by separating DROP and ADD statements. Kept exact FK names, restrictive actions and CHECK invariants; no successful migrations or application/schema files modified in this correction. Added static guard that recovery exactly equals corrected suffix and no same-ALTER FK replacement. Previous recovery attempt may have changed physical state; re-run read-only inspection before executing revised suffix. Execute only if exact original five-statement prefix remains, both original FKs still present and no new CHECKs; all writers must remain stopped during separate DDL. If any discrepancy, stop and reconcile, never rerun blindly. After verified suffix success, resolve --applied 009000 and continue. Plesk validation of new source and actual DB recovery pending. Owner explicitly declined new backup and separate DB; no recovery guarantee. No deploy/restart authorization.

- **QA2 Plesk migration incident — 2026-12-07 (previous):** Owner directed use of existing CRM database only, explicitly rejects new test databases and new backup; data is test/legacy, settings still valuable. Browser automation blocked by missing Chrome; 1598 Jest PASS (1 skipped), 130 standalone PASS, renderer checks PASS, build PASS on Plesk. Owner reported 42 migrations, 33 already applied, then migrate deploy failed P3018/MariaDB 1901 on statement 6 of 20261206009000_qa2_customer_issuer_history. Six prior migrations reported applied; actual committed prefix and partial state must be verified. Cause: MariaDB CHECK cannot reference FK column subject to referential CASCADE/SET NULL. Failed 009000 and unapplied 010000/20261207000000 only corrected; no successful migration edited. 009000 retains original first five statements then makes both live issuer FKs RESTRICT/RESTRICT before CHECK; 010000 branding FK also RESTRICT/RESTRICT; final currency migration changes live FK to RESTRICT/RESTRICT before CHECK, currency service explicitly detaches subscriptions transactionally before deleting current currency, retaining prices/denomination and existing owner deletion capability. Schema aligned and tests strengthened. Read-only inspection via npm exec -w @cp/api --call="node scripts/inspect-qa2-migration-recovery.mjs"; do not execute recovery SQL until reviewed output confirms exact prefix, no mismatched/orphaned identities, no later changes, and all writers stopped. Then apply only recovery suffix, verify actual constraints, resolve --applied 009000 only after full corrected migration is physically complete; continue remaining migrations. Do not blindly rerun, mark failed migration rolled back, reset, seed or restart. No verified restoration path, risk acknowledged, no isolated DB test accepted. Source changes not yet Plesk-tested; new Prisma generation/validation/typecheck/lint/Jest/standalone/build required before restart.

- **QA2 Plesk verification — standalone contract remediation (2026-12-07, previous):** Owner confirmed typecheck, lint and non-live Jest on 300540a: JSON success=true, 180 passed suites, 1 skipped suite (1598 passed tests, 0 failed, 1 skipped browser test); both invoice-branding (7 cases) and payment-receipt renderer checks PASS. The 30 standalone contract files ran 129 tests: 125 pass, 4 fail, no skips. P2.B folder checkpoint test incorrectly required a historical FK name in current Prisma; updated the existing test to verify original FK, epoch-scoped uniqueness, QA2 backfill/drop/replacement FK and live-pointer constraint/insert pin, plus actual current Prisma relation/index. Three DSN flow failures arose from a missing deletedEvidence transaction-double method. Updated the double to model all three outcomes and added a real parser/audit flow regression ensuring deleted/conflicting evidence cannot recreate tasks, observations or audits. Original tests retained; expected next standalone run 130 tests. Only two test files and grouped documentation changed; no runtime code, dependencies, schema or migration changes. New tests require Plesk verification; browser/build/isolated MariaDB/visual/operational gates remain open. Nine pending migrations; no live migration, seed or restart authorized.

- **QA2 Plesk verification — Jest remediation (2026-12-07, previous):** Owner confirmed typecheck and lint pass on all workspaces, Prisma schema validation PASS. Non-live Jest on f652f5c: 176 passed suites, 4 failed, 1 skipped (1599 tests: 1589 passed, 9 failed, 1 skipped; 145.504 s). Failures were inspected against current code. Invoice retention fixture now models the four customer/subscription/renewal/outbox lock queries and asserts subscription and invoice-line detachment as well as invoice/customer preservation. Resend attempt fixture explicitly models CUSTOMER audience, ADMIN identity and current registered recipient; verifies role/operator/mailbox/customer/cycle or thread locks plus recipient verification before original acceptance evidence or attempt reservation; unknown SQL fails the mock rather than being treated as the original-row lock. Six resend test cases retain their original cancellation/reservation and no-extra-original-lock assertions. Legacy import UI contract now tests ADMIN-only Delete batch action and local endpoint, retaining live customer/subscription protection; old staged-only label and obsolete confirmation text no longer required. Invoice foundation contract now verifies absence of the removed standalone Check invoice and presence of mark-ready action; all remaining officialization/printing checks retained. Four test files changed, no runtime, dependency, schema or migration changes; documentation grouped in the same commit. Re-run typecheck, lint and non-live Jest in Plesk. New test changes not executed here; full source verification and isolated MariaDB/print/browser/build gates remain open. Nine pending migrations; no migration or restart in this step.

- **QA2 Plesk verification — Lint remediation (2026-12-07, previous):** Owner confirmed the repeated `npm run typecheck` passed for API, Web and Shared after the typed customer mock fix. `npm run lint` then returned exit 1 with 40 errors / 0 warnings across 13 API test files; Web and Shared reported no lint errors. Remediated the exact reported locations in one logical batch: type nested Jest asymmetric matchers as unknown instead of unsafe any assignments; read the original decorated controller function from its own property descriptor for RBAC metadata (no binding wrapper or changed metadata); explicit typed fixtures; promise-returning mock instead of unnecessary async; remove unused mock parameters while preserving the mock signature. No tests removed, no ESLint configuration or rule suppression, no runtime source, dependencies, schema or migrations changed. The Plesk lint and typecheck must be repeated after Pull/Deploy of this commit; no successful verification of the new changes is claimed yet. Next gates: Prisma validation, Jest, standalone contracts/renderer/browser, build, then owner-approved database/operational acceptance. Nine migrations still pending; no migration or restart at this step. All document updates grouped with the test fixes. QA2 remains OPEN.

- **QA2 Plesk validation — 2026-12-07 (previous):** Owner reported Pull/Deploy and successful `npm ci` (1078 packages installed; 21 moderate audit findings, no dependency remediation performed) and Prisma Client generation (7.10.1). `npm run typecheck` failed in @cp/api with TS2322 at customers.service.spec.ts:151; no errors reported by web/shared. Commit `5ca4ba56524a17764617ecc084672c496a3e1806` fixes the inferred never[] mock return type by explicitly declaring an array of id rows. Test fixture only; no business logic, schema, dependency or migration change. Awaiting repeat Plesk typecheck after pulling the fix. Existing install and generated client need not be repeated if unchanged. Lint, Prisma validation, tests, build, database and print/browser gates remain unverified. Nine pending migrations; no migration or service restart authorized in this step. QA2 OPEN. Owner prefers grouped logical commits; documentation updates batched in one non-rewriting commit.

- **QA2 continuation checkpoint 17 — 2026-12-07 (previous; source only):** Source head 797ea80d8380bc06c7f1958d8cebbb69d9396e4b. Added an independent populated pre-QA2 MariaDB upgrade fixture and a named migration-series reader (81ea298, 9d80475); launcher now includes qa2_upgrade as its thirteenth isolated schema (f65ee73, 5b461b6). Found a real release blocker: the historical mail_dsn_reviews_no_update trigger would reject the proposed QA2 backfill and the retirement service's review updateMany. Corrected the UNAPPLIED migration 20261206010000 only, preserving all previously applied files: offline temporary suspension of the review UPDATE trigger for two metadata columns, restoration immediately after backfill, capture-time mailbox label pinned on new inserts, live reference ON DELETE SET NULL without direct review mutations (55275d7, 2755dae, 926dae1). The original DELETE trigger remains unchanged. Tests cover old/new review rows, immutability before/after retirement, rejection of new rows for deleted mailbox and audit count (3c3c33d, 6a9b0ee, c7827ce, 7b68474, 797ea80). The new fixture applies the historical schema, inserts synthetic linked customer, invoice, subscription, catalog, currency, import, staff, mailbox, review and branding records, applies the nine pending migrations individually and invokes local retirement services. It refuses nonempty/wrong target, leaves disposable evidence for inspection. Engineering choice: snapshot review label at migration/capture time; only the live relation is detached by database referential action. Migration trigger restoration and FK behavior must be verified physically on MariaDB, and failure requires approved recovery, not leaving the evidence trigger disabled. No tenth migration, dependency or applied-migration change. New current [QA2 Plesk validation runbook](docs/deployment/QA2_PLESK_VALIDATION_RUNBOOK.md) includes exact source gate, qa2_upgrade command, thirteen-schema plan and acceptance matrix; it supersedes historical branch names in recovery instructions, not owner sequencing. No test, Prisma validate/generate, typecheck, lint, build, migration, seed, mail, live data operation, merge or deploy executed. Nine migrations remain unapplied. Identified source blocker addressed; next evidence-producing step is the isolated Plesk source validation, followed by fixing actual failures and owner-approved DB/print/browser gates. No access to Plesk execution in this session. QA2 remains OPEN pending verification; do not describe static source inspection as a passed test.

- **QA2 continuation checkpoint 16 — 2026-12-07 (previous; source only):** Source head 94efb6dbb91f325d22ff3b6366d86b06b2def11e. Verified GitHub compare against checkpoint 15 documentation head 54722831: 14 source/test commits and 14 changed files. Package UI retains an inactive currently assigned service type without forcing reassignment (7aa2954); term replacement preserves saved supplier cost for the same term key when omitted, and tests cover it (4711bd8, 2f4513a). Disposable MariaDB fixture now covers currency recreation, unrelated historical edits, mismatched live definition rejection and explicit reconnection (e803832). UI source contracts assert absence of standalone invoice preflight and allow historical package edits (41f8ab4). Subscription deletion uses explicit customer->subscription->renewal locks and ReadCommitted (f09a99c, fa4e99e). Manual reminder/resend queue uses current ADMIN, active issuer, customer, subscription, renewal case and original outbox locks, rechecks acceptance before resend, retains recipient/CC policy and no auto resend (b6fe5f9, 2e3ffae). Fulfillment locks customer, subscription, renewal and exact verified official invoice before tracking update; no payment evidence gate or external service action (28a7936, 52883c0). Reconciliation/overdue enrollment locks customer before current subscription/cycle and tombstone check (638135e, 173a338, 94efb6d). Screened all 40 web component files and 23 app page/layout files at source checkpoint e803832; no remaining targeted visible PHASE/preflight/official profile/transfer placeholders found in that screen. Retained automation-only hold setting and meaningful validation/placeholder input hints, not new operational hold actions. Verified prior issuer-deactivation/renewal test fixtures and reused import refresh mock by source; not executed. Engineering choices: keep supplier cost on price-only edit, serialize current business-record writes and local fulfillment, retain historical verification evidence. No schema, migration or dependency change. All nine QA2 migrations remain unapplied. Source changes target identified QA2 issues; cannot certify compilation, full behavior, or deadlock freedom by inspection. Remaining release gates: isolated Plesk source validation using scripts/validate-release-source.sh, MariaDB fresh and populated upgrade tests with approved sequencing, exact reference invoice/receipt PDF comparison and browser/owner operational acceptance. Reference PDF blob 897de6ca verified at 396624 bytes; no visual comparison performed. Do not extend scope through unlimited speculative refactors or report static scans as test passes. Fix concrete failures from authorized verification. No tests, build, Prisma validation, live calls, seed, migration, merge or deploy performed. QA2 OPEN pending evidence; no actual server access from this source-edit session.

- **QA2 continuation checkpoint 15 — 2026-12-07 (previous; source only):** Verified branch head 6e562d0c39d85df46c38d161fb5c3c932394d86d before documentation. Compare against checkpoint 14 documentation head 8f9d589d779158cccaafc7aaa94c78e3f56cc6e8: 15 commits, 12 changed files. Eleven commits already present on the branch at resumption (through 74726d9) cover customer/contact parent locks, current recipient filtering, reminder and reply SMTP reservation rechecks, and corresponding fixtures. Do not reimplement those changes. This continuation added 1d58495 (seed preserves existing operator-managed issuer/service-type/package values, skips existing packages and omitted terms, requires active currency for new terms), 1cf2503 (missing raw lock mocks in deletion regressions), 3ef0348 and 6e562d0 (currency partial edit merges against current locked definition under ReadCommitted and test fixtures/assertions). Source-only review confirms contact create/update/delete lock parent and SMTP paths recheck recipient after customer lock, with internal reminder audience policy preserved. Engineering choice: seed is bootstrap, not a catalog reset; existing packages are not silently repopulated. No seed run. Remaining concrete checks: verify seed lock ordering with catalog retirement and existing account role handling; review fixture compatibility across changed methods, especially invoice preflight error assertions, legacy import reused-batch refresh and SMTP fixtures; verify all nine migration SQL/check/FK/trigger combinations on MariaDB, including direct writes and detached history; conditional UI and exact approved PDF visual comparison. Inventory of branch files is available from checkpoint 13; enumeration is not full source acceptance. Do not repeat an unlimited audit of unrelated features. Current release gates remain Plesk-only isolated source validation (scripts/validate-release-source.sh), approved deployment preflight and isolated MariaDB/upgrade rehearsals and owner-directed operational acceptance. No test, typecheck, lint, Prisma validate/generate, build, seed, migration, live data operation, SMTP/IMAP call, merge or deploy performed. Nine QA2 migrations unapplied; QA2 OPEN. No owner decision or Plesk action requested yet. Resume from this note and current GitHub head, read AGENTS.md and current scope, verify exact diff before modifying files; retain owner business deletion policy, historical integrity and deferred JoFotara/AI/external service actions.

- **Checkpoint 15 addendum — final source head `73bb2aac43d78f7b47c753f06ebe8623c273158b`:** Subsequent commits 895499f and 73bb2aa restrict seed ADMIN role creation to newly bootstrapped accounts (existing identities retain their roles, password and status), lock active type and currency parents before creating new packages/prices, and add static bootstrap source-contract checks. These are source changes only; the tests and seed have not been run. The complete delta from checkpoint 14 documentation head is now 17 source/test commits plus interim documentation commits. Seed remains an explicit isolated bootstrap operation, not an approved live deployment step. Cross-module MariaDB lock behavior, source validation and print/browser verification remain unproven.

- **QA2 continuation checkpoint 14 — 2026-12-07 (previous; source only):** Commits 1c75c83 and 487880b. Customer email/phone creation and editing now acquire the same customer row lock as channel removal before writing, including primary-channel reassignment. Update reads the selected channel inside the locked transaction and validates the phone using current stored values; adapted mock fixtures and added lock-order assertion. No new lifecycle/deletion restriction or schema/migration change. This closes a source-level parent/child lock-order gap, not all recipient concurrency: combined-contact writes and final SMTP recipient revalidation still need integrated review. Nine migrations unapplied; no tests, build, validation, live operation, merge or deploy. QA2 OPEN; no owner decision or Plesk action requested.

- **QA2 continuation checkpoint 13 — 2026-12-07 (previous; source only):** 21 source/test commits after checkpoint 12, 18 changed files, source head ddecea2c4a1613997495d59e66b7cecdcc908c65. Import review/approval and reused-batch refresh acquire the shared ADMIN role lock before batch locks; date refresh now locks the batch and reads current untouched rows under ReadCommitted. Single-row deletion uses ReadCommitted. Current operator helper, DSN and Sent administration use role-first authorization locking; seed bootstraps/locks the ADMIN role before master data writes. Queue/recovery of operator replies rechecks locked live mailbox, customer/issuer, thread and recipient; explicit uncertain resend rechecks the original outbox under lock and SMTP acceptance before writing. Both SMTP workers lock/recheck current ADMIN approval at attempt reservation, cancel before transmission if revoked. Direct mailbox provisioning CLI now uses guarded transactional adapter, rechecks issuer, prevents in-place physical identity replacement, checks mailbox conflicts, creates with sending/sync disabled and writes safe audit metadata. Sent baseline rechecks inbound identity after network verification; settings treat a pending Sent epoch as identity history. Added/adapted mock tests, not executed. Engineering choices: CLI credential rotation only for unchanged identity; use CRM Settings for identity changes; role-first serialization; no external requests or data deletion. Retrieved complete Git tree at a018ab6 (927 entries, 799 blobs, not truncated), resolving prior inability to enumerate this branch. Reviewed an additional 15 UI components/routes for specified development terminology and placeholders; this is source screening, not all-state browser acceptance. Reviewed mail/DSN/Sent writers and direct provisioning/seed paths. No schema, migrations or dependencies changed; nine pending migrations. Remaining: full branch-wide source verification not certified by inventory alone; verify all new/changed fixtures and DB constraints, cross-module lock interactions and concurrency on MariaDB, exact reference PDF visual comparison and controlled browser QA. No runtime tests, builds, Prisma validation, seed, migration, SMTP/IMAP calls, merge or deploy. QA2 OPEN. No Plesk action requested at this checkpoint.

- **QA2 continuation checkpoint 12 — 2026-12-07 (previous; source only):** Commits f4ce764, ca0b265, bef783c, 22c0bc6, 8df7446, 1d25c0e, ac86655, 08e9cb1, 8a7c7a5, f626e75, 13c3cc4, f02abb2, 45bb836, f2aa34e, 5bedc21, e33f361, 5010591 and 23a2a96. Subscription create/update locks customer and requested catalog rows, reads current catalog data inside ReadCommitted transaction, rejects stale update timestamp or changed live binding, and explicitly omits customerId on edit even for internal callers. Unchanged historical catalog/price references remain untouched. Legacy approval rechecks active service types and matching active packages after review; locks types/currencies/packages in deterministic order before subscription numbering. Package edit/retirement and service-type retirement use revised dependency lock order. Branding logo upload serializes with issuer retirement. Deferred JoFotara controller stays disabled; renewal-linked direct service submission now explicitly fails closed before reservation/HTTP, so full renewal API semantics are a future activation prerequisite, not current operational scope (§14/§26). Removed standalone Check invoice button and missing-details panel; existing server-side tax/arithmetic/issuer validation retained, failures use actionable messages; removed non-operational transfer placeholder. Reviewed 20 reachable manager/detail components by source, not browser; unused PageHeading descriptions are not rendered. Mock regressions added/updated; not executed. Scope §25 explicitly requires audit trails, snapshots, payment history, threading and numbering integrity; §21 says do not delete necessary backend data. Retain technical evidence/counters/security safeguards, not a blanket exception to owner business-record deletion authority. Verified reference PDF exists at docs/templates/nusrv_invoice_latest_reference.pdf (blob 897de6c; base64 retrievable), but not rendered/comparison not performed; Library filename search yielded no exact reference. No schema/migration/dependency changes. Nine QA2 migrations remain unapplied. Remaining source blockers: exhaustive branch-wide direct writer/conditional-state coverage not proven (connector code search defaults to default branch), integrated cross-module lock-order review not complete; known batch/issuer lock inversion requires review; staff/mail direct writer verification remains sampled. Do not claim QA2 closure from static edits. Remaining authorized-environment gates: full typecheck/lint, Prisma validation/generate, mock tests, isolated MariaDB migration/constraint/concurrency tests, renderer and build, exact reference PDF comparison, controlled browser operational tests; no tests/build/live operation/merge/deploy performed. QA2 OPEN; no Plesk action requested yet.

- **QA2 continuation checkpoint 11 — 2026-12-07 (previous; source only):** Commits 675ed57, 14188c6, 424a621, 39f8ba0, c24cdd7, c2cf685 and 6cf76a7. Catalog package creation, activation and explicit type reassignment lock/recheck the active service type; activation rejects a concurrent changed/detached package binding; unrelated detached-package edits remain allowed. Currency retirement locks its definition before disabling catalog prices. Package term replacement locks requested currencies in sorted order, reads current term flags with FOR UPDATE, refuses new terms in missing/inactive currencies and retains disabled state for existing term keys (including after currency recreation); explicit omission still deletes a term. Package UI omits unchanged type/status/term payloads and labels inactive prices. Added mock regressions for retired/reassigned service types, detached edits, missing currencies and disabled term preservation/removal. Engineering choice: do not implicitly reactivate a disabled price on ordinary editing; an explicit removal and later recreation with a valid currency is possible. No schema, migration or dependency changes. Nine QA2 migrations remain unapplied. Still open: broader subscription/import/catalog writer locking and historical pointer integrity, staff/mail/branding direct writers, deferred API renewal-specific checks (controller remains disabled), internal evidence boundary, conditional UI and PDF reference comparison. Integrated lock-order/deadlock and MariaDB verification required; no tests, typecheck, lint, build, Prisma validation, live operations, merge or deploy. QA2 OPEN; no Plesk user action.

- **QA2 continuation checkpoint 10 — 2026-12-07 (previous; source only):** Commits a4ad81e, 4b71c15, 7ed5700 and 719327c. Manual officialization and READY transition now lock/recheck the exact active live issuer; renewal officialization also locks the customer before subscription/case, checks both historical and live issuer IDs against the accepted cycle, and retains invoice revision/official-key guard. Added mock cases for issuer retirement and renewal customer detachment/reassignment. Reviewed SQL of all eight prior QA2 migrations against relevant schema and sampled direct writers; found legacy direct subscription inserts omitted currencyDefinitionCode, losing the previous currency FK guarantee. Added ninth, unapplied migration 20261207000000_qa2_currency_identity_pin: check identity, pin direct inserts, pin denomination changes; unrelated detached-history edits do not reconnect by themselves. Updated isolated MariaDB fixture to assert stored live currency and reject unknown denomination. Previous eight migrations unchanged. Engineering choice: preserve existing direct-write currency integrity without adding deletion restrictions; new SQL triggers/check and lock ordering require MariaDB/Prisma validation. Deferred API renewal-specific checks still open and controller remains disabled. Remaining: full direct-writer/nullable relation review (including service type, mail, staff and branding), migration execution/constraint validation, integrated lock ordering, internal evidence boundary, conditional UI and reference PDF visual comparison. Nine QA2 migrations unapplied. No tests, typecheck, lint, build, Prisma validation, live operations, merge or deploy. QA2 OPEN; no Plesk user action.

- **QA2 continuation checkpoint 9 — 2026-12-07 (previous; source only):** Commits 9f8e6cf, 3739884, 3c6e9f4 and 9f5df08. Customer creation and explicit issuer reassignment now lock and recheck the requested active issuer inside the write transaction; unrelated edits of detached customers remain possible. Deferred JoFotara submission binds the preflight to the current invoice revision and exact live issuer, locks active issuer then invoice, re-reads the invoice, and refuses missing original connection during uncertain recovery. Controller still explicitly rejects API submission; no integration enabled or external request made. Added mock regressions for issuer retirement/deactivation, detached customer edits, detached invoice issuer and concurrent invoice revision. Discovered deferred API acceptance still lacks renewal-specific official-key/accepted-period checks; keep API disabled and resolve before any future activation. No schema/migration/dependency changes. Engineering choice: issuer-first lock ordering and reject changed revision rather than retrying automatically; integrated lock/deadlock and MariaDB verification pending. Remaining: nullable-pointer/direct-writer and migration constraint review, manual officialization locking/reassignment review, internal evidence boundary, conditional UI and authoritative PDF visual comparison. Eight QA2 migrations unapplied. No tests, lint, typecheck, build, Prisma validation, live operations, merge or deploy. QA2 OPEN; no Plesk user action.

- **QA2 continuation checkpoint 8 — 2026-12-07 (previous; source only):** Commits 656d321, 97f9090, 5e7ef4f and ba58690. Manual invoice creation locks the exact issuer then registered customer before reading buyer binding and allocating numbering; rejects a deleted issuer or a live pointer differing from the requested issuer. Subscription/renewal invoice creation uses an initial locator only, then locks issuer, customer, subscription and (when applicable) renewal case before re-reading business snapshots, duplicate key and accepted period within the transaction. A concurrent reassignment is rejected before numbering; internal reference uses the current issuer code. Added mock regression cases for locking order, missing/detached/mismatched issuer, changed price/buyer snapshots and reassignment. No schema/migration/dependency changes. Engineering choice: issuer-first lock order aligns with issuer retirement; conflicting reassignment requires reload rather than automatic rerouting. Integrated lock-order/deadlock and MariaDB concurrency review still required; the new tests and existing suite have NOT been executed. Remaining from checkpoint 7: customer create/reassignment issuer rechecks, deferred submission issuer checks, nullable pointers/direct writers/migration constraints, conditional UI and reference PDF visual comparison. All eight QA2 migrations unapplied. No typecheck, lint, build, Prisma validation, tests, live data operation, merge or deploy. QA2 OPEN; no Plesk user action.

- **QA2 continuation checkpoint 7 — 2026-12-07 (previous; source only):** Commits 0e9de49, ef9aa70, fa29861 and 91d176f on work/r6-qa1-remediation. SMTP attempt reservation locks/rechecks the exact live mailbox; temporary disable/change defers dispatch, deleted identity cannot fall back, and operator replies recheck customer/issuer binding. Legacy import review/approval locks parent batch and active issuer, checks reused customer binding, and updates batch status atomically with approval. Invoice UI removes obsolete individual restriction, redundant copy and ineffective print options; detached issuer cannot initiate issuance in detail view. Added draft/final markup parity assertions excluding official identifiers and QR; visual PDF parity remains unverified. Replaced legacy Phase 0 shell with current dashboard; removed daily hold metric, retained automation-only hold; collapsed advanced JSON and shortened UI copy. Regression fixtures updated, not executed. Engineering decisions: temporary mailbox change defers rather than cancels; advanced settings collapsed, required identity/status/error checks retained. Existing deletion safeguards not new owner-approved exceptions. Remaining: nullable-pointer/direct-writer and migration constraint review, invoice creation/reassignment concurrency and deferred submission issuer checks, remaining conditional UI review and reference PDF visual comparison (binary inaccessible through available repository retrieval). No schema changes this checkpoint. All eight QA2 migrations unapplied. No tests, typecheck, lint, build, Prisma validation, live data operation, merge or deploy. QA2 OPEN; no Plesk user action.

- **QA2 continuation checkpoint 6 — 2026-12-06 (previous; source only):** Commits ae9d979, 00531ac, 9fa9020 and bfe8ebe on work/r6-qa1-remediation. Billing Entity deletion now detaches customer/invoice live pointers while preserving original issuer identity, customer codes, historical legal/branding snapshots, numbering maxima and independent subscription/invoice/receipt records. Affected ready import rows return to review and issuer pointers detach; approval/new invoices/new reminders require an existing active issuer. Explicit customer reassignment remains possible; no automatic reassignment. Issuer deletion also locally retires issuer-owned mailbox and JoFotara configurations in the same transaction, with safe audit fields and no external action. Mailbox deletion now detaches historical thread/message/operator reply/evidence checkpoint/provider binding/DSN pointers, archives labels/cursor details, disables synchronization and retires bindings, cancels safely queued work, deletes local credentials and health records, retains evidence IDs and blocks implicit sender fallback. Historical threads remain pinned to deleted identity and cannot send through a substitute. SMTP attempt boundaries recheck locked live configuration; late SMTP/IMAP health callbacks serialize with retirement and safely no-op after deletion. Three new source migrations 20261206008000, 20261206009000 and 20261206010000 add live pointers/backfill, identity checks and insert pins; previous migrations unchanged. Updated mock regression specs, not executed. QA2-02 business-record source coverage now includes issuer and mailbox history, subject to integrated review and runtime verification. Pending/unknown external invoice submissions and processing send leases remain protected; JOD, current/last ADMIN, reauthentication and internal audit/numbering/evidence boundary remain explicit engineering safeguards, not blanket owner-approved exceptions. Automatic removal of issuer-owned configuration records and retention of historical pinned threads are engineering choices. Remaining: integrated cross-module source review (including nullable relations, direct writers, migration constraints/triggers and race behavior), final UI conditional audit, explicit internal integrity boundary, authoritative invoice PDF visual comparison. No test, Prisma validation, typecheck, lint, build, migration execution or live data operation performed. All eight QA2 migrations (20261206003000–20261206010000) are unapplied. QA2 remains OPEN; no merge, Pull or Deploy; no Plesk user action yet.

- **QA2 continuation checkpoint 5 — 2026-12-06 (previous; source only):** Commits 671c684, be26604 and bd5b11a on work/r6-qa1-remediation. QA2-02: service type ADMIN physical deletion detaches existing subscription and package FKs in a transaction, snapshots the original name, retains contract prices/dates/package history, disables detached packages, updates renewal/manual reminder/invoice/dashboard/customer/subscription views with historical fallback. Explicit reassignment requires a valid type; explicit direct null type rejected; unrelated edits remain possible. Migration 20261206007000 adds nullable service-type references and name snapshots; no old migration changed. Issuer-numbering restriction removed for otherwise independent issuer: archive high-water marks in audit under separate normalized customer prefix and issuer code, restore maxima (including yearly invoice sequences and bigint invoiceCounter) on explicit creation, fail closed on malformed archive. Customer/invoice/issuer-specific configuration/import FK guards still remain, so Billing Entities NOT fully complete. Mail deletion for an otherwise independent, non-operating mailbox now records an issuer-scope tombstone instead of blocking when GLOBAL exists; resolver fails closed if no replacement dedicated configuration, even for legacy callers; active and historical mailbox/cursor FK guards still remain, so Mail Configurations NOT fully complete. Seed skips deleted catalog/issuer codes and historical currency terms; prevents restoring a deleted bootstrap staff account and does not automatically reactivate an existing disabled account. Added source regression specs for archived counters, routing, type edits and an isolated disposable *_test MariaDB integration for service/currency deletion. No tests, build, typecheck, lint, Prisma validation, migration execution or live data operations performed. All five QA2 migrations (20261206003000 through 20261206007000) remain unapplied. Decisions to detach/disable catalog dependencies and preserve audit high-water marks are engineering choices, not additional owner-approved policy. Remaining coding: issuer dependency detachment including immutable invoice/branding snapshots and customer reassignment, mailbox-history identity separation including exact dedup/worker safety, internal evidence/security boundary, final integrated source/conditional UI review and exact invoice PDF comparison. Existing safeguards are not blanket owner-approved exceptions. QA2 stays OPEN. No merge or deployment; no user action on Plesk until remaining source work is complete.

- **QA2 continuation checkpoint 4 — 2026-12-06 (previous; source only):** Commits abc3c9f, 26c7e2e, b738f34, 902ec8a and cd681ec on work/r6-qa1-remediation. QA2-02: Action Queue now has ADMIN local delete for delivery failure follow-ups and unverified reports, using transactional current actor/session checks and exact audit-backed evidence identities; uncertain sends use existing outbox deletion. Re-observed deleted evidence is suppressed; conflicting source bytes/identity remain reviewable; no external mailbox action. Reminder-template deletion detaches and disables referencing rules, cancels safe queued work, retains historical messages and rejects an active attempt. Seed skips deleted renewal defaults. JoFotara completed-submission history retains scalar original connection IDs and snapshots after credential deletion; pending/unknown submission recovery remains guarded and no fallback connection is selected. Staff authentication account deletion no longer requires deletion of historical attribution: original actor IDs retained and import uploader names snapshotted, operational creation paths recheck/lock a current ADMIN; own/last-ADMIN and reauthentication protections remain, safe pending sends cancelled and active sends guarded. Non-JOD currency definition deletion now uses nullable current-rate relation; original currency, price and recorded rate/equivalent remain unchanged, matching active package terms are disabled rather than erased, current equivalent becomes unavailable, and unrelated UI edits omit unchanged price/currency. Recreating a currency does not silently reconnect old subscriptions; explicit price/currency update restores a valid current link. JOD base definition remains protected. Four new unapplied migrations 20261206003000 through 20261206006000 (nullable template, historical JoFotara identity, historical staff identity, currency history). Existing migration history untouched. Added/updated regression coverage, but no execution, Prisma validation, build, typecheck, lint, live data operation or deployment. Engineering safeguards and detach/disable choices are not new owner-approved policy. Open: service-type dependencies, issuer/customer/invoice numbering and import/config dependencies, historical mailbox identities and safe routing after deletion, scope of internal evidence/security records, final UI conditional review and exact approved invoice PDF parity (reference binary inaccessible). Verify all migration SQL/indexes, all direct subscription writers/fixtures, package term selection, session/role and worker locking and audit tombstones in authorized Plesk-only isolated testing. QA2 remains OPEN; no merge, Pull or Deploy authorized.

- **QA2 continuation checkpoint 3 — 2026-12-06 (previous; source only):** Commits 95003fb, dc7b371, 350a1ac, 895e953 and 39a582d on work/r6-qa1-remediation. QA2-02: added ADMIN physical deletion of renewal cases, communication threads, messages and their selected sending records, including separate renewal/operator outbox DELETE endpoints. Renewal deletion detaches independent invoices (clears renewal link/key and advances invoice revision), retains actual subscription dates and records a durable audit marker keyed by subscription+due date; scheduled/manual enrollment and reconciliation exclude that deleted cycle, while a different due date remains eligible. Message deletion records exact IMAP identity; ingestion treats the same identity as handled without correlation or AI enqueue. Thread/message deletion now removes linked selected outbox rows and dependent classifications, preserves separate immutable SMTP/audit evidence; independent outbox deletion leaves canonical EmailMessage. Durable hashed request/resend markers prevent replay of deleted outbound identities; automatic/manual renewal and human reply queue paths consult them. Customer/subscription cascade uses the same locked outbox helper. Temporary PROCESSING lease guard remains to avoid erasing an active SMTP attempt; no lifecycle status/reason requirement for completed business records. Reminder/notification rule deletion now cancels safely queued messages, detaches retained historical outbox rows, preserves uncertain evidence; template required FK and explicit seed resurrection remain unresolved. Added/updated regression tests for cycle suppression, IMAP identity, outbox tombstones, roles and UI contracts; NOT executed. Source only, no migration/schema/dependency changes, no live operations. Remaining: required master-data FK/counter/issuer/mailbox/staff attribution constraints, referenced templates, seed behavior, Action Queue DSN task/review deletion/retention, final UI/conditional review, exact approved PDF reference parity (public raw retrieval failed). New locking/idempotency semantics require full mock and real MariaDB concurrency verification before any rollout. Do not claim tests passed or QA2 closed. No merge, Pull or Deploy authorized.

- **QA2 continuation checkpoint 2 — 2026-12-06 (latest; source only):** On work/r6-qa1-remediation, commits 6453294, 1c29d21, 95cbac2, 4e4ee32 change 20 source/test files. Added ADMIN deletion for independent staff accounts (existing current-password/MFA/session/rate-limit security retained), reminder rules, reminder templates, notification rules and individual legacy-import rows. Removed the former approved/live-linked import-batch status gate; deletion of a batch or row detaches local import links, preserves live customers/subscriptions and their source references/approval audits; original source-row count remains unchanged for individual deletion. Removed mandatory batch confirmation; duplicate review is still necessary before reimporting and approving a deleted workbook. Staff own/last-admin protection and required historical user references remain; referenced reminder/notification rules and templates remain protected by current FK/communication history, and seeded rules/templates can be recreated by an explicit seed run. These are structural/security limitations, NOT owner-approved exceptions to the longstanding unrestricted ADMIN deletion rule. QA2-03: fixed personal draft/official QR space parity (34mm empty region, no artificial image/number), restored company phone label, removed unused draft-banner CSS, added renderer/static contracts. Latest reference PDF not visually accessible; public raw URL and Library search were unsuccessful; exact browser/PDF layout parity remains unverified. QA2-06: simplified renewal refresh/evaluation labels, import statuses and checksum display, manual official status labels, moved optional UUID to additional details, hid Action Queue technical IDs/UID/checksum under Advanced; preserved actionable mail safety messages and advanced hold-policy configuration. New tests authored but NOT run. No schema/migration/dependency changes, no build/typecheck/lint, no live data operations or deployment. QA2-02 is still open: required relationships/counters for service types, currencies, issuers, mailboxes and JoFotara; staff attribution; rule history; renewal-case regeneration and mail evidence/deduplication, outboxes, action-queue and audit ledger need a coherent dependency/retention design rather than blanket cascades. See docs/QA2_DELETION_COVERAGE.md for exact remaining categories and release gates. QA2-03 and QA2-06 remain open for visual and conditional/runtime verification. Prior QA1 test results do not certify QA2. Do not deploy or merge without owner authorization.

- **QA2 continuation checkpoint — 2026-12-06 (latest; source only, owner authorized continuation):** Commits 2ba3d62, 53cde2c, 471ea1d, 9ece519, 1a5d073, 9c2211d, aafc81d, d4f6d2c extend the previous QA2 checkpoint. Added 11 ADMIN local DELETE routes and UI actions: technical connections/mappings, service packages/types, currencies, customer email/phone/combined contacts, billing entities, JoFotara connections and mail configurations. Transactions and audit added; technical connection deletion removes local mappings only; package deletion detaches subscriptions and preserves snapshots, removing package terms; address deletion clears matching legacy combined-contact/scalar fallback to avoid resurrecting deleted recipients; combined contact deletion preserves independently stored normalized channels. No external provider actions. **Engineering safeguards, not new owner-approved policy:** required service-type references must first be reassigned; JOD base currency and currencies used in subscriptions/package prices remain protected; issuer deletion restricted by customers, invoices, configurations, import references and allocated numbering history; JoFotara connections with invoice/submission references protected; mail configuration deletion protected by active send/sync, history/cursors and unsafe fallback from issuer-specific to enabled GLOBAL mailbox. These exceptions need reconciliation against owner unrestricted ADMIN deletion rule; QA2-02 is not blanket complete. Staff accounts, remaining workflow/configuration and audit/history retention actions still require explicit source review against approved scope. Added deletion regression and UI contract tests (not executed). QA2-03: company invoice table column proportions normalized to 100%, totals width aligned to HTML reference, bank labels refined and obsolete draft-dependent spacing removed; financial rows and genuine reconciliation information retained. Latest authoritative reference PDF could not be visually inspected in this environment; exact company/individual print matching not verified. QA2-06: refined mail status/activity, invoice-check errors, receipt messages and JoFotara field names; meaningful safety/status information retained. Exhaustive conditional UI/API error and print review remains open. No Prisma schema, migration or dependency changes; no tests, typecheck, lint, build or live database operations run; prior QA1 PASS does not validate QA2. No Pull/Deploy, merge to main or runtime changes authorized or performed. QA2 remains open; reconcile safeguards and complete source review before owner-authorized Plesk validation and QA3.

- **QA2 source remediation checkpoint — 2026-12-06 (current, owner authorized implementation):** Owner ended collection-only mode and authorized source changes; no deployment/data deletion authorized. Source commits b5206da, a6f1d6e, 40e766c, 628c63f, 203a395, f32e46a on work/r6-qa1-remediation. QA2-01: simplified invoice detail, collapsed Print Settings, removed ISO country/profile controls from manual UI, hid empty historical submissions, shortened invoice checks to failures, populated editable official totals from saved draft. Explicit tax and arithmetic verification remain; no fabricated default tax or official profile. QA2-02: ADMIN DELETE invoice endpoint and list/detail buttons for all states, no reason/confirmation; transaction locks invoice, removes dependent receipt revisions/receipts/payments/QR corrections/submissions then invoice (line cascade), records audit; no external actions. Customer/subscription deletion no longer blocked by financial history or active renewal cases; detach independent invoice/line source links and clear obsolete draft/renewal keys, retain invoice snapshots for separately selected deletion; existing related renewal/outbox deletion maintained. Added permanent payment+receipt deletion, no reason, transaction and audit; standalone payment deletion does not alter renewal. Single customer/subscription delete confirmation removed; bulk customer confirmation retained as separate mass action. Other configuration/master-data deletion and any remaining restrictions still need review, not blanket-complete. QA2-03: remove draft banner/footer, internal reference and Not issued from both print variants; use consistent required issuer visibility; missing line tax rendered blank, never fabricated QR or official number. Status retained as CRM subtitle. Updated scope section 15 because written prior scope explicitly required draft marking; latest owner instruction prevails. Exact pixel/layout match to latest reference PDF not visually validated; HTML reference inspected, visual comparison still required. QA2-04: removed Official Invoice Profile from manual UI and save payload; existing optional DTO/legacy persisted fields and deferred mapper retained (manual preflight already did not require profile). QA2-05: removed Hold/Release creation UI, filters/summary and detail controls, retained OD-6 automation-only internal backend/history and maintenance flags; reminders, replies and bookkeeping actions retained. Customer inactive text clarified CRM-only, not server suspension. QA2-06: common PageHeading no longer renders development eyebrow/general description, explicit invoice status subtitle retained; targeted source scan of all 40 web components, cleaned additional visible deferred/snapshot labels; exhaustive runtime conditional/error/page/print audit not complete. Added invoice deletion, payment deletion, parent deletion and UI contract tests, updated outdated draft/no-delete contract assertions. No schema/dependency changes. No source test, typecheck, lint, build, MariaDB integration or visual proof run since edits (Plesk-only rule). Prior 1612 PASS applies to QA1 build only. Do not declare QA2 complete or deploy until outstanding code review, tests and owner-authorized deployment.

- **QA2-06 — Global UI content audit / removal of development terminology (2026-12-06, owner observation, open):** Renewal operations screenshot displays PHASE 2 and implementation-oriented copy ("driven by renewal cases, not a raw subscription list"). Owner rejects irrelevant text and requests review of the entire CRM. Audit all routes, shared shell, components, dialogs, tables, forms, empty states, help text, labels, notifications, errors and print/PDF outputs for development phase labels (PHASE 1/2 etc.), internal implementation jargon, redundant descriptions, deferred integration references and non-operational placeholders. Replace with concise business-facing terminology or remove entirely when no operational purpose. Preserve actionable validation, genuine safety/status information, and necessary instructions; do not indiscriminately hide meaningful errors. Example: heading Renewals; remove Phase 2 and developer-oriented paragraph; retain concise Refresh Renewals explanation only if useful. Verify every route and relevant conditional state, not just the reported page. Collect only; no code changes or full UI audit performed yet.

- **R6 QA2 owner operational observations — 2026-12-06 (open; collection only):** Owner is inspecting the deployed UI; no QA2 fixes implemented or acceptance inferred. QA2-01: Simplify invoice detail/manual recording; unnecessary preflight, print visibility and deferred JoFotara details must not obstruct daily ADMIN workflow. QA2-02: Restore owner-stated original unrestricted ADMIN deletion rule across CRM, including final invoices, receipts, subscriptions and customers, with no mandatory reason or state restrictions. Explicit permanent local invoice Delete action beside Open in list, not cancellation/soft deletion; review dependencies transactionally, avoid orphaned records, keep automatic audit, never imply deletion in external accounting/JoFotara. Owner states this was original scope, not a new feature; reconcile against prior scope/retention decisions before implementation, do not silently reinterpret. QA2-03: Match approved original company/individual invoice print references; remove draft watermark, internal CRM reference and Not issued placeholder from print/PDF; draft visual matches final with official number and QR absent until recorded; lifecycle status stays in CRM. QA2-04: Remove Official Invoice Profile selection and its requirement from manual recording; no hidden default; preserve historical data and deferred integration separation. QA2-05: Review every renewal/subscription action, especially Hold/Release Hold in list and detail (actual components renewal-cases-manager.tsx and renewal-case-detail.tsx call internal holds endpoints, require reason; not server suspension). Owner questions necessity because CRM does not activate, suspend, terminate or otherwise manage hosting services. Proposed remove Hold from daily actions and review filters, detail UI, backend semantics and existing holds; OD-6 previously approved automation-only hold, manual sends bypass, so review applicability without silently deleting historical state or disabling unrelated maintenance controls. Keep View, manual reminder and genuine customer reply/renewal bookkeeping; review eligibility per status and avoid external service actions. Collect only; implementation later. Service health, live provider acceptance, browser and live isolated DB tests not formally evidenced.

- **R6 QA1 Plesk post-migration status PASS — 2026-12-06 (current):** Owner reported prisma migrate status against crm_nusrv at 127.0.0.1:3306: 33 migrations found, Database schema is up to date. This confirms migration history current after successful deploy of the three R6 migrations. Not a live DB regression or independent schema drift/recovery verification. Next verify runtime DB target and mail maintenance flags, restart API/worker/web under mail maintenance, confirm service health and login, configure issuer-specific mailboxes before controlled mail activation and QA2. Backup/recovery, actual service state, loaded environment and live MariaDB/browser tests remain unconfirmed. No source change, migration, rebuild or Pull/Deploy required.

- **R6 QA1 Plesk migration application PASS — 2026-12-06 (current):** Owner reported Prisma migrate status against crm_nusrv at 127.0.0.1:3306 showed 33 migrations, exactly three pending R6 migrations, exit 1 expected for pending state. Owner subsequently reported npm run db:migrate:deploy succeeded and applied 20261206000000_r6_reminder_cc, 20261206001000_r6_staff_security, 20261206002000_r6_mail_worker_observation. All migrations successfully applied per CLI. Post-deploy migrate status, runtime database identity, backup/recovery, stopped services, actual loaded mail maintenance flags and health still not independently confirmed. Next verify migrate status current, confirm runtime target matches and mail maintenance true/P2 flags false, start API and web, verify health and login, then controlled worker startup and issuer-specific mailbox configuration before lifting mail maintenance. No destructive DB fixtures against application schema. Live MariaDB/browser acceptance, QA2 and separately authorized test-data cleanup remain pending. Docs-only checkpoint; no Pull/Deploy or rebuild necessary.

- **R6 QA1 Plesk final source/build PASS — 2026-12-06 (current):** Owner reported final npm run typecheck and npm run lint PASS across API/Web/Shared, no errors or warnings. npm run build PASS for Nest, Next.js 16.4.6 (Turbopack, .env.production, 20/20 static pages), Shared. Together with prior Prisma generate/validate, 1485/1485 Jest, 127/127 standalone and both renderer checks, executed source validation passed. No browser/live MariaDB test acceptance. Exact deployed Git SHA not independently verified. Next read-only preflight: verify API/worker/web stopped, identify DATABASE_URL target from actual systemd EnvironmentFiles without exposing credentials, compare Prisma CLI target, check migration status (expected three R6 pending, 30 previous applied), and verify backup/recovery before applying migrations. Maintain mail freeze and P2 flags false for controlled startup; legacy GLOBAL mailbox requires issuer-specific configuration before sending. No migration, restart, mail activation, cleanup or QA2 accepted yet. Owner authorized existing Plesk application path; no isolated source checkout required. Docs-only checkpoint, no Pull/Deploy required.

- **R6 QA1 Plesk standalone and renderer PASS — 2026-12-06 (current):** Owner supplied TAP from all 30 standalone files: 127/127 passed, zero failures/cancelled/skipped/todo, 1412.335005 ms. Both payment receipt renderer (effective revision, legal snapshot, void guard, escaping) and invoice branding renderer (NUSRV/Future/individual/no-logo/hidden-fields/legal-fields/historical snapshot, seven cases) PASS. Combined automated count 1612 (1485 Jest + 127 standalone), renderer checks separate. No live MariaDB or actual browser acceptance. Next confirm final typecheck and lint after last correction, then npm run build on existing Plesk checkout; report output. Prior Prisma generate/validate PASS. No dependency/schema changes since these checks; no Pull/Deploy needed for this docs-only checkpoint. Keep services stopped pending source build and verified DB target, recovery/backup and migration status, then apply three R6 migrations under maintenance and controlled startup. No migrations or service restart reported in current validation round.

- **R6 QA1 Plesk regression PASS — 2026-12-06 (current):** Owner reported sanitized non-live/non-browser API Jest JSON success=true, 170/170 suites and 1485/1485 tests passed, zero failures/pending, wasInterrupted=false, following resend fixture correction a18989e. This supersedes the earlier three test failures; latest typecheck/lint reruns not separately reported. Prisma generate and validate previously reported PASS. Next run all 30 standalone Node contracts with sanitized mock environment, both invoice/payment renderer checks, confirm final typecheck/lint, then production build. Browser and live MariaDB excluded from Jest and remain unverified; no migrations, service restart or operational acceptance reported. Keep services stopped, verify recovery and runtime DB target before applying three additive R6 migrations. Docs-only checkpoint, no Pull/Deploy necessary for next checks.

- **R6 QA1 Plesk regression checkpoint — 2026-12-06 (current):** Owner reported Prisma validate PASS and sanitized non-live, non-browser API Jest: 169/170 suites, 1482/1485 tests passed, 3 failures in resend-attempt-guard.spec.ts, 129.187 seconds, exit 1. All other suites passed. Latest typecheck/lint rerun after 2552d3e not separately reported. Verified failing direct private-method fixture omitted customer.billingEntityId and renewalCase.dueDate required by the new current-cycle lock. Fixed in a18989ec98266a00cb4e62188162c0de23ac7e8b: provide current cycle snapshot, distinguish current-cycle lock from original-outbox lock, assert expected ordering for renewal versus operator reply and retain no-other-outbox-lock assertion for first send. No production logic, schema, dependency or assertion weakening. Next Pull/Deploy R6, rerun typecheck/lint and sanitized full non-live/non-browser API regression; expect 170 suites/1485 tests, not certified until run. Then standalone contracts, both renderers, build, migration/backup/runtime gates. Browser/live MariaDB suites remain excluded and unverified. Keep services stopped; no migration or cleanup yet.

- **R6 QA1 Plesk lint follow-up — 2026-12-06 (current):** Owner reported full workspace typecheck PASS (API, Web, Shared) after 004e1fa. Lint exit 1: API reminder-state.ts line 42 no-case-declarations; Web access-overview.tsx line 76 Next.js internal navigation warning; Shared no diagnostics. Fixed both in 2552d3e29f222e00f1aadfc294e3f9fe6c0f5497: block-scope DELIVERED case without changing reminder logic; use Next router.replace('/login') and refresh after logout, clearing the one-time credential result. No schema/dependency changes or lint suppression. Next Pull/Deploy same R6 branch; rerun typecheck and lint, then Prisma validate and isolated mock regression after successful results. Last typecheck PASS predates this two-file correction. No test/build/migration execution yet. Keep services stopped; no npm ci or regeneration required if artifacts preserved.

- **R6 QA1 Plesk typecheck follow-up — 2026-12-06 (current):** Owner reran typecheck after d482d3d syntax repair. Prior syntax diagnostics no longer reported; Web/Shared no diagnostics, API still exit 2. Three affected files: auth-rate-limit.spec.ts (private client intersection reduced to never), mail-inbound-ingest.service.spec.ts (fixture lacks index signature), renewal-cases.service.ts (readonly orderBy tuple incompatible with Prisma include, cascading relation inference errors and possibly undefined summary). Fixed in 004e1fa3b288331b86f8168fd8ebe2feae4c83f8: separate fixture Object.assign from service typing; declare fixture's dynamic keys as Record<string, unknown>; validate exact include using satisfies Prisma.RenewalCaseInclude rather than deep as const; explicit summary presence guard. No relaxed compiler rules, schema/dependency changes, or removed assertions. Next Pull/Deploy same R6 branch and rerun typecheck, then lint if PASS. Compiler verification of correction pending. Keep services stopped; no migration, test/build or runtime acceptance yet. No repeat npm ci or Prisma generation necessary if existing artifacts intact.

- **R6 QA1 Plesk source validation — 2026-12-06 (current):** Owner explicitly chose the existing test application path on Plesk rather than a separate validation checkout. Owner reported npm ci PASS (1078 packages, 38s), Prisma generate PASS (7.10.1, 1.72s), Web and Shared typecheck with no diagnostics, API typecheck exit 2 with 19 syntax diagnostics confined to test/auth-browser.integration.spec.ts. Root cause verified in source: earlier replacement corrupted the React hydration wait template literal and appended a duplicated 161-line tail. Fixed in d482d3d33d9497773238055dd0c0a8da06bd8c30 by restoring correct expression including enabled submit check and removing duplicate tail. No production logic, schema, or dependencies changed in this fix. Next owner Pull/Deploy same R6 branch and rerun npm run typecheck, then lint only if typecheck passes. No npm ci or db:generate needed if installed artifacts preserved. Syntax repair not yet verified by compiler; further semantic errors may emerge. No reported lint/tests/build/migration execution yet; actual service stop/loaded runtime and deployed SHA not independently confirmed. Keep services stopped until successful source checks, migration/backup and controlled restart gates. All three R6 migrations unapplied as far as reported. Do not run live DB fixtures on application schema.

- **R6 QA1 — 2026-12-06 SMTP boundary and validation-contract checkpoint (current):** Source head before documentation: ff534ce67fd3cb04bebe1235dbfb50a7f790bd4a. Owner authorized ongoing direct source implementation on `work/r6-qa1-remediation` without intermediate approvals. Commit 6929791 fences the persisted SMTP attempt with a locked current subscription/customer/issuer/date check; if eligibility or workflow CAS changes before the attempt, cancels only an owned row with audit, no SMTP call or fabricated attempt. The current-active-cycle guard also applies to queued internal renewal notifications. Commit ff534ce preserves real in-flight SMTP acceptance even if the cycle becomes historical; only an unchanged active cycle may advance to Awaiting Customer. This is a local transaction boundary, not an atomic transaction with the external SMTP server. Commit 107f8ac corrects simulated concurrent-owner rollback and stale recipient fixture, rejects malformed rate-limit counter values, adds offline guard/counter and R6 additive migration contracts. Reviewed outbound resolver calls in reminder dispatch and operator reply service/worker: those inspected use strict issuer resolution; legacy resolver default remains for compatibility, not a universal proof of every repository call site. No tests executed, no compile/lint/generated-client/build, no real Redis/SMTP/MariaDB operations, no deployment or merge. All three R6 migrations remain unapplied. Next validation must cover exact pinned head, full source and regression tests on Plesk, disposable database suites after deployment per owner sequencing, real mailbox/alias and security acceptance; residual historical fixture compatibility not certified. BUG-004 closed; QA-001/002 and QA2 acceptance pending; TASK-001 separately authorized post-QA cleanup. No owner action requested at this checkpoint.

- **R6 QA1 — 2026-12-06 integrated source review checkpoint (current):** Source head before documentation: 33957d790f02efe592c0ab18842b6d172b30105c. Owner authorized continued direct source work on `work/r6-qa1-remediation` without per-change approval. Commit 55e93b0 locks and rechecks active/current subscription cycles during daily case enrollment and manual reminder approval, rejects outdated preparation/resend and cancels obsolete queued reminders; historical decisions/rows preserved. Commit e206497 adds current-cycle reconciliation locking, explicit Historical cycle UI and no new reminder preparation/send for obsolete cycles, plus worker/reconciliation/requester visibility fixtures. Commit a83f260 conditionally applies failed-login writes against the original active account/password hash, resets expired lockout window, checks mandatory password change on access/refresh, rechecks session/account under staff reauthentication, and adds auth/MFA/recovery/browser regression fixtures. Commit 33957d7 updates three legacy MariaDB suites (phase3b/c/e) to use issuer-scoped operational mailboxes and approved human sending, safe pre-SMTP retry evidence/backoff, stale PROCESSING quarantine, historical GLOBAL pin preservation without sending, exact approved recipient and valid inbound human review. These replace obsolete expectations, not demonstrated test passes. Existing source checkout/build constraint remains: connector edits only; no full local checkout, generated client, compile, lint, test, migration application, build, merge, deployment, runtime changes, live mail or cleanup. All three R6 migrations unapplied. Remaining source gate: integrated fixture and contract consistency (including residual historical AI/phase3 fixture assumptions, all callers of mailbox resolution, security/Redis real behavior), followed by isolated Plesk validation of exact commit and review of failures before deployment. Do not declare source or QA2 accepted. BUG-004 remains operationally closed; QA-001/002 operational acceptance and TASK-001 separately authorized cleanup remain open. No owner action requested in this checkpoint.

- **R6 QA1 — 2026-12-06 follow-up checkpoint (current; supersedes prior source checkpoint):** Owner authorized continued implementation directly on `work/r6-qa1-remediation`; no per-change approval. Source head 3558e611fac6dd523e357e3e88e5a1ed698c2f6f. QA-002 strict issuer routing implemented for renewal reminder/internal notification and operator reply dispatch: missing/disabled issuer mailbox or pinned GLOBAL/foreign issuer defers; GLOBAL inbound preserved for human review, not automatically attributed; operational mailbox address conflicts blocked; historical mailbox identity locked after use or cursor baseline, credentials may rotate. Commits 265e251 and 29537d5. This intentionally supersedes prior GLOBAL fallback for these paths; old GLOBAL threads are preserved, not automatically rebound. Real provider aliases/forwarding and any historical transition require reviewed verification. UX-004 independent mail worker cycle observation (434e7e7), new migration 20261206002000_r6_mail_worker_observation; reported cycle is not proof of SMTP acceptance or actual delivery. UX-005 exact latest reminder Message-ID references and synchronous UI action guard (3558e61); reply without verifiable reference remains separately visible in case/unread history, not green for that reminder. Six affected mail regression fixture files adapted (d927b28), not executed. All three R6 migrations unapplied. No local complete checkout, compile, lint, tests, migration rehearsal, build, merge, deploy, runtime change, live mail or cleanup. Remaining: integrated regression fixture compatibility (including renewal reconciliation/date corrections, mail correlation/concurrency and staff/auth), generated Prisma client/typecheck/lint and Plesk isolated database/build/test validation; QA-001 live two-company acceptance, QA-002 real alias/isolation/cursor acceptance and QA2 remain open. Existing global resolver default is legacy compatibility only, not authorized for issuer dispatch; inspect all call sites during integrated validation. Before activation, both company-specific mailboxes must be correctly configured and conflicting GLOBAL operation disabled; existing queued-before-cutover messages require review, no automatic replay. BUG-004 remains operationally closed; TASK-001 deferred until QA2 acceptance and separate cleanup authorization. Do not release branch or declare QA2 ready.

- **R6 QA1 — development checkpoint, 2026-12-06 (current; supersedes earlier source-push pause):** Owner explicitly authorized ongoing direct implementation without intermediate approvals. Active remediation branch: `work/r6-qa1-remediation`, based on `work/p1-chatgpt-recovery` (395a692). Source head before this documentation update: 50b76b1ff12a09fa7ae6367a333cff48229dbe5a. Implemented source candidates for BUG-001/002/003, UX-001/002/003, FEAT-001, UX-004/005, SEC-001 and FEAT-002; partial QA-002 issuer isolation. See detailed register below. New migrations: 20261206000000_r6_reminder_cc and 20261206001000_r6_staff_security. Neither applied. Existing GLOBAL fallback and historical pins intentionally preserved pending compatible isolation review. No deployment, merge, runtime/config mutation, live mail, cleanup, compile, lint, build or tests performed. No complete local checkout; source edits through GitHub connector. Existing fixture adaptation, static integration review, dependency/generated-client checks, database rehearsals, cross-issuer verification and security regression remain open. Do not declare QA1 fixes accepted or QA2 ready. Production release remains gated; source changes on independent branch authorized without repeated approval. BUG-004 operationally closed. TASK-001 deferred until QA2 acceptance and separate cleanup authorization.

- **2026-12-03 — R6 QA1 consolidated correction work started (current).** Local review-only source candidates now include case-only renewal reconciliation/Refresh Renewals (BUG-001/UX-001) and partial issuer-scoped inbound/outbound mail isolation (QA-002), in addition to initial settings/recipient candidates. See latest [HANDOFF.md](HANDOFF.md) and [QA register](docs/OPERATIONAL_QA_REGISTER.md). Patch syntax parsed; no full checkout/apply verification, typecheck/lint, tests or build. Source branch remains unchanged; direct checkout unavailable, source push/review gate preserved. Remaining implementation, policy decisions, integration and Plesk validation are open. No deployment, data cleanup or live operation; QA cycle 2 not yet ready.

- **2026-12-03 — R6 operational QA cycle 1 complete; consolidated corrections authorized (current).** Owner and accountant will perform the second operational cycle after complete reviewed implementation and validation. See [operational QA register](docs/OPERATIONAL_QA_REGISTER.md) and [HANDOFF.md](HANDOFF.md) for ordered scope and evidence. BUG-004 closed after real SMTP acceptance and receipt; one inbound reply scenario passed; 14 register items remain including verification and final cleanup. Initial local review-only draft patches for UX-002, BUG-002/003 and partial UX-003 are unvalidated and not committed to the source branch. Integrated implementation and Plesk validation remain pending. No source push/deploy or production data changes authorized by this checkpoint. Preserve owner review before source publication, human-only sending/decisions, ADMIN policy, and defer cleanup until operational acceptance.

- **2026-12-01 — R5.1 source closure / R6 validation handoff (current).** Read [HANDOFF.md](HANDOFF.md) first; it supersedes inconsistent historical status below. The owner approved the separate personal invoice layout and narrowed SmarterMail to the sending/receiving mailbox. R1–R5.1 implementation and targeted 29-section/OD review recorded; DSN request and additional release guards implemented (037463e, dc18fda, 0578cd2). No privileged provider adapter or automated authenticated delivery assertion; raw reports remain review-only, not automatically linked to each attempt. The next permitted activity is isolated source validation on Plesk, not production release. No current-head typecheck, lint, build, tests, browser/print, database or real SmarterMail verification. Legacy regression and all R6 acceptance checks remain open. No main merge, deployment, production mutation, migrations or live mail in this pass. See [roadmap](docs/REMAINING_IMPLEMENTATION_ROADMAP.md), [audit](docs/R5_1_FINAL_SOURCE_CLOSURE_AUDIT.md) and [runbook](docs/deployment/RECOVERY_PLESK_VALIDATION_RUNBOOK.md).

- **Plesk preparation — nested subscriptions, contacts and settings dialogs (2026-11-25).** Subscription save now retains the actual saved record and parent context in both the Customers and Subscriptions workflows; a saved customer editor also opens a nested subscription dialog without navigating away. Email/phone records, legacy contact creation, mailbox configuration and deferred AI settings retain visible success, guarded submission and explicit Close. Form revisions clear uncontrolled secret/replacement fields. Source review only; real Next/React, browser and workspace checks remain pending. Existing backend APIs, financial rules and data model are unchanged.

- **Plesk preparation — persistent CRUD dialogs (2026-11-25).** The shared Modal now has explicit X/Close, no backdrop dismissal, nested depth and busy dismissal guards. Customer, service type/package, currency, billing entity and technical connection saves retain the dialog, switch successful creates to the actual saved row, clear uncontrolled form inputs (including credential fields) through a form revision, and reject simultaneous submissions with a synchronous lock. Refresh failures are separated from successful writes. Six source transformations checked against exact previous paths and API response shapes; React/browser and workspace tests have not run. No backend or schema change.

- **Plesk preparation — simplified navigation and grouped settings (2026-11-25).** Eight primary links retain daily work and Action/Error Queue. Business, renewal and advanced configuration links move into Settings, preserving prior role visibility and all route URLs. Integration tabs are restricted to their existing ADMIN/IT read audience; AI is explicitly inactive. Settings child routes highlight Settings and provide a return link. Four independent navigation-policy tests and strict TypeScript passed on matching helper/test blobs. Browser/layout checks and workspace build remain pending. No API authorization changed.

- **Plesk preparation — invoice creation entry point (2026-11-25).** The Invoices page now offers active subscription, registered-customer manual and one-time manual draft creation through the existing APIs. Registered search is issuer-scoped; server snapshots registered data. Successful creation leaves the modal open with explicit Open draft/Close actions and prevents a second submission from that form. Five standalone Node selection-policy tests and isolated strict TypeScript passed on exact new helper/test blobs. React integration, browser and workspace compilation remain pending; no schema or API change.

- **Plesk validation handoff (2026-11-25).** Added [isolated validation runbook](docs/deployment/RECOVERY_PLESK_VALIDATION_RUNBOOK.md). Final standalone regression 56/56, plus isolated launcher 5/5 on matching Git blobs. Source can be fetched for validation; production release is NOT accepted. Full workspace compile/build, fresh/upgrade MariaDB rehearsal, twelve legacy fixtures, actual provider adapter/binding/baseline and activation, browser/print checks, and separate owner-gated P3 decisions remain outstanding. No automatic workflows or deployment.

- **P2 review-only capture staged (2026-11-25).** A separate append-only MailDsnReview table and default-off capture path retain detected report-shaped input without customer correlation, delivery claims or sending. The ADMIN queue displays untrusted text as text only. Four isolated Node detection/digest tests passed; physical migration, generated-client compile, actual mailparser/IMAP behavior and end-to-end capture remain unverified. This is not provider-authenticated DSN, and bounded detection cannot certify completeness. Keep capture off until isolated validation; never rewind an existing production cursor to backfill reports.

- **P2 operator queue HTTP/UI staged (2026-11-25).** Added an ADMIN-only, independently default-off Action/Error Queue for corroborated DSN follow-ups and existing uncertain outbox attempts. Verified session identity and access expiry are retained server-side outside serialized user data; the resolution transaction rechecks token expiry after locking. The UI records a reasoned review only, never resends or changes a renewal decision. Two standalone access-context tests and the added expiry regression passed; Nest controller/JWT integration, generated-client typecheck and Next build are unexecuted. Feature remains inactive by default; real provider verification and review-only inbound persistence remain open.

- **P2 physical DB acceptance fixture staged (2026-11-25).** The new disposable-only Jest suite exercises actual DSN Prisma transactions, concurrent duplicates and resolutions, audit rollback, append-only observation enforcement, mailbox-generation invalidation with cursor preservation, and revoked-session/role denial. It refuses anything except the exact dedicated loopback `nusrv_rehearsal_test` URL matching `DATABASE_URL`. Manual workflows now use valid `mock` transport modes rather than `none`. The new suite is source-only and has NOT run; schema generation, TypeScript, MariaDB and external provider validation remain required. The fixture uses synthetic provider proof, never sends mail, and retains append-only records in the disposable schema.

- **P2 concrete Prisma persistence and configuration invalidation staged (2026-11-25).** Implemented unregistered Prisma transaction adapters for the existing evidence and resolution coordinators, with parent/binding/task or user/session/role/task row locks, exact persisted identity checks, conditional update, normalized observation writes and audit on the same transaction. Added a new trigger-only migration retiring the current binding and disabling affected Sent checkpoints on material mailbox changes, preserving historic evidence and cursors; routine health/cursor writes are excluded. Three mocked Prisma adapter tests and three SQL source checks passed on exact Git blobs. No generated Prisma typecheck, trigger execution, actual SQL locking, worker/API registration or provider authentication is claimed. Existing settings writers are covered by the proposed database triggers, including the provisioning CLI. See P2 readiness.

- **P2 composed DSN flow verification (2026-11-25).** Added a dependency-free composition test using the actual MIME parser, recorded SMTP audit resolver, account-binding guard, ledger planner, transaction coordinator and operator resolution. Five new flow cases passed with synthetic provider attestations, synthetic audit records and an in-memory serializing transaction double. Combined Node regression: 43/43 (including prior binding/ledger tests and five static migration tests). Exact Git blobs for all ten source helpers and seven test files were checked against the repository. No real provider authentication, physical SQL transaction, workspace compilation, migration execution or activation is proven. [Details](audit/arena/codex_followup/final_owner_handoff/P2_ACTIVE_SYNC_READINESS.md#composed-dsn-flow-verification).

- **P2 durable DSN storage source staged (2026-11-25).** Added Prisma models and a new-table-only migration for retained provider-binding generations, uniquely keyed follow-ups and append-only observations. The new tables are empty by default; no existing row/cursor, delivery or send control is changed. Same-mailbox composite foreign keys, one current generation, coherent resolution fields and observation update/delete rejection are encoded in SQL. Five static migration-source tests passed; Prisma generation/validation, actual migration execution, trigger/FK/CHECK behavior and transaction integration are NOT verified. No adapters or workers are registered. [Details](audit/arena/codex_followup/final_owner_handoff/P2_ACTIVE_SYNC_READINESS.md#inactive-durable-dsn-storage).

- **P2 DSN MIME triage hardening (2026-11-25).** Source review found malformed/duplicate report-type parameters and delivery-status parts under an ordinary wrapper could return NOT_DSN and become eligible for ordinary reply correlation. Added bounded MIME metadata parsing respecting quoted semicolons, and routed malformed/unsupported reports and contradictory extraction metadata to specialist review only. Genuine ordinary MIME without an extracted report remains ordinary. Six standalone Node tests and isolated strict TypeScript passed on the new helper; the existing parser and Jest expectations were updated but not run as part of the standalone check. Current-head workspace, actual MIME adapter and live DB remain unverified. No worker activation. [Details](audit/arena/codex_followup/final_owner_handoff/P2_ACTIVE_SYNC_READINESS.md#dsn-mime-triage-hardening).

- **P2 DSN evidence transaction orchestration (2026-11-25).** Added an unregistered coordinator tying current locked provider binding, exact SMTP audit corroboration, event/task deduplication, append-only observation and SYSTEM audit together through a single transactional port. Six dependency-free Node contracts passed using a serializing rollback-capable in-memory transaction double; no Prisma adapter or actual DB locking is proven. No provider credentials or mailbox I/O, delivery-state update, renewal transition, or resend. Current-head typecheck/lint and physical DB validation pending. Review-only persistence and provider authentication remain release gates. [Details](audit/arena/codex_followup/final_owner_handoff/P2_ACTIVE_SYNC_READINESS.md#dsn-evidence-transaction-orchestration).

- **P2 operator-resolution transaction contract (2026-11-25).** Added an unregistered, dependency-free transaction coordinator for closing a DSN follow-up. It rechecks a current ADMIN and exact active session, locks a task, validates its expected revision, requires a bounded reason, and appends the resolution audit in the same transaction. Exact same-actor replay is a no-op; conflicts and authorization failures cannot change state. Seven Node tests and standalone strict TypeScript passed against an in-memory transaction double, not a physical database. Real account/session lock adapter, durable storage, HTTP/worker/UI and provider authentication remain pending. No delivery, resend or renewal state changes. [Details](audit/arena/codex_followup/final_owner_handoff/P2_ACTIVE_SYNC_READINESS.md#operator-resolution-transaction-contract).

- **P2 provider-account binding guard (source-only, 2026-11-25).** Added a pure, fail-closed comparison of a captured durable mailbox binding, its current locked binding, and independently authenticated adapter account identity. The scoped generation key rejects stale/repointed or disabled bindings and does not equate TLS/IMAP login or MIME sender with trusted DSN provenance. Seven dependency-free Node tests and isolated strict TypeScript 5.8.3 check passed on the new exact source. Durable generation storage/atomic rotation, provider authentication, report authenticity, and worker integration remain unimplemented; current-head workspace and live DB checks remain open. Manual-only CI includes these tests. [Details](audit/arena/codex_followup/final_owner_handoff/P2_ACTIVE_SYNC_READINESS.md#provider-account-binding-guard).

- **P2.D DSN ledger write-plan (source-only, 2026-11-25).** Added independent source-binding/event and exact typed outbound-attempt/recipient keys, a corroborated plan carrying the matched folder/wire Message-ID/recipient/status, and a pure insert/replay/conflict decision. Repeated evidence does not create another task or reopen a resolved task; conflicting event reuse requires review. Seven dependency-free Node 22.16.0 contract tests passed on the exact new planner/test Git blobs. No durable tables, provider trust implementation, transaction, API, or worker registration was added. The existing Jest test was updated but not executed; workspace typecheck/lint, live MariaDB and provider checks remain open. Both workflows remain manual-only. [Details](audit/arena/codex_followup/final_owner_handoff/P2_ACTIVE_SYNC_READINESS.md#dsn-ledger-planning-contract).

- **Historical financial DB coverage expansion (2026-11-25).** Repository tree inspection found fifteen live MariaDB specs: ten in the historical launcher, two focused P1/P2 specs, two previously omitted Phase 4 and multi-issuer branding specs, and one historical Slice G AI routing spec. The manual matrix and launcher now cover twelve historical suites with dedicated schemas, including both financial specs; only the matching special opt-in environment variable is set. The new financial fixtures refuse nonempty schemas instead of dropping existing tables and retain their original business assertions. The deferred Slice G AI suite still needs explicit reconciliation against OD-10 before inclusion (legacy expectations include auto-accept; no operational AI override is authorized). Five launcher Node contracts passed in an isolated Node 22.16.0 environment, using source and test blobs matching the committed content. Real DB regression has NOT been rerun: 8 passed / 98 failed remains the last confirmed historical result for the original ten suites. Current-head dependency-backed checks remain pending. No automatic workflow triggers, production data, migration history, mail sending, or operational AI changed. [Coverage follow-up](audit/arena/codex_followup/final_owner_handoff/P2_ACTIVE_SYNC_READINESS.md#historical-financial-regression-coverage-follow-up).

- **Legacy fixture isolation recovery (source and launcher contracts verified; real DB rerun pending).** After the Codex WIP checkpoint `ea068fecbdb87aeecb481f26e684ee2db11083d9`, the historical launcher was split into ten independently scoped Jest processes with a fresh dedicated schema per suite, preflight emptiness/identity validation, bounded child lifetimes, and visible suite outcomes. Manual MariaDB CI now provisions a separate service container for every historical suite; focused P1/P2 migration checks are unchanged. All four new Node launcher contract tests passed on Node 22.16.0 using Git-blob-identical copies. Twelve teardown hooks now close their fixture connection in finally even after reset/disconnect rejection. No business assertions, migration history or production data changed. Actual legacy DB results remain 8 passed / 98 failed until rerun; intra-suite timeout/cancellation behavior and provider/queue work remain open. [P2 recovery evidence](audit/arena/codex_followup/final_owner_handoff/P2_ACTIVE_SYNC_READINESS.md#legacy-suite-isolation-recovery).

- **WIP recovery checkpoint.** Legacy MariaDB fixtures now have a finite 120-second lifecycle budget. Dedicated per-suite schemas and cancellation-safe cleanup are still pending. The previous 8 passed and 98 failed remain the latest confirmed legacy counts. See the [WIP handoff](audit/arena/codex_followup/final_owner_handoff/P2_ACTIVE_SYNC_READINESS.md#wip-recovery-checkpoint).

- **Disposable MariaDB validation at `ac28a27b2d3f0864642b3a0cf1941d0eced3e019`.** A loopback-only MariaDB 11.4.12 rehearsal passed all 26 fresh migrations, populated pre-P2 upgrade, backup and restore, and 11 focused finance and P2 cases. Two concurrent fulfillment requests for the same official unpaid renewal produced one fulfillment and one audit event. The Sent reader now checks the exact selected folder. An unwired audit reader corroborates independently verified DSN evidence against the exact outbound subject, SMTP attempt and recipient. Full database-free API regression passed 1,396 tests with 140 skipped. Active P2 release remains gated by provider verification, durable mailbox identity and human review persistence. [P2 evidence and release gates](audit/arena/codex_followup/final_owner_handoff/P2_ACTIVE_SYNC_READINESS.md#disposable-mariadb-validation)
- **Remaining database regression.** The separate legacy shared-schema suite reported 8 passed and 98 failed after setup timeouts and table reset conflicts. Its business assertions remain unverified. Prisma's read-only drift check found five legacy timestamp defaults and no P1/P2 mapped table differences. The disposable rehearsal establishes no facts about the production schema.

- **P2 recovery continuation, locally verified in part.** The recovery branch includes remote head `47274dccebf1b19dbb7e499456b6437bcd451e82`. Local continuation added server-flag Sent discovery, a future-only baseline tied to the exact selected mailbox/folder, bounded ordered Sent reads, and a review-only DSN follow-up planner. The shared COMPANY invoice renderer passed an expanded static regression across three issuers. The new mail helpers remain unregistered. Trusted provider adapters, persisted deduplication and operator resolution, disposable MariaDB rehearsal, and controlled provider testing remain open. P0 full browser restart remains unverified. Both recovery workflows are manual-only. See [P2 Active Sync readiness](audit/arena/codex_followup/final_owner_handoff/P2_ACTIVE_SYNC_READINESS.md).
- **Recovery verification at source commit `2e01c2603fb7bbcb612370f262cb33ea19072d58`.** API Jest passed 1,389 tests with 139 skipped and zero failures. All 28 Node invariants, Prisma generation and validation, workspace TypeScript and ESLint, the Next build, and invoice and receipt rendering passed. Dedicated Chrome profiles produced four one-page synthetic invoice PDFs. Approved-reference visual comparison and authenticated printing remain open. The next allowed P2 work is a disposable MariaDB rehearsal and controlled-provider verification before active Sent or DSN ingestion.

- **P2.D bounded DSN candidate triage (2026-11-24, recovery branch):** inspected the controlling roadmap and acceptance rules. Added `dsn-candidate-parser.ts` and focused Jest tests for structured `message/delivery-status` reports, recipient/action/status candidates, malformed or spoofed MIME, resource bounds, and review-only routing ahead of ordinary customer reply handling. Only `CANDIDATE_DSN`/`UNUSABLE_DSN` + delivery `UNKNOWN` are possible; nothing authenticates the sender, links attempts, opens an Action Queue, changes customer status or resends mail. Source-level invariants passed, **current-head TypeScript/Jest/Prisma/MariaDB have not run**. P2.D remains unregistered and inactive; workflows stay **manual-only**, main/production unchanged. See `audit/arena/codex_followup/final_owner_handoff/P2_ACTIVE_SYNC_READINESS.md`.

- **P2.C evidence write concurrency hardening (2026-11-24):** the previously unregistered Sent-ledger transaction now locks parent `MailConfiguration` before the folder checkpoint so ADMIN mailbox disable cannot race the enabled check. Added fail-closed runtime validation for UID, parse-failure and Message-ID control characters and regressions for lock order, CRLF/NUL, and a disabled parent mailbox in the disposable MariaDB fixture. Eight static source checks passed; **latest-head Jest/TypeScript/MariaDB remain unexecuted**. Both GitHub Actions workflows remain manually dispatched only; no operational synchronization or production changes. See `P2_ACTIVE_SYNC_READINESS.md`.

- **P2.C Sent evidence ledger (2026-11-24, recovery branch):** committed a *new-table-only* `MailSentObservation` Prisma model/migration (exact source and folder+UID uniqueness; strict UNKNOWN-only delivery CHECK; positive IMAP UIDs; no message body/recipients), a pure untrusted-preview write planner, and an unregistered transaction-atomic insert/new-folder-cursor CAS primitive that rechecks parent mailbox enablement and rejects stale/duplicate evidence. Added focused Jest, migration Node checks and disposable MariaDB race/rollback/legacy-INBOX preservation fixtures to the existing **manual-only** workflows. A 12-point source-structure audit passed. **The current-head Prisma generation, typecheck, Jest and MariaDB tests remain UNEXECUTED**; this design is *not wired or active*, and previous CI/DB successes do not validate these new commits. See `audit/arena/codex_followup/final_owner_handoff/P2_ACTIVE_SYNC_READINESS.md`.

- **P2.C read-only Sent observation preview (2026-11-23, recovery branch):** verified P2.B schema/DDL/default-off and unchanged existing INBOX worker through 10 source-structure checks. Fixed P2.B MariaDB fixture order dependency and strengthened legacy non-null cursor preservation; invalid UID/UIDVALIDITY now fail closed. Added `mail-evidence-sent-preview.ts` and focused tests for a **bounded max-50**, exact-folder, established-cursor, available-and-explicitly-enabled Sent preview. It returns only inert observation metadata with delivery status UNKNOWN, never reads/saves/sends on its own, and is **not wired to a route, scheduler or worker**. Added the new tests to the manual-only GitHub Actions workflow. **Static source review passed; current-head typecheck/Jest/MariaDB have not run.** P2.C provider discovery/persistence/worker is not implemented or activated. See `P2_ACTIVE_SYNC_READINESS.md` in the owner handoff folder.

- **P2.B source milestone (2026-11-23, branch `work/p1-chatgpt-recovery`):** added a disabled-by-default, purely additive per-mailbox/per-folder IMAP checkpoint Prisma model + migration, frozen exact canonical folder hash, fail-closed cursor advancement policy, and unit/source/isolated-DB regression fixtures. Existing INBOX cursor and worker logic remain unchanged. The additive SQL/schema name and legacy-nonmutation checks passed source inspection, **but no Prisma generate/typecheck/Jest/MariaDB migration was run for this new commit** because both repository Actions workflows remain manual-only. Next acceptance gate is isolated fresh-and-upgrade MariaDB verification and double-worker CAS rehearsal; see `audit/arena/codex_followup/final_owner_handoff/P2_ACTIVE_SYNC_READINESS.md`.

- **Recovery continuation (2026-11-23, after CI notification changes):** Both recovery-branch GitHub Actions workflows are manual-only, with no automatic `push` triggers. Following last source CI green at `be2a0a1`, a disposable MariaDB rehearsal verified fresh migrations and the focused P1 finance step, while the combined legacy integration step remained failing (35 failed, 71 passed). A real operator-reply queue cutover bug was corrected in source, and legacy Phase 2 DB tests were reconciled with the no-automatic-customer-mail policy; neither change has been rerun since manual-only mode. P2.A now includes inert, conservative Sent/DSN/provider evidence classification and a read-only ADMIN/IT evidence-coverage API. All later code/tests are **source-committed but unverified**, do not imply P1/P2 deployment readiness. See `P1_IMPLEMENTATION_REPORT.md` and `P2_ACTIVE_SYNC_READINESS.md` in the owner handoff folder.

- **P1 interrupted-run recovery (2026-11-23; branch `work/p1-chatgpt-recovery`):** preserved Codex checkpoint `0070096`, then completed financial receipt/replay safeguards, a printable receipt, manual one-time invoice draft UI, resend acceptance locks, renewal invoice/period checks, and policy-correct regression fixtures. **Verified GitHub Actions source checks:** 108/108 focused P1 tests, 1,307 API Jest tests passed (129 skipped), 17/17 P0 Node invariants, workspace typecheck and receipt/company invoice static renders passed at commit `4595d432` ([CI run](https://github.com/nusrv/crm_nusrv/actions/runs/45190468453)). **Not production-ready:** disposable MariaDB upgrade/concurrency, full browser restart/print, external mail/provider and live schema/worker cutover remain unverified and owner-gated. See `audit/arena/codex_followup/final_owner_handoff/P1_IMPLEMENTATION_REPORT.md` and `P1_P2_PLAN_GAP_REVIEW.md`.

- Final owner handoff P0 is partially verified. The worker startup schema gate, 848 API tests, workspace typecheck and actual Next fresh-document recovery passed. Full Chrome restart failed the independent persistent-cookie control. Disposable MariaDB rehearsal and target schema verification remain open. Operational rollout requires separate approval and a verified old-worker cutover. [P0 final validation](audit/arena/codex_followup/final_owner_handoff/P0_FINAL_VALIDATION.md)
- Phase 0: COMPLETE / OWNER APPROVED
- Phase 1: COMPLETE / OWNER APPROVED
- Phase 2: COMPLETE / OWNER APPROVED
- Phase 2.1 Operational Data Correction: LIVE on `crm.nusrv.com` — code complete; 129 of 214
  legacy rows still await the owner's package-classification decisions
- Phase 2.2 Canonical Data & Migration Finalization: LIVE on `crm.nusrv.com` — see
  `PHASES/PHASE_02_2_CANONICAL_DATA_MIGRATION.md`
- Dashboard UI/UX overhaul (modal edit forms, dedicated customer page, collapsible sidebar,
  Legacy Import batch-list redesign and card sizing, sidebar toggle button redesign, subscription
  deep-linking, viewport-fixed sidebar toggle, Legacy Import customer combobox, shared
  SubscriptionModal popup, code/name display fix): code complete, committed on `main`
  (`80591fb`..`2540803`), not yet deployed — see "Dashboard UI/UX overhaul and collapsed-sidebar
  layout fix" below
- **High-impact fix**: every text search in the app (Customers, Subscriptions, Renewal Cases,
  Communication Outbox, Legacy Import rows) was silently or explicitly failing due to a
  Postgres-only Prisma filter used against this app's MariaDB datasource — see "Fixed a 500 error
  on every text search in the app" below. Commit `86c4ef7`, not yet deployed.
- Deployment model: the owner deploys to `crm.nusrv.com` manually after reviewing each GitHub
  change; Claude Code has no direct Plesk/SSH/database access and does not deploy
- **Subscription Code redesign** (`<CUSTOMER_CODE>-S<NN>`, replacing `LEG-S-*`, existing data
  backfilled in place, no re-import): code complete; owner review of the migration SQL caught 3 real
  production-safety bugs (LPAD truncation, missing transaction wrapping, unproven temp-namespace
  collision-safety) plus a 4th (the new FK would have broken existing customer deletion), all fixed
  and re-verified against a real local MariaDB; committed locally as four commits, **pushed to
  `origin/main`** — see "Subscription Code redesign" below
- **Create/Edit Subscription workflow redesign** (locked/searchable Customer selection depending on
  entry point; one coherent Start Date + Renewal Interval → Renewal Date model, enforced
  server-side, not just in the UI): code complete, no database migration needed, **pushed to
  `origin/main`** (`752ab58`) — see "Create/Edit Subscription workflow redesign" below
- **Subscription deletion** (there was no delete path at all before this — only whole-Customer
  deletion cascaded through it): added `DELETE /subscriptions/:id`, cascade-order copied from the
  existing Customer-delete pattern, blocked when active Renewal Cases exist, plus a UI delete button.
  Code complete, no database migration, **not yet committed** — see "Subscription deletion" below
- **Phase 3 (SmarterMail/SMTP/IMAP + LLM classification)**: code complete — Slices A–G (communication
  domain, outbound mail, inbound IMAP sync, AI classification, Communication Center/operator
  replies, AI suggested replies, safe AI intent routing) plus Microsoft 365 OAuth2 mail
  authentication and a provisioning CLI, all committed and pushed to `origin/main`. Production/
  real-provider acceptance (real SMTP/IMAP/OpenAI smoke tests against a live Microsoft/OpenAI
  tenant) has not been performed in any session — see "Phase 3.1" below for the operational control
  plane that makes that smoke test possible without SSH/Plesk.
- **Phase 3.1 (Administration & Integration Settings)**: code complete and pushed to `origin/main` —
  see `PHASES/PHASE_03_1_ADMIN_SETTINGS.md` for full detail, including the 2026-09-23 correction pass
  described below. An ADMIN can now configure Outlook (BASIC or Microsoft 365 OAuth2) and OpenAI
  operationally from `/dashboard/settings` (enable/disable, credentials, model, inbound
  sync/outbound sending per mailbox, cutover, automatic AI acceptance), test both connections, and
  change every one of these settings without SSH/Plesk/restart — with **no env var of any kind able
  to override or duplicate that DB state**. AI has no infrastructure-level gate at all any more. Mail
  has exactly one remaining infrastructure-capability gate (`SMTP_MODE`/`IMAP_MODE` — whether this
  deployment is even capable of real SMTP/IMAP), which is a one-time deployment decision, never a
  routine admin action, and whose effective state is surfaced read-only in Settings → Integration
  Health so it can never silently contradict what Settings displays as operationally enabled. Full
  API/Web verification green; the disposable MariaDB live suite re-run against this exact code
  remains a **deferred pre-production verification item** (no disposable MariaDB credentials were
  available in the verification session).
- **Phase 3.1 correction — "effective truth" fix (2026-09-23)**: owner review of the Phase 3.1 result
  found a real bug and a process violation. Process: several env vars had been kept
  runtime-authoritative without stopping to explain the exception as required. Bug: the worker's
  actual AI/mail DI wiring still keyed off `AI_PROVIDER`/`MAIL_SEND_ENABLED` at process boot, so
  Settings could display "AI enabled, OpenAI configured, Test AI succeeds" or "Outbound sending ON"
  while the real runtime silently used a mock gateway/transport regardless — the exact contradiction
  Phase 3.1 exists to prevent. Fixed by (1) making `DynamicLlmGateway` resolve provider/model purely
  from the DB-backed `AiSettingsResolverService` with no `ConfigService` dependency at all — it
  cannot read an env var even if one is set; (2) removing `MAIL_SEND_ENABLED`/`MAIL_SEND_CUTOVER_AT`/
  `IMAP_SYNC_ENABLED` from `MailOutboundService`/`OperatorReplyOutboundService`/
  `MailInboundIngestService` entirely, leaving the per-mailbox DB switches as the sole operational
  authority; and (3) a second, deeper instance of the same bug found while fixing (2):
  `worker-app.module.ts`'s `MAIL_TRANSPORT` factory-provider ALSO consulted `MAIL_SEND_ENABLED` (on
  top of `SMTP_MODE`) when choosing the real-vs-mock SMTP transport at boot — fixed by extracting
  adapter selection into `deployment-mail-capability.ts`, read by both the worker's real DI selection
  and the new Settings → Integration Health "Effective Status" (Configured / Operationally enabled /
  Deployment adapter / Effective), so the two can never disagree. See
  `PHASES/PHASE_03_1_ADMIN_SETTINGS.md`'s "Correction pass" section for full detail and the updated
  legacy-env-var table.
- **Phase 3.1 correction — made AI provider-neutral (2026-09-24)**: owner flagged that OpenAI had
  been wrongly hard-coded as the only supported AI provider (Settings UI showed a disabled
  "Provider: OpenAI" field, `UpdateAiSettingsDto`/`AiSettingsService` only accepted `'OPENAI'`,
  `DynamicLlmGateway` rejected every other provider). Refactored `DynamicLlmGateway` into a true
  provider dispatcher: it resolves settings once per call and hands the resolved model/API key to
  whichever `LlmProviderAdapter` the new `LlmProviderRegistry` maps `AiSettings.provider` to. Added
  real `AnthropicProviderAdapter` and `GoogleGeminiProviderAdapter` (Node 22 native `fetch`, no new
  dependency), alongside the renamed `OpenAiProviderAdapter` — all three independently re-validate
  provider output against the exact same Zod schemas and normalize failures into the same three
  typed errors, so no provider-specific behavior ever reaches `AiClassificationService`/
  `AiRoutingService`/`AiReplyDraftService`/RenewalCase services/Communication Center, all of which
  still depend only on the `LlmGateway` abstraction. `AiSettings.provider` needed no migration (it
  was already an unconstrained `VARCHAR(50)`). Added a credential-safety rule to
  `AiSettingsService.update()`: switching provider now requires a new model AND a new API key in the
  same atomic request, with no partial effect on rejection (an OpenAI key is never sent to
  Anthropic, or vice versa). "Test AI" now dispatches through the same registry as real runtime
  classification, for whichever provider is selected. Also found and fixed a leftover bug the
  2026-09-23 correction missed: `AiClassificationService` still read the deprecated `AI_PROVIDER` env
  var (falling back to the literal string `'mock'`) for its persisted evidence metadata — it now
  records the actual `settings.provider`/`settings.model` and has no `ConfigService` dependency left.
  See `PHASES/PHASE_03_1_ADMIN_SETTINGS.md`'s "Provider-neutral correction (2026-09-24)" section for
  full detail.
- **Dynamic AI model discovery ("n8n-style" UX, 2026-09-24)**: owner required the Model field's
  primary UX to become Provider -> API key -> load models from that provider's own account ->
  searchable select -> Test AI -> Save, with **no hard-coded model catalog anywhere in source**.
  Added `listModels(apiKey)` to `LlmProviderAdapter`, implemented against each provider's official,
  live model-list API (OpenAI SDK `models.list()`; Anthropic `/v1/models` with documented
  `after_id`/`has_more` pagination; Google `models.list` with `pageToken` pagination, filtering to
  models whose `supportedGenerationMethods` includes `generateContent`) — bounded pagination
  (hard cap + max-page-count) and NO brittle name-prefix filtering (OpenAI's response carries no
  capability metadata at all, so every result there is marked `compatibility: 'UNKNOWN'`; Test AI
  remains the actual, final check). New `AiModelDiscoveryService` +
  `POST /settings/ai/discover-models` (ADMIN-only, IT denied) is a deliberately separate operation
  from Save: it writes zero `AiSettings` data, creates zero audit/health events, and a supplied
  temporary API key (required when switching provider — the old provider's key is never reused; may
  be omitted to refresh the currently-saved provider using its decrypted-server-side stored key) is
  never saved/logged/audited/returned/cached, only used for that one call. Frontend gained a new
  searchable `AiModelCombobox` plus a required "Use custom model ID" free-text fallback, so the CRM
  never becomes unusable if a provider's model-list API is down or a brand-new model isn't listed
  yet. No schema migration (nothing is persisted by discovery). See
  `PHASES/PHASE_03_1_ADMIN_SETTINGS.md`'s "Dynamic model discovery correction (2026-09-24)" section.
- **Live production fix — Gemini thinking/visible-output correction + cross-provider audit
  (2026-09-27)**: the owner's real (non-production-secret) configuration — Gemini,
  `gemini-flash-latest`, AI Processing OFF — hit Test AI failing with "Provider response did not
  include any text content." Root cause: `gemini-flash-latest` resolves to a "thinking"-capable
  Gemini model that spends `generationConfig.maxOutputTokens` on internal reasoning before any
  visible answer; the previous 16-token Test AI budget was entirely consumed by thinking, producing
  `finishReason: 'MAX_TOKENS'` with zero visible text. Fixed in `google-gemini-provider-adapter.ts`:
  new provider-local, bounded token budgets for Gemini only (test/classify/draft each larger than
  the shared cross-provider constants, which were left untouched), plus a new visible-text extractor
  that inspects every `content.parts` entry, explicitly excludes any `thought: true` part, and
  concatenates only the visible text — chain-of-thought can never reach classification/draft output,
  Test AI's result, logs, or audit records. A `MAX_TOKENS` finish with no visible text now produces
  its own specific, diagnosable message instead of a generic one. Deliberately did not touch
  `thinkingConfig` (its correct field differs by Gemini model generation and mixing them is a
  documented API error) — no model-name-specific branching was introduced. Cross-provider audit of
  the same failure class: found and fixed one real OpenAI gap (`testConnection()` never inspected the
  response body, so a reasoning model exhausting its budget would have been misreported as a
  successful test — fixed to require genuine `output_text`, mirroring classifyIntent/draftReply's
  existing `status: 'incomplete'` check, which already handled this correctly); Anthropic audited and
  found already safe (extended thinking is opt-in and never requested by this adapter, and its
  existing extraction already finds the `text`-type block by type, never by array index) — no
  Anthropic code changed. Did not change the saved provider/model, the API key, AI enablement, Auto
  Accept, provider-neutral architecture, or model discovery. No schema/migration change. See
  `PHASES/PHASE_03_1_ADMIN_SETTINGS.md`'s "Live production fix — Gemini thinking/visible-output
  correction, cross-provider audit (2026-09-27)" section.
- **Owner sequencing decision (2026-11-17)**: real Mail/AI end-to-end acceptance is intentionally
  deferred. Phase 3/3.1 code remains unchanged and its operational switches remain OFF; invoice
  usability for existing ACTIVE subscriptions is the immediate priority.
- **Phase 4A hardening + Phase 4B JoFotara**: IMPLEMENTED LOCALLY by explicit owner authorization;
  not pushed or deployed. Manual cancellation, MANUAL/API provenance, graphical QR requirement,
  exact official reconciliation and approved NUSRV template rendering are implemented. Multiple
  encrypted JoFotara device/link records are independent per Billing Entity, with one active default.
  Real UBL mapping/native gateway and durable submission history are human-initiated only;
  production submission defaults OFF and credential saves never submit. No real JoFotara POST or
  owner credentials were used. No Mail/AI integration or Payment Receipt. See
  `PHASES/PHASE_04_FAWTARA.md` for supported profiles, recovery, retention and first real invoice.
- **Multi-issuer invoice presentation (2026-11-18)**: one shared approved layout; COMPANY/INDIVIDUAL
  BillingEntity identity, optional retained logo versions, reusable profile defaults, invoice branding
  snapshots and DRAFT-only visibility overrides. Official seller name/address/identifier remain
  mandatory independently of JoFotara payload data. Approved NUSRV/Future reference forms require
  explicit ADMIN review/save; no tax number/currency/type is inferred. Future issuer tax/national
  number still requires authoritative configuration if absent. See PHASES/PHASE_04_FAWTARA.md and
  docs/multi-issuer-branding-verification.md. Payment Receipt remains deferred without its source seal.
- Phase 5+: LOCKED

## Phase 2.1 operational data correction

The codebase now has a MariaDB package catalog and term model, subscription package/specification
snapshots, explicit renewal intervals, structured customer contacts and subscription identifiers,
deterministic legacy classification, and a structured import review UI. Catalog pricing is separate
from actual subscription selling prices. All classification evidence and original registration
values remain traceable.

The official seed contains 19 offers/add-ons taken from `Packages.docx` plus eight
service-specific Custom templates. Supported standard term choices are 12, 24, 36, and 60 months;
explicit custom intervals from 1 through 120 months are supported.

The non-mutating dry run reconciled all 214 `Active_Subscriptions` source rows:

- 85 suggested official-package matches
- 72 suggested Custom classifications
- 57 ambiguous/conflicting classifications
- 214 rows still require human approval
- 0 rows were written to live Customer/Subscription tables

The operational importer preserves all 604 source rows for traceability while limiting human review
to the 214 `Active_Subscriptions` rows. The 388 `Suspended_Subscriptions` rows and two
miscellaneous-sheet rows are marked `SKIPPED` as out of scope. Migration
`20260827010000_scope_legacy_import_active_sheet` repairs already-staged batches idempotently
without deleting raw data or touching approved rows.

Explicit `Start Date` and `End Date` workbook columns are now preserved as source evidence,
validated against the recorded term, and prefilled into untouched subscription-review drafts. Excel
calendar dates are parsed without an operating-system timezone shift. Missing, invalid, reversed, or
term-conflicting dates remain flagged for human correction. Re-importing the identical workbook
refreshes only untouched manual-review rows and preserves corrected, ready, and approved rows. The
source `Renewal / date (-15days)` value remains separate evidence. The 72 Custom and 57 conflicting
rows still require explicit package decisions; split/merge decisions are never automatic. Private
review artifacts are under the Git-ignored `dont_push_to_git/` directory.

Local verification passes Prisma generation, strict type checking, lint, formatting, the NestJS
production build, the Next.js production build, and 136 default automated tests across 40 suites.
Twelve guarded tests across three live MariaDB suites are skipped unless MARIADB_TEST_DATABASE_URL
targets a disposable test database. The 214-row workbook dry run was repeated with identical results
while the source workbook hash remained unchanged.

Open dependency advisory: a clean npm audit reports three high-severity findings in the Prisma CLI
configuration chain (@prisma/config to deepmerge-ts). Prisma 7.10.0 still uses the affected
dependency, while npm proposes a prohibited forced downgrade to Prisma 6. The lockfile was not
mutated; this upstream Prisma 7 advisory must be monitored before production promotion.

## Subscription currency conversion and customer contact channels

Committed and deployed to `crm.nusrv.com`, in response to an owner request covering three points:
original subscription amount/currency with an automatic JOD equivalent, verifying that adding a new
service/subscription to an existing customer does not require a duplicate customer record, and
E.164-ready multi-email/multi-phone contact channels per customer.

**Currency and JOD conversion.** A new `Currency` table (migration
`20260831000000_currency_and_contact_channels`) stores one row per supported currency: ISO code,
name, `rate_to_jod` (always expressed as "1 unit of this currency = X JOD"), the date that rate
became effective, and an active flag. JOD itself is seeded and DB-constrained to stay active with a
rate of exactly 1. A `currencies` module (`ADMIN`-only create/update, read open to all authenticated
roles) backs a new "Currencies / Rates" settings page at `/dashboard/currencies` for adding
currencies and editing/dating rate changes; every change is audited with the `1 X = Y JOD` direction
recorded in the audit metadata.

`Subscription.sellingPrice` and `Subscription.currency` keep storing the contract amount and
currency exactly as entered — never overwritten by a rate change. Three new columns
(`exchange_rate_to_jod`, `selling_price_jod`, `exchange_rate_effective_date`) capture a snapshot of
the rate in effect at the moment the subscription was created or last had its price/currency edited.
Every read additionally recomputes `currentSellingPriceJod`/`currentExchangeRateToJod` from the
currency's _live_ rate, so the JOD figure shown always reflects the latest configured rate without
ever mutating the original contract amount. Creating or editing a subscription now requires
selecting an active currency that has a configured rate; the subscription form's currency field is a
dropdown sourced from `/currencies?active=true`, and both the original amount/currency and the
current JOD equivalent are shown on the list and edit views. Legacy-import approval performs the
same rate lookup/snapshot when materializing a live subscription, and the workbook parser now
recognizes explicit "Original Subscription Amount" / "Original Subscription Currency" columns,
preferring them over the older Price JD / Price USD columns when present. It also recognizes a
single combined column (matched on a header containing "real price") holding both the amount and
currency in one free-text cell, e.g. `"1250 SAR"` — the format used in the owner's real workbook —
and only falls back to it when no dedicated amount/currency columns exist at all.

**Multiple services per customer.** Confirmed the existing one-customer-to-many-subscriptions
schema, and added a "Add another subscription to this customer" link on the customer detail view
that opens the subscription form pre-selecting that customer (`/dashboard/subscriptions?customerId=`),
so an additional service/plan is always attached to the existing customer record rather than
prompting a new one. The subscription form's customer dropdown now loads up to 500 customers
(previously capped at 100).

**Customer contact channels.** New `CustomerEmailAddress` and `CustomerPhoneNumber` tables let a
customer have any number of emails and phone numbers, each with its own holder/contact-person name,
department/type (`PRIMARY`, `BILLING`, `TECHNICAL`, `MANAGEMENT`, `OTHER`), an optional label, and a
primary flag that is exclusive per customer per channel type. Phone numbers are DB- and
DTO-validated as E.164 (`+` plus 8–15 digits, must start with the supplied country calling code),
ready for future messaging/SMTP integrations. A dedicated `customers/:id/channels` module
(`ADMIN`/`SALES_DEVELOPMENT` to mutate, read open to all authenticated roles) backs a contact-methods
panel on the customer detail view; creating a customer still requires one primary email and
optionally one phone, which are also recorded as the first row in the new channel tables so existing
single-value consumers (`Customer.primaryEmail`/`secondaryEmail`/`phone`) stay in sync with whichever
address/number is marked primary. The migration backfills existing customers' legacy
`primary_email`/`secondary_email`/`phone` (and structured `customer_contacts`) values into the new
tables non-destructively; legacy phone values are only copied where they are already unambiguous
E.164 (JO/SA/AE/US) — other legacy numbers stay in the old free-text column pending human
normalization instead of being guessed at.

Verification for this feature: Prisma generation, strict typecheck, lint, Prettier formatting, and
the full test suite (136 tests / 40 suites, including new `currencies.service.spec.ts` and
`customer-channels.service.spec.ts` unit tests, RBAC coverage for both new controllers, and a parser
test for the new workbook columns) all pass, plus both the NestJS and Next.js production builds,
which include the new `/dashboard/currencies` route. This work is committed on `main` and deployed
to `crm.nusrv.com`.

Known follow-up (not blocking, not yet implemented): legacy-import customer creation does not
auto-populate the new `CustomerPhoneNumber` table from the workbook's free-text phone column (only
email addresses are auto-seeded) — a human can add the E.164 number afterward through the contact
channels panel, consistent with how every other ambiguous legacy value already requires confirmation.

## Phase 2.2 canonical data & migration finalization

Full detail: `PHASES/PHASE_02_2_CANONICAL_DATA_MIGRATION.md`. Summary: the owner completed an
external data-cleaning pass over the 214-row legacy workbook, producing an approved multi-sheet
relational export (`CRM_Canonical_Import_v4_Approved_Phone_Corrections_2026-09-06.xlsx`) with its
own customer/contact/phone/email/subscription/identifier sheets, already reviewed and marked
`READY`. This phase adds what the application needed to safely consume it:

- `Customer.sourceSequence` / `Subscription.sourceSequence` — source-appearance order, not
  alphabetical; the customer list's default order changed accordingly.
- `CustomerPhoneNumber`/`CustomerEmailAddress` gained an optional `contactId` link plus
  `phoneType`, decomposed phone parts, and verification tracking.
- `Subscription.currentTermEndDate` and `Subscription.paidLabel` — see the Phase 2.2 doc for the
  documented transitional mapping against the existing `renewalDate` field the renewal engine
  reads.
- A new, independently-tested phone normalizer (dash-split, slash-suffix expansion, shared-prefix
  inheritance, Saudi-hyphen-is-one-number, incomplete-value rejection) plus the five manually
  approved phone corrections as an authoritative override table.
- A new canonical-workbook parser and importer path (auto-detected by sheet names), reusing the
  existing review/approve pipeline and package-classification engine, with idempotent customer
  resolution across a customer's multiple subscription rows.
- Legacy-import UI: currency now a dropdown from the Currency table, a searchable (not
  capped-at-100) existing-customer selector, and a read-only multi-phone/email display in the
  review form.

Migration `20260906000000_canonical_phone_contact_and_source_order` is purely additive. Verified:
typecheck, lint, both production builds, and 161 tests / 42 suites all pass; a structural dry run
of the real approved workbook (parser + reused classification engine, no live database available)
reproduced the workbook's own README counts exactly (124 customers, 214 subscriptions, 374 phones,
205 emails, 275 identifiers) and the historical classification baseline exactly (85
`MATCHED_OFFICIAL` / 72 `CUSTOM` / 57 `MANUAL_REVIEW`). Not yet run against a live database, and
not yet deployed — this is a schema-changing release awaiting the owner's review and deployment.

## Canonical-import billingFrequency fix, phone types, and bulk customer delete

After Phase 2.2 was deployed and the owner began approving canonical rows, editing an already
live subscription failed with `billingFrequency must be one of the following values: MONTHLY,
QUARTERLY, SEMI_ANNUAL, ANNUAL, BIENNIAL, CUSTOM`. Root cause: `createCanonicalBatch()` set
`billingFrequency` from the package classifier's suggestion, which is always `undefined` for
canonical rows (the classifier never receives frequency free text for them), and clean rows route
straight to `READY_FOR_APPROVAL` — bypassing the only screen with an editable form — so there was
no way to fix it in the UI at all once created. Fixed by deriving `billingFrequency` directly from
`renewalIntervalMonths` via the existing `intervalToFrequency` helper instead of the classifier's
suggestion. Verified against all 214 real workbook rows: 166 `CUSTOM`, 45 `ANNUAL`, 3 `BIENNIAL`,
zero undefined. Commit `80591fb`.

Separately, the owner asked why customers with several phone numbers couldn't be marked
Mobile/Landline/Fax, why there was no way to edit or deactivate an existing contact channel, why
customer search seemed unavailable, and why there was no way to bulk-delete approved customers.
Customer search was already implemented (the customers list already queries company name, code,
email, and phone) — no code change needed there. The rest were real gaps: `phoneType` had been
added to the schema in Phase 2.2 but was never exposed on `CreateCustomerPhoneNumberDto` /
`UpdateCustomerPhoneNumberDto`, so a number could never be marked as Fax through the UI; the
contact-channels panel only supported adding new emails/phones, with no edit or
deactivate/reactivate controls. Both DTOs now expose `phoneType`, and the panel gained a Type
selector plus Edit/Deactivate/Reactivate actions per channel. Also added an Admin-only multi-select
bulk-delete to the customers list (checkboxes + "Delete N selected"), a general-purpose feature
usable for both import cleanup and ordinary housekeeping, alongside the existing per-row delete.
Commit `5381563`.

No schema or migration changes in either fix.

## Dashboard UI/UX overhaul and collapsed-sidebar layout fix

The owner requested a systemic UX change: every edit screen must open as a popup instead of
appearing inline at the end of the current page; clicking a customer must show a dedicated page for
only that customer, not an inline panel below the still-visible customer list; the main navigation
sidebar needs a collapse/expand arrow to reclaim screen width; and the Legacy Import staged-rows
table needed to stop requiring horizontal scrolling to read a row's data.

Built a shared `Modal` popup component and converted every manager's create/edit form to it:
Currencies, Billing Entities, Service Types, Package Catalog, Technical Connections, Subscriptions,
Customers, and — in a follow-up pass after the owner reported some forms were still inline — the
customer contact-channel email/phone forms and the legacy-contact "add contact" form, which had
predated the Modal conversion. Customer detail moved to a dedicated `/dashboard/customers/[id]`
route. The main sidebar and the Legacy Import batch-list panel each gained a collapse/expand arrow
(persisted in `localStorage`), and the staged-rows table gained Start/renewal-date and price
columns so a row's key data is visible without opening the inspector. Commits `895fa79`, `9366a5c`.

Two real bugs surfaced once the owner tested the deployed change, both fixed by commits `5270fb0`
and `6869b13`:

1. **Collapsed-sidebar layout bug.** The collapsible shell used CSS Grid with an explicit two-track
   `gridTemplateColumns` (`'0px 1fr'` when collapsed). `display:none` and `position:fixed` siblings
   are excluded from CSS Grid's item-placement algorithm, so once the sidebar was hidden, the main
   content became the *first* auto-placed grid item and was placed into the sidebar's now-empty
   `0px` track instead of the `1fr` track — even though the container itself still reported two
   tracks correctly. This squeezed all page content into a near-zero width: word-by-word title
   wrapping, overlapping text, and collapsed stat cards/tables, most visible on Legacy Import.
   Fixed by switching the shell from CSS Grid to Flexbox (sidebar conditionally rendered with a
   fixed `flex-basis`, main content `flex-1 min-w-0`), which has no equivalent placement ambiguity;
   applied the same fix to the Legacy Import batch-list panel.
2. **Selected-batch-lost-on-refresh bug.** The Legacy Import page's selected batch and staged rows
   were pure in-memory state with nothing restoring them on mount, so refreshing the page reset the
   view to "Select an import batch" even though the uploaded file was still present in the reloaded
   batch list — reported by the owner as the file "disappearing." Fixed by persisting the selected
   batch id in the URL (`?batchId=`) and restoring it once the batch list loads, matching the
   `?edit=`/`?customerId=` convention already used elsewhere in the app.

The owner then reported the Legacy Import "Import batches" list looked ugly — a long, mostly-empty
column with one filename squeezing the detail view beside it — and asked for it as a single row of
batches with the selected batch's data shown beneath it once clicked. Replaced the two-column grid
with one panel where batch cards wrap left-to-right in a row, followed by the selected batch's
detail/staged-rows table stacked full-width beneath it. The batch-list collapse/hide toggle from
the previous pass was removed entirely (state, `localStorage` key, buttons) since it only existed
to reclaim width from the two-column grid, which no longer exists in this single-column layout.
Commit `b2d4761`.

The batch-list redesign's `.batch-card` CSS then turned out to still cap card width at 320px
(`max-width: 320px`, plus `flex: 1 1 240px` stretching every card to fill its row evenly regardless
of content), so a long filename wrapped into two lines despite ample free horizontal space. Fixed
by changing `.batch-card` to `flex: 0 1 auto` with `width: max-content; max-width: 100%`, so each
card sizes to its own filename's natural width and only wraps once it genuinely reaches the
container's edge, plus `overflow-wrap: anywhere` on the filename as a fallback for names with no
natural break points. Commit `94d08c3`.

The sidebar collapse toggle button itself then turned out to be visually cropped: it was a child of
`<aside>`, and `<aside>` carried `lg:overflow-y-auto` for its scrollable nav content. Setting
`overflow-y` to anything other than `visible` computes `overflow-x` to `auto` too, so the aside was
clipping in both axes, cropping the button positioned half outside its right edge. Fixed by moving
`overflow-y-auto` onto a new inner wrapper `<div>` holding only the scrollable nav content, leaving
`<aside>` as `relative` with no overflow so the button (still a direct child of `<aside>`) can
render outside its bounds. Also bumped both toggle buttons from 28px to 32px (offset adjusted to
exactly half the button width), added a box shadow, and raised their `zIndex` to 50. Commit
`d106e33`.

The owner then asked to stop positioning the toggle on the sidebar edge/scrollbar entirely and gave
a specific two-state design: the collapse button now lives inside the sidebar's own header, in
normal flex flow beside the "Control Panel" heading (`flex items-center justify-between`, no
absolute positioning); the collapsed-state expand button sits inside `<main>` (now `relative`),
absolutely positioned in a left gutter reserved by widening `<main>`'s left padding to `lg:pl-16`
only while collapsed (`lg:pl-9` otherwise, matching the original `lg:p-9` left value) — guaranteed
not to overlap any page's heading text, since every page's content now starts to the right of that
reserved gutter. Sidebar width, the dashboard flex layout, and sidebar scroll behavior are
unchanged. Commit `eecee31`.

No schema or migration changes in any of this work — deployment is `npm run build` plus restarting
the API/web/worker processes. Per the owner's explicit instruction during the layout-bug
investigation, this work was reviewed and fixed by static code inspection only; no local
typecheck/lint/test/build was run for six commits (`5270fb0`, `6869b13`, `b2d4761`, `94d08c3`,
`d106e33`, `eecee31`) because the workspace lives on a cloud-synced drive that cannot run
`npm install` — see the environment note under the 2026-08-31 update in
`SESSION_HANDOFF_2026-08-29.md`.

Commit `7f4c21f` (this constraint was not in effect for this one, so it was fully verified via the
local mirror) added three further, explicitly-scoped improvements: customer subscriptions on the
customer detail page are now `Link`s to `/dashboard/subscriptions?edit=<id>`, which
`subscriptions-manager.tsx` reads on mount to fetch that subscription and auto-open its View/Manage
modal (invalid/deleted IDs surface as a `Notice` error, not a crash); the sidebar toggle button is
now `position: fixed` relative to the viewport in both states (previously in-flow/absolute),
staying reachable through page scroll, with `collapsed` state and its `localStorage` persistence
unchanged; and Legacy Import's separate "Search existing customers" input plus "Existing customer"
`<select>` under Attach existing customer are merged into one new `CustomerCombobox` component
(`apps/web/components/customer-combobox.tsx`) that reuses the existing debounced server-side
`/customers` search, shows `code · company · email` per result, and sets `candidateCustomerId`
exactly as before — `review()` now explicitly validates that field is set for `ATTACH_EXISTING`
since a free-text input can't carry native `required` semantics the way the removed `<select>`
could.

The owner has not yet deployed or tested any of this dashboard UI/UX work on `crm.nusrv.com`.

## Fixed a 500 error on every text search in the app

Every text search across the app — Customers, Subscriptions, Renewal Cases, Communication Outbox,
and Legacy Import row search — used Prisma's `mode: 'insensitive'` filter on `contains`. That
option is valid only for the Postgres/MongoDB connectors; against this app's `mysql` (MariaDB)
datasource, Prisma Client throws a validation error ("Unknown argument `mode`") the instant a
search term is present, surfacing as an unhandled 500. TypeScript didn't catch it at compile time
(the `where` object is assembled loosely, so excess-property checking never inspected the inner
`mode` field), and unit tests didn't catch it either since they mock Prisma rather than hitting real
MariaDB. This was almost certainly present since Phase 0/1 and had been silently failing
everywhere; it was only surfaced now because the new Legacy Import customer combobox (see above)
added proper error handling to its search request, where the old separate search input had none.

Fixed by removing `mode: 'insensitive'` from all 16 occurrences across 5 service files. Every
affected column lives in a `utf8mb4_unicode_ci` table (per the Phase 0/1 migration), and that
collation is already case-insensitive, so a plain `contains` behaves identically — this is a pure
bug fix, not a behavior change. Commit `86c4ef7`. Verified: Prisma generate, strict typecheck,
lint, 161 tests / 42 suites, both production builds. No schema/migration change.

**This is likely the highest-impact fix in this session** — every text search box in the live app
has probably been silently broken until now. After deploying, specifically retest search on the
Customers list, Subscriptions list, and Renewal Cases/Communication Outbox screens, not just the
Legacy Import combobox that surfaced it.

## Subscription popup on the customer page, and code/name display fix

The owner asked why subscription "codes" show as `LEG-S-<16 hex chars>` and why clicking a
subscription from the customer detail page navigated to `/dashboard/subscriptions` instead of
staying put. The code is intentional (a deterministic hash of the source row in
`legacy-import.service.ts`'s `generatedCode()`, ensuring re-importing the same workbook is
idempotent) but was wrongly shown as the primary label — swapped emphasis in the Subscriptions
table and customer detail subscription list so the descriptive `name` leads and the generated code
is small/secondary underneath. The navigation issue was fixed properly: extracted the entire
create/view/manage subscription modal (form, technical mappings, all fetch/save logic) out of
`subscriptions-manager.tsx` into a new shared `SubscriptionModal` component
(`apps/web/components/subscription-modal.tsx`) that any page can render without navigating away.
`customer-detail.tsx` now opens this modal in place for both viewing an existing subscription and
adding a new one; `subscriptions-manager.tsx` shrank to just its list/search/filter plus the same
shared modal, with its `?customerId=`/`?edit=` deep-link support unchanged. Commit `2540803`.

Verified: strict typecheck, lint, 161 tests / 42 suites, both production builds. No schema/
migration change; not yet deployed or tested by the owner.

The owner then asked to remove the generated code from list screens entirely, not just
de-emphasize it. Removed it from the Subscriptions table (column header renamed `Code / name` →
`Name`) and the customer detail subscription list. Inside `SubscriptionModal`, the modal title and
"Technical mappings for ..." heading now use the subscription's `name` instead of the code; the
code itself moved to a small muted `Code: ...` line under the title, visible only when the
subscription's own popup is open. Commit `07c14a9`. Display-only, no backend/search change.
Verified: strict typecheck, lint, both production builds. Not yet deployed or tested by the owner.

The owner then reported the code was "still there" after deploying — on the **Customers** list, a
different, untouched screen. Customers get their own analogous generated code (`LEG-C-<hash>`) in
its own "Code" column. Removed that column from `customers-manager.tsx`, switched the edit modal's
title from the code to the company name, and kept the code as a small muted reference line under
the title — same treatment as the subscription modal. The customer detail page's heading still
shows the code (consistent with "only inside a customer's own page" being acceptable). Commit
`5f2baa7`. No backend change. Verified: strict typecheck, lint, web production build.

Also noted: the owner separately hit `npm ci` failing on the server due to local npm cache
corruption at `/var/www/vhosts/nusrv.com/.npm/_cacache` (hundreds of "tarball ... corrupted"
warnings, then an `ENOENT` on a specific cache file) — unrelated to this repo's code. Recommended
`rm -rf /var/www/vhosts/nusrv.com/.npm/_cacache` then retry `npm ci`; check disk space if it
recurs. Not yet confirmed resolved by the owner.

The owner then asked to confirm whether the code should also be hidden from Legacy Import's
"Attach existing customer" combobox — it should: `optionLabel()` and the dropdown row still showed
`customerCode` as the bolded leading text for every result. Switched both to `companyName` only,
keeping `primaryEmail` as the secondary disambiguating line (the original reason the code was shown
there). Commit `4ab9873`. No backend change. Verified: strict typecheck, lint, web production
build.

## Customer phone validation and errors hidden behind every edit popup

Two bugs reported together: creating a customer failed with a phone regex error, and separately the
error wasn't visible on the Create Customer popup at all — only on the page behind it.

**Validation bug**: `CreateCustomerDto`/`UpdateCustomerDto`'s `phone` and
`phoneCountryCallingCode` fields had no normalization `@Transform` before their strict regex
checks, unlike the newer `CustomerPhoneNumber` DTOs which already strip spaces/dashes/parentheses.
Typing a phone with ordinary formatting (e.g. `+962 79 000 0000`) failed even though the number was
valid. Added the same transform used elsewhere to both DTOs, both fields.

**Hidden-error bug**: the same bug already fixed once for the Legacy Import row-inspector popup —
error/success `<Notice>` components rendered at the page level, behind the `Modal`'s opaque
backdrop, invisible while any Modal-based form was open. `SubscriptionModal` accounted for this
from the start, but it was never applied to the other 8 `Modal` conversions from the original UI/UX
overhaul (Customers, Currencies, Billing Entities, Service Types, Package Catalog, Technical
Connections, the customer detail "Add contact" popup, both contact-channel popups). All eight now
also render `<Notice>` inside the `Modal` itself.

Commit `3a880fe`. Verified: Prisma generate, strict typecheck, lint, 161 tests / 42 suites, both
production builds. Not yet deployed or tested by the owner. **Note for future work**: any new
`Modal`-based form must duplicate its page's error/success `<Notice>` inside the `Modal` — this has
now been missed twice.

**Follow-up (still-visible-behind-modal bug, commit `acdb80c`)**: the owner tested `3a880fe` and the
error still appeared "behind the popup screen, in the customer main page." That fix only added the
Notice inside the Modal — it never hid the original page-level copy, so both rendered at once and
the page-level one lingered as stale content after the modal closed (nothing ever cleared
`error`/`message` on close). Fixed by gating each page-level Notice pair behind its own modal-closed
condition (e.g. `{!formOpen && (...)}`) across the same 9 files. Verified: strict typecheck, lint,
161 tests / 42 suites, both production builds; `git diff` reviewed by hand to confirm only the
intended gating change landed (Prettier's full reformat of `legacy-import-manager.tsx`, driven by
that file's known pre-existing formatting debt, was discarded rather than propagated). Not yet
deployed or tested by the owner. **Note for future work**: fixing "Notice hidden behind Modal" is
two steps, not one — render it inside the Modal AND hide the page-level copy while that Modal is
open. Doing only the first step still leaves a stale/duplicate message on the page behind the modal.

**The phone validation error itself was still unfixed (commit `78dfedd`)**: the earlier fix only
stripped whitespace from an already-complete E.164 string; it never combined the form's two
separate inputs ("Phone" local number + "Phone country calling code"), so any phone typed the
normal way (e.g. `0799442940` / `+962`) could never pass `E164_PHONE`, which requires a leading
`+`. `customers-manager.tsx` now composes the full E.164 number from both fields before submitting.
Also fixed: `customers.service.ts` `update()` was re-validating the calling-code prefix on every
PATCH even when `phone` was unchanged from the edit form's own defaults, so editing any other field
on a customer who already had a phone on file failed unless the calling code was retyped every
time — now only re-checks when the phone value actually changes. Verified: strict typecheck, lint,
161 tests / 42 suites, both production builds. Not yet deployed or tested by the owner.

**A third, distinct create error surfaced next (commit `d1419f3`)**: "A record with this identifier
exists." on a genuinely first attempt. Cause: `create()` inserts `primaryEmail` and `secondaryEmail`
as two separate `CustomerEmailAddress` rows unique on `(customerId, email)` — typing the same
address into both fields collides with itself on a brand-new customer, no prior data involved. The
generic `throwMappedPrismaError()` mapper turns every P2002 into that same flat message with no
field context, which is why it looked meaningless. Fixed with an explicit pre-check that rejects a
duplicate secondary email before any DB write, with a clear message. Legacy Import's approval path
was checked and does not have this bug (dedupes via a `Map` keyed by address); `update()` doesn't
touch the `emailAddresses` relation so has no equivalent risk. **Open item**: `throwMappedPrismaError`
still maps every P2002 across every service to that same generic message — other duplicate-key
scenarios elsewhere in the app can still produce equally confusing reports until it's enriched with
constraint context, or each call site adds its own pre-check as this one did.

## Billing-Entity customer codes, bilingual names, deactivation cascade (commit `647461a`)

Large, explicit spec from the owner covering four related business rules, implemented in full —
see `SESSION_HANDOFF_2026-08-29.md`'s matching update for the complete breakdown:

- **Customer deactivation suspends every ACTIVE subscription** in the same transaction (via
  `/deactivate` or a direct status edit — both go through `CustomersService.update()`).
  Reactivation never touches subscriptions; reactivating a suspended subscription stays manual and
  individual. The renewal engine's reminder query already filtered `customer.status: ACTIVE`, so no
  change was needed there — confirmed and regression-tested.
- **Customer Codes (`FF0001`, `NS0001`, ...) are now system-generated**, one independent sequence
  per Billing Entity (new `CustomerCodeSequence` model + `CustomerCodeService`, the single
  authoritative generator for both manual creation and Legacy Import), never client-supplied,
  never reused after delete, concurrency-safe via a transactional row-lock increment.
  `BillingEntity` gained a required, immutable, unique `customerCodePrefix`.
- **Customer names are now bilingual**: `companyName` replaced by nullable `nameEn`/`nameAr`, at
  least one required (service-layer validation). Legacy Import auto-classifies the single source
  name column by Arabic-script detection (`name-language.util.ts`), not translation. Duplicate
  detection now compares both name fields and is scoped to the row's own Billing Entity — a name
  match across different Billing Entities is no longer a duplicate candidate at all.
- Schema/migration `20260908000000_customer_code_sequences_and_bilingual_names`. No renumbering of
  existing `LEG-C-*`/`LEG-S-*` codes, per explicit owner instruction (customers are being deleted
  and re-imported after this ships).

Verified: `prisma validate` + `db:generate`, strict typecheck, lint, 174 tests / 44 suites, both
production builds. **Not yet deployed.** Unlike other recent updates, this one requires
`db:migrate:deploy` before the app will even start against the live schema — see the deploy
sequence below.

## Legacy Import audit after the bilingual-name/customer-code change (commit `196f8f1`)

The owner asked for a focused audit of Legacy Import specifically. The frontend/backend bilingual
name contract was already fully consistent (`nameEn`/`nameAr` everywhere, no stale `companyName`)
— confirmed by grep and by reading every file the owner named. Two real bugs found and fixed
instead:

- **Mixed Arabic+English source names** (e.g. "Khayrat Al Shobak خيرات الشوبك") previously landed
  entirely in `nameAr` (any Arabic character present -> whole string classified Arabic).
  `name-language.util.ts`'s `splitBilingualName()` now safely splits a clean one-sided "Latin
  block, then Arabic block" (or reverse) into both fields; anything structurally ambiguous
  (interleaved scripts, a Latin-Arabic-Latin sandwich) still preserves the whole original string
  unsplit — no translation, nothing invented or discarded.
- **Canonical customer identity ignored Billing Entity (the critical one)**:
  `createCanonicalBatch()`'s customer-reuse reference was keyed on source `Customer_ID` alone, so
  a canonical customer with subscriptions under *both* Billing Entities (a real case in the
  workbook: `CUST-0005` / `mpr.com.sa`) would have its second Billing Entity's subscription
  silently reuse the first Billing Entity's customer on approval — merging what must be two
  separate `FFxxxx`/`NSxxxx` customers into one. Fixed by folding the row's resolved Billing Entity
  into that reference. `ATTACH_EXISTING` was already fully exempt (verified with a test); Customer
  Codes still come only from the existing shared `CustomerCodeService`, no second generator.

Also fixed two small UI-wording gaps in the same area: `customerCombinedLabel()`'s separator ("/" ->
"·") and the Attach Existing Customer combobox now shows the Customer Code alongside the name
(similarly-named customers across Billing Entities are expected and valid). Duplicate detection's
Billing-Entity scoping was reviewed and confirmed already correct from the prior update — a
regression test was added since none existed for that specific case.

Verified: strict typecheck, lint, 183 tests / 44 suites (12 skipped live-DB specs, unaffected — no
schema touched), both production builds. **Not yet deployed or tested by the owner.**

## Filters on Customers and Subscriptions pages (commit `796620f`)

Customers gained a Billing Entity filter (backend already supported it, just wasn't in the UI) and
a new created-date range. Subscriptions had Service Type and renewal-date-range support in the
backend but not the UI — exposed both — and gained three new filters: Package (cascades from the
selected Service Type), Billing Entity (via the customer relation), and Currency. Both pages got a
"Clear filters" button, matching the filter-bar pattern already used on Renewal Cases. Verified:
strict typecheck, lint, 186 tests / 45 suites, both production builds. **Not yet deployed.**

## Resolved — Renewals page crash (commit `8283162`)

The reported "not working from the beginning" was an actual browser crash: `Uncaught TypeError:
Cannot read properties of undefined (reading 'map')`. Root cause: `renewal-cases-manager.tsx`
called `GET /service-types` expecting a paginated `{ data, meta }` response (like `/renewal-cases`
and `/communication-outbox`, which genuinely are paginated) and read `.data`, but that endpoint
returns a **plain array** — `apiRequest<T>()` has no runtime validation, so the wrong generic type
silently produced `undefined`, and the crash only surfaced later at `.map()` in render.
`subscriptions-manager.tsx` already called the same endpoint correctly, which is how the owner
found the mismatch. Fixed the call/consumption, and added a defensive `?? []` fallback on all three
array-typed state setters in that component. `apps/web` has no test runner configured at all, so
instead of introducing one, added an API-side contract test pinning `/service-types`'s actual
(unpaginated) response shape. Verified: strict typecheck, lint, 187 tests / 46 suites, web
production build. Not yet confirmed fixed by the owner in the browser.

This was unrelated to the bilingual-name/migration work from a few updates ago — that "not yet
migrated" hypothesis was reasonable given the evidence at the time but wasn't the actual cause;
this bug predates that work entirely.

## Renewals page turned into an operational workspace (commit `835f7d1`)

Full 26-point rework, delivered after the crash fix above: overview cards (due within 7/30 days,
overdue, awaiting customer, on hold — RenewalCase-based, not raw subscriptions, and independent of
the table's filters); richer filters (search now covers Customer Code too; a new urgency filter
replaced the old exact-day `daysBeforeDue` dropdown with proper overdue/today/week/month range
buckets; new Package and Billing Entity filters; Clear filters); a much richer table
(Due/Days-left/Customer/Subscription/Service+Package/Amount/Billing-Entity/Status/Reminder/Actions,
with clickable Customer and Subscription links reusing the existing `?edit=` deep-link); a new
detail modal (`renewal-case-detail.tsx`) with customer/subscription sections, direct navigation
links, a renewal timeline built from the *actual configured* `ReminderRule`s (not hardcoded),
full communication history, and the hold/mark-* workflow actions; the Communication Outbox kept
but collapsed by default with its own filter, explicitly secondary. New backend:
`GET /renewal-cases/summary` and four intentional workflow-action endpoints
(mark-awaiting-customer/accepted/do-not-renew/fulfilled — not a generic status editor; Phase 3
invoice/payment states deliberately not exposed). No schema change. RenewalCase stayed the core
entity throughout, per explicit instruction — never became a second subscriptions page.

**Confirmed, unfixed (reported, not silently changed) renewal-engine limitation**: `evaluateAll()`'s
own subscription query only considers `renewalDate >= today`, so a subscription that's already
overdue *before the engine ever evaluates it* never gets a `RenewalCase` created and never appears
on this page at all. A case created while still upcoming, that later becomes overdue, is never
hidden or deleted — it correctly shows as "N days overdue," exactly as specified. See
`SESSION_HANDOFF_2026-08-29.md` for the exact query location if this needs a fix later.

Verified: strict typecheck, lint, 202 tests / 46 suites, both production builds. **Not yet tested
by the owner.**

## Subscription Code redesign — `<CUSTOMER_CODE>-S<NN>`, replacing `LEG-S-*` (pushed to `origin/main`, not yet deployed)

Same treatment the Customer Code work gave `customerCode`, now applied to `subscriptionCode`: a new
`SubscriptionCodeSequence` model + `SubscriptionCodeService` (one row per Customer, concurrency-safe
via a locked `upsert` inside the caller's transaction — direct structural mirror of
`CustomerCodeSequence`/`CustomerCodeService`) is now the single generator for both manual creation
(`SubscriptionsService.create()`) and Legacy Import (`LegacyImportService.approveRow()`, both
`CREATE_NEW` and `ATTACH_EXISTING`), producing `FF0001-S01`, `FF0001-S02`, ... — the sequence is
per-Customer, not global or per-Billing-Entity. `subscriptionCode` was removed from
`CreateSubscriptionDto` entirely (the API rejects a caller-supplied one, via the existing
`whitelist: true` validation pipe — not just a hidden frontend field) and `customerId` was removed
from `UpdateSubscriptionDto` (a subscription's Customer is now immutable after creation, since the
code encodes it). **Unlike the Customer Code work, this one migrates existing data in place** — the
owner explicitly required no re-import: migration
`20260909000000_subscription_code_sequences_and_backfill` deterministically backfills every existing
subscription's code (ordered per-Customer by `created_at` then `id`), preserving every Subscription
id and every foreign-key relationship (`RenewalCase`, `CommunicationOutbox`,
`LegacyImportSubscriptionLink`, etc. all key off the id, never the code). Verified end-to-end against
a real local MariaDB 12.1 database in-session (seeded mixed old-format codes, applied the migration,
confirmed exact expected ordering/ids/sequence-seeding), not just reasoned about. The old
`LEG-S-<hash>` generator (`generatedCode()` in `legacy-import.service.ts`) is deleted; `LEG-S` no
longer appears anywhere except historical `sourceLegacyReference`/`AuditEvent` data (untouched, on
purpose) and comments/test names documenting the removal. UI: every ambiguous "Code:" label (the
direct cause of the owner's "why does the customer have Code: LEG-S-..." report — the Renewal Case
detail modal showed a bare "Code:" under both its Customer and Subscription sections) now says
"Customer Code:" or "Subscription Code:" explicitly.

Verified: `prisma validate`/`generate`, strict typecheck, lint (both packages, zero warnings), 222
tests / 50 suites (210 passed, 12 skipped — live-DB suites only), both production builds, and the
migration itself against a real MariaDB as described above.

**Owner review round (same day) caught 3 real production-safety bugs in the migration SQL before
allowing a push**: `LPAD` silently truncating past 2 digits (would have collided subscription #100
with #10), the data rewrite not being wrapped in a transaction (a mid-failure would have left
production on temporary codes), and the temporary rename namespace not being provably collision-safe
against historical free-text codes. All three fixed (the migration now does a preflight
validate-and-guard pass via two temporary mapping tables — real `UNIQUE`/`CHECK`/`PRIMARY KEY`
constraints proving no collision or length overflow is possible — then wraps the actual rename in an
explicit transaction) and re-verified against a real MariaDB, including deliberately reproducing each
original bug first to confirm the fix actually addresses it, not just re-running the happy path. See
`SESSION_HANDOFF_2026-08-29.md`'s "2026-09-09 (same day, follow-up)" entry for the full detail.

A fourth review round then caught the new `subscription_code_sequences` FK being `ON DELETE
RESTRICT`, which would have broken the existing, unmodified `CustomersService.deleteCustomer()` flow
for every customer with a subscription. Fixed to `ON DELETE CASCADE ON UPDATE CASCADE` (schema +
migration), with a new live-DB test proving both that deleting one Subscription never touches the
sequence and that a Customer with a generated sequence still deletes cleanly through the real
`deleteCustomer()` workflow.

**Committed locally as four commits and pushed to `origin/main`** (`a3e73b6..190a11b`) after the
owner's review. **Not yet tested by the owner in the browser** and **not yet deployed** — see
`SESSION_HANDOFF_2026-08-29.md` for exact deployment steps (this one needs a real
`db:migrate:deploy` — it rewrites data, not just schema).

## Create/Edit Subscription workflow redesign — locked/searchable Customer selection, one coherent date model (pushed to `origin/main`)

Two problems fixed: (1) "Add another subscription to this customer" from Customer Details still
showed a full Customer dropdown instead of using the already-known customer; (2) Start Date, Renewal
Interval, and Renewal Date could be filled in as three independent, contradictory fields.

Customer selection now has two modes on the shared `SubscriptionModal`: a `lockedCustomer` prop
(opened from Customer Details, or the Subscriptions page with `?customerId=` in the URL) renders the
Customer read-only using its real database id — no dropdown, no re-selection; without it, the
**existing** `CustomerCombobox` (already used by Legacy Import, reused as-is) provides searchable
selection by Customer Code, English name, or Arabic name. The old 500-row customer-list fetch that
powered the giant dropdown is gone.

Renewal Date is no longer independently enterable: a new shared `addCalendarMonths(date, months)`
helper (`packages/shared`, imported by both frontend and backend — one algorithm, not two) computes
it from Start Date + Renewal Interval, calendar-month-accurate with end-of-month clamping (31 Jan + 1
month → last day of Feb). `CreateSubscriptionDto` no longer accepts a `renewalDate` field at all —
the server always derives it — and `renewalIntervalMonths` is now required. `SubscriptionsService.
update()` only recalculates when Start Date or Renewal Interval actually change; opening Edit and
saving unrelated fields never touches a historical Renewal Date. Billing Frequency remains fully
independent (verified via a parametrized test across all six values). Legacy Import, the Renewal
Engine, and `contractTermMonths`/`ServicePackageTerm` were inspected and confirmed unaffected/unused
respectively — none were touched.

No database migration — none was needed. Verified: `prisma validate`, strict typecheck and lint
across all three packages (`@cp/shared`/`@cp/api`/`@cp/web`), 264 tests / 54 suites (242 passed, 22
skipped — live-DB-only), both production builds. **No browser-automation tool is available in this
session, so the UI was not manually clicked through** — disclosed rather than claimed as tested. See
`SESSION_HANDOFF_2026-08-29.md`'s "2026-09-09 (later same day)" entry for full detail.

Owner review across several follow-up rounds hardened the date-model contract further: rejected an
explicit `null` for `renewalIntervalMonths` on update (would have cleared a modern subscription's
interval), closed a gap where a modern subscription could still be given an arbitrary `renewalDate`
when neither Start Date nor Renewal Interval were in the same request, switched the legacy-mode gate
from a falsy check to an explicit nullish check (`== null`, so a stored `0` is never mistaken for "no
interval"), and replaced silently discarding a modern subscription's supplied `renewalDate` with an
explicit `BadRequestException`. All squashed into the one pushed commit above; see
`SESSION_HANDOFF_2026-08-29.md` for each round's detail.

## Subscription deletion (not yet committed)

The owner is testing with real customers, created a subscription by mistake, and had no way to
remove it — there was no delete path anywhere in the app (confirmed by inspection: no `DELETE`
route, no service method, no UI button; only whole-Customer deletion cascaded through subscriptions).

Added `SubscriptionsService.remove()` — cascade order copied directly from the existing
`CustomersService.deleteCustomer()` pattern, scoped to one subscription: blocks with a
`BadRequestException` if any non-terminal Renewal Case exists for it, otherwise deletes its
`CommunicationOutbox`/`RenewalEvaluationDecision`/`RenewalHold`/`RenewalCase`/
`LegacyImportSubscriptionLink`/`SubscriptionIdentifier`/`SubscriptionConnection` rows and then the
subscription itself, in one transaction, with an audit event. Does not touch
`SubscriptionCodeSequence` (no FK exists), so a deleted subscription's number is never reused.
`DELETE /subscriptions/:id` added, `@Roles('ADMIN', 'ACCOUNTANT')` — same as create/update on this
resource. Frontend: a `Delete subscription` button in the edit view with a `window.confirm(...)`
matching the existing Customer-delete confirm's wording style.

Verified: typecheck and lint clean, 274 tests / 54 suites (252 passed, 22 skipped), both production
builds. The active-Renewal-Case guard was confirmed to have real teeth (removed it in the mirror,
watched the test fail, restored it). See `SESSION_HANDOFF_2026-08-29.md`'s "2026-09-09 (later same
day, fourth follow-up)" entry.

## Staging CAPTCHA deployment patch

The internal staff-only Control Panel supports `CAPTCHA_PROVIDER=none` in production. Login then
requires only email and password; credential validation, lockout, secure cookies, origin/CSRF
protection, RBAC, and audit behavior remain unchanged. Turnstile and reCAPTCHA retain credential
validation, and mock CAPTCHA remains prohibited in production.

## Phase 2 renewal behavior

The approved deterministic renewal engine remains unchanged except for additive support for an
explicit renewal interval. Existing frequency behavior remains the fallback. Reminder milestones,
outbox idempotency, BullMQ worker separation, business timezone, multi-hold aggregation, RBAC, and
audit behavior remain covered by the full test suite. No SMTP delivery or Phase 3 integration exists.

## Deployment model

Live at `crm.nusrv.com` (Plesk 18.0.80, Node.js 22.23.2, MariaDB 11.4.7, Redis 7.4.11). The owner
deploys manually after reviewing each GitHub change; Claude Code sessions do not have Plesk/SSH/
database access and do not deploy. Every session's own local verification (typecheck, lint, tests,
production builds) is therefore against the code only, never against the live database — MariaDB
constraints, Redis/worker behavior, and a real import approval have only ever been exercised by the
owner directly on `crm.nusrv.com`, not reproduced in a session. Treat any session's "verified"
claim as scoped to that.

## Required owner/operator actions

1. **This deploy requires a migration** (unlike the last several): `git pull`, `npm ci`,
   `npm run db:migrate:deploy`, `npm run db:generate`, `npm run build`, restart the API/web/worker
   processes. The migration drops `customers.company_name` (copying it into `name_en` first) and
   adds a required `customer_code_prefix` to `billing_entities` (auto-backfilled `FF`/`NS` for the
   two existing entities). After deploying, create a test customer under each Billing Entity and
   confirm it gets `FF0001`/`NS0001`; deactivate a customer with an active subscription and confirm
   the subscription flips to `SUSPENDED`.
2. Deploy the current `main` branch and test the dashboard UI/UX overhaul and the collapsed-sidebar
   layout fix described above, especially on the Legacy Import page. This has not been tested
   against a live deployment yet. **Priority**: retest text search on Customers, Subscriptions,
   Renewal Cases, and Communication Outbox — all were likely silently broken (500 or no results)
   until the `mode: 'insensitive'` fix above.
3. Add `USD`, `SAR`, and `EUR` in Currencies / Rates with real rates before approving any row
   priced in them, if not already done.
4. Approve the rows that land at `READY_FOR_APPROVAL` directly; work through the remainder's
   package-classification decisions (the same 129-row backlog Phase 2.1 already identified).

## Integration status

- MariaDB: Phase 0–3.1 schema/migrations and guarded tests prepared; Phase 0–2.2 live and in use on
  `crm.nusrv.com`; Phase 3/3.1 migrations not yet deployed to `crm.nusrv.com`; not independently
  re-verified against a live disposable database from inside the Phase 3.1 session (deferred
  pre-production item — see `PHASES/PHASE_03_1_ADMIN_SETTINGS.md`)
- Redis/BullMQ: approved Phase 2 scheduler/worker preserved; Phase 3 mail/AI queues added; live
  runtime not independently re-verified from inside a session
- Mail (SMTP/IMAP): real transport/reader implemented (Slices B/C) with Microsoft 365 OAuth2
  support; no real Outlook tenant has been configured/smoke-tested in any session
- AI classification/routing: provider-neutral gateway implemented (Slices D/F/G, corrected
  2026-09-24 — OpenAI/Anthropic/Google Gemini adapters, admin-selectable); the owner has configured a
  real Google Gemini API key/model in the live deployment and run a real Test AI against it (which
  surfaced, and this session fixed, the 2026-09-27 thinking/visible-output bug — see above); OpenAI
  and Anthropic credentials remain unconfigured/un-smoke-tested; AI Processing itself remains OFF
- Administration settings (Phase 3.1, corrected 2026-09-23 and 2026-09-24): DB-backed, admin-managed
  Mail/AI operational control plane live in code, with no env var able to override or duplicate that
  DB state; `/dashboard/settings` UI complete, including a real AI provider selector
  (OpenAI/Anthropic/Google Gemini) and an Integration Health "Effective Status" breakdown
  (Configured / Operationally enabled / Deployment adapter / Effective) for SMTP/IMAP
- Technical Connections: secure configuration/mapping only; no external provider calls
- JoFotara: Phase 4A/4B implemented locally; production submission OFF by default, no real acceptance call yet.
- Collection, technical suspension and MCP remain later phases.

## Next allowed work

Owner review/deployment preparation for Phase 4A/4B and a legitimate first human-initiated commercial
invoice after deployment. Follow PHASES/PHASE_04_FAWTARA.md. Do not send dummy invoices as credential
tests. Real Mail/AI acceptance remains independently deferred. Payment Receipt/collection is not
started; later receipt must use supplied docs/templates references WITHOUT the stamp/seal.

## Phase 4 verification

Verification is performed only in C:\sgv\phase4b_verify, outside the source repository.
Final counts and migration results are recorded in docs/phase4-verification.md: 1,181 tests passed,
120 existing live tests skipped; Prisma/typecheck/lint/builds passed; all 15 migrations deployed to
a fresh disposable MariaDB 11.4.7 database, with four populated-upgrade/retention/CAS checks passing.


## Multi-issuer branding verification (2026-11-18)

One shared approved layout now supports COMPANY/INDIVIDUAL issuers, optional immutable logos,
per-issuer presentation defaults and retained per-invoice snapshots/visibility overrides. Official
seller identity remains mandatory independently of UBL data. No silent issuer data overwrite or
Future tax-number inference; ADMIN must review/save approved presets and authoritative identifiers.

Verification: Prisma validate/generate, strict typecheck, lint and all production builds passed.
Full regression ran once: 1,201 passed, 120 existing gated tests skipped. Four new branding MariaDB
checks passed; all 16 migrations deployed to a fresh disposable MariaDB 11.4.7 database. Six compiled-
CSS browser/PDF examples are single-page A4. See docs/multi-issuer-branding-verification.md.
Existing baseline dependency audit has five critical advisories requiring separate pre-production
review; this pass adds none. Owner review remains required before push/deployment. No real JoFotara
request occurred. Payment Receipt remains deferred without its source stamp/seal.


## 2026-11-25 — continued release programming pass

- Explicit Sent future-only baseline, bounded periodic observation and stop wired behind default-off P2_SENT_OBSERVATION_ENABLED. Local connection epoch and generation-scoped keys preserve history and fence settings A→B→A. ADMIN activation/stop audit and session recheck. No delivery inference from Sent. Independent provider account/event authentication remains unimplemented; do not claim confirmed-provider coverage or full release acceptance.
- Operator labels distinguish dispatch from recipient delivery and official invoice recording from live JoFotara submission. Added identity and disposable database repoint regression coverage.
- 16 isolated Node contracts passed; exact helper blobs matched, isolated UI TypeScript checks passed. Full workspace, browser and physical migration/worker tests remain pending.
- Plesk runbook includes live preflight, old-worker freeze, database backup/restore, migration boundaries, destructive test isolation and default-off features. No deployment occurred.


## 2026-11-25 — release-blocker hardening and owner sequencing

- OAuth secret rotation uses process-local HMAC cache identities; invoice creation modal cannot close during save; production env samples corrected; explicit release-only MAIL_WORKERS_PAUSED freeze and independent SMTP/IMAP readiness; UTC cutover preserves unchanged values, supports explicit clear; optional P2 worker startup schema checks. No live mail or database mutation.
- Nine isolated Node tests (3 OAuth, 2 maintenance, 4 UTC cutover) passed against matching source blobs; strict isolated TypeScript passed. Source validation script syntax and two refusal guards tested. Full source build/Jest/lint/Prisma/browser not run on current head. Manual workflow delegates to isolated source runner; no automatic triggers.
- Owner directed physical MariaDB tests after deployment, still on separate disposable DBs/restored copy. Before live start, backups, migration application, verified configuration and stopping old processes remain prerequisites. Maintain worker freeze and feature gates until acceptance. Provider-authenticated event adapter remains open; no invented provider proof and no silent scope waiver.


## 2026-11-25 — Plesk source handoff, report isolation and financial consistency

- Detected reports are quarantined before customer correlation. Capture off retains the UID and reports degraded mailbox health; capture on retains separate review evidence. Oversized uninspected header regions are review-only. Ambiguous Sent LIST preserves the existing cursor. New regression fixtures cover the guard; no automatic mail or customer decision.
- Subscription invoice creation now checks the active legal issuer within the transaction. One-time drafts require a buyer name, registered drafts prefer an active primary phone, and individual issuer drafts remain possible without enabling officialization. Added invoice regression fixtures.
- Outbound evidence distinguishes corroborated SMTP acceptance, simulated sending, unverified evidence and review-required history, never recipient delivery. The original resend guards are unchanged.
- At 9c634a81 ten standalone tests passed against matching Git blobs. No new migration, full build, Nest regression or physical DB test executed. Owner explicitly directs full build on Plesk and physical DB tests after deployment in isolated schemas. Source is a candidate for the isolated Plesk pull and pre-switch source checks, not a production certification. Remaining external requirements: independently verified provider event adapter and approved individual invoice design. Keep mail paused and release gates off initially; review-only capture and queue must be validated before routine mail processing.
