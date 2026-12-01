# CASTPULSE — Production Rollback Guide

> Procedure for recovering quickly if a deployment degrades availability, database queries, or live broadcast sync.

---

## 1. Pre-Deploy Snapshot (Mandatory)

Before any production update:
1. Snapshot MySQL:
   ```bash
   cd ~/castpulse/server
   node scripts/backupDb.js
   ```
2. Archive current release artifacts:
   ```bash
   tar -czf ~/castpulse-prev-$(date +%F-%H%M).tar.gz ~/castpulse/server/routes ~/castpulse/server/middleware ~/castpulse/server/utils ~/castpulse/server/index.js ~/castpulse/server/db.js ~/castpulse/server/socket.js ~/castpulse/client/dist
   ```

---

## 2. Application Code Rollback (Frontend / Backend)

1. In MilesWeb **cPanel → Setup Node.js App**, click **Stop App**.
2. Restore the previous release archive (preserving `server/.env` and `server/uploads/`):
   ```bash
   tar -xzf ~/castpulse-prev-<stamp>.tar.gz -C /
   ```
   *(If `package-lock.json` changed, run `npm ci --omit=dev` inside `~/castpulse/server`.)*
3. If migrating unified -> split or Apache cache stale: purge CDN/proxy cache; `.htaccess` marks `index.html` `no-cache, no-store, must-revalidate` so browsers immediately load rolled-back asset hashes.
4. Click **Start App** in cPanel and verify `/api/health` returns `200 {"status":"ok","db":"connected"}`.

---

## 3. Database Schema / Data Rollback

If an update modified data incompatibly:
1. Keep Node.js app **Stopped** so active requests do not interleave writes.
2. Restore the pre-deploy SQL dump first into a temporary DB or directly using `backupDb.js`:
   ```bash
   node scripts/backupDb.js --restore backups/castpulse-backup-<timestamp>.sql --target-db <cpanel_dbname>
   ```
3. Restart Node.js app, log in as Super Admin, and verify tournament hub + OBS overlay `/api/overlay/<streamKey>`.

---

## 4. Emergency Token / Account Lockout

- To invalidate **all active sessions** across every organizer/crew immediately in an incident: bump `token_version = token_version + 1` on affected accounts (or across `users` / `team_members`) and rotate `JWT_SECRET` in `server/.env` + restart Node.js app.
