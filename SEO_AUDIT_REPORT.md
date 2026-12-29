# CastPulse — Technical SEO Audit Report (Before & After)

**Domain:** `https://castpulse.online/`  
**Attribution:** TARQ Digital (`https://tarqdigital.in/`)  
**Audit Date:** 2026-12-29

---

## 1. Before-Implementation Findings (Verified from Repository)

1. **Empty Root Shell (`client/index.html`)**: `client/index.html` shipped only `<div id="root"></div>`, leaving raw HTML crawlers without an `<h1>`, body copy, navigation links, canonical `<link>`, `og:image`, Twitter Card tags, or JSON-LD structured data.
2. **Placeholder Sitemap (`client/public/sitemap.xml`)**: Contained `https://castpulse.example.com/` instead of `https://castpulse.online/`, included `/login` and `/request-access`, and omitted game/feature landing pages.
3. **`robots.txt` Gaps (`client/public/robots.txt`)**: Used a relative `Sitemap: /sitemap.xml` URL and did not disallow `/standings/`, `/login`, `/request-access`, `/register`, or `/forgot-password`.
4. **SPA Fallback Returned HTTP 200 on Unknown Routes (`server/index.js`)**: `app.get(/^\/(?!api\/|uploads\/|socket\.io\/).*/, ...)` served `client/dist/index.html` with HTTP `200` for any unknown URL or missing static file path.
5. **Missing Dedicated Public SEO Pages**: No dedicated landing pages existed for Free Fire, BGMI, ScarFall, Tournament Management, Live Leaderboard, Champion Rush, or `/guides/obs-setup`.
6. **Missing TARQ Digital Footer Attribution**: `PublicChrome.jsx` had no `Powered by TARQ Digital` attribution link.

---

## 2. After-Implementation State (Verified via `verify_seo.mjs`)

1. **Build-Time Static Pre-Rendering (`client/scripts/prerenderSeo.mjs`)**: Generates 11 pre-rendered `index.html` files in `client/dist/` containing unique `<title>`, `<meta name="description">`, `<link rel="canonical">`, `index, follow`, Open Graph + Twitter Card tags (`og:image: https://castpulse.online/og-castpulse.png`), JSON-LD structured data (`WebSite`, `Organization`, `SoftwareApplication`, `TechArticle`, `BreadcrumbList`), semantic `<header>`/`<nav>`/`<main>`/`<h1>`/`<footer>`, and TARQ Digital attribution.
2. **Clean `robots.txt` & `sitemap.xml`**: Generated from `INDEXABLE_SEO_ROUTES` in `client/src/utils/seoConfig.js`, referencing `https://castpulse.online/` and excluding all auth, dashboard, admin, OBS overlay, and public standings routes.
3. **Proper Server HTTP Status & `X-Robots-Tag` (`server/index.js`)**:
   - All 11 canonical SEO routes return HTTP `200` with pre-rendered HTML.
   - `/obs-guide` returns HTTP `301` → `/guides/obs-setup`.
   - `/login`, `/request-access`, `/register`, `/forgot-password`, `/reset-password`, `/standings/*`, `/overlay/*`, `/dashboard/*`, `/control/*`, `/admin/*` return `X-Robots-Tag: noindex, nofollow`.
   - Unknown HTML routes return HTTP `404` + `X-Robots-Tag: noindex, nofollow`.
   - Missing static assets (`.png`, `.jpg`, `.webp`, `.css`, `.js`, etc.) return HTTP `404` `text/plain` (never HTML).
4. **TARQ Digital Footer Attribution (`client/src/components/PublicChrome.jsx`)**: Added `Powered by TARQ Digital` (`href="https://tarqdigital.in/"`, `target="_blank"`, `rel="noopener noreferrer nofollow"`) in the public website footer only (excluded from OBS overlays and broadcast graphics).
