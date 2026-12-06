# QA2 — ADMIN deletion coverage and unresolved integrity dependencies

Date: 2026-12-06
Branch: `work/r6-qa1-remediation`
Source checkpoint: `39a582d0666ce7461b44d439f7e4471e215ec48c`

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
| Currency | Partial | JOD base conversion and required subscription currency FK; package prices also protected. |
| Billing entity | Partial | Required customer/invoice FK; issuer-specific configurations/import history and non-reusable customer/invoice counters. |
| JoFotara connection | Partial | Invoice and submission references protected. |
| Mail configuration | Partial | Existing thread/message/outbox/DSN/cursor evidence and global-fallback risk protected. |
| Staff account | Partial | Physical deletion of independent account; reauthentication and security boundaries; historical references protected. |
| Reminder rule | Implemented, runtime unverified | Detach historical messages and cancel safe queued sends; temporary processing guard. Explicit seed run may recreate defaults. |
| Reminder template | Partial | Delete when no reminder rule refers to it. |
| Notification rule | Implemented, runtime unverified | Detach historical messages and cancel safe queued sends; temporary processing guard. Explicit seed run may recreate defaults. |
| Legacy import batch | Implemented | All statuses, detach import links; live records and prior approval audits retained. |
| Legacy import row | Implemented | All statuses, detach import links and recompute remaining batch status; original workbook source-row count retained. |
| Renewal case | Implemented, runtime unverified | All lifecycle states; audit cycle marker prevents same-date recreation; detaches invoice, preserves subscription tracking date; active send lease temporarily blocks deletion. |
| Communication thread / individual email | Implemented, runtime unverified | Physical selected record deletion; exact IMAP identity marker; dependent classifications and linked selected outboxes removed; immutable attempt/audit evidence retained. |
| Outbox / uncertain send | Implemented, runtime unverified | Separate renewal/operator outbox delete; hashed request/resend markers and retained evidence; canonical email survives separate outbox deletion; active lease temporarily blocks. |
| Action Queue DSN tasks/reviews and mail evidence | Open | Retention and local deletion policy/design required; resolve is not physical deletion. |
| Audit, sequence counters, sessions, internal evidence and system configuration | Open / reserved design boundary | Distinguish user-selected business data deletion from deletion of security/financial integrity records; no blanket audit erasure or counter reset. |

## Required remaining design and implementation

1. Preserve original billing/subscription values by decoupling required master-data references from immutable snapshots where necessary. Establish an explicit policy for required master-data deletion: reassignment, nullable snapshot-backed relationship, or owner-selected dependent deletion. Do not silently delete unrelated invoices/subscriptions or change contract currency. Preserve issuer number allocation history independently before allowing issuer deletion/recreation.
2. For referenced staff/configuration records, decouple historical attribution and immutable settings snapshots as appropriate. Retain the established reauthentication, MFA, current session and at-least-one-ADMIN guarantees. For renewal rules/templates, preserve historical message evidence and determine how deleted defaults are handled by explicit seed runs; do not restart customer-reminder automation.
3. Source implementation added durable audit-backed subscription/due-date deletion suppression. Verify scheduled and manual reconciliation, new due date eligibility, stale-worker and concurrent deletion/fulfillment behavior on MariaDB.
4. Source implementation added exact IMAP identity and outbound request/resend tombstones, local thread/message/outbox deletion and active-lease guards. Verify concurrent ingestion, queueing, resend, worker claims and parent deletion on MariaDB. Define DSN task/review and evidence retention/removal; no provider-side deletion.
5. Review the final reachable UI routes, conditional states, validation/exception paths and invoice/receipt print output. Verify latest authoritative company reference PDF and approved individual layout against rendered PDFs in the authorized environment. Do not claim visual parity from source alone.
6. After source review and explicit deployment authorization, run the existing Plesk-only typecheck/lint, Prisma validation, full isolated mock regression, renderer and production build, then controlled live/browser acceptance. Do not use destructive test fixtures against application data.

## Verification status

GitHub source changes only. No test, typecheck, lint, build, browser, live MariaDB or rendered-PDF verification executed in this continuation. New audit markers are required integrity data: do not erase the audit ledger or disable marker checks. No schema changes or migration introduced. No merge or deployment. QA2 remains open; the restrictions above are not approved exceptions.
