# R5.1 final source closure audit — 2026-11-29

> **2026-12-01 continuation:** this report preserves the targeted review as of November 29. The current [HANDOFF.md](../HANDOFF.md) and [roadmap](REMAINING_IMPLEMENTATION_ROADMAP.md) supersede the older OD-12 blocker. The owner chose single-mailbox SmarterMail, not administrative provider access. SMTP DSN request and review-queue gating are source implemented; reports are review-only, without automatic per-attempt correlation or authenticated delivery proof. The current HEAD remains untested. Partial-evidence sections below still require R6 acceptance; do not interpret this audit as full repository coverage.

## Authority and boundaries

Review of the 29 sections of `docs/CURRENT_IMPLEMENTATION_SCOPE.md` and OD-1–OD-12 / CL-1–CL-7 in `audit/arena/codex_followup/final_owner_handoff/APPROVED_OWNER_REQUIREMENTS.md`, applying subsequent explicit owner approvals (personal layout approved; SmarterMail evidence adapter deferred to the end; execute tests/build on Plesk only). This is a targeted static source review of relevant paths, not exhaustive repository coverage, certification, or runtime verification. Historical audit matrices describe their original baselines; they are not overwritten.

Baseline of this pass: 3045991fb066d923d2b9165cde3a57bf3af12e8f. Working branch: work/p1-chatgpt-recovery. No main merge, production credentials, live mail/provider request, Plesk operation, DB mutation, tests, or build. Changes committed through the existing authorized working branch only.

## Findings corrected during this pass

| Finding | Correction | Commits |
|---|---|---|
| §19 missing pre-invoice receipt affordance | Show Payment Receipt on renewal detail; disable until verified linked official invoice; link to collection panel | be55a38, 78e6e3d |
| OD-4 displayed receipt numbering ambiguous; void/legacy receipt browser print | Explicit receipt number = official invoice number; independent internal ID; prominent invalid marker in document and print; add static renderer assertions | 184018e, 437336a, c5f649d |
| OD-11 old draft visibility edit could default individual to company when snapshot absent | Preserve current linked issuer type when constructing the missing legacy draft snapshot; existing snapshots unchanged | aac8c4c |
| §16 missing page numbering | Invoice-only named A4 page with CSS page counters, reserve footer space without changing company header/table or receipt print rules. Browser support and pagination require R6 visual check | 182dae6 |
| §§6–7 and OD-12 preview/resend eligibility | Reject inactive customer/subscription preview; resend must still match original subscription and customer and both must be active | 0a613a6 |

## Scope review

S = source support observed in directly reviewed path(s), runtime acceptance outstanding. P = partial evidence or additional review required; no complete compliance claim. D = deferred by owner. C = process boundary. Paths below are relative to apps/api/src/modules (API), apps/web/components (W), or explicitly qualified. Evidence is source-level only.

