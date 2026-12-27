# Security Audit Report (Reconciled)

## 1. Automated Security & Integration Suites
- `server/tests/securityAndIntegration.test.js`: **13/13 PASSED**
- `server/tests/smtpAndRecovery.test.js`: **7/7 PASSED**
- Production-mode CORS & `X-Robots-Tag: noindex, nofollow` verified in `qa_release_candidate_verification.mjs` (`PASS`).

## 2. Dependency Audit (`npm audit --json`)
- **Server (`server/`):** **`0` vulnerabilities** (`mysql2` advisory resolved via non-breaking `npm audit fix`).
- **Client (`client/`):** **`2` dev-only vulnerabilities remaining** (production runtime dependencies have **`0` vulnerabilities** after upgrading `react-router-dom` to `^7.18.8` and verifying `vite build` + all routes):
  - `react-router` / `react-router-dom`: **FIXED** (upgraded `6.x -> ^7.18.8`, resolving `GHSA-x8j4-g9rr-8j87`, `GHSA-wrjc-x8rr-h8h6`, `GHSA-337j-9hxr-rhxg`, `GHSA-7m2v-44vx-v55w`).
  - `esbuild <= 0.24.2` (`GHSA-67mh-4wv8-2f99`, moderate) & `vite <= 6.4.5` (`GHSA-p4f5-76q4-ffq7`, critical; `GHSA-587h-7wmj-h5pm`, high; dev-server only): **DevDependency only** — never bundled into `client/dist/` or executed in production (`SERVE_CLIENT=true`). Fix requires breaking major upgrade to `vite@8.4.6`; mitigate by never exposing `vite` dev server publicly.
