import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');
const SERVER_DIR = path.join(ROOT_DIR, 'server');
const SHOTS_DIR = path.join(ROOT_DIR, 'qa', 'screenshots');
const requireFromServer = createRequire(path.join(SERVER_DIR, 'package.json'));
const mysql = requireFromServer('mysql2/promise');
const dotenv = requireFromServer('dotenv');
dotenv.config({ path: path.join(SERVER_DIR, '.env') });

const TEST_PORT = 3222;
const TEST_DB = 'castpulse_seo_qa';
if (!/_test$|_qa(_|$)/i.test(TEST_DB)) throw new Error('Refusing non-test DB');
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const PERSISTENT_UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-seo-uploads-'));

const TEST_ADMIN_PASS = `Qa-${crypto.randomBytes(12).toString('hex')}!`;
const TEST_JWT_SECRET = crypto.randomBytes(32).toString('hex');

const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD ?? '',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) return;
    } catch {}
    await sleep(250);
  }
  throw new Error('Server failed to start');
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || 'CDP error'));
        else resolve(msg.result);
      }
    });
  }
  async send(method, params = {}) {
    await this.ready;
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) throw new Error(`Eval error: ${res.exceptionDetails.text}`);
    return res.result?.value;
  }
  async screenshot(filename) {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    fs.writeFileSync(path.join(SHOTS_DIR, filename), Buffer.from(res.data, 'base64'));
  }
  close() { try { this.ws.close(); } catch {} }
}

async function launchChrome(width, height, port) {
  const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-seo-chrome-'));
  const proc = spawn(chromePath, [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    `--window-size=${width},${height}`,
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank',
  ], { stdio: 'ignore' });
  const deadline = Date.now() + 15000;
  let targets = [];
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        targets = (await res.json()).filter((t) => t.type === 'page');
        if (targets.length > 0) break;
      }
    } catch {}
    await sleep(200);
  }
  const cdp = new CDPClient(targets[0].webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  return {
    cdp,
    close: () => {
      cdp.close();
      try { proc.kill('SIGKILL'); } catch {}
      try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
    },
  };
}

