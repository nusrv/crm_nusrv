# NUSRV CRM — CURRENT HANDOFF / R6 start

> **R6 live checkpoint — 2026-12-02 (supersedes the initial R6 start instructions below):** Owner pulled/deployed 33a391a to Plesk, chose the existing application path rather than an isolated checkout, and stated there is no running version. Owner-reported `npm ci` passed (1075 packages; audit reported 36 findings: 15 moderate, 15 high, 6 critical), `npm run db:generate` passed (Prisma 7.9.1), and `npm run typecheck` passed across API/web/shared at 33a391a. Initial API lint failed with 5 strict unsafe-any errors confined to three specs; source fixes c39195a, 635367b, 7424504 preserve assertions and strict rules. Following the correction checkpoint 2f9ec9a, the owner reported successful `npm run typecheck` and `npm run lint` across all three workspaces, and successful `npm exec --workspace=@cp/api -- prisma validate`. Exact deployed SHA after correction was not independently checked on the host. Next pending action on Plesk: `npm run test -w @cp/api -- --runTestsByPath src/modules/mail/mail-outbound.service.spec.ts src/modules/mail/smtp-mail-transport.spec.ts src/modules/renewal-cases/manual-renewal-review.spec.ts`. Then broader non-live tests, renderer/browser checks, production build, migration/status verification and controlled operational acceptance. Initial three-suite Jest and isolated SMTP verbose invocations displayed only npm/Jest command lines in Plesk. Using `--json` exposed the result on stdout. Owner-reported `npm run test -w @cp/api -- --runTestsByPath src/modules/mail/smtp-mail-transport.spec.ts --json` PASSED: 1/1 suite, 11/11 tests, zero failures/pending/runtime-error suites, success=true, wasInterrupted=false, openHandles=[] in reported JSON (not an independent open-handle diagnostic). Includes the four DSN gate cases and existing credential/acceptance/timeout cases; mock transport only, no live SMTP/IMAP or delivery verification. Owner then reported `npm run test -w @cp/api -- --runTestsByPath src/modules/mail/mail-outbound.service.spec.ts src/modules/renewal-cases/manual-renewal-review.spec.ts --json` PASSED: 2/2 suites, 48/48 tests (44 outbound, 4 manual review), zero failures/pending/runtime-error suites, success=true, wasInterrupted=false. Combined targeted regression: 3 suites, 59 tests, all passed. These are mock-based results, not live SMTP/DB evidence. Owner provided Jest --listTests output: 159 paths, no mariadb.*live.spec.ts entries. Includes auth-browser.integration.spec.ts (requires P0_TEST_CHROME, independently pending), seed-data static contract specs and mock mail provisioning. Inspected those sources and representative DB/provider mocks; not a full review of every test. Next: run the 158 non-browser/non-live Jest suites with a sanitized child environment (dummy DATABASE_URL/REDIS_URL on local port 1, mock providers, no inherited credentials), as in scripts/validate-release-source.sh, adapting to Plesk's existing checkout. Report compact JSON summary, including all failing tests and skipped counts; no acceptance on skipped browser test. Do not run live database suites on existing data. This adapted run does not satisfy the clean-checkout/browser requirements of the original release script. No dependency or schema change. Audit findings still require review before production acceptance; do not run audit fix automatically. Before any DB mutation or start, independently confirm service state, DB target and recovery path. Do not run destructive tests against real data. Documentation-only checkpoint commits do not require a new deployment for the same application code. Update this handoff after each substantive verification result, failure, correction or decision.

**R6 regression checkpoint — 2026-12-02:** Owner ran the compact isolated-environment regression command below. Results: 157/158 suites passed, 1439/1440 tests passed, 1 failed, no skipped/pending, no runtime-error suites, exit 1. Only failure: invoice-foundation.contract.spec.ts:68 expects obsolete 'Mark Ready for JoFotara', while approved R5.1 UI uses 'Ready to Record Official Invoice'. Source correction 1e034c5 updates that assertion, preserves separate /officialize and print checks, adds /mark-ready, disabled real API notice, and rejects old label. Test-only change; no runtime/schema/dependency changes. Owner to Pull/Deploy correction, rerun typecheck, lint and the exact compact regression command below. Do not count regression as passed until new output confirms. Browser, live DB, renderer, standalone contracts, build, audit and operational acceptance still pending. 59 targeted passes are included in the 1440 regression count, not additive.

