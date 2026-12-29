# CastPulse — Search Console, Bing & Analytics Setup Guide

## 1. Google Search Console Setup
1. Open [Google Search Console](https://search.google.com/search-console) and click **Add property** → **Domain** (`castpulse.online`) or **URL prefix** (`https://castpulse.online/`).
2. **Recommended Verification (DNS TXT)**: Add the Google-supplied `TXT` record to your domain DNS at your registrar/Cloudflare.
   - **Alternative (HTML Meta Tag)**: Set `VITE_GSC_VERIFICATION=<your-token>` in `client/.env` before running `npm run build` (consumed by `client/scripts/prerenderSeo.mjs`). Never invent placeholder tokens.
3. Once verified, open **Sitemaps** and submit:
   `https://castpulse.online/sitemap.xml`
4. Use **URL Inspection** on `https://castpulse.online/`, `/free-fire-overlay`, `/bgmi-overlay`, `/scarfall-overlay`, and `/guides/obs-setup` to verify **Google-selected canonical** matches **User-declared canonical** and **Page is indexed**.
5. Monitor **Core Web Vitals** and **Pages** indexing reports weekly. Do not use the Google Indexing API for ordinary marketing pages.

---

## 2. Bing Webmaster Tools Setup
1. Open [Bing Webmaster Tools](https://www.bing.com/webmasters) and add `https://castpulse.online/` (or import directly from your verified Google Search Console property).
2. For meta-tag verification, set `VITE_BING_VERIFICATION=<your-token>` in `client/.env` before running `npm run build`.
3. Submit `https://castpulse.online/sitemap.xml` under **Sitemaps**.

---

## 3. Optional Google Analytics 4 (GA4)
- Set `VITE_GA_MEASUREMENT_ID=G-XXXXXXXXXX` in `client/.env` and rebuild `client/`.
- `RouteSeoManager` in `client/src/App.jsx` loads `gtag.js` **only on indexable public pages** (`meta.isIndexable === true`), with `anonymize_ip: true`.
- Private routes (`/dashboard`, `/admin`, `/control`), OBS overlays (`/overlay/*`), and stream keys are **never** tracked or sent to GA4.

---

## 4. Ongoing SEO Monitoring Checklist
- Search impressions & organic clicks (Search Console Performance)
- Average position on target queries (`free fire obs overlay`, `bgmi live leaderboard`, `scarfall tournament overlay`)
- Indexed page count (target: 11 canonical public URLs; 0 `/overlay` or `/dashboard` URLs)
- Core Web Vitals (LCP ≤ 2.5s, INP ≤ 200ms, CLS ≤ 0.1)
- 404 / redirect errors in Search Console Pages report