let conn, serverProc, browser;
try {
  conn = await mysql.createConnection(dbConfig);
  await conn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
  await conn.query(`CREATE DATABASE \`${TEST_DB}\``);

  serverProc = spawn(process.execPath, ['index.js'], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      SERVE_CLIENT: 'true',
      PORT: String(TEST_PORT),
      DB_NAME: TEST_DB,
      UPLOAD_DIR: PERSISTENT_UPLOAD_DIR,
      APP_URL: BASE_URL,
      CLIENT_URL: BASE_URL,
      ALLOWED_ORIGINS: BASE_URL,
      CLIENT_ORIGINS: BASE_URL,
      ADMIN_EMAIL: 'seo.admin@castpulse.test',
      ADMIN_PASSWORD: TEST_ADMIN_PASS,
      JWT_SECRET: TEST_JWT_SECRET,
      JWT_ISSUER: 'castpulse-api',
      JWT_AUDIENCE: 'castpulse-client',
    },
    stdio: 'ignore',
  });
  await waitForServer(BASE_URL);

  // 1. Verify raw HTML pre-rendering for all 11 indexable SEO routes
  const indexableRoutes = [
    '/',
    '/free-fire-overlay',
    '/bgmi-overlay',
    '/scarfall-overlay',
    '/tournament-management',
    '/features/live-leaderboard',
    '/features/champion-rush',
    '/guides/obs-setup',
    '/terms',
    '/privacy',
    '/refund-policy',
  ];
  const seenTitles = new Set();
  const seenDescs = new Set();

  for (const r of indexableRoutes) {
    const res = await fetch(`${BASE_URL}${r}`);
    assert.equal(res.status, 200, `Expected 200 for ${r}`);
    const html = await res.text();
    const title = html.match(/<title>(.*?)<\/title>/i)?.[1] || '';
    const desc = html.match(/<meta\s+name="description"\s+content="([^"]*)"/i)?.[1] || '';
    const canonical = html.match(/<link\s+rel="canonical"\s+href="([^"]*)"/i)?.[1] || '';
    assert.ok(title.length > 5 && !seenTitles.has(title), `Unique title on ${r}: ${title}`);
    assert.ok(desc.length > 20 && !seenDescs.has(desc), `Unique desc on ${r}`);
    seenTitles.add(title);
    seenDescs.add(desc);
    assert.equal(canonical, `https://castpulse.online${r === '/' ? '/' : r}`, `Canonical on ${r}`);
    assert.ok(html.includes('<h1>'), `Pre-rendered H1 present in raw HTML on ${r}`);
    assert.ok(html.includes('https://tarqdigital.in/'), `TARQ Digital attribution in raw HTML on ${r}`);
    assert.ok(html.includes('og:image') && html.includes('twitter:card'), `Social tags on ${r}`);
    if (r === '/' || r === '/guides/obs-setup') {
      assert.ok(html.includes('application/ld+json'), `JSON-LD present on ${r}`);
    }
  }

  // 2. Verify /obs-guide 301 redirect
  const redir = await fetch(`${BASE_URL}/obs-guide`, { redirect: 'manual' });
  assert.equal(redir.status, 301);
  assert.equal(redir.headers.get('location'), '/guides/obs-setup');

  // 3. Verify private/utility routes get X-Robots-Tag: noindex, nofollow
  for (const p of ['/login', '/request-access', '/forgot-password', '/reset-password', '/dashboard', '/admin', '/control/1', '/overlay/demo', '/standings/demo']) {
    const res = await fetch(`${BASE_URL}${p}`);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow', `X-Robots-Tag on ${p}`);
  }

  // 4. Verify 404 on unknown HTML route & missing static asset
  const notFoundPage = await fetch(`${BASE_URL}/nonexistent-seo-page`);
  assert.equal(notFoundPage.status, 404);
  assert.equal(notFoundPage.headers.get('x-robots-tag'), 'noindex, nofollow');

  const missingAsset = await fetch(`${BASE_URL}/map/does-not-exist.png`);
  assert.equal(missingAsset.status, 404);
  assert.equal(missingAsset.headers.get('content-type')?.includes('text/html'), false);

  // 5. Verify robots.txt, sitemap.xml, and og-castpulse.png
  const robots = await (await fetch(`${BASE_URL}/robots.txt`)).text();
  assert.ok(robots.includes('Sitemap: https://castpulse.online/sitemap.xml'));
  assert.ok(robots.includes('Disallow: /overlay/'));

  const sitemapRes = await fetch(`${BASE_URL}/sitemap.xml`);
  assert.equal(sitemapRes.status, 200);
  const sitemap = await sitemapRes.text();
  assert.ok(sitemap.includes('https://castpulse.online/free-fire-overlay'));
  assert.ok(sitemap.includes('https://castpulse.online/scarfall-overlay'));
  assert.equal(sitemap.includes('/login') || sitemap.includes('/dashboard') || sitemap.includes('/overlay') || sitemap.includes('example.com'), false);

  const ogRes = await fetch(`${BASE_URL}/og-castpulse.png`);
  assert.equal(ogRes.status, 200);
  assert.equal(ogRes.headers.get('content-type'), 'image/png');

  // 6. Browser render, mobile responsiveness, TARQ footer, and performance timing
  browser = await launchChrome(1440, 900, 9548);
  await browser.cdp.send('Page.navigate', { url: `${BASE_URL}/` });
  for (let i = 0; i < 30; i++) {
    if (await browser.cdp.eval(`Boolean(document.querySelector('.cp-tarq-link'))`)) break;
    await sleep(200);
  }
  const homeCheck = await browser.cdp.eval(`({
    h1: document.querySelector('h1')?.textContent?.trim(),
    tarqHref: document.querySelector('.cp-tarq-link')?.getAttribute('href'),
    tarqRel: document.querySelector('.cp-tarq-link')?.getAttribute('rel'),
    overflowX: document.documentElement.scrollWidth > window.innerWidth,
    navTiming: (() => {
      const n = performance.getEntriesByType('navigation')[0];
      return n ? { dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd) } : null;
    })()
  })`);
  assert.equal(homeCheck.h1, 'Esports Tournament Management & Live Broadcast Overlays');
  assert.equal(homeCheck.tarqHref, 'https://tarqdigital.in/');
  assert.ok(homeCheck.tarqRel.includes('noopener') && homeCheck.tarqRel.includes('noreferrer') && homeCheck.tarqRel.includes('nofollow'));
  assert.equal(homeCheck.overflowX, false);

  // Mobile check (390x844) on /scarfall-overlay
  await browser.cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await browser.cdp.send('Page.navigate', { url: `${BASE_URL}/scarfall-overlay` });
  await sleep(700);
  const mobileCheck = await browser.cdp.eval(`({
    h1: document.querySelector('h1')?.textContent?.trim(),
    overflowX: document.documentElement.scrollWidth > window.innerWidth
  })`);
  assert.equal(mobileCheck.h1, 'ScarFall Tournament Overlay & Live Leaderboard');
  assert.equal(mobileCheck.overflowX, false, 'Zero horizontal overflow on mobile 390px');
  await browser.cdp.screenshot('qa_seo_scarfall_mobile.png');

  console.log('ALL PRODUCTION SEO, PRERENDERING, TARQ ATTRIBUTION & MOBILE TESTS PASSED!', JSON.stringify({ homeCheck, mobileCheck }));
} finally {
  if (browser) browser.close();
  if (serverProc) try { serverProc.kill('SIGKILL'); } catch {}
  if (conn) {
    try { await conn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``); } catch {}
    await conn.end();
  }
  try { fs.rmSync(PERSISTENT_UPLOAD_DIR, { recursive: true, force: true }); } catch {}
}
