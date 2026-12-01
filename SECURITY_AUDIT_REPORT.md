# CASTPULSE — Security Audit Report

> **Audit Scope:** Backend (`server/`), Frontend (`client/`), Database (`server/schema.sql`, `server/db.js`), File Uploads (`server/uploads/`), Real-Time Sockets (`server/socket.js`), Build & Deployment Artifacts  
> **Audit Date:** 2026-12-01  
> **Result:** **Remediated & Verified in Staging QA (`13/13` tests passed)** — with explicit residual conditions noted for live MilesWeb hosting rollout.

---

## 1. Executive Summary

A full-stack source, configuration, and dynamic QA security audit was conducted against CASTPULSE. Prior to remediation, the codebase exhibited several Critical and High issues common in rapid AI-generated applications: cross-table privilege/account corruption in crew password changes, broken crew tenant scoping on match results, fallback JWT secrets, extension-only upload checks lacking binary signature validation, missing `ONLY_FULL_GROUP_BY` compatibility, and hardcoded development `localhost` origins.

All identified application-level Critical, High, and Medium vulnerabilities were remediated in source code, verified via static syntax checks, Vite production bundling (`client/dist/`), MySQL backup/restore verification, and an automated 13-suite live server security/integration test run against an isolated MySQL test database (`broadcast_saas_qa_test`).

> **Important Security Honesty Statement:** No production web application can be claimed "100% secure." Client `npm audit` retains 4 advisories in `react-router-dom` v6 / `vite` / `esbuild` (detailed in Section 4), and live production hosting on MilesWeb (SSL/TLS termination, cPanel firewall/ModSecurity, OS file permissions, and live Resend domain DNS SPF/DKIM/DMARC records) could not be tested in this local environment.

---

## 2. Controls Audited & Status

| Domain | Status | Evidence / Implementation |
| :--- | :--- | :--- |
| **Authentication & JWT** | **PASS** | `HS256` pinned, `issuer: 'castpulse-api'`, `audience: 'castpulse-studio'`, production `JWT_SECRET` >= 32 chars non-default enforced (`server/utils/security.js`), stateful `token_version` checked per request (`server/middleware/auth.js`), `POST /api/auth/logout` with `allDevices` revocation |
| **Password Security** | **PASS** | `bcryptjs` hashing, minimum 8–128 char password length on admin provisioning, crew creation, reset, and password change; crew password updates isolated cleanly to `team_members` (`server/routes/auth.js`) |
| **Password Reset Flow** | **PASS** | `crypto.randomBytes(32)` hashed with SHA-256 before DB storage, `DATE_ADD(NOW(), INTERVAL 15 MINUTE)` SQL expiry check, single-use token invalidation on reset, reset-link logging restricted strictly to non-production (`server/utils/mailer.js`) |
| **Role & Tenant Authorization (RBAC / IDOR)** | **PASS** | Super Admin endpoints require `super_admin`; organizer-only routes (`PATCH /:id/status`, `/api/members`, `/api/templates`) block crew; horizontal tenant checks enforce `owner_user_id`; foreign `template_id` and foreign `team_id` injection blocked (`server/routes/tournaments.js`) |
| **Upload Security** | **PASS** | Extension allowlist (`.png`, `.jpg`, `.jpeg`, `.webp`), double-extension & script/SVG filename block, **binary magic-byte header verification** (`verifyUploadedImages` in `server/middleware/upload.js`), Apache script execution disabled in `server/uploads/.htaccess`, `X-Content-Type-Options: nosniff` |
| **SQL Injection Protection** | **PASS** | Parameterized prepared queries (`mysql2/promise`) across all routes/helpers; validated `DB_NAME` identifier regex on startup |
| **XSS & Email HTML Injection** | **PASS** | React JSX escaping on UI; `escapeHtml()` applied to user/org fields inside Resend HTML templates (`server/utils/mailer.js`); `sanitizeHttpUrl` / `sanitizeAssetUrl` / `getMediaUrl` block `javascript:` and `vbscript:` URLs |
| **HTTP Headers, CORS & Rate Limiting** | **PASS** | Helmet CSP + HSTS + `frameAncestors: 'self'` + `Permissions-Policy`; CORS origin allowlist (`CLIENT_URL`, `ALLOWED_ORIGINS`); `X-Robots-Tag: noindex, nofollow` on `/api/*` and private SPA routes; `authLimiter` HTTP `429` verified |
| **Socket.IO Security** | **PASS** | JWT verification on socket handshake, room owner verification for control operations, bounded kill delta (`-20..20`), capped `activeRoomStates` (`500` entries) |
| **Supply Chain (`npm audit`)** | **PARTIAL / ACCEPTED RISK** | Server production audit: **0 vulnerabilities** (`142` deps). Client audit: **4 advisories** (`3 moderate` in `react-router`/`esbuild`, `1 high` dev-only `vite`) |
| **Production Host / TLS / DNS** | **NOT TESTED** | Live MilesWeb cPanel Node.js Selector, SSL certificate, and Resend verified domain DNS require operator verification during deployment |

---

## 3. Residual Risks & Disclosures

1. **`react-router` / `react-router-dom` v6 Advisories (`moderate`):** Upgrading to React Router v7 is a major framework upgrade and was deferred to avoid breaking existing client routing without full UI E2E automation. Mitigation: internal navigation strings are static, and `vite.config.js` builds pure client-side CSR without React Router SSR hydration (`deserializeErrors()` SSR vector is inactive).
2. **`vite` / `esbuild` Advisories (`high` / `moderate`):** Affect local Vite dev server / Windows filesystem edge cases only; `client/dist/` ships zero `vite` or `esbuild` runtime code. Do not run `vite dev` exposed on untrusted public networks.
3. **Resend Sandbox vs Domain Sending:** Local test runs intentionally cleared `RESEND_API_KEY` (`''`) so real emails were not dispatched; live email delivery must be smoke-tested on MilesWeb using a DNS-verified domain in `RESEND_FROM_EMAIL`.
4. **Live Browser Rendering / Responsive Visual Inspection:** Verified via build output and layout code inspection in this session; no Playwright/Lighthouse browser automation was installed in the environment (`NOT TESTED` for automated Lighthouse scoring).
