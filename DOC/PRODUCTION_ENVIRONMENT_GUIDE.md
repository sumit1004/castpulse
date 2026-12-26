# CASTPULSE — Production Environment Guide

> Reference for `server/.env` and `client/.env.production`. **NEVER commit real `.env` files to Git.**

---

## 1. Backend Environment Variables (`server/.env`)

| Variable | Required | Production Requirement | Example Format (Non-Secret) |
| :--- | :---: | :--- | :--- |
| `NODE_ENV` | Yes | Strictly `production` | `production` |
| `PORT` | Yes | Port assigned by cPanel/Passenger or `3001` | `3001` |
| `TRUST_PROXY` | Yes | `1` behind Apache/cPanel reverse proxy (`express-rate-limit` accuracy) | `1` |
| `DB_HOST` | Yes | Typically `127.0.0.1` or `localhost` on MilesWeb | `127.0.0.1` |
| `DB_PORT` | Yes | MySQL port | `3306` |
| `DB_USER` | Yes | Dedicated least-privilege cPanel MySQL user | `cpuser_castdb` |
| `DB_PASSWORD` | Yes | High-entropy password (`>= 24` chars) | `<generated-db-password>` |
| `DB_NAME` | Yes | Target schema name (`[a-zA-Z0-9_]+`) | `cpuser_broadcast` |
| `JWT_SECRET` | Yes | **>= 32 chars random cryptographic secret** (app crashes in prod if weak/default) | `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `JWT_EXPIRES_IN` | Opt | Token lifetime (default `12h` or `7d`) | `12h` |
| `ADMIN_EMAIL` | Yes | Super Admin login email seeded/checked on startup | `admin@yourdomain.com` |
| `ADMIN_PASSWORD` | Yes | Unique strong password (`Admin@123456` rejected in prod!) | `<unique-16plus-char-password>` |
| `CLIENT_URL` | Yes | Canonical public HTTPS origin (used in CORS & email links) | `https://yourdomain.com` |
| `ALLOWED_ORIGINS` | Yes | Comma-separated browser origins allowed by CORS | `https://yourdomain.com,https://www.yourdomain.com` |
| `RESEND_API_KEY` | Yes | Production Resend API key (`re_...`) | `re_xxxxxxxxx` |
| `RESEND_FROM_EMAIL` | Yes | Verified domain sender (`onboarding@resend.dev` works only for testing to account owner!) | `CASTPULSE <noreply@yourdomain.com>` |
| `ADMIN_NOTIFY_EMAIL` | Yes | Inbox receiving new access request alerts | `ops@yourdomain.com` |
| `MAX_FILE_SIZE` | Opt | Max upload bytes per image (default `3145728` = 3 MB) | `3145728` |
| `SERVE_CLIENT` | Opt | Default serves `client/dist`; set `false` for split Apache frontend | `true` |

---

## 2. Frontend Build Variables (`client/.env.production`)

- **Unified Single-Origin Hosting:** Leave both `VITE_API_URL=` and `VITE_SOCKET_URL=` blank. `client/src/utils/config.js` derives `${window.location.origin}/api` and `${window.location.origin}` automatically at runtime.
- **Split-Origin Hosting:** Set both to full HTTPS backend origin (`https://api.yourdomain.com/api` and `https://api.yourdomain.com`) before running `npm run build`.
- **Verification After Build:** Never bake secrets (`VITE_*` variables are embedded in public browser JavaScript!). Verify zero dev `localhost` strings remain in `client/dist/assets/*.js`.