**R6 successful regression rerun — 2026-12-02:** Following 20af9ee, owner reported typecheck and lint PASS across API/web/shared and sanitized Jest regression PASS: 158/158 suites, 1440/1440 tests, zero failures/pending/runtime errors, success=true, wasInterrupted=false. Browser and live MariaDB suites intentionally excluded. This supersedes the earlier failing regression and pending rerun. Exact deployed SHA not independently verified. Next execute renderer checks from Plesk Node.js: `npm exec --offline --workspace=@cp/api -- tsx ../web/tests/payment-receipt-renderer.check.tsx` and `npm exec --offline --workspace=@cp/api -- tsx ../web/tests/invoice-branding-renderer.check.tsx`. Static markup fixture tests, not browser/print acceptance. Then enumerate and run standalone Node contract tests, verify browser availability, build, review dependency advisories, and address DB and operational gates before enabling mail. No need to Pull/Deploy this documentation-only revision.

**R6 renderer checkpoint — 2026-12-02:** Owner reported both static renderer checks PASS on Plesk: payment receipt rendering (effective revision, legal snapshot, void guard, escaping) and shared invoice renderer (7 cases: NUSRV/Future/individual/no-logo/hidden-fields/legal-fields/historical snapshot). These are static markup assertions, not actual browser/print acceptance. Next enumerate standalone *.test.mjs under apps/api and apps/web, excluding dependencies/build/generated output; inspect paths before executing with the sanitized test environment. Browser, build, dependency audit, database validation, operational acceptance and SmarterMail remain pending. No source changes in this checkpoint; no Pull/Deploy needed.

**R6 standalone contract discovery — 2026-12-02:** Owner listed 28 *.test.mjs files (23 API, 5 Web). Inspected test-source imports and potentially mutating/network operations in all 28; migration tests read SQL, MariaDB integration plan uses fake spawn, DSN stores/transactions use fixture contracts. No live DB execution identified in these test sources; not a complete transitive dependency audit. Next run all 28 from repository root with a sanitized child environment, using the following Plesk Node.js command. Report TAP summary and any failed assertions. Browser/live DB acceptance remains separate. No source changes; no Pull/Deploy required.

```bash
npm exec --offline -- node -e "const fs=require('node:fs'),files=[];function scan(p){for(const d of fs.readdirSync(p,{withFileTypes:true})){const f=p+'/'+d.name;if(d.isDirectory()&&!['node_modules','.next','dist','generated','coverage','.git'].includes(d.name))scan(f);else if(d.isFile()&&d.name.endsWith('.test.mjs'))files.push(f)}}scan('apps/api');scan('apps/web');if(files.length!==28)throw Error('Unexpected test file count: '+files.length);const r=require('node:child_process').spawnSync(process.execPath,['--import','tsx','--test',...files.sort()],{env:{PATH:process.env.PATH,HOME:process.env.HOME,TZ:'Asia/Amman',CI:'true',NODE_ENV:'test',DATABASE_URL:'mysql://example:example@127.0.0.1:1/unconnected_ci',REDIS_URL:'redis://127.0.0.1:1',SMTP_MODE:'mock',IMAP_MODE:'mock',AI_PROVIDER:'mock',FAWTARA_MODE:'mock',PLESK_MODE:'mock',SMARTERMAIL_MODE:'mock'},stdio:'inherit'});if(r.error)console.log(r.error.message);process.exitCode=r.status??1"
```

Current Plesk regression command (compact stdout, sanitized child environment):

