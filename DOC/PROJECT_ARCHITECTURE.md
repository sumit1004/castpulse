# CASTPULSE — Project Architecture

> **Platform:** CASTPULSE — Esports Broadcast & Live HUD Engine  
> **Updated:** 2026-12-01

---

## 1. System Topology

```
[ React 18 SPA (Pure Vanilla CSS) ]
   │  HTTP/REST (/api/*) + WebSocket (/socket.io/*)
   ▼
[ Express.js Server + Socket.IO (server/index.js, server/socket.js) ]
   ├── Auth / Admin / Crew / Org / Templates / Tournaments / Overlay / Public APIs
   ├── Helmet CSP + CORS Allowlist + express-rate-limit + X-Robots-Tag
   ├── Local Asset Storage (server/uploads/* protected by .htaccess + magic-byte checks)
   ├── Structured Rotating Logs (server/logs/security-YYYY-MM-DD.log)
   ├── Transactional Emails via Resend SDK (server/utils/mailer.js)
   └── MySQL 8 Database Pool (server/db.js, 8 tables)
```

---

## 2. Directory Structure

| Path | Role |
| :--- | :--- |
| `client/src/App.jsx` | Routing, `<OrganizerRoute>` guards, dynamic `<meta name="robots">` (`noindex, nofollow` on studio/admin/control/overlay routes), 404 `<NotFound />` |
| `client/src/utils/config.js` | Dynamic `API_URL`, `SOCKET_URL`, `API_ORIGIN` (same-origin in production unless overridden by `VITE_API_URL`) |
| `client/src/utils/mediaUrl.js` | Unified `getMediaUrl` / `resolveAssetUrl` blocking `javascript:` and `vbscript:` schemes |
| `client/src/api/client.js` | Axios HTTP client (`authApi`, `adminApi`, `orgApi`, `templatesApi`, `tournamentsApi`, `membersApi`, `overlayApi`, `publicApi`) |
| `client/src/context/` | `AuthContext.jsx`, `SocketContext.jsx` |
| `client/src/pages/` | Public pages (`LandingPage`, `LegalPages` (`/terms`, `/privacy`, `/refund-policy`, `/obs-guide`), `AuthPages`, `RequestAccess`, `ForgotPassword`, `ResetPassword`, `PublicStandings`, `NotFound`), Studio/Admin (`AdminDashboard`, `DashboardOverview`, `CreateTournament`, `ControlPanel`, `TournamentHub`, `OrgProfile`, `TemplateBuilder`), Broadcast Overlays (`ObsOverlay`, `OverlayStandingsPage`) |
| `client/src/components/` | Reusable chrome (`PublicChrome` sticky navbar & 4-col footer, `BrandLogo`, `DashboardLayout`, `OverlayRenderer`, `OverallStandingsBoard`) |
| `client/public/` | `favicon.svg`, `robots.txt`, `sitemap.xml`, `.htaccess` |
| `server/index.js` | HTTP/Socket server, Helmet, CORS, `/uploads`, `/api/health`, `/api/*`, optional unified `client/dist` SPA serving |
| `server/db.js` | MySQL2 pool, `query`, `queryOne`, `execute`, `withTransaction`, safe auto-migrations, Super Admin seed |
| `server/schema.sql` | Normalized 8-table MySQL schema & indexes |
| `server/socket.js` | JWT-verified operator sockets, public read-only OBS viewers, room state store (`MAX_ROOM_STATES = 500`), live timer & kill sync |
| `server/middleware/` | `auth.js` (`HS256` + `token_version` + issuer/audience), `rateLimit.js`, `upload.js` (Multer + magic bytes + traversal-safe delete) |
| `server/routes/` | `auth.js`, `admin.js`, `members.js`, `org.js`, `overlay.js`, `public.js`, `templates.js`, `tournaments.js` |
| `server/utils/` | `security.js`, `logger.js`, `mailer.js`, `scoring.js` |
| `server/scripts/` | `backupDb.js` (portable SQL export/restore + SHA-256 checksum), `migrateAdmin.js` |
| `server/tests/` | `securityAndIntegration.test.js` (13 automated unit + HTTP + DB + Socket.IO tests) |

---

## 3. Core Data Entities (8 Tables)

1. `users` — Super Admin and Main Organizer accounts (`role`, `is_active`, `token_version`, `access_start_date`, `access_expires_at`, `reset_token_hash`, `reset_token_expires`).
2. `access_requests` — Prospective organizer studio applications (`pending`, `approved`, `rejected`).
3. `organizations` — Brand name, logo URL, contact details linked 1:1 to `users.id`.
4. `templates` — Customizable broadcast HUD layouts (`layout_geometry`, sponsor logos, extra graphics) owned by `user_id`.
5. `tournaments` — Event configuration, game (`BGMI` / `Free Fire`), unique `stream_key`, `template_id`, placement points JSON, `kill_point_value`, `current_match_number`, `current_map_name`, `status`.
6. `match_teams` — Participating squads (`slot_number`, `team_name`, `team_tag`, `team_logo_url`, `kills`, `placement_rank`, `match_eliminated`, per-player alive flags `p1_alive`–`p4_alive`).
7. `match_results` — Per-match point/rank/kill history per `(tournament_id, match_number, team_id)`.
8. `team_members` — Multi-operator crew credentials scoped to `owner_user_id` with granular permissions (`can_update_kills`, `can_manage_players`, `can_manage_overlay`) and independent `token_version`.

---

## 4. Deployment Options

1. **Unified MilesWeb Node.js Hosting (Recommended):** Express serves API, Socket.IO, `/uploads/*`, and static `client/dist/` SPA from a single origin (`VITE_API_URL` empty), eliminating cross-origin cookie/CORS overhead.
2. **Split Frontend + Node.js API Hosting:** Apache serves `client/dist/` (protected by `client/public/.htaccess`) while Node.js serves `/api/*`, `/uploads/*`, and `/socket.io/*` with explicit `CLIENT_URL` / `ALLOWED_ORIGINS` / `VITE_API_URL` / `VITE_SOCKET_URL`.
