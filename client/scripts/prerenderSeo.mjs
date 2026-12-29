import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_OG_IMAGE,
  INDEXABLE_SEO_ROUTES,
  SITE_NAME,
  SITE_ORIGIN,
  buildStructuredDataForRoute,
} from '../src/utils/seoConfig.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLIENT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(CLIENT_DIR, 'dist');
const PUBLIC_DIR = path.join(CLIENT_DIR, 'public');

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildPrerenderedRootHtml(route) {
  const sectionsHtml = (route.sections || [])
    .map(
      (s) =>
        `<section><h2>${escapeHtml(s.heading)}</h2><p>${escapeHtml(s.body)}</p></section>`
    )
    .join('');

  const linksHtml = (route.links || [])
    .map((l) => `<a href="${escapeHtml(l.to)}">${escapeHtml(l.label)}</a>`)
    .join(' · ');

  return `
<div class="cp-prerender-shell" style="background:#090b10;color:#f8fafc;font-family:Inter,system-ui,sans-serif;min-height:100vh;padding:24px;">
  <header>
    <nav aria-label="Main navigation">
      <a href="/">CastPulse</a> ·
      <a href="/free-fire-overlay">Free Fire Overlay</a> ·
      <a href="/bgmi-overlay">BGMI Overlay</a> ·
      <a href="/scarfall-overlay">ScarFall Overlay</a> ·
      <a href="/tournament-management">Tournament Management</a> ·
      <a href="/features/live-leaderboard">Live Leaderboard</a> ·
      <a href="/features/champion-rush">Champion Rush</a> ·
      <a href="/guides/obs-setup">OBS Setup Guide</a>
    </nav>
  </header>
  <main style="max-width:1100px;margin:32px auto;">
    <h1>${escapeHtml(route.h1)}</h1>
    <p>${escapeHtml(route.lead)}</p>
    ${sectionsHtml}
    ${linksHtml ? `<nav aria-label="Related pages">${linksHtml}</nav>` : ''}
  </main>
  <footer style="max-width:1100px;margin:40px auto 0;color:#94a3b8;font-size:14px;">
    <p>© 2026 CASTPULSE. All rights reserved. • Powered by <a href="https://tarqdigital.in/" target="_blank" rel="noopener noreferrer nofollow">TARQ Digital</a></p>
    <p><a href="/terms">Terms</a> · <a href="/privacy">Privacy</a> · <a href="/refund-policy">Refund Policy</a></p>
  </footer>
</div>`.trim();
}

function injectHeadAndRoot(baseHtml, route) {
  const canonical = `${SITE_ORIGIN}${route.path === '/' ? '/' : route.path}`;
  const metaObj = { ...route, canonical, robots: 'index, follow', isIndexable: true };
  const schemas = buildStructuredDataForRoute(metaObj);
  const jsonLdTags = schemas
    .map((s) => `<script type="application/ld+json" data-cp-jsonld="true">${JSON.stringify(s)}</script>`)
    .join('\n    ');

  const gscToken = process.env.VITE_GSC_VERIFICATION;
  const bingToken = process.env.VITE_BING_VERIFICATION;
  const verifyTags = [
    gscToken ? `<meta name="google-site-verification" content="${escapeHtml(gscToken)}" />` : '',
    bingToken ? `<meta name="msvalidate.01" content="${escapeHtml(bingToken)}" />` : '',
  ]
    .filter(Boolean)
    .join('\n    ');

  let html = baseHtml;
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(route.title)}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escapeHtml(route.description)}" />`
  );
  html = html.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${escapeHtml(canonical)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${escapeHtml(route.title)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${escapeHtml(route.description)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:type" content="${escapeHtml(route.ogType || 'website')}" />`
  );
  html = html.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${escapeHtml(canonical)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image" content="${escapeHtml(DEFAULT_OG_IMAGE)}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${escapeHtml(route.title)}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${escapeHtml(route.description)}" />`
  );

  const extraHead = [verifyTags, jsonLdTags].filter(Boolean).join('\n    ');
  if (extraHead) {
    html = html.replace('</head>', `    ${extraHead}\n  </head>`);
  }

  html = html.replace('<div id="root"></div>', `<div id="root">${buildPrerenderedRootHtml(route)}</div>`);
  return html;
}

const distIndexPath = path.join(DIST_DIR, 'index.html');
if (!fs.existsSync(distIndexPath)) {
  throw new Error(`Missing ${distIndexPath}. Run vite build first.`);
}
const baseHtml = fs.readFileSync(distIndexPath, 'utf8');

for (const route of INDEXABLE_SEO_ROUTES) {
  const rendered = injectHeadAndRoot(baseHtml, route);
  if (route.path === '/') {
    fs.writeFileSync(distIndexPath, rendered, 'utf8');
  } else {
    const subDir = path.join(DIST_DIR, route.path.replace(/^\/+/, '').replace(/\//g, path.sep));
    fs.mkdirSync(subDir, { recursive: true });
    fs.writeFileSync(path.join(subDir, 'index.html'), rendered, 'utf8');
  }
}

// Generate robots.txt (authoritative production origin)
const robotsTxt = `User-agent: *
Allow: /
Disallow: /dashboard
Disallow: /dashboard/
Disallow: /admin
Disallow: /admin/
Disallow: /control
Disallow: /control/
Disallow: /overlay
Disallow: /overlay/
Disallow: /standings
Disallow: /standings/
Disallow: /login
Disallow: /request-access
Disallow: /register
Disallow: /forgot-password
Disallow: /reset-password
Disallow: /api/

Sitemap: ${SITE_ORIGIN}/sitemap.xml
`;

// Generate sitemap.xml strictly from INDEXABLE_SEO_ROUTES
const sitemapUrls = INDEXABLE_SEO_ROUTES.map(
  (r) => `  <url>
    <loc>${SITE_ORIGIN}${r.path === '/' ? '/' : r.path}</loc>
    <lastmod>${r.lastmod || '2026-12-29'}</lastmod>
    <changefreq>${r.changefreq || 'monthly'}</changefreq>
    <priority>${r.priority || '0.5'}</priority>
  </url>`
).join('\n');

const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapUrls}
</urlset>
`;

fs.writeFileSync(path.join(PUBLIC_DIR, 'robots.txt'), robotsTxt, 'utf8');
fs.writeFileSync(path.join(DIST_DIR, 'robots.txt'), robotsTxt, 'utf8');
fs.writeFileSync(path.join(PUBLIC_DIR, 'sitemap.xml'), sitemapXml, 'utf8');
fs.writeFileSync(path.join(DIST_DIR, 'sitemap.xml'), sitemapXml, 'utf8');

console.log(`Pre-rendered ${INDEXABLE_SEO_ROUTES.length} SEO routes + generated robots.txt and sitemap.xml for ${SITE_NAME} (${SITE_ORIGIN})`);
