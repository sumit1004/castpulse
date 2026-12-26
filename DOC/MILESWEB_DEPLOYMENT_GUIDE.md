# CASTPULSE — MilesWeb Deployment Guide

> Production deployment guide tailored for **MilesWeb cPanel Shared / VPS Node.js Hosting** + MySQL 8.

---

## 1. Hosting Prerequisite Verification (CRITICAL)

Before deploying, confirm in your **MilesWeb cPanel**:
1. **Setup Node.js App** (Node.js Selector / Phusion Passenger) is available and supports **Node.js 20.x or 22.x+** (Note: PHP-only shared plans without Node.js Selector **cannot** run `server/index.js` or Socket.IO).
2. **MySQL Databases** supports **MySQL 8.0** or MariaDB 10.6+ (verify UTF8MB4 support).
3. **SSL/TLS (AutoSSL / Let's Encrypt)** is active on your target domain (`https://yourdomain.com`), because browser security headers (`HSTS`), clipboard copy (`OBS URL`), and `wss://` WebSockets require HTTPS in production.

---

## 2. Recommended Topology: Unified Single-Origin Node.js App

Because `server/index.js` serves both `/api/*`, `/socket.io/*`, `/uploads/*`, and `../client/dist/index.html` automatically (when `SERVE_CLIENT !== 'false'`), unified deployment avoids split-origin CORS errors and reduces configuration overhead.

### Step A — Build Production Frontend Locally or in CI
1. Copy `client/.env.example` to `client/.env.production` (leave `VITE_API_URL=` and `VITE_SOCKET_URL=` blank for same-origin unified hosting).
2. Run inside `client/`:
   ```bash
   npm ci
   npm run build
   ```
3. Confirm `client/dist/index.html`, `client/dist/assets/*.js` (`0` `.map` files), `.htaccess`, `robots.txt`, and `sitemap.xml` are present.

### Step B — Provision MySQL Database in cPanel
1. In cPanel **MySQL Databases**, create:
   - Database: e.g. `cpaneluser_castpulse`
   - User: e.g. `cpaneluser_app` with a strong random password (`>= 24` chars)
   - Grant **ALL PRIVILEGES** on `cpaneluser_castpulse` to `cpaneluser_app`.
2. Optional pre-import via **phpMyAdmin** using `server/schema.sql` (Note: `server/db.js` also safely runs `CREATE TABLE IF NOT EXISTS` migrations and connects directly to `DB_NAME` without requiring global `CREATE DATABASE` privileges).

### Step C — Upload Files to MilesWeb (`~/castpulse` outside `public_html`)
Do **NOT** upload `server/` into `public_html` (otherwise `.env` or server files could be exposed if misconfigured). Place the project cleanly in a private directory such as `/home/cpaneluser/castpulse/`:
- `server/` (excluding `server/node_modules`, `server/.env`, `server/logs`, `server/backups`)
- `client/dist/`

> Ensure `server/uploads/.htaccess` is uploaded cleanly so no uploaded image or malicious file can execute server-side scripts even if Apache maps any upload subpath.

### Step D — Create Node.js App in cPanel
1. Open **cPanel → Setup Node.js App → Create Application**:
   - **Node.js version:** `20.x` or `22.x` (latest LTS available; tested locally on `v24.15.0`)
   - **Application mode:** `Production`
   - **Application root:** `castpulse/server`
   - **Application URL:** `yourdomain.com`
   - **Application startup file:** `index.js`
2. Configure **Environment Variables** in cPanel (or upload locked-down `server/.env` `0600` matching `PRODUCTION_ENVIRONMENT_GUIDE.md`).
3. Click **Run NPM Install** (`npm install --omit=dev` in `castpulse/server`).
4. Click **Start / Restart App**.

---

## 3. Split-Origin Alternative (Optional: Static `public_html` + Separate API Domain)

If Apache serves `client/dist/` directly in `public_html` and Node.js runs on `api.yourdomain.com`:
1. Set `VITE_API_URL=https://api.yourdomain.com/api` and `VITE_SOCKET_URL=https://api.yourdomain.com` before `npm run build`.
2. Upload contents of `client/dist/` (including `.htaccess`) to `public_html/`.
3. Uncomment HTTPS redirect rules inside `public_html/.htaccess` once SSL is confirmed working.
4. On backend `server/.env`, set `SERVE_CLIENT=false`, `CLIENT_URL=https://yourdomain.com`, and `ALLOWED_ORIGINS=https://yourdomain.com,https://www.yourdomain.com`.

---

## 4. Post-Deploy Smoke Checks

1. `curl -I https://yourdomain.com/api/health` -> `200 OK`, JSON `{"status":"ok","db":"connected",...}`, `X-Robots-Tag: noindex, nofollow`.
2. Verify Super Admin login at `/login` using production `ADMIN_EMAIL` & `ADMIN_PASSWORD`.
3. Verify Resend email delivery by triggering a Forgot Password email to a test address (after verifying your domain's SPF/DKIM in Resend dashboard).
4. Open `/overlay/live/<streamKey>?obs=true` in OBS Browser Source (`1920x1080`) and test live kill sync over `wss://`.
5. Run a baseline database backup using `node scripts/backupDb.js`.
