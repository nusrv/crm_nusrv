# NUSRV CRM — remaining implementation roadmap

Owner-approved R1–R6 correction sequence. The authoritative business rules remain in CURRENT_IMPLEMENTATION_SCOPE.md and the approved owner requirements. Do not infer completion from a commit or a successful compile.

## R1–R5 source delivery

Baseline deployed revision: 2f542829882a62926c8a342e92cba19e412c78f4.

- R1/R2 (4abbe4e): visible per-case manual reminder, registered contact preview, explicit send, verified SMTP acceptance summary, shared unread/review, exact selected reply review, clarification, proposed period and audited historical recovery.
- R3 (6a1dc3d): invoice payment and receipt panel, partial/multiple payments, correction/void/history, QR history, explicit officialization and deferred real JoFotara submission.
- R4/R5 (7eac84e): remove operational AI controls; advanced identifiers, settings and readable states; direct links from customers and communications; shared read state; outbound evidence and warned explicit resend controls.
- Follow-up in this revision: unambiguous inbound replies open human review; stale manual reminders are guarded at eligibility and durable attempt boundary; targeted review/ingest tests; explicit refresh.

## R5.1 — source closure before Plesk

The owner requires completing all available programming work before any Plesk build/deployment. This is not a new product scope. Source corrections since 5cea3fb:
- 9b02e4d: manual Waiting for Customer endpoint now rejects bypass; selected-reply acceptance/rejection and shared read marking are atomic; renewal revision CAS and explicit ADMIN route metadata.
- ddf4553: per-message bounded, exact mailbox Sent-header observations and stored failure follow-ups; no recipient delivery inference.
- 2793902: revision-bound draft/review submission, stale resend rejection, new inbound-reply revision fence, limited reply read projection, strict verified-official print eligibility and regression coverage.
- 5ee549d: manual (not automatic milestone) history, truthful uncertain label and bounded batched reminder counts, verified official-invoice eligibility in renewal UI, ADMIN operational affordances and page filter reset.
- Current follow-up: SMTP mock vs real acceptance regression cases, stale worker revision, explicit ADMIN communications routes, exact SMTP corroboration of historical DSN follow-up display.

- 0a375ee / e86063a: fail closed on duplicate durable system mail-attempt IDs even when one start is malformed; add regression coverage for both event orders and an unrelated malformed start. Tests added, not executed.

## 2026-11-29 final source review

See [R5.1 final source closure audit](R5_1_FINAL_SOURCE_CLOSURE_AUDIT.md), covering all 29 scope sections and OD-1–OD-12 at targeted source-review depth. Corrected missing receipt action, explicit receipt numbering, invalid receipt print marking, legacy individual issuer snapshot fallback, invoice page numbering and inactive/mismatched renewal preview/resend safeguards. Source changes be55a38 through c5f649d; audit 38be58c. Owner directed that testing and builds be executed on Plesk rather than locally. No runtime claims; partial evidence for visual, modal, UI and architecture coverage remains explicit in the audit.

## Source closure, explicitly deferred integration and verification

