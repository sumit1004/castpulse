# CastPulse Rollback & Backup Guide

## 1. Pre-Deployment MySQL Backup
```bash
mysqldump -u "$DB_USER" -p "$DB_NAME" --single-transaction --routines --triggers > backup_$(date +%F_%H%M).sql
```

## 2. Application Rollback
1. Stop the active Node process (`pm2 stop castpulse`).
2. Check out the previous known-good release tag/commit (`git checkout <previous-tag>`).
3. Rebuild client (`cd client && npm ci && npm run build`) and reinstall server dependencies (`cd ../server && npm ci --omit=dev`).
4. If schema rollback is required, restore the pre-deployment dump (`mysql -u "$DB_USER" -p "$DB_NAME" < backup_YYYY-MM-DD_HHMM.sql`).
5. Restart service (`pm2 start castpulse`) and verify `GET /api/health` and `npm run verify:smtp`.
