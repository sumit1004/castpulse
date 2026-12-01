# CASTPULSE — API Security Report

> Covers REST HTTP endpoints (`server/routes/*`) and Socket.IO WebSocket channels (`server/socket.js`).

---

## 1. Global API Controls (`server/index.js`)

- **Body Limits:** `express.json({ limit: '2mb' })`, `express.urlencoded({ extended: true, limit: '2mb' })`; malformed JSON returns structured `400` without stack trace.
- **CORS Allowlist:** Explicit check against `CLIENT_URL`, `ALLOWED_ORIGINS`, local dev origins (non-production), plus `null`/no-Origin allowed for OBS Browser Source / desktop/health clients; blocked browser origins receive CORS rejection (`403`) without `Access-Control-Allow-Origin`.
- **Rate Limiting (`server/middleware/rateLimit.js`):**
  - Global `/api/*` limiter (`apiLimiter`) applied after `/api/health` (so monitoring checks never trigger `429`).
  - Strict `authLimiter` on login, forgot-password, reset-password, request-access, and `change-password` (verified returning `429` under rapid invalid login attempts).
- **Crawler & Security Headers:** Helmet CSP (`frameAncestors: 'self'`, `scriptSrc: 'self'`, `objectSrc: 'none'`), HSTS (in prod), `X-Content-Type-Options: nosniff`, `Permissions-Policy`, and `X-Robots-Tag: noindex, nofollow` verified on `/api/health`, `/api/*`, and private SPA routes.

---

## 2. Endpoint Authorization Matrix

| Prefix / Route | Auth Required | Allowed Roles | Tenant / Resource Isolation & Validation |
| :--- | :--- | :--- | :--- |
| `GET /api/health` | Public | Any | DB `SELECT 1` liveness; no credentials leaked; `noindex` header |
| `POST /api/auth/login`, `/forgot-password`, `/reset-password`, `/request-access` | Public | Any | `authLimiter`; SHA-256 hashed reset token + SQL `NOW()` expiry; consistent responses |
| `GET /api/auth/me`, `PUT /api/auth/change-password`, `POST /api/auth/logout` | JWT | All authenticated | `token_version` verified; `change-password` routes cleanly between `users` and `team_members`; `logout` increments `token_version` |
| `/api/admin/*` | JWT | `super_admin` only | `403` for organizers/crew; numeric `:id` validated (`toPositiveInt`); protects `super_admin` accounts from grant/revoke/extend; transactional grants |
| `/api/org` | JWT | Organizer (`ownerId`) | Multipart logo validated via magic bytes; `sanitizeHttpUrl` on links; old logo deleted via `safeDeleteUpload` |
| `/api/members/*` | JWT | `organizer` / `super_admin` | Scoped to `owner_user_id = req.user.id`; crew cannot create/edit/delete other crew (`403`); `parseBool()` avoids `"false"` bug; 8–128 char password check |
| `/api/templates/*` | JWT | `organizer` / `super_admin` | Scoped to `user_id = req.user.id`; hex colors, enum modes, upload magic bytes & safe asset URLs enforced; orphaned files deleted on `DELETE` |
| `POST/PATCH/DELETE /api/tournaments`, `PATCH /:id/status` | JWT | `organizer` / `super_admin` | Scoped to `user_id`; validates owned `template_id`; transactional creation; cleans up team logos on `DELETE` |
| `GET /:id/control`, `POST /:id/next-match`, `GET/PUT /:id/match-results/:matchNumber` | JWT | Owner **or** scoped Crew Member | `ownerId = req.effectiveOrgOwnerId \|\| req.user.id`; crew permissions (`can_update_kills`, `can_manage_players`, `can_manage_overlay`) enforced; foreign `team_id` rejected (`0` DB writes) |
| `GET /api/overlay/:streamKey`, `GET /api/public/standings/:streamKey` | Public (capability URL) | Broadcast OBS / Public Viewers | Unpredictable UUID/hex `stream_key`; returns strictly public tournament/match display data — zero emails, passwords, or private org tokens |

---

## 3. Socket.IO Real-Time Controls (`server/socket.js`)

- **Handshake Auth:** Verified JWT required for operator connections (`HS256`, `issuer`, `audience`); unauthenticated viewers may read public `streamKey` state only without control mutation rights.
- **Tenant & Permission Guard:** Room joins and control emissions verify tournament ownership (`ownerUserId`) and crew capabilities (`can_update_kills`, `can_manage_players`, `can_manage_overlay`).
- **Abuse Bounds:** `kill_delta` bounded (`-20` to `+20`), `teamId` / `playerIndex` validated, and `activeRoomStates` capped at `MAX_ROOM_STATES = 500` entries to prevent unbounded memory growth.