```bash
npm exec --offline --workspace=@cp/api -- node -e "const r=require('node:child_process').spawnSync(process.execPath,['--experimental-vm-modules','../../node_modules/jest/bin/jest.js','--runInBand','--json','--testPathIgnorePatterns=mariadb.*live[.]spec[.]ts$|auth-browser[.]integration[.]spec[.]ts$'],{env:{PATH:process.env.PATH,HOME:process.env.HOME,TZ:'Asia/Amman',CI:'true',NODE_ENV:'test',NEXT_TELEMETRY_DISABLED:'1',APP_URL:'http://127.0.0.1:3000',WEB_URL:'http://127.0.0.1:3000',API_URL:'http://127.0.0.1:3001',NEXT_PUBLIC_API_URL:'http://127.0.0.1:3001',DATABASE_URL:'mysql://example:example@127.0.0.1:1/unconnected_ci',REDIS_URL:'redis://127.0.0.1:1',CAPTCHA_PROVIDER:'mock',CAPTCHA_TEST_TOKEN:'isolated-source-validation',JWT_ACCESS_SECRET:'source-only-access-key-not-for-production',JWT_REFRESH_SECRET:'source-only-refresh-key-not-for-production',ENCRYPTION_KEY_BASE64:'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',SMTP_MODE:'mock',IMAP_MODE:'mock',AI_PROVIDER:'mock',FAWTARA_MODE:'mock',PLESK_MODE:'mock',SMARTERMAIL_MODE:'mock',MAIL_WORKERS_PAUSED:'false',P2_ACTION_QUEUE_ENABLED:'false',P2_DSN_REVIEW_CAPTURE_ENABLED:'false',P2_SENT_OBSERVATION_ENABLED:'false'},encoding:'utf8',maxBuffer:67108864});try{const {testResults,...summary}=JSON.parse(r.stdout);console.log(JSON.stringify({ ...summary,failedSuites:testResults.filter(t=>t.status==='failed').map(t=>({name:t.name,message:t.message,failedTests:t.assertionResults.filter(a=>a.status==='failed').map(a=>({name:a.fullName,errors:a.failureMessages}))}))},null,2))}catch(e){console.log(String(r.error||e));console.log((r.stderr||'').slice(-8000))}process.exitCode=r.status??1"
```

**Updated:** 2026-12-02 (Asia/Amman)  
**Repository:** nusrv/crm_nusrv  
**Working branch:** work/p1-chatgpt-recovery  
**Latest implementation checkpoint (code):** 0578cd26ed68287be906326f5e8d7daa538ca2b2  
**Documentation checkpoint immediately before this handoff:** 7346ccb4e767b8ecd18e710f62c19ab73173475c  
**Status:** R5.1 targeted source closure; eligible for isolated R6 validation on Plesk, NOT production acceptance. Resolve and record the actual current HEAD before proceeding. Do not assume main or the deployed application matches this branch.

## 1. Read these first

- [Frozen current scope, 29 sections](docs/CURRENT_IMPLEMENTATION_SCOPE.md)
- [Approved OD-1–OD-12 and CL-1–CL-7](audit/arena/codex_followup/final_owner_handoff/APPROVED_OWNER_REQUIREMENTS.md), with the later decisions below
- [Remaining implementation roadmap](docs/REMAINING_IMPLEMENTATION_ROADMAP.md)
- [Targeted 29-section source closure audit](docs/R5_1_FINAL_SOURCE_CLOSURE_AUDIT.md)
- [Project status](PROJECT_STATUS.md)
- [Plesk validation runbook, especially §11](docs/deployment/RECOVERY_PLESK_VALIDATION_RUNBOOK.md)
- [Historical owner approval gates](audit/arena/codex_followup/final_owner_handoff/OWNER_APPROVAL_GATES.md) and [P2 engineering record](audit/arena/codex_followup/final_owner_handoff/P2_ACTIVE_SYNC_READINESS.md)

Read current owner decisions first, then current scope, then current source, then historical plans. Do not restart completed work or use old AGENTS.md business rules to override the frozen cycle.

## 2. Owner decisions that must not be reopened

