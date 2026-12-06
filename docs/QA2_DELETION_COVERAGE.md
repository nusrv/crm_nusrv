# QA2 — ADMIN deletion coverage and unresolved integrity dependencies

Date: 2026-12-06
Branch: `work/r6-qa1-remediation`
Source checkpoint: `cd681ecabaa4c7f38509b0132289fdac43d4a029`

## Controlling requirement

The owner states that ADMIN permanent deletion of any CRM record without mandatory reason or lifecycle-state restriction is a longstanding requirement, not a new feature. This review does not create a new owner policy. Source changes must remain local to the CRM, preserve unrelated records and their audit attribution, and never execute external service/JoFotara/mailbox deletion. The existing scope also protects audit history, invoice snapshots, communication threading, numbering and identity integrity. A database constraint is not evidence of owner acceptance of a deletion restriction. No deletion has been performed against live data.

## Current source coverage

| Record / surface | Source status | Behavior or remaining restriction |
| --- | --- | --- |
| Customers | Implemented in prior QA2 | Permanent local delete; dependent subscriptions/renewal data removed, independent invoice snapshots detached. |
| Subscriptions | Implemented in prior QA2 | Permanent local delete; dependent renewal/mapping/source links removed; independent invoices retained. |
| Invoices | Implemented in prior QA2 | All statuses; transaction removes dependent payment/receipt/QR/submission records; audit retained. |
| Payment / receipt | Implemented in prior QA2 | Permanent local deletion, independent renewal state preserved. |
| Customer email, phone, combined contacts | Implemented in prior QA2 | Local deletion; legacy email/phone fallback cleared; independently stored channels preserved for combined-contact deletion. |
| Technical connections / subscription mappings | Implemented in prior QA2 | Local connection/mapping deletion, no external action. |
| Service package | Implemented in prior QA2 | Detach subscription package FK and preserve snapshots, remove package terms. |
| Service type | Partial | Required FK from subscriptions/packages; reassignment required, not a status restriction. |
| Currency | Non-JOD implemented, runtime unverified | Delete current definition; nullable reference; preserve contract denomination, amount and recorded rates; disable matching active package terms; JOD base remains protected. |
| Billing entity | Partial | Required customer/invoice FK; issuer-specific configurations/import history and non-reusable customer/invoice counters. |
| JoFotara connection | Implemented for completed history, runtime unverified | Preserve historical original connection IDs/snapshots, remove credentials; pending/unknown external attempt recovery protected. |
| Mail configuration | Partial | Existing thread/message/outbox/DSN/cursor evidence and global-fallback risk protected. |
| Staff account | Implemented with security guards, runtime unverified | Delete live identity independently of historical actor IDs; import uploader snapshot; cancel safe pending sends; retain own/last-ADMIN, reauthentication and active-send guards. |
| Reminder rule | Implemented, runtime unverified | Detach historical messages and cancel safe queued sends; temporary processing guard. Seed skips deleted renewal defaults. |
| Reminder template | Implemented, runtime unverified | Detach/disable referencing rules, cancel safe queued sends, preserve history; active attempt guard; seed suppression. |
| Notification rule | Implemented, runtime unverified | Detach historical messages and cancel safe queued sends; temporary processing guard. Seed skips deleted renewal defaults. |
| Legacy import batch | Implemented | All statuses, detach import links; live records and prior approval audits retained. |
| Legacy import row | Implemented | All statuses, detach import links and recompute remaining batch status; original workbook source-row count retained. |
| Renewal case | Implemented, runtime unverified | All lifecycle states; audit cycle marker prevents same-date recreation; detaches invoice, preserves subscription tracking date; active send lease temporarily blocks deletion. |
| Communication thread / individual email | Implemented, runtime unverified | Physical selected record deletion; exact IMAP identity marker; dependent classifications and linked selected outboxes removed; immutable attempt/audit evidence retained. |
| Outbox / uncertain send | Implemented, runtime unverified | Separate renewal/operator outbox delete; hashed request/resend markers and retained evidence; canonical email survives separate outbox deletion; active lease temporarily blocks. |
| Action Queue DSN tasks/reviews | Implemented, runtime unverified | Physical local delete of follow-ups/reports, dependent observations removed with audit evidence identities retained; suppress identical re-observations; uncertain lanes use outbox deletion. |
| Audit, sequence counters, sessions, internal evidence and system configuration | Open / reserved design boundary | Distinguish user-selected business data deletion from deletion of security/financial integrity records; no blanket audit erasure or counter reset. |

