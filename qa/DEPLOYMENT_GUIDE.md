# CastPulse Production Deployment Guide

1. **Prerequisites:** Node.js 20+, MySQL 8+, reverse proxy (Nginx/Apache/cPanel) with HTTPS and WebSocket (`Upgrade` / `Connection`) forwarding to port `3001`.
2. **Install Dependencies & Build Frontend:**
   ```bash
   cd server && npm ci --omit=dev
   cd ../client && npm ci && npm run build
   ```
3. **Configure `server/.env`:** Copy `server/.env.example` and set production values:
   - `NODE_ENV=production`, `SERVE_CLIENT=true`, `PORT=3001`
   - `APP_URL=https://yourdomain.com`, `CLIENT_URL=https://yourdomain.com`, `ALLOWED_ORIGINS=https://yourdomain.com`
   - `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`
   - `JWT_SECRET` (64+ hex chars)
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_EMAIL`, `SMTP_FROM_NAME=CastPulse`
4. **Verify SMTP & Start Process:**
   ```bash
   cd server
   npm run verify:smtp
   pm2 start index.js --name castpulse
   ```
5. **Persistent Storage:** Ensure `server/uploads` is mounted on persistent disk storage (never ephemeral container storage).
6. **Health Check:** `GET https://yourdomain.com/api/health` -> HTTP `200`.
