# CASTPULSE — Performance Audit Report

> Empirical measurements from production Vite build (`vite v5.4.21`), backend runtime, and static asset inspection on `2026-12-01`.

---

## 1. Production Bundle Metrics (`npm --prefix client run build`)

- **Modules Transformed:** `163`
- **Build Time:** `1.20s`
- **Source Maps Generated:** `0` (`build.sourcemap: false` in `client/vite.config.js`)

| Artifact (`client/dist/`) | Raw Size | Gzip Size | Assessment |
| :--- | :---: | :---: | :--- |
| `index.html` | `1.46 kB` (`1,466 B`) | `0.70 kB` | Optimal (`Cache-Control: no-cache` in `.htaccess`) |
| `assets/index-CKrIoqNF.css` | `141.59 kB` (`141,588 B`) | `24.44 kB` | Good (Pure Vanilla CSS, gzips cleanly at 83% reduction) |
| `assets/index-mG2u8OMH.js` | `496.24 kB` (`496,469 B`) | `142.68 kB` | Acceptable (<150 kB gzipped), near Vite's 500 kB raw chunk threshold |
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
- **Route-Level Code Splitting:** Currently uses eager imports in `client/src/App.jsx` (`142.68 kB` gzipped / `496.24 kB` raw total JS). Because JS is just below 500 kB raw, converting heavy studio/admin routes (`TemplateBuilder`, `ControlPanel`, `AdminDashboard`) to `React.lazy` + `<Suspense>` is recommended for the next release.