| § | Status | Reviewed evidence and residual verification |
|---|---|---|
| 1 Product role | S sampled | renewal-cases/renewal-cases.service.ts, invoices/payments.service.ts, W customer-detail and communications views; fulfillment commits tracking dates only. No technical integration execution authorized. |
| 2 Frozen rules | S | renewal-cases/accepted-renewal-invoice.ts and markFulfilled; invoice association, period, subscription/date CAS, no payment check; human decisions. |
| 3 AI excluded | S sampled | ai/ai-operational-policy.ts, ai/ai-settings-resolver.service.ts, ai/ai.worker.ts, ai/ai-routing.service.ts, W communication-thread-detail/settings-manager. Verify historical jobs cannot execute on deployed worker. |
| 4 Session | S sampled | identity/session-policy.ts, auth.service.ts, jwt.strategy.ts, web/lib/api.ts, W app-shell. Access <=15m, refresh <=24h, session/account/role checks, restore/logout. Verify concurrent browser/session behavior. |
| 5 Renewal workflow | S | W renewal-cases-manager, renewal-case-detail, renewal-human-communications; manual-renewal.service, renewal-cases.controller/service, mail-outbound, accepted-renewal-invoice and invoices.service. |
| 6 Manual reminder | S | renewal-cases-manager per-case Prepare Reminder; manual-renewal prepare/send; engine customer automation returns false; worker approval/eligibility; accepted reminder evidence summary. Inactive preview guard added. |
| 7 Recipient selection | S | renewal-mail-recipient.ts, customer-email-resolution.service.ts, manual-renewal and mail-outbound. Active BILLING/PRIMARY then authoritative primary fallback; explicit registered override; missing address warning. Verify contact change between queue and send. |
| 8 Reply detection | S sampled | mail-inbound-correlation.service.ts (exact reply headers and scoped thread/case correlation); mail-inbound-ingest.service.ts enters review with revision; W renewal list and direct reply review. Subject reference is informational; optional subject-only fallback intentionally not used. |
| 9 Human reply decision | S | manual-renewal.review and markRead; renewal-cases.controller/service selected reply/revision; W renewal-human-communications four human actions. Shared read state and SMTP-gated clarification. |
| 10 Proposed period | S | renewal-period.ts, renewal-cases.service.ts, accepted-renewal-invoice.ts, legacy-renewal-recovery.controller.ts. Month arithmetic and missing date repair audited; fulfillment only commits dates. Historical association remains separate approval. |
| 11 Renewal invoice | S sampled | invoices.service.createForRenewal/createFromSubscription, accepted-renewal-invoice.ts and W renewal-case-detail. Existing subscription/issuer/service/identifier/period/price/currency snapshots; schema has no subscription tax rate/category fields, so tax requires explicit human review instead of guessing. |
| 12 Free/manual invoice | S sampled | W invoices-manager, manual-invoice-draft-form, invoice-detail (line editing); invoices.service.createManualDraft/updateDraft; Prisma invoice nullable relationships. Verify all three source modes and issuer/customer isolation. |
| 13 Issuers | S | W billing-entities-manager; schema issuerType, unique prefix; advanced fields and legal issuer snapshot. OD-11 layout selection; historical draft snapshot fallback corrected. |
| 14 Officialization | S | invoices.controller blocks submit-official; invoices.service.recordFawtaraResult; W invoice-detail. Manual number/date/values/QR, readiness, locks, no provider call. |
| 15 PDF rules | S sampled | W invoice-renderer, globals.css, invoice-detail. Draft banner/no official QR; verified official/issuer/reconciliation guard; collection excluded from invoice print. Actual PDF check outstanding. |
| 16 Invoice visual reference | P | W invoice-renderer, globals.css, branding snapshots, previously approved company and individual design; page counters added. Compare real generated PDF to reference on Plesk/compatible browser; multi-page rendering unverified. |
| 17 Tax number | S | W invoice-renderer uses issuerTaxNumberSnapshot for both layouts; no extra customer tax line. |
| 18 Payment | S | invoices/payments.service.ts, official-invoice-eligibility.ts, W invoice-payments-panel, customer-detail; separate payments, audited corrections, exact-decimal helper, effective receipt balance. No subscription mutation in inspected path. |
| 19 Receipt | S sampled | invoices/payments.service.ts, W payment-receipt-document and invoice-payments-panel; pre-invoice action added in renewal detail, explicit invoice-number-as-receipt-number, void marker; no stamp. Verify actual print/reference and receipt correction history. |
| 20 Modals | P | W modal, customers-manager/customer-detail, subscription-modal, invoices-manager, invoice-payments-panel, settings-manager, billing-entities-manager; web/lib/use-modal-save.ts. Shared shell and nested customer/subscription mounted parent. Not every legacy modal/call site independently reviewed in this pass; browser focus/stack/save/close acceptance remains. |
| 21 Simplification | P | W billing-entities-manager, subscription-modal, renewal views, communications, settings; progressive disclosure and human status labels observed. All legacy fields/screens not exhaustively inspected. |
| 22 Navigation | S sampled | web/lib/workspace-navigation.ts, W app-shell/settings-manager. Grouped settings and retained action/error queue; legacy role visibility does not grant mutation authority. |
| 23 Status labels | S sampled | web/lib/workspace-status.ts, W renewal list/detail, invoice views, communications. Raw historical/advanced codes permitted. Verify remaining legacy screens. |
| 24 Helper text | P | W billing-entities-manager, subscription-modal, workspace-navigation; issuer, renewal interval and technical mapping descriptions observed. Not a complete field inventory. |
| 25 Safety architecture | P | identity/jwt.strategy and roles.guard, schema, invoice snapshots and receipt revisions, audited renewal/QR transitions, mail thread/attempt checks. Negative and concurrent tests, isolation and broader integrity review at acceptance. |
| 26 Deferred scope | D/S sampled | AI policy disabled, customer automation disabled, real JoFotara controller blocked; no Plesk/technical SmarterMail execution. SmarterMail read-only evidence adapter is separate deferred OD-12 work, not technical execution. |
| 27 Efficiency | C | Targeted inspection; no dependency changes, npm audit fix, build or tests in this pass as instructed. |
| 28 Deployment | C | Changes only to the existing explicitly authorized GitHub work branch. No merge, deployment or production action. |
| 29 Priority | C | Latest owner decisions take precedence over current frozen scope and historical plans; no new feature scope. |

