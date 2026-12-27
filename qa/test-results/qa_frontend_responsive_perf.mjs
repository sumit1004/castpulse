import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const SERVER_DIR = 'd:\\Completed project\\Broadcast Saas\\server';
const QA_SHOTS_DIR = 'd:\\Completed project\\Broadcast Saas\\qa\\screenshots';
const requireFromServer = createRequire(path.join(SERVER_DIR, 'package.json'));
const mysql = requireFromServer('mysql2/promise');
const bcrypt = requireFromServer('bcryptjs');
const dotenv = requireFromServer('dotenv');
dotenv.config({ path: path.join(SERVER_DIR, '.env') });

const TEST_PORT = 3212;
const TEST_DB = 'castpulse_qa_frontend_audit';
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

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

async function apiJson(route, { method = 'GET', token = null, body = null } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== null) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${BASE_URL}${route}`, { method, headers, body: payload });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.consoleErrors = [];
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
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.consoleErrors.push(msg.params?.exceptionDetails?.text || 'Uncaught exception');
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
    fs.mkdirSync(QA_SHOTS_DIR, { recursive: true });
    fs.writeFileSync(path.join(QA_SHOTS_DIR, filename), Buffer.from(res.data, 'base64'));
  }
  close() { try { this.ws.close(); } catch {} }
}

async function launchChrome(width, height, port = 9471) {
  const chromePath = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].find((p) => fs.existsSync(p));
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-qa-fe-'));
  const proc = spawn(
    chromePath,
    ['--headless=new', '--disable-gpu', '--no-sandbox', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, `--window-size=${width},${height}`, 'about:blank'],
    { stdio: 'ignore' }
  );
  let target = null;
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await res.json();
      target = list.find((t) => t.type === 'page');
      if (target) break;
    } catch {}
    await sleep(200);
  }
  const cdp = new CDPClient(target.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 768 });
  return {
    cdp,
    close: () => {
      cdp.close();
      try { proc.kill('SIGKILL'); } catch {}
      try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
    },
  };
}

let conn;
let serverProc;
let browser;

try {
  conn = await mysql.createConnection(dbConfig);
  await conn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
  await conn.query(`CREATE DATABASE \`${TEST_DB}\``);

  serverProc = spawn('node', ['index.js'], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      DB_NAME: TEST_DB,
      NODE_ENV: 'development',
      APP_URL: BASE_URL,
      CLIENT_URL: BASE_URL,
      ALLOWED_ORIGINS: BASE_URL,
      CLIENT_ORIGINS: BASE_URL,
      ADMIN_EMAIL: 'qa.admin@castpulse.test',
      ADMIN_PASSWORD: 'QaAdminPass@123',
      JWT_SECRET: 'qa-frontend-audit-secret-1234567890',
      JWT_ISSUER: 'castpulse-api',
      JWT_AUDIENCE: 'castpulse-client',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await waitForServer(BASE_URL);
  await conn.query(`USE \`${TEST_DB}\``);

  const adminLogin = await apiJson('/api/auth/login', {
    method: 'POST',
    body: { email: 'qa.admin@castpulse.test', password: 'QaAdminPass@123' },
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token;
  const adminUser = adminLogin.data.user;

  // Create 16-team tournament
  const fd = new FormData();
  fd.append('tournament_name', 'QA Audit Invitational');
  fd.append('game_name', 'BGMI');
  fd.append('total_teams', '16');
  fd.append('current_map_name', 'Erangel');
  fd.append('placement_points_json', JSON.stringify([10, 6, 5, 4, 3, 2, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0]));
  for (let i = 1; i <= 16; i++) fd.append(`team_name_${i}`, `Squad ${i}`);
  const tRes = await apiJson('/api/tournaments', { method: 'POST', token: adminToken, body: fd });
  assert.equal(tRes.status, 201);
  const t = tRes.data.tournament;

  browser = await launchChrome(1440, 900, 9471);

  // 1. Test ALL Public Routes across Desktop (1440) and Mobile (390, 320)
  const publicRoutes = ['/', '/terms', '/privacy', '/refund-policy', '/obs-guide', '/login', '/request-access', '/forgot-password', '/reset-password', `/standings/${t.stream_key}`];
  for (const [w, h] of [[1440, 900], [390, 844], [320, 568]]) {
    await browser.cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 768 });
    for (const r of publicRoutes) {
      await browser.cdp.send('Page.navigate', { url: `${BASE_URL}${r}` });
      let check = { overflow: true, hasContent: false, brokenImgs: 0 };
      for (let i = 0; i < 25; i++) {
        check = await browser.cdp.eval(`({
          overflow: document.documentElement.scrollWidth > window.innerWidth,
          hasContent: document.body.innerText.trim().length > 20,
          brokenImgs: Array.from(document.querySelectorAll('img')).filter(i => i.complete && i.naturalWidth === 0).length
        })`);
        if (check.hasContent) break;
        await sleep(200);
      }
      assert.equal(check.hasContent, true, `Route ${r} at ${w}px rendered content`);
      assert.equal(check.overflow, false, `Route ${r} at ${w}px has zero horizontal overflow`);
      assert.equal(check.brokenImgs, 0, `Route ${r} at ${w}px has zero broken images`);
    }
  }

  // 2. Test Authenticated Routes at Desktop 1440x900
  await browser.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await browser.cdp.send('Page.navigate', { url: `${BASE_URL}/login` });
  await sleep(300);
  await browser.cdp.eval(`localStorage.setItem('token', ${JSON.stringify(adminToken)}); localStorage.setItem('user', ${JSON.stringify(JSON.stringify(adminUser))});`);

  const authRoutes = [
    ['/dashboard', 'qa_dashboard.png'],
    ['/dashboard/settings', 'qa_settings.png'],
    ['/dashboard/templates', 'qa_templates.png'],
    ['/dashboard/tournaments', 'qa_tournaments.png'],
    [`/dashboard/tournaments/${t.id}`, 'qa_tournament_hub.png'],
    [`/dashboard/tournaments/${t.id}/control`, 'qa_control_panel.png'],
    ['/admin', 'qa_admin.png'],
  ];
  for (const [r, shot] of authRoutes) {
    await browser.cdp.send('Page.navigate', { url: `${BASE_URL}${r}` });
    await sleep(650);
    const ok = await browser.cdp.eval(`document.body.innerText.trim().length > 30`);
    assert.equal(ok, true, `Authenticated route ${r} rendered`);
    await browser.cdp.screenshot(shot);
  }

  // 3. Measure OBS Overlay Frame Timing at 1920x1080
  await browser.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await browser.cdp.send('Page.navigate', { url: `${BASE_URL}/overlay/${t.stream_key}?obs=true` });
  await sleep(800);
  const perfStats = await browser.cdp.eval(`(async () => {
    const frames = [];
    let last = performance.now();
    await new Promise(resolve => {
      let count = 0;
      function step(now) {
        frames.push(now - last);
        last = now;
        count++;
        if (count >= 30) resolve();
        else requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    });
    const avgMs = frames.slice(1).reduce((a, b) => a + b, 0) / (frames.length - 1);
    const maxMs = Math.max(...frames.slice(1));
    return { avgFrameMs: Number(avgMs.toFixed(2)), maxFrameMs: Number(maxMs.toFixed(2)) };
  })()`);
  await browser.cdp.screenshot('qa_obs_overlay_1080p.png');

  assert.equal(browser.cdp.consoleErrors.length, 0, `Zero console errors expected, got: ${browser.cdp.consoleErrors.join('; ')}`);
  console.log(JSON.stringify({ status: 'PASS', publicRoutesTested: publicRoutes.length, authRoutesTested: authRoutes.length, perfStats }));
} finally {
  if (browser) browser.close();
  if (serverProc) try { serverProc.kill('SIGKILL'); } catch {}
  if (conn) {
    try { await conn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``); } catch {}
    try { await conn.end(); } catch {}
  }
}