| Decision | Current requirement |
|---|---|
| OD-1 | Default active BILLING, then PRIMARY then authoritative customer primary email; another address must be registered and explicitly selected. |
| OD-2 | Access <=15 minutes; sensitive actions recheck current session/account/roles. All operational users ADMIN with individual audit identity. |
| OD-3 | Customer accepts first; ADMIN manually creates, reviews and officializes renewal invoice with real number/QR. Only human fulfillment updates tracking date, requires verified associated official invoice, independent of payment. No technical service action. |
| OD-4 | Record payments only after official invoice; partial/multiple payments; displayed receipt number equals official invoice number; unique internal ID; audited correction/void preserving history. |
| OD-5 | Accept, Do Not Renew, Needs Clarification, Keep in Review; exact selected reply, shared read/unread. Clarification moves to Waiting for Customer on actual SMTP acceptance of that message, not inbox delivery. |
| OD-6 | Manual Send bypasses automation Hold; no automatic customer reminders. |
| OD-7 | ADMIN repairs missing historical proposed dates with reason; actual renewal date only changes at fulfillment. Historical invoice association separately gated. |
| OD-8 | Bounded structural PNG/JPEG/WebP validation; no QR authority/decoding claim; audited replacement retains old QR. |
| OD-9 | Silent session restore up to 24h; logout revokes. |
| OD-10 | AI settings visible/deferred, no operational AI, regardless of stored keys/settings. |
| OD-11 | Company template shared with issuer-specific branding; individual design approved and implemented separately, versioned snapshots. Actual print acceptance pending. |
| OD-12 | SmarterMail using only sending/receiving mailbox, no system-admin API or credentials. Active SMTP/IMAP, Sent observation where available, DSN request/review, explicit uncertainty and human warned resend; no automatic uncertain replay. |

CRM is not the final accounting system. No live JoFotara API, automatic customer mail, technical provisioning/suspension/renewal, Telegram or unrelated dependency changes. Preserve existing data and audits.

## 3. Source review and remaining boundaries

R1–R5 source delivery and R5.1 correction commits are listed in the roadmap. The November 29 targeted audit cross-checks every numbered section and OD-1–12, with sampled evidence rather than exhaustive inspection of every file. Revisited the scope, current roadmap, owner requirements, audit, implementation agent instructions, project status, Plesk runbook, approval gates, P2 readiness, SMTP sender and its tests, attempt identity wiring, INBOX capture, Sent/evidence projection, Action Queue, invoice renderer and its tests, shared modal and release validation script. The December 1 review corrected:
- 037463e: DSN request requires both review capture and visible Action Queue, real secure IMAP sync and matching configured SMTP/IMAP/From identity.
- dc18fda: regression cases for disabled capture, disabled queue and mismatched SMTP account.
- 0578cd2: uncertain messages are the initial Action Queue lane; untrusted report sender is explicitly NOT the original recipient.
- Documentation aligned: AGENTS.md, PROJECT_STATUS.md, roadmap, historical owner and P2 handoff records, source audit and runbook.

No remaining known independent mandatory feature implementation blocks starting isolated Plesk validation under the chosen mailbox-only scope. This is NOT a complete code certification. In particular §§16,20,21,24,25 of the November 29 audit had partial evidence, and remain subject to full operational/visual/authorization validation. The current head has NOT been compiled, linted, tested or deployed; no current-head test results exist. Historical test results are not current results; earlier combined legacy DB regression failed (8 passed/98 failed), with isolated reruns still due. No new dependencies or migrations were introduced in the December 1 follow-up.

### Important OD-12 limit

- SMTP acceptance is evidence the submission server accepted the exact message; not recipient delivery. A Sent copy is only a mailbox observation. DSN may be absent, delayed, altered or forged; absence is not failure.
- Existing raw report capture stores review-only records and does not automatically match these to each outbound attempt. The durable attempt UUID is requested as ENVID when the server advertises DSN, but this alone does not implement report association or authenticate provenance. No independent provider-authenticated event adapter is registered. Do not describe DSN review as confirmed hard bounce or delivery. Do not invent an authenticated binding.
- Structured automatic report-to-attempt correlation remains a possible follow-up after actual controlled samples; if the owner requires automatic per-message DSN linking rather than mailbox/manual review, it is an outstanding programming item. The owner selected no server-admin access, but has not explicitly accepted a waiver of all per-message correlation. Disclose and obtain acceptance of the actual mailbox-only limits at R6; do not call OD-12 fully accepted beforehand.
- If the server does not create Sent copies from SMTP, do not manufacture a copy to claim delivery. Existing future-only Sent baseline is independently gated.
- The suggested host is mail.lnamdd.com (seen in Webmail), suggested SMTP 465 / TLS and IMAP 993 / TLS. Actual host/ports/login/capabilities unverified. The user selected the account whose Webmail default From displayed op@nusrv.com for use; confirm login and authorization when configuring, not by inference. Credentials only entered securely in CRM, never chat or GitHub. No extra administrative privileges.