## Owner decision cross-check

| Decision | Observed source support / remaining condition |
|---|---|
| OD-1 | Registered renewal recipient options/default/worker validation; actual SMTP controlled test pending. |
| OD-2 | 15-minute cap and per-request account/session/current role validation; negative tests pending. |
| OD-3 | Accepted renewal only, verified associated official invoice for fulfillment, no payment dependency. |
| OD-4 | Official-invoice-only payment, multiple receipts, correction/void audit and same displayed invoice number; receipt UI corrected in this pass. |
| OD-5 | Four human decisions, selected reply and shared read state; clarification transitions on real SMTP acceptance, not queue/mock. |
| OD-6 | Human approval bypasses automation hold; automation customer reminder disabled; internal holds remain. |
| OD-7 | Audited missing-date repair with no subscription mutation; historical association separately gated. |
| OD-8 | Bounded structural PNG/JPEG/WebP validation and audited old/new QR corrections; not a QR decoding/authority check. |
| OD-9 | Session restore via secure refresh capped at 24 hours, revoke logout. |
| OD-10 | AI settings deferred/inactive, operational policy blocks AI workers and resolution. |
| OD-11 | Approved company/personal layout versions persisted on manual officialization; legacy presentation fallback corrected. |
| OD-12 | Existing SMTP, IMAP, Sent observation, review-only DSN, uncertainty and explicit warned resend paths retained. SmarterMail authenticated provider evidence adapter not implemented; defer until owner supplies supported build-specific API evidence. |

## Remaining work and acceptance boundary

- SmarterMail read-only evidence adapter remains the known outstanding integration implementation. No claims of recipient delivery from Sent or SMTP acceptance, no automatic uncertain resend.
- This targeted review found and corrected the listed source gaps. It does not establish that every legacy modal/field and every path in the repository is compliant; §§16, 20, 21, 24, 25 retain partial evidence and explicitly require follow-up verification. Do not mark a requirement tested or fully closed from this report alone.
- Per owner instruction, run TypeScript, lint, Prisma validation, focused/full tests, build and controlled browser/print tests on Plesk in R6 using isolated fixtures and no production-destructive tests. If browser page margin counters are unsupported, resolve pagination before accepting the print layout.
- No release authorization, merge, migrations or deployment in this pass. Finish SmarterMail before proceeding to Plesk, unless owner changes that order.