- **OD-12 SmarterMail — mailbox-only integration (2026-12-01):** owner requires CRM to connect only to the sending/receiving mailbox, not a System Administrator account. The Webmail screenshots establish that a delivery-receipt preference exists, not that SMTP DSN is enabled or that Sent copies are automatically created. Use existing SMTP/IMAP transport, exact Message-ID threading, Sent-folder observation and review-only DSN capture. Commits 958e415, 1a28a52, 96b2dfc, 7e7b960, bce87f8, 4f09bdf and a110a51 request RFC 3461 DSN using the durable attempt UUID as ENVID for both renewal and operator-reply streams, only when real TLS IMAP review capture is enabled for the sending mailbox. Nodemailer negotiates the extension; no forced retry if DSN is unsupported. Requests use headers only; success/failure/delay reports remain untrusted review items. Source tests added, not run. No new dependency or migration. The authenticated provider-level evidence adapter remains unimplemented: no system credentials, privileged API, or trusted delivery/failure classification from raw DSNs. SMTP acceptance and a Sent copy are not recipient delivery. Lack of further evidence remains unknown/uncertain; no automatic resend. The mailbox-only route requires a controlled Plesk capability check and owner acceptance of the limited evidence, not a claim that every message can be definitively tracked.
- **OD-11 individual template — source implemented:** owner approved the independent personal invoice design on 2026-11-26. abbc007 / 4eb65d8 / 8d5a817 / 374ff75 / 955ddb9 enable manual officialization under the existing preflight, ADMIN, QR, reconciliation and revision checks. New official snapshots pin `personal-v1` for individual and `nusrv-company-v1` for company. Historical official records without the personal marker retain the previous layout. 7d9ca0e / 3fd22f2 add API and renderer regression coverage. Full build, rendering/print and tests remain unexecuted. No live JoFotara submission.
- **Historical association:** remains separately approved work; not an authorized implementation item.
- Full TypeScript/lint/Jest/build and runtime acceptance have not been executed for this revision. New tests are source changes, not recorded passes. No new dependency or migration is introduced by R5.1. No main merge, database write, mail send, workflow dispatch or Plesk action performed. Do not enter R6 while known non-deferred in-scope source gaps remain. SmarterMail is now scoped to a single mailbox; provider-level verified evidence remains unavailable under this boundary unless an independently authenticated, mailbox-scoped mechanism is later established. Complete validation on Plesk during R6 using isolated fixtures and disabled external execution. No production enablement of unverified provider evidence.

## 2026-12-01 continuation checkpoint

Start with [HANDOFF.md](../HANDOFF.md). Source review of the latest SmarterMail change added DSN action-queue/identity guard (037463e), regression source (dc18fda), and truthful default action-queue lane/report sender labeling (0578cd2). These were not executed. Existing raw report capture remains review-only, without automatic per-attempt association of those reports; no independently authenticated provider event adapter exists under the mailbox-only constraint. Verify actual server support and accept the evidence limitation at R6. Plesk runbook §11 supersedes historical gates for the approved personal template and privileged provider access. No additional migration or dependency in this pass.

## R6 — Plesk acceptance

Use the existing branch, manual Git deployment, and systemd services. Keep mail workers paused and experimental P2 features disabled until controlled tests pass. Confirm the actual systemd environment, not a second unused dotenv file. Run root package typecheck, lint and build; use isolated fixtures for targeted Jest and broader integration checks. Do not run destructive database fixtures against CRM production data. After successful checks, restart the existing services and check readiness.

Operational acceptance (ADMIN, controlled test customer and mailbox only):
1. Renewals: Prepare Reminder, registered recipient only, edit/close without send, explicit send, truthful acceptance count/date, Hold manual override, no automatic reminder.
2. Reply: correct thread/case, unread shared across users, explicit review choices, Keep in Review preserves state and marks exact reply read. Clarification does not become waiting until the actual SMTP acceptance. Confirm no AI.
3. Accepted renewal: proposed period displayed; repair historical dates with reason; formal invoice manually officialized with valid QR; fulfillment independent of payment. Draft invoice cannot create receipt.
4. Payment: partial, full, correction and void audit; balance and receipt number match; print excludes operational panels. Validate customer/company invoice layouts. No live JoFotara call.
5. Modal close/save behavior, ADMIN permissions, navigation, session restoration and fresh permission checks.
6. Evidence: acceptance is not delivery; uncertain message requires explicit warned resend; ambiguous/forged reports cannot affect decisions. Validate controlled IMAP, Sent and DSN review capture separately before enabling each feature. Confirm the actual SMTP/IMAP ports, TLS, mailbox login, server DSN advertisement, and whether SMTP creates Sent copies; enable review capture and the action queue before requesting DSNs, and use an explicit future-only Sent baseline. Do not create artificial Sent evidence by appending a copy merely to prove delivery. Test an internal/controlled recipient, reply and deliberately failed test address. No production recipient or automatic resend during acceptance.

The owner accepts operational completion only after these checks. A GitHub update alone is not a production release.
