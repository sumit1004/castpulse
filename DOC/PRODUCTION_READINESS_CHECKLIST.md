# CASTPULSE — Production Readiness Checklist

> Honest release-gate evaluation as of `2026-12-01` after Landing Page redesign, Legal/OBS Guide pages, and final production rebuild.

---

| Category | Check Item | Status | Notes / Action |
| :--- | :--- | :---: | :--- |
| **Security Architecture** | Strong production `JWT_SECRET` enforcement + `HS256` / `iss` / `aud` | **PASS** | Verified in `server/utils/security.js` & QA unit tests |
| **Authentication** | Crew cross-table password bug fixed; `token_version` revocation + logout | **PASS** | Verified in `securityAndIntegration.test.js` (`13/13`) |
| **Authorization / IDOR** | RBAC + multi-tenant owner scoping + foreign `team_id`/`template_id` defense | **PASS** | Verified across Admin, Org A, Org B, Crew, Guest |
| **Upload Defense** | Extension + MIME + magic bytes + double extension block + `uploads/.htaccess` | **PASS** | Tested with fake PHP PNG & double extension -> `400` |
| **XSS / SQLi** | Prepared SQL statements; JSX escaping; `escapeHtml` emails; URL sanitizers | **PASS** | Tested with SQLi login & email template payload |
| **HTTP Hardening** | Helmet CSP/HSTS/Permissions-Policy, strict CORS, rate limits, `X-Robots-Tag` | **PASS** | Verified against live server headers (`429`, `403`, `404`) |
| **Database Integrity** | `ONLY_FULL_GROUP_BY` fix, transactional grants/matches, cPanel pool logic | **PASS** | Verified on live MySQL 8.0 |
| **Backup & Restore** | Portable SQL backup + `.sha256` + full 8-table restore parity | **PASS** | Verified against `broadcast_saas_restore_test` |
| **Frontend Build** | Zero errors, `0` source maps, `0` hardcoded `localhost:3001`, `.htaccess`/SEO | **PASS** | Built `client/dist/` (`164` modules, route-split `311.53 kB` entry JS, `4.11s`), `sitemap.xml` updated |
| **Landing & Legal UI** | Mobile sticky navbar (`360px`+), split demo, `/terms`, `/privacy`, `/refund-policy`, `/obs-guide` | **PASS (Build/HTTP)** | Built & verified HTTP `200`; live browser check blocked by inactive `DevToolsActivePort` |
| **Dependencies** | Server production audit (`0` vulns); Client audit (`4` moderate/high dev/router) | **PARTIAL** | Dev `vite`/`esbuild` not shipped; `react-router-dom` v7 deferred |
| **Email Dispatch (Resend)** | Domain DNS verified + live production email send smoke test | **NOT TESTED** | Intentionally disabled in local tests (`RESEND_API_KEY=''`) |
| **Browser E2E & Lighthouse** | `chrome_devtools` visual inspection (`1440x900` & `360x740`), Lighthouse CLI & Galaxy A03s hardware check | **BLOCKED / NOT TESTED** | Chrome remote debugging inactive locally (`DevToolsActivePort` missing); Lighthouse CLI not installed |
| **MilesWeb Hosting Setup** | Verify Node.js Selector availability, HTTPS/AutoSSL, `0600 .env`, PM/Passenger | **BLOCKED (Deploy-Time)** | Must be verified on live MilesWeb account during upload |

---

**Pre-Go-Live Verdict:** Backend API, database, real-time sockets, file upload security, Landing Page / Legal Pages, and production Vite bundle mechanics are **READY FOR STAGING / MILESWEB PRE-FLIGHT**, pending (1) verifying MilesWeb Node.js Selector & SSL/Resend DNS on target host, and (2) running a live browser/OBS + mobile visual smoke test on the deployed HTTPS domain.
