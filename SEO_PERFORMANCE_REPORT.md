# CastPulse — SEO & Frontend Performance Report

## 1. Production Bundle & Code-Splitting Summary (`vite build`)
- Public SEO pages (`SeoLandingPages.jsx`) and all private studio modules (`ControlPanel.jsx`, `TemplateBuilder.jsx`, `ObsOverlay.jsx`, `AdminDashboard.jsx`, `DashboardLayout.jsx`) are route-level lazy-loaded in `client/src/App.jsx`.
- Public marketing pages do **not** load `ControlPanel` (`55.45 kB`), `TemplateBuilder` (`95.41 kB`), `OverlayRenderer` (`58.91 kB`), or open Socket.IO connections when unauthenticated (`SocketContext.jsx` returns early when `!isAuthenticated`).
- Dedicated `SeoLandingPages` chunk size: `16.87 kB` (`4.89 kB` gzip) + `3.05 kB` CSS (`0.96 kB` gzip).
- Pre-rendered HTML shell (`client/dist/index.html`) delivers immediate `<h1>` and core content before JS execution.

## 2. Measured Browser Navigation & Mobile Results (`verify_seo.mjs`)
- **Desktop (`1440×900`) `/` Navigation Timing**: `DOMContentLoaded: 308ms`, zero horizontal overflow (`scrollWidth <= innerWidth`).
- **Mobile (`390×844`) `/scarfall-overlay`**: Zero horizontal overflow (`scrollWidth <= innerWidth`), readable `<h1>` and cards.
- **Social Image (`og-castpulse.png`)**: `1200×630` PNG served with `200 OK` (`image/png`).

## 3. Remaining Performance Notes & Limitations
- Full Lighthouse CLI (`lighthouse`) was not run in this environment; laboratory Lighthouse scores and field Core Web Vitals (CrUX) must be measured after deploying to `https://castpulse.online/` with gzip/brotli enabled at the reverse proxy.
- Google Fonts (`Inter`, `JetBrains Mono`, `Orbitron`, `Rajdhani`) load via `preconnect` + `display=swap` from `fonts.googleapis.com`; self-hosting `.woff2` subsets can further reduce external font latency if desired.
