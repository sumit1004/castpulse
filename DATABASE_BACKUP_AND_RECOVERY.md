# CASTPULSE — Database Backup and Recovery Guide

---

## 1. Portable Node.js Backup & Restore Tool (`server/scripts/backupDb.js`)

Designed to work identically on restricted shared hosting (MilesWeb cPanel without shell `mysqldump` binary access) and VPS environments:
- Exports `CREATE TABLE` DDL and ordered row `INSERT` statements across all 8 schema tables (`users`, `access_requests`, `organizations`, `templates`, `tournaments`, `match_teams`, `match_results`, `team_members`).
- Generates a companion `.sha256` integrity checksum file alongside every `.sql` dump.
- Restores safely into a staging or production schema after automatically validating the `.sha256` checksum.

### Create Backup
```bash
cd server
node scripts/backupDb.js
# Output: server/backups/castpulse-backup-<timestamp>.sql (+ .sha256)
```

### Restore & Verify into Test Database First (Recommended)
```bash
cd server
node scripts/backupDb.js --restore backups/castpulse-backup-<timestamp>.sql --target-db broadcast_saas_restore_test
```

### Native `mysqldump` Alternative (VPS / Dedicated MySQL 8.0+)
Verified available locally (`mysqldump Ver 8.0.46`):
```bash
mysqldump --single-transaction --routines --triggers -h 127.0.0.1 -u DB_USER -p DB_NAME > backup.sql
mysql -h 127.0.0.1 -u DB_USER -p TARGET_DB < backup.sql
```

---

## 2. File Asset Backups (`server/uploads/`)

Database rows reference uploaded logos/assets under `server/uploads/` (`org-logos/`, `team-logos/`, `sponsor-logos/`, `template_assets/`).
- Schedule daily automated cPanel backups covering **both** the MySQL database and `castpulse/server/uploads/`.
- Ensure `server/backups/` and `*.sql` are never inside web-accessible `public_html` directories (blocked in root `.gitignore` and Apache `.htaccess`).

---

## 3. Verified Recovery Drill Results (`2026-12-01`)

- Executed live backup (`node server/scripts/backupDb.js`) and restored into `broadcast_saas_restore_test`.
- Verified SHA-256 integrity check passed and row counts matched identically across all 8 tables (`users: 2`, `access_requests: 1`, `organizations: 1`, `templates: 1`, `tournaments: 1`, `match_teams: 12`, `match_results: 0`, `team_members: 1`), followed by dropping the temporary test DB and deleting the test SQL dump.