## 4. Exactly where to resume

Start R6 on Plesk, following the [runbook](docs/deployment/RECOVERY_PLESK_VALIDATION_RUNBOOK.md). Do not re-open a planning debate or ask for screenshots/settings unrelated to the current gate. Report each actual result; if one fails, fix it and record the new HEAD. User explicitly wants testing/build on Plesk only; do not run them locally, through GitHub Actions, or in another service.

1. Read-only preflight: verify repository/branch/HEAD, actual deployed SHA, clean isolated checkout, Plesk Node version (>=22.12), package manager, disk, Chrome/Chromium availability, actual systemd service paths/runtime env, database identity and migration status. Prior history: services customer-cp-api, customer-cp-worker, customer-cp-web; staging.env; Node 22; MariaDB; Redis. These are historical and must be rechecked. Prefer Plesk Node.js UI commands for routine operations; explain when shell isolation is essential. Do not copy live secrets to validation checkout.
2. Isolated source validation on Plesk: scripts/validate-release-source.sh runs locked npm ci, Prisma generate/validate, typecheck, lint, non-live Jest, standalone contracts, real browser checks and build. Previously Chrome/Chromium was unavailable; verify actual executable. Never skip browser gates and report full pass. No destructive DB fixtures on the live database.
3. Before any live change, obtain explicit authorization for switch/migration, verify recoverability, schema/migration status, stop and fence old consumers/writers, preserve queues/cursors and encrypted settings. No backup created or requested in this source pass; a safe recovery path remains a production precondition. If none verified, escalate rather than blindly migrate. Do not merge main automatically.
4. Under the approved sequencing, isolated fresh/legacy/populated upgrade DB rehearsals and runtime acceptance follow the authorized deployment, not against live customer data. The maintenance gate remains in effect until verification. Set MAIL_WORKERS_PAUSED=true in actual API and worker env; P2_ACTION_QUEUE_ENABLED=false, P2_DSN_REVIEW_CAPTURE_ENABLED=false, P2_SENT_OBSERVATION_ENABLED=false initially. Production SMTP_MODE and IMAP_MODE must be valid real modes, not mock. Confirm URLs target crm.nusrv.com. No queue purge, cursor reset, db push/reset/seed or real JoFotara calls.
5. Verify R6 source and operational scenarios: reminders, registered contacts, Hold/manual send, shared review and four decisions, clarification SMTP acceptance, accepted renewal proposals, official invoice gating, payment independent fulfillment, partial/full payments/receipt correction and numbering, issuer snapshots/QR/history/printing A4, navigation and nested modals, session and ADMIN negative tests, audit and isolation. Use audit's 29 sections as the checklist. If defects emerge, correct before declaring acceptance.
6. For SmarterMail, test designated mailbox connection in CRM, actual SMTP EHLO DSN advertisement, controlled message/reply, bounded review-only DSN capture and Action Queue together before normal processing. Verify Sent presence and unique server-flagged folder and activate future-only observation separately only if supported. Capture gates off deliberately stop cursor on detected reports; do not manually skip. Test uncertain attempt and explicitly warned resend only in approved fixture. Existing forwarding/old mailbox history must be reviewed before operational activation. Never send to live customers during tests.
7. Record exact SHA, commands/results, failed checks, actual SmarterMail capability and owner decision on residual limitations. Only explicit owner acceptance authorizes production operation/unpausing, not this handoff.

### Do not do

