# CASTPULSE — Database Audit Report

> **Engine:** MySQL 8.0 (`mysql2/promise`) | **Target Schema:** `broadcast_saas` (8 Tables)

---

## 1. Schema & Referential Integrity Review

All 8 tables defined in `server/schema.sql` and auto-migrated in `server/db.js` were audited:

1. `users` — Primary accounts (`super_admin`, `organizer`), unique `email`, `is_active`, `token_version`, subscription window (`access_start_date`, `access_expires_at`), reset token hash & expiry. **Added index:** `idx_users_role_active (role, is_active)`.
2. `access_requests` — Self-service onboarding queue. **Added index:** `idx_access_requests_status (status, created_at)`.
3. `organizations` — `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`.
4. `templates` — `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`.
5. `tournaments` — `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`, nullable `template_id`, unique `stream_key`.
6. `match_teams` — `FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE`.
7. `match_results` — `FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE`, `FOREIGN KEY (team_id) REFERENCES match_teams(id) ON DELETE CASCADE`.
8. `team_members` — `FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE`, unique `email`, `token_version`, boolean permissions.

---

## 2. Issues Found & Fixed

1. **MySQL 8 `ONLY_FULL_GROUP_BY` Failure:** `GET /api/admin/users` (`server/routes/admin.js`) selected non-aggregated `organizations` columns while grouping only by `u.id`. **Fixed** to `GROUP BY u.id, o.org_name, o.logo_url`.
2. **Non-Transactional Multi-Table Mutations:** Admin client provisioning (`/grant-access`), tournament creation + roster creation (`POST /api/tournaments`), match rollover (`/next-match`), and match results saving (`PUT /match-results/:matchNumber`) could leave partial records on mid-operation failure. **Fixed** via `withTransaction()` helper in `server/db.js`.
3. **cPanel / Shared Hosting Pool Compatibility (`server/db.js`):** Standard MilesWeb shared cPanel MySQL users lack `CREATE DATABASE` privileges on already-provisioned `username_dbname` schemas. **Fixed** `getPool()` to connect directly to `DB_NAME` first, only attempting `CREATE DATABASE IF NOT EXISTS` upon `ER_BAD_DB_ERROR`, enforcing safe identifier regex on `DB_NAME`, enabling `charset: 'utf8mb4'` and `enableKeepAlive: true`.
4. **Unsafe Dev Super Admin Seed:** `seedSuperAdmin()` previously defaulted to `Admin@123456` even when `NODE_ENV=production`. **Fixed** to refuse missing or default `Admin@123456` password in production.

---

## 3. Backup & Restore Empirical Verification

Verified on 2026-12-01 using `server/scripts/backupDb.js` against live MySQL 8.0 (`mysqldump 8.0.46` also verified installed):

| Table | Source Rows (`broadcast_saas`) | Restored Rows (`broadcast_saas_restore_test`) | Parity |
| :--- | :---: | :---: | :---: |
| `users` | 2 | 2 | **PASS** |
| `access_requests` | 1 | 1 | **PASS** |
| `organizations` | 1 | 1 | **PASS** |
| `templates` | 1 | 1 | **PASS** |
| `tournaments` | 1 | 1 | **PASS** |
| `match_teams` | 12 | 12 | **PASS** |
| `match_results` | 0 | 0 | **PASS** |
| `team_members` | 1 | 1 | **PASS** |

- SHA-256 sidecar checksum verified prior to restore (`1a9f42909955c5348c756cd1a25034c0fd39fa58fa6e02311266f074465c84d2` during test run); temporary restore DB dropped and temporary SQL dump removed after verification.
