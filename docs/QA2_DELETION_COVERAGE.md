# QA2 — ADMIN deletion coverage and unresolved integrity dependencies

Date: 2026-12-06
Branch: `work/r6-qa1-remediation`
Source checkpoint: `4e4ee327a38f082560bac153dfe7391860e3a439`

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
| Reminder rule | Partial | Delete when no recorded outbox refers to it. |
| Reminder template | Partial | Delete when no reminder rule refers to it. |
| Notification rule | Partial | Delete when no recorded outbox refers to it. |
| Legacy import batch | Implemented | All statuses, detach import links; live records and prior approval audits retained. |
| Legacy import row | Implemented | All statuses, detach import links and recompute remaining batch status; original workbook source-row count retained. |
| Renewal case | Open | No independent delete route; active subscription reconciliation would recreate same cycle; required outbox/hold/evaluation relations and invoice source associations. |
| Communication thread / individual email | Open | No independent deletion route; provider re-ingestion/deduplication, thread correlation, classifications, reply/renewal outboxes and evidence must be preserved or explicitly detached. |
| Outbox / uncertain send / mail evidence / Action Queue | Open | No general delete route; deletion while worker may be sending or acceptance uncertain can erase evidence and permit unsafe retries. |
| Audit, sequence counters, sessions, internal evidence and system configuration | Open / reserved design boundary | Distinguish user-selected business data deletion from deletion of security/financial integrity records; no blanket audit erasure or counter reset. |

## Required remaining design and implementation

1. Preserve original billing/subscription values by decoupling required master-data references from immutable snapshots where necessary. Establish an explicit policy for required master-data deletion: reassignment, nullable snapshot-backed relationship, or owner-selected dependent deletion. Do not silently delete unrelated invoices/subscriptions or change contract currency. Preserve issuer number allocation history independently before allowing issuer deletion/recreation.
2. For referenced staff/configuration records, decouple historical attribution and immutable settings snapshots as appropriate. Retain the established reauthentication, MFA, current session and at-least-one-ADMIN guarantees. For renewal rules/templates, preserve historical message evidence and determine how deleted defaults are handled by explicit seed runs; do not restart customer-reminder automation.
3. Design renewal case deletion together with the reconciliation policy. A physical deletion without a durable cycle-level decision will recreate a new record from the same active subscription. Preserve formal invoices and actual subscription renewal dates; no implicit customer decision.
4. Design local message/thread deletion with durable provider identity/tombstones, pending/in-flight-send coordination, and safe handling of SMTP-uncertain evidence. No provider-side mailbox deletion. Keep thread correlation and audit traceability; review dependent AI records only as historical data, not operational AI.
5. Review the final reachable UI routes, conditional states, validation/exception paths and invoice/receipt print output. Verify latest authoritative company reference PDF and approved individual layout against rendered PDFs in the authorized environment. Do not claim visual parity from source alone.
6. After source review and explicit deployment authorization, run the existing Plesk-only typecheck/lint, Prisma validation, full isolated mock regression, renderer and production build, then controlled live/browser acceptance. Do not use destructive test fixtures against application data.

## Verification status

GitHub source changes only. No test, typecheck, lint, build, browser, live MariaDB or rendered-PDF verification executed in this continuation. No schema changes or migration introduced. No merge or deployment. QA2 remains open; the restrictions above are not approved exceptions.