No background work claim; no unapproved deployment, real email, DB mutation, migrations, service restart, workflow dispatch or main merge has occurred during this source review. Do not ask owner to repeat already approved design or SmarterMail account scope. Do not re-run older code based on stale handoff instructions. Do not claim 100% compliance or passing tests without evidence.

### Resume instruction for a new ChatGPT/Codex/Claude conversation

Read HANDOFF.md at the latest work/p1-chatgpt-recovery HEAD, verify the actual SHA against GitHub and proceed with R6 isolated Plesk validation in the order above. Use the frozen 29-section scope and owner decisions, not older conflicting plans. Report concrete blockers and results, update this handoff and PROJECT_STATUS.md after each completed stage. Do not start deployment or real customer mail without explicit approval.
` first to confirm the selected paths exclude real DB fixtures. Do not run any live database suite against existing data. Use JSON stdout or a compact summary for subsequent runs. Renderer/browser checks, production build, migration/status verification and controlled operational acceptance remain outstanding. No dependency or schema change. Audit findings still require review before production acceptance; do not run audit fix automatically. Before any DB mutation or start, independently confirm service state, DB target and recovery path. Do not run destructive tests against real data. Documentation-only checkpoint commits do not require a new deployment for the same application code. Update this handoff after each substantive verification result, failure, correction or decision.

**Updated:** 2026-12-02 (Asia/Amman)  
**Repository:** nusrv/crm_nusrv  
**Working branch:** work/p1-chatgpt-recovery  
**Latest implementation checkpoint (code):** 0578cd26ed68287be906326f5e8d7daa538ca2b2  
**Documentation checkpoint immediately before this handoff:** 7346ccb4e767b8ecd18e710f62c19ab73173475c  
**Status:** R5.1 targeted source closure; eligible for isolated R6 validation on Plesk, NOT production acceptance. Resolve and record the actual current HEAD before proceeding. Do not assume main or the deployed application matches this branch.

## 1. Read these first

- [Frozen current scope, 29 sections](docs/CURRENT_IMPLEMENTATION_SCOPE.md)
- [Approved OD-1–OD-12 and CL-1–CL-7](audit/arena/codex_followup/final_owner_handoff/APPROVED_OWNER_REQUIREMENTS.md), with the later decisions below
- [Remaining implementation roadmap](docs/REMAINING_IMPLEMENTATION_ROADMAP.md)
- [Targeted 29-section source closure audit](docs/R5_1_FINAL_SOURCE_CLOSURE_AUDIT.md)
- [Project status](PROJECT_STATUS.md)
- [Plesk validation runbook, especially §11](docs/deployment/RECOVERY_PLESK_VALIDATION_RUNBOOK.md)
- [Historical owner approval gates](audit/arena/codex_followup/final_owner_handoff/OWNER_APPROVAL_GATES.md) and [P2 engineering record](audit/arena/codex_followup/final_owner_handoff/P2_ACTIVE_SYNC_READINESS.md)

Read current owner decisions first, then current scope, then current source, then historical plans. Do not restart completed work or use old AGENTS.md business rules to override the frozen cycle.

## 2. Owner decisions that must not be reopened

| Decision | Current requirement |
|---|---|
| OD-1 | Default active BILLING, then PRIMARY then authoritative customer primary email; another address must be registered and explicitly selected. |
| OD-2 | Access <=15 minutes; sensitive actions recheck current session/account/roles. All operational users ADMIN with individual audit identity. |
| OD-3 | Customer accepts first; ADMIN manually creates, reviews and officializes renewal invoice with real number/QR. Only human fulfillment updates tracking date, requires verified associated official invoice, independent of payment. No technical service action. |
| OD-4 | Record payments only after official invoice; partial/multiple payments; displayed receipt number equals official invoice number; unique internal ID; audited correction/void preserving history. |
| OD-5 | Accept, Do Not Renew, Needs Clarification, Keep in Review; exact selected reply, shared read/unread. Clarification moves to Waiting for Customer on actual SMTP acceptance of that message, not inbox delivery. |
| OD-6 | Manual Send bypasses automation Hold; no automatic customer reminders. |
| OD-7 | ADMIN repairs missing historical proposed dates with reason; actual renewal date only changes at fulfillment. Historical invoice association separately gated. |
| OD-8 | Bounded structural PNG/JPEG/WebP validation; no QR authority/decoding claim; audited replacement retains old QR. |
| OD-9 | Silent session restore up to 24h; logout revokes. |
| OD-10 | AI settings visible/deferred, no operational AI, regardless of stored keys/settings. |
| OD-11 | Company template shared with issuer-specific branding; individual design approved and implemented separately, versioned snapshots. Actual print acceptance pending. |
| OD-12 | SmarterMail using only sending/receiving mailbox, no system-admin API or credentials. Active SMTP/IMAP, Sent observation where available, DSN request/review, explicit uncertainty and human warned resend; no automatic uncertain replay. |

CRM is not the final accounting system. No live JoFotara API, automatic customer mail, technical provisioning/suspension/renewal, Telegram or unrelated dependency changes. Preserve existing data and audits.

## 3. Source review and remaining boundaries

R1–R5 source delivery and R5.1 correction commits are listed in the roadmap. The November 29 targeted audit cross-checks every numbered section and OD-1–12, with sampled evidence rather than exhaustive inspection of every file. Revisited the scope, current roadmap, owner requirements, audit, implementation agent instructions, project status, Plesk runbook, approval gates, P2 readiness, SMTP sender and its tests, attempt identity wiring, INBOX capture, Sent/evidence projection, Action Queue, invoice renderer and its tests, shared modal and release validation script. The December 1 review corrected:
- 037463e: DSN request requires both review capture and visible Action Queue, real secure IMAP sync and matching configured SMTP/IMAP/From identity.
- dc18fda: regression cases for disabled capture, disabled queue and mismatched SMTP account.
- 0578cd2: uncertain messages are the initial Action Queue lane; untrusted report sender is explicitly NOT the original recipient.
- Documentation aligned: AGENTS.md, PROJECT_STATUS.md, roadmap, historical owner and P2 handoff records, source audit and runbook.

No remaining known independent mandatory feature implementation blocks starting isolated Plesk validation under the chosen mailbox-only scope. This is NOT a complete code certification. In particular §§16,20,21,24,25 of the November 29 audit had partial evidence, and remain subject to full operational/visual/authorization validation. The current head has NOT been compiled, linted, tested or deployed; no current-head test results exist. Historical test results are not current results; earlier combined legacy DB regression failed (8 passed/98 failed), with isolated reruns still due. No new dependencies or migrations were introduced in the December 1 follow-up.

### Important OD-12 limit

- SMTP acceptance is evidence the submission server accepted the exact message; not recipient delivery. A Sent copy is only a mailbox observation. DSN may be absent, delayed, altered or forged; absence is not failure.
- Existing raw report capture stores review-only records and does not automatically match these to each outbound attempt. The durable attempt UUID is requested as ENVID when the server advertises DSN, but this alone does not implement report association or authenticate provenance. No independent provider-authenticated event adapter is registered. Do not describe DSN review as confirmed hard bounce or delivery. Do not invent an authenticated binding.
- Structured automatic report-to-attempt correlation remains a possible follow-up after actual controlled samples; if the owner requires automatic per-message DSN linking rather than mailbox/manual review, it is an outstanding programming item. The owner selected no server-admin access, but has not explicitly accepted a waiver of all per-message correlation. Disclose and obtain acceptance of the actual mailbox-only limits at R6; do not call OD-12 fully accepted beforehand.
- If the server does not create Sent copies from SMTP, do not manufacture a copy to claim delivery. Existing future-only Sent baseline is independently gated.
- The suggested host is mail.lnamdd.com (seen in Webmail), suggested SMTP 465 / TLS and IMAP 993 / TLS. Actual host/ports/login/capabilities unverified. The user selected the account whose Webmail default From displayed op@nusrv.com for use; confirm login and authorization when configuring, not by inference. Credentials only entered securely in CRM, never chat or GitHub. No extra administrative privileges.

## 4. Exactly where to resume

Start R6 on Plesk, following the [runbook](docs/deployment/RECOVERY_PLESK_VALIDATION_RUNBOOK.md). Do not re-open a planning debate or ask for screenshots/settings unrelated to the current gate. Report each actual result; if one fails, fix it and record the new HEAD. User explicitly wants testing/build on Plesk only; do not run them locally, through GitHub Actions, or in another service.

1. Read-only preflight: verify repository/branch/HEAD, actual deployed SHA, clean isolated checkout, Plesk Node version (>=22.12), package manager, disk, Chrome/Chromium availability, actual systemd service paths/runtime env, database identity and migration status. Prior history: services customer-cp-api, customer-cp-worker, customer-cp-web; staging.env; Node 22; MariaDB; Redis. These are historical and must be rechecked. Prefer Plesk Node.js UI commands for routine operations; explain when shell isolation is essential. Do not copy live secrets to validation checkout.
2. Isolated source validation on Plesk: scripts/validate-release-source.sh runs locked npm ci, Prisma generate/validate, typecheck, lint, non-live Jest, standalone contracts, real browser checks and build. Previously Chrome/Chromium was unavailable; verify actual executable. Never skip browser gates and report full pass. No destructive DB fixtures on the live database.
3. Before any live change, obtain explicit authorization for switch/migration, verify recoverability, schema/migration status, stop and fence old consumers/writers, preserve queues/cursors and encrypted settings. No backup created or requested in this source pass; a safe recovery path remains a production precondition. If none verified, escalate rather than blindly migrate. Do not merge main automatically.
4. Under the approved sequencing, isolated fresh/legacy/populated upgrade DB rehearsals and runtime acceptance follow the authorized deployment, not against live customer data. The maintenance gate remains in effect until verification. Set MAIL_WORKERS_PAUSED=true in actual API and worker env; P2_ACTION_QUEUE_ENABLED=false, P2_DSN_REVIEW_CAPTURE_ENABLED=false, P2_SENT_OBSERVATION_ENABLED=false initially. Production SMTP_MODE and IMAP_MODE must be valid real modes, not mock. Confirm URLs target crm.nusrv.com. No queue purge, cursor reset, db push/reset/seed or real JoFotara calls.
5. Verify R6 source and operational scenarios: reminders, registered contacts, Hold/manual send, shared review and four decisions, clarification SMTP acceptance, accepted renewal proposals, official invoice gating, payment independent fulfillment, partial/full payments/receipt correction and numbering, issuer snapshots/QR/history/printing A4, navigation and nested modals, session and ADMIN negative tests, audit and isolation. Use audit's 29 sections as the checklist. If defects emerge, correct before declaring acceptance.
6. For SmarterMail, test designated mailbox connection in CRM, actual SMTP EHLO DSN advertisement, controlled message/reply, bounded review-only DSN capture and Action Queue together before normal processing. Verify Sent presence and unique server-flagged folder and activate future-only observation separately only if supported. Capture gates off deliberately stop cursor on detected reports; do not manually skip. Test uncertain attempt and explicitly warned resend only in approved fixture. Existing forwarding/old mailbox history must be reviewed before operational activation. Never send to live customers during tests.
7. Record exact SHA, commands/results, failed checks, actual SmarterMail capability and owner decision on residual limitations. Only explicit owner acceptance authorizes production operation/unpausing, not this handoff.

### Do not do

No background work claim; no unapproved deployment, real email, DB mutation, migrations, service restart, workflow dispatch or main merge has occurred during this source review. Do not ask owner to repeat already approved design or SmarterMail account scope. Do not re-run older code based on stale handoff instructions. Do not claim 100% compliance or passing tests without evidence.

### Resume instruction for a new ChatGPT/Codex/Claude conversation

Read HANDOFF.md at the latest work/p1-chatgpt-recovery HEAD, verify the actual SHA against GitHub and proceed with R6 isolated Plesk validation in the order above. Use the frozen 29-section scope and owner decisions, not older conflicting plans. Report concrete blockers and results, update this handoff and PROJECT_STATUS.md after each completed stage. Do not start deployment or real customer mail without explicit approval.
