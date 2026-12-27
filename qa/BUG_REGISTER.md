# Bug Register (Reconciled)

| Bug ID | Feature | Severity | Root Cause | Fix & Verification | Status |
|---|---|---|---|---|---|
| QA-001 | Forgot Password Email Delivery | **P0** | Resend sandbox restriction + stale port `3001` Node process holding pre-SMTP `.env`. | Migrated to Nodemailer SMTP, added startup `verifySmtpConfiguration()`, restarted backend; verified `smtp.gmail.com:587` `SMTP_MAIL_ACCEPTED` + full reset/login flow. | **FIXED** |
| QA-002 | Reset Password Concurrency & Account Restrictions | **P1** | Missing eligibility check on `/forgot-password` and missing `FOR UPDATE` row lock on `/reset-password`. | Added `isAccountEligibleForRecovery()` + transactional `FOR UPDATE` atomic consumption; verified in `smtpAndRecovery.test.js` (7/7 PASS). | **FIXED** |
| QA-003 | `mysql2`, `axios`, `ws` Dependency Advisories | **P1** | Outdated patch versions flagged by `npm audit`. | Applied non-breaking `npm audit fix` (`server/` now `0` vulnerabilities). | **FIXED** |
| QA-004 | `react-router-dom` Production Advisories (`GHSA-x8j4-g9rr-8j87`, etc.) | **P1** | `react-router-dom` v6 flagged for ReDoS / redirect bypasses. | Upgraded `client` to `react-router-dom@^7.18.8`; verified `vite build` + interactive login/navigation (`qa_release_candidate_verification.mjs` PASS). | **FIXED** |
| QA-005 | `esbuild`/`vite` Dev-Server Advisories | **P2** | `vite <= 6.4.5` dev-server vulnerabilities (`vite@8.4.6` breaking major). | DevDependency only (not in `client/dist/` production bundle); documented never to expose Vite dev server on public networks. | **MITIGATED (Dev-Only)** |
| QA-006 | Hardcoded Windows Paths in Earlier QA Scripts | **P3** | `qa_full_backend_and_stress.mjs` / `qa_frontend_responsive_perf.mjs` used `d:\...` paths. | New portable `qa_release_candidate_verification.mjs` uses `fileURLToPath`, relative `ROOT_DIR`, DB name safety guard, and isolated `os.tmpdir()` uploads. | **FIXED** |
