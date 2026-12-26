# CASTPULSE — QA Testing Report

> Every status below reflects commands executed directly on `2026-12-01` after all final code edits.

---

## 1. Execution Summary

| Check Suite | Command Executed | Outcome | Metrics |
| :--- | :--- | :---: | :--- |
| **Server JS Syntax Check** | `Get-ChildItem -Path server -Filter *.js -Recurse ... \| node --check` | **PASS** | `0` syntax errors across all server modules |
| **Client Production Build** | `npm --prefix client run build` | **PASS** | `164` modules built in `4.11s` (`index-DGnNqZRJ.js` `311.53 kB` / `100.62 kB` gzip; `index-CXPJ20U1.css` `51.38 kB` / `10.25 kB` gzip); `0` `.map` files; `0` `localhost:3001` strings |
| **Security & Integration Suite** | `node --test --test-force-exit server/tests/securityAndIntegration.test.js` | **PASS** | **13 / 13 passed (`0` failed, `0` skipped)** against isolated `broadcast_saas_qa_test` DB |
| **Backup & Restore Parity** | `node server/scripts/backupDb.js` + `--restore --target-db broadcast_saas_restore_test` | **PASS** | 8 / 8 tables restored with 100% row count match + SHA-256 checksum verification |
| **Server Dependency Audit** | `npm --prefix server audit --json` | **PASS** | `0` vulnerabilities across `142` dependencies |
| **Client Dependency Audit** | `npm --prefix client audit --json` | **PARTIAL** | `4` advisories (`1` high dev-only `vite`, `3` moderate `esbuild`/`react-router-dom`) across `145` dependencies |
| **Live Browser / DevTools Visual Check** | `chrome_devtools` via browser subagent (`1440x900` & `360x740`) | **BLOCKED (Not Active)** | Chrome remote debugging (`DevToolsActivePort`) not enabled on host; Lighthouse CLI not installed |
| **Live Email Dispatch (Resend API)** | Intentionally cleared `RESEND_API_KEY` during QA tests | **NOT TESTED** | Requires live domain-verified key in production smoke test |

---

## 2. Detailed Automated Test Cases (`13 / 13` Passing)

All 13 tests booted `server/index.js` with `NODE_ENV=production`, random 96-hex-char `JWT_SECRET`, strict CORS allowlist, and disposable MySQL database `broadcast_saas_qa_test` (dropped cleanly on exit):

1. **Unit — `security.js` Helpers (`2412.1 ms`):** Enforces >=32 char non-default `JWT_SECRET` in production; tests `parseBool("false") === false`, `toPositiveInt`, `escapeHtml`, `sanitizeHttpUrl`, `sanitizeAssetUrl`, and `sanitizeHexColor`.
2. **Unit — `upload.js` Magic Bytes & Traversal (`24.7 ms`):** Accepts valid 1x1 PNG header; rejects spoofed PHP payload in `.png` (`400`) and deletes spoofed file; blocks `../../server/.env` and `/uploads/.htaccess` deletion.
3. **HTTP Security Headers, CORS, Health & Public SPA Routes (`107.2 ms`):** Verifies `200 { status: 'ok' }` on `/api/health`, `x-content-type-options: nosniff`, `content-security-policy`, `x-robots-tag: noindex, nofollow` on `/api/health` and `/dashboard`, indexable `200` responses on `/`, `/terms`, `/privacy`, `/refund-policy`, and `/obs-guide`, disallowed `Origin` rejection, and JSON `404` for unknown `/api/*`.
4. **Guest Access Blocked (`22.7 ms`):** Confirms `401` across 7 protected endpoints (`/api/auth/me`, `/api/admin/metrics`, `/api/admin/users`, `/api/tournaments`, `/api/members`, `/api/org`, `/api/templates`).
5. **Super Admin Auth, SQLi & `:id` Param Validation (`540.0 ms`):** Rejects `' OR 1=1 --` (`401`), logs in valid Super Admin (`200`), rejects non-numeric `:id` (`/api/admin/users/abc/revoke` -> `400`).
6. **Admin Provisioning & `ONLY_FULL_GROUP_BY` (`1659.0 ms`):** Rejects <8 char passwords (`400`), rejects inverted dates (`400`), provisions Org A & Org B (`200/201`), blocks `super_admin` target overwrite (`403`), and confirms `GET /api/admin/users` succeeds on MySQL 8 (`200`).
7. **RBAC Admin Route Isolation (`1041.3 ms`):** Organizer blocked from `GET /api/admin/metrics` (`403`).
8. **Live Multipart Upload Defense (`92.3 ms`):** Rejects PHP-in-PNG (`400`) and `shell.php.png` (`400`); accepts valid PNG (`200`) and verifies `X-Content-Type-Options: nosniff` on `/uploads/...`.
9. **Horizontal IDOR, Template Ownership, Foreign Team Injection, Crew Scoping & Live Scoring (`1321.4 ms`):** Blocks Org B from Org A's `template_id`, `/tournaments/:id`, and `/match-results/1`; verifies `parseBool("false")`; verifies Crew can score Org A matches, blocks Crew from Org B matches and `PATCH /status` (`403`); verifies `0` DB rows inserted on foreign `team_id` injection; validates real match + overall standings calculation (`Rank #1 = 18 pts`, `Rank #2 = 15 pts`) on `/api/public/standings/:streamKey`.
10. **Crew Password Change Cross-Table Regression (`1669.6 ms`):** Confirms Crew `PUT /api/auth/change-password` revokes old Crew JWT (`401`), authenticates Crew with new password, and preserves `users` Super Admin (`id=1`) credentials intact.
11. **Session Revocation, Logout & Password Reset Tokens (`948.5 ms`):** Confirms immediate `401` after `POST /api/admin/users/:id/revoke`, `401` after `POST /api/auth/logout` (`allDevices: true`), `400` on expired reset token, single-use `200` reset, and `400` on replay of same token.
12. **Socket.IO Authentication Handshake (`638.2 ms`):** Confirms unauthenticated control `join_room` does not authenticate and valid Org A JWT socket connects cleanly.
13. **Rate Limiter (`118.9 ms`):** Confirms `authLimiter` returns HTTP `429` under rapid failed logins.
