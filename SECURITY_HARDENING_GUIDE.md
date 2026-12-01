# CASTPULSE — Security Hardening Guide

> Ongoing operational controls and hardening checklist for administrators and DevOps.

---

## 1. Secrets & Credential Hygiene

1. **Rotate Secrets Prior to Go-Live:** Generate fresh unique production values for `JWT_SECRET` (>= 48 random bytes via CSPRNG), `ADMIN_PASSWORD`, `DB_PASSWORD`, and `RESEND_API_KEY`. Never reuse local dev credentials.
2. **File Permissions on MilesWeb / Linux:**
   ```bash
   chmod 750 ~/castpulse/server
   chmod 600 ~/castpulse/server/.env
   ```
3. **Zero Logs / Backups Exposure:** Keep `server/logs/`, `server/backups/`, and `.env` outside `public_html`. Verify structured logs in `server/logs/security-YYYY-MM-DD.log` never record passwords or tokens (redacted via `server/utils/logger.js`).

---

## 2. Network, TLS & Proxy Hardening

1. **Enforce HTTPS + WSS Only:** Provision cPanel AutoSSL / Let's Encrypt before opening traffic. If serving `client/dist/` via Apache `public_html`, uncomment the `HTTPS != on` 301 redirect inside `.htaccess`.
2. **`TRUST_PROXY` Matching Topology:** Set `TRUST_PROXY=1` when behind 1 Apache/Cloudflare reverse proxy hop so `express-rate-limit` tracks real client IPs cleanly instead of aggregating behind `127.0.0.1`.
3. **Lock Down CORS Origins:** Keep `CLIENT_URL` and `ALLOWED_ORIGINS` strictly scoped to your HTTPS domain(s) (never `*`).
4. **Harden CSP & Framing:** Monitor browser console in production; current Helmet CSP permits `frameAncestors: 'self'`, `scriptSrc: 'self'`, `objectSrc: 'none'`, plus Google Fonts origins (`fonts.googleapis.com`, `fonts.gstatic.com`).

---

## 3. Resend Email Authentication (Anti-Spoofing)

In Resend DNS settings for your custom domain (`noreply@yourdomain.com`):
- Publish **SPF**, **DKIM**, and **DMARC** (`p=quarantine` or `p=reject`) TXT/CNAME records before sending organizer onboarding credentials or password resets.
- Do not rely on `onboarding@resend.dev` in production (sandboxed to the Resend account owner's email).

---

## 4. Maintenance & Dependency Cadence

- Run `npm audit` monthly in `server/` and `client/`.
- Plan a dedicated migration window for upgrading `react-router-dom` from v6 to v7 (resolves current `moderate` advisories without breaking navigation) along with Vite major updates when upgrading local build tooling.
- Monitor `server/logs/security-*.log` for spikes in `UPLOAD_REJECTED_MAGIC_BYTES`, `AUTH_FORBIDDEN`, or `429` rate-limit events.
