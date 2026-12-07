# QA2 validation and acceptance on Plesk
Updated 2026-12-07. Applies to `work/r6-qa1-remediation`. Read [HANDOFF](../../HANDOFF.md) and the [current scope](../CURRENT_IMPLEMENTATION_SCOPE.md) before execution. This is a verification handoff, not authorization to deploy, modify live data, seed or send mail.

## 1. Source-only gate — before switching the application

Use a separate clean checkout on the Plesk host, with the Node runtime used for this release (Node >=22.12), locked npm packages and Chrome/Chromium available. Do not use the live application directory or copy its dotenv files. Fetch the branch, pin its exact reviewed HEAD (including documentation commits), and record it. For example, from an existing trusted repository checkout, when explicitly ready to begin verification:

```bash
git fetch origin work/r6-qa1-remediation
git worktree add --detach ../nusrv-qa2-validation FETCH_HEAD
cd ../nusrv-qa2-validation
git rev-parse HEAD
git status --short
node --version
npm --version
bash scripts/validate-release-source.sh
```

The source script uses an isolated environment, mock providers and deliberately unreachable dependencies. It installs locked packages, generates and validates Prisma, checks types and lint, executes non-live Jest and standalone contracts, runs renderer/browser checks and builds. A missing Chrome executable, dependency problem, compile error or failed test is a blocker, not a reason to bypass a check. Preserve the complete sanitized failure output and exact commit; correct actual failures on the branch. Do not apply migrations, run seed, restart services, or enable workers on the basis of this step alone.

## 2. MariaDB verification — owner-approved sequencing only

The existing [Plesk recovery runbook](RECOVERY_PLESK_VALIDATION_RUNBOOK.md) describes the owner-directed post-deployment DB verification and separate deployment preconditions. Those historical branch names/checkpoints are not the current release. Before any separately approved live migration, require verified restorable backup, approved recovery plan, confirmed target/grants/schema history, stopped old writers/workers and maintenance freeze. MariaDB DDL is not fully transactional; do not blindly reapply a partially failed migration. No production destructive fixture or seed.

The current QA2 source contains nine unapplied migrations, beginning with `20261206003000_qa2_nullable_reminder_template` and ending with `20261207000000_qa2_currency_identity_pin`. The unpublished `20261206010000_qa2_mailbox_history` SQL was corrected before execution: an existing append-only DSN review trigger would reject the historical backfill. The corrected offline migration temporarily drops only the review UPDATE trigger, populates the two new metadata columns, restores the trigger immediately, then uses a live-pointer FK SET NULL action on mailbox retirement. The DELETE trigger remains in force. All prior applied migration files are unchanged. Mailbox deletion no longer issues UPDATEs against review evidence; capture-time label and content remain immutable. Keep writers stopped during the migration and verify both triggers are restored, historical rows match, and the exact pin/SET NULL behavior works. A partial migration failure is a recovery event, not authorization to keep the update trigger disabled. For the **new synthetic populated upgrade test**, have the DB administrator provision an empty disposable schema named `nusrv_legacy_qa2_upgrade_test` on loopback with a restricted test account; independently verify database identity and grants. Supply the same protected test URL in DATABASE_URL and MARIADB_TEST_DATABASE_URL without exposing credentials. Never use a live database or production account. From the verified checkout:

```bash
npm run test:db:mariadb -w @cp/api -- --suite qa2_upgrade
```

Do not pre-migrate this schema. The test applies the pre-QA2 migrations, inserts synthetic old-schema records, applies all subsequent migrations individually, checks backfilled live pointers and historical values, invokes real local retirement services, checks surviving records and rejects invalid new links. It refuses nonempty or mismatched schemas; it never drops the schema and preserves synthetic rows for investigation. A rerun requires the DBA to recreate a new empty dedicated schema. This test is not a substitute for a restored populated-copy rehearsal or concurrency tests.

The existing suite launcher now supports **13** independent targets: core, phase2, phase21, subscription_backfill, subscription_sequence_delete, phase3a, phase3b, phase3c, phase3d, phase3e, phase4, branding, qa2_upgrade. All-suite mode requires an explicit dedicated URL for each of these 13 schemas. Use the separately isolated P1/P2 finance and evidence tests described in the recovery runbook. Never share a schema between destructive fixtures. Capture each result independently. The new populated fixture does not require any real SMTP, IMAP, Fawtara or external service calls.

A separate restored copy of the deployed database is still required for actual upgrade verification: compare before/after counts, monetary totals, original IDs, invoice and receipt snapshots, actor attribution, mail/thread identity and audit retention; check schema constraints/triggers and migration history; rehearse failures and recovery without touching production data. Revalidate concurrent create/update/delete, outbox acceptance, resend and renewal fulfillment lock behavior on dedicated test data. Preserve all provider uncertainty; no automatic customer sends, AI or external server actions.

## 3. Acceptance matrix — evidence, not implementation claims

| QA2 item | Required observable acceptance |
|---|---|
| QA2-01 invoice workflow | Create and edit a draft; no standalone Check invoice or Preflight panel. Necessary server-side validation is concise. Record external official invoice with graphical QR and real official values. |
| QA2-02 local deletion | ADMIN can permanently delete supported business records, including final invoice, payment/receipt, customer/subscription, catalog and configurations; independently retained snapshots/history stay readable. Verify active-attempt/uncertain external and authentication integrity safeguards explicitly. No external provider deletion. |
| QA2-03 print layout | Compare company and individual draft/final PDFs with the approved references; no draft watermark, internal reference or invented official number on a draft. QR and official identifiers differ only as required. Compare receipt PDF separately. |
| QA2-04 invoice profile | No Official Invoice Profile control or requirement for manual recording. |
| QA2-05 subscription/renewal | No server activation/suspension/Hold action in daily CRM workflow. Manual BILLING-recipient reminder with optional registered CC; correct issuer mailbox; reply/review/clarification and accepted renewal; fulfillment requires verified same-cycle official invoice, not payment. Only fulfillment changes the actual tracking date. |
| QA2-06 UI | Check all routes and meaningful conditional states (empty, populated, detached/history, failure, confirmation, permission and maintenance). No PHASE/development text or irrelevant placeholders. Retain actionable errors. |

Use designated test records and isolated mailboxes under separate authorization. Review the reference files in `docs/templates/` (especially `nusrv_invoice_latest_reference.pdf`, `invoice_original.pdf`, and `payment_receipt_original.pdf`). The source inspection and renderer assertions do not prove visual equality; record actual side-by-side printed output and any differences. No new print design has been approved here.

## 4. Evidence to return

Exact source SHA; source validation command results (Prisma, Typecheck, Lint, Jest counts, standalone contracts, browser/renderer, Build); each isolated DB suite outcome; populated-copy rehearsal and backup/restore proof; migration status; visual comparisons; QA2-01 through QA2-06 owner acceptance. Record defects and fixes in the operational register and HANDOFF. Do not declare PASS, merge, deploy or unpause mail from source edits alone. At this handoff none of these runtime gates has been executed.