## Required remaining design and implementation

1. Preserve original billing/subscription values by decoupling required master-data references from immutable snapshots where necessary. Establish an explicit policy for required master-data deletion: reassignment, nullable snapshot-backed relationship, or owner-selected dependent deletion. Do not silently delete unrelated invoices/subscriptions or change contract currency. Preserve issuer number allocation history independently before allowing issuer deletion/recreation.
2. Staff attribution, referenced reminder templates, deleted renewal defaults and non-JOD currency history now have source implementations. Validate all four migrations and cross-module writers/fixtures, permission and concurrent worker boundaries. Remaining configuration work is service types, billing issuer numbering and dependencies, mailbox history/routing, and the explicit security/internal-evidence boundary. Do not restart customer-reminder automation.
3. Source implementation added durable audit-backed subscription/due-date deletion suppression. Verify scheduled and manual reconciliation, new due date eligibility, stale-worker and concurrent deletion/fulfillment behavior on MariaDB.
4. Source implementation added exact IMAP identity and outbound request/resend tombstones, local thread/message/outbox deletion and active-lease guards. Verify concurrent ingestion, queueing, resend, worker claims and parent deletion on MariaDB. DSN task/review local delete and audit-backed re-observation suppression are implemented; verify exact-source replay, conflicting evidence and concurrent ingestion; no provider-side deletion.
5. Review the final reachable UI routes, conditional states, validation/exception paths and invoice/receipt print output. Verify latest authoritative company reference PDF and approved individual layout against rendered PDFs in the authorized environment. Do not claim visual parity from source alone.
6. After source review and explicit deployment authorization, run the existing Plesk-only typecheck/lint, Prisma validation, full isolated mock regression, renderer and production build, then controlled live/browser acceptance. Do not use destructive test fixtures against application data.

## Verification status

GitHub source changes only. No test, typecheck, lint, build, browser, live MariaDB or rendered-PDF verification executed in this continuation. New audit markers are required integrity data: do not erase the audit ledger or disable marker checks. Four source migrations introduced in checkpoint 4: 20261206003000, 20261206004000, 20261206005000, 20261206006000. None applied. Earlier migration history untouched. No merge or deployment. QA2 remains open; the restrictions above are not approved exceptions.


## Checkpoint 4 — new migration review gate

**QA2 continuation checkpoint 4 — 2026-12-06 (current; source only):** Commits abc3c9f, 26c7e2e, b738f34, 902ec8a and cd681ec on work/r6-qa1-remediation. QA2-02: Action Queue now has ADMIN local delete for delivery failure follow-ups and unverified reports, using transactional current actor/session checks and exact audit-backed evidence identities; uncertain sends use existing outbox deletion. Re-observed deleted evidence is suppressed; conflicting source bytes/identity remain reviewable; no external mailbox action. Reminder-template deletion detaches and disables referencing rules, cancels safe queued work, retains historical messages and rejects an active attempt. Seed skips deleted renewal defaults. JoFotara completed-submission history retains scalar original connection IDs and snapshots after credential deletion; pending/unknown submission recovery remains guarded and no fallback connection is selected. Staff authentication account deletion no longer requires deletion of historical attribution: original actor IDs retained and import uploader names snapshotted, operational creation paths recheck/lock a current ADMIN; own/last-ADMIN and reauthentication protections remain, safe pending sends cancelled and active sends guarded. Non-JOD currency definition deletion now uses nullable current-rate relation; original currency, price and recorded rate/equivalent remain unchanged, matching active package terms are disabled rather than erased, current equivalent becomes unavailable, and unrelated UI edits omit unchanged price/currency. Recreating a currency does not silently reconnect old subscriptions; explicit price/currency update restores a valid current link. JOD base definition remains protected. Four new unapplied migrations 20261206003000 through 20261206006000 (nullable template, historical JoFotara identity, historical staff identity, currency history). Existing migration history untouched. Added/updated regression coverage, but no execution, Prisma validation, build, typecheck, lint, live data operation or deployment. Engineering safeguards and detach/disable choices are not new owner-approved policy. Open: service-type dependencies, issuer/customer/invoice numbering and import/config dependencies, historical mailbox identities and safe routing after deletion, scope of internal evidence/security records, final UI conditional review and exact approved invoice PDF parity (reference binary inaccessible). Verify all migration SQL/indexes, all direct subscription writers/fixtures, package term selection, session/role and worker locking and audit tombstones in authorized Plesk-only isolated testing. QA2 remains OPEN; no merge, Pull or Deploy authorized.
