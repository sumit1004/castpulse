# Security Audit Report

## 1. Automated Security & Integration Suite (`server/tests/securityAndIntegration.test.js`)
- **Result:** **13/13 PASSED** (`0` failed, `0` skipped)
- Covered: Security helpers & HTML escaping, upload magic-byte verification & path-traversal protection (`safeDeleteUpload`), Helmet security headers & CORS, guest 401 blocks, SQLi payload safety, Super Admin protection & multi-tenant isolation, organizer 403 enforcement, IDOR & foreign team injection prevention, crew password change (`token_version` bump), session revocation/logout/reset token hashing, Socket.IO room authorization, and HTTP `429` rate limiting.

## 2. Password Recovery & SMTP Security (`server/tests/smtpAndRecovery.test.js`)
- **Result:** **7/7 PASSED** (`0` failed, `0` skipped)
- Reset tokens use `crypto.randomBytes(32)` stored strictly as SHA-256 hashes, single-use transactional consumption (`FOR UPDATE`), `APP_URL`-anchored links (immune to `Host` header spoofing), generic responses preventing user enumeration, and zero credential/token logging.

## 3. Dependency Audit (`npm audit`)
- **`server/`:** `0` vulnerabilities (fixed `mysql2` advisory via `npm audit fix`).
- **`client/`:** `4` remaining (`2` moderate `esbuild`/`vite` dev-server only; `2` high/critical `react-router-dom` v7 breaking major upgrade deferred; `axios` and `ws` patched via `npm audit fix`).
