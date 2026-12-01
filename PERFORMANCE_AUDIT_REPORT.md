# CASTPULSE — Performance Audit Report

> Empirical measurements from production Vite build (`vite v5.4.21`), backend runtime, and static asset inspection on `2026-12-01`.

---

## 1. Production Bundle Metrics (`npm --prefix client run build`)

- **Modules Transformed:** `164` (route-level code splitting via `React.lazy` + `<Suspense>` in `client/src/App.jsx`)
- **Build Time:** `4.11s`
- **Source Maps Generated:** `0` (`build.sourcemap: false` in `client/vite.config.js`)

| Artifact (`client/dist/`) | Raw Size | Gzip Size | Assessment |
| :--- | :---: | :---: | :--- |
| `index.html` | `1.46 kB` | `0.69 kB` | Optimal (`Cache-Control: no-cache` in `.htaccess`) |
| `assets/index-CXPJ20U1.css` (Entry CSS) | `51.38 kB` | `10.25 kB` | Fast initial CSS (`60%` smaller than unsplit bundle) |
| `assets/index-DGnNqZRJ.js` (Entry JS) | `311.53 kB` | `100.62 kB` | Fast initial JS (`0` chunks exceed Vite's `500 kB` threshold) |
| Lazy Studio/Admin Chunks (`ControlPanel`, `TemplateBuilder`, `OrgProfile`, `AdminDashboard`, `LegalPages`, etc.) | `0.36 kB–30.21 kB` each | `0.25 kB–7.75 kB` each | Loaded strictly on navigation to those routes |
| `favicon.svg` | `1,857 B` | — | Lightweight inline vector icon |

---

## 2. Backend & Real-Time Efficiency Findings

1. **MySQL Connection Pooling (`server/db.js`):** Configured with `enableKeepAlive: true`, `utf8mb4`, `waitForConnections: true`, and indexes added on `access_requests(status, created_at)` and `users(role, is_active)`.
2. **Socket.IO Memory Bound (`server/socket.js`):** Capped `activeRoomStates` map at `MAX_ROOM_STATES = 500` rooms with eviction, preventing unbounded RAM growth on long-running Node processes.
3. **Upload Size Controls (`server/middleware/upload.js`):** `MAX_UPLOAD_BYTES` defaults to `3 MB` per file. During file audit of `server/uploads/team-logos/`, sample uploaded logos up to `2,295,546` bytes (`~2.2 MB`) were observed. **Recommendation:** Encourage organizers to upload `<= 250 KB` WebP/PNG team logos to reduce OBS Browser Source initial paint latency.
4. **Apache Compression & Caching (`client/public/.htaccess`):** Configured `mod_deflate` (HTML/CSS/JS/JSON/SVG compression) and `mod_expires` (1-year cache on hashed `.css`/`.js`/image assets, `0 seconds` on `index.html`).

---

## 3. Unmeasured / Deferred Performance Items

- **Google Lighthouse CLI:** `NOT TESTED` (Lighthouse CLI is not installed in the workspace environment). Must be measured manually in Chrome DevTools against the live MilesWeb HTTPS URL.
- **Route-Level Code Splitting:** **IMPLEMENTED** in `client/src/App.jsx` via `React.lazy` + `<Suspense>` (keeping `LandingPage` eager for fast initial paint while deferring heavy studio/admin routes into on-demand chunks).
