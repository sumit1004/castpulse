import assert from 'node:assert/strict';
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
const CLIENT_DIR = path.join(ROOT_DIR, 'client');

const requireFromServer = createRequire(path.join(SERVER_DIR, 'package.json'));
const requireFromClient = createRequire(path.join(CLIENT_DIR, 'package.json'));
const mysql = requireFromServer('mysql2/promise');
const dotenv = requireFromServer('dotenv');
dotenv.config({ path: path.join(SERVER_DIR, '.env') });
const { io: ioClient } = requireFromClient('socket.io-client');

const TEST_PORT = 3215;
const TEST_DB = 'castpulse_prod_rc_qa';
if (!/_test$|_qa(_|$)/i.test(TEST_DB)) {
  throw new Error(`Safety guard: refusing non-test database "${TEST_DB}"`);
}
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const ISOLATED_UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-rc-uploads-'));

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
  throw new Error('Production RC server failed to start');
}

async function apiJson(route, { method = 'GET', token = null, body = null, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== null) {
    h['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${BASE_URL}${route}`, { method, headers: h, body: payload });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, headers: res.headers, data, text };
}

function spawnProdServer() {
  return spawn('node', ['index.js'], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      DB_NAME: TEST_DB,
      NODE_ENV: 'production',
      SERVE_CLIENT: 'true',
      UPLOAD_DIR: ISOLATED_UPLOAD_DIR,
      APP_URL: BASE_URL,
      CLIENT_URL: BASE_URL,
      ALLOWED_ORIGINS: BASE_URL,
      CLIENT_ORIGINS: BASE_URL,
      ADMIN_EMAIL: 'rc.admin@castpulse.test',
      ADMIN_PASSWORD: 'RcAdminPass@2026',
      JWT_SECRET: 'rc-prod-verification-secret-1234567890abcdef',
      JWT_ISSUER: 'castpulse-api',
      JWT_AUDIENCE: 'castpulse-client',
      // Isolated non-production SMTP settings so unattended tests never send real mail
      SMTP_HOST: '',
      SMTP_USER: '',
      SMTP_PASS: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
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
  close() { try { this.ws.close(); } catch {} }
}

async function launchChrome(width, height, port = 9481) {
  const chromePath = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].find((p) => fs.existsSync(p));
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-rc-chrome-'));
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

  serverProc = spawnProdServer();
  await waitForServer(BASE_URL);
  await conn.query(`USE \`${TEST_DB}\``);

  // ── 1. Production-Mode Static Serving, Headers & CORS ──
  const spaRes = await fetch(`${BASE_URL}/dashboard/templates`);
  assert.equal(spaRes.status, 200);
  assert.ok((spaRes.headers.get('x-robots-tag') || '').includes('noindex'), 'Private routes emit X-Robots-Tag: noindex');

  const corsBad = await apiJson('/api/health', { headers: { Origin: 'https://evil.example.com' } });
  assert.equal(corsBad.status, 403, 'Disallowed CORS origin rejected in production mode');

  // ── 2. Interactive Browser Login -> Template Create -> Tournament Create -> Control Panel Scoring ──
  browser = await launchChrome(1440, 900, 9481);
  await browser.cdp.send('Page.navigate', { url: `${BASE_URL}/login` });
  for (let i = 0; i < 30; i++) {
    if (await browser.cdp.eval(`Boolean(document.querySelector('input[type="email"]'))`)) break;
    await sleep(200);
  }
  await browser.cdp.eval(`(() => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    const em = document.querySelector('input[type="email"]');
    const pw = document.querySelector('input[type="password"]');
    setter.call(em, 'rc.admin@castpulse.test');
    em.dispatchEvent(new Event('input', { bubbles: true }));
    setter.call(pw, 'RcAdminPass@2026');
    pw.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('form button[type="submit"]').click();
  })()`);
  let loggedIn = false;
  for (let i = 0; i < 30; i++) {
    const href = await browser.cdp.eval(`window.location.pathname`);
    if (href.startsWith('/dashboard') || href.startsWith('/admin')) { loggedIn = true; break; }
    await sleep(200);
  }
  assert.equal(loggedIn, true, 'Interactive UI login navigates to /admin or /dashboard');

  // Navigate to Template Builder UI & save a new template
  await browser.cdp.send('Page.navigate', { url: `${BASE_URL}/dashboard/templates` });
  for (let i = 0; i < 30; i++) {
    if (await browser.cdp.eval(`Boolean(document.querySelector('.overlay-canvas-1920'))`)) break;
    await sleep(200);
  }
  await browser.cdp.eval(`(() => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    const nameInp = document.querySelector('.studio-name-input');
    if (nameInp) {
      setter.call(nameInp, 'RC Interactive Template');
      nameInp.dispatchEvent(new Event('input', { bubbles: true }));
    }
    Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Save Template'))?.click();
  })()`);
  await sleep(700);
  await browser.cdp.send('Page.reload');
  await sleep(600);
  await browser.cdp.eval(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Saved'))?.click()`);
  await sleep(350);
  const tplPersisted = await browser.cdp.eval(`document.body.innerText.includes('RC Interactive Template')`);
  assert.equal(tplPersisted, true, 'Template saved via UI persists after page reload');

  // ── 3. Expanded Champion Rush Edge Cases + Server Restart Persistence ──
  const loginApi = await apiJson('/api/auth/login', {
    method: 'POST',
    body: { email: 'rc.admin@castpulse.test', password: 'RcAdminPass@2026' },
  });
  const token = loginApi.data.token;

  const fd = new FormData();
  fd.append('tournament_name', 'RC Champion Rush Edge');
  fd.append('game_name', 'BGMI');
  fd.append('total_teams', '4');
  fd.append('champion_rush_enabled', 'true');
  fd.append('champion_rush_target', '20');
  fd.append('placement_points_json', JSON.stringify([10, 6, 5, 4]));
  for (let i = 1; i <= 4; i++) fd.append(`team_name_${i}`, `CR Squad ${i}`);
  const tRes = await apiJson('/api/tournaments', { method: 'POST', token, body: fd });
  assert.equal(tRes.status, 201);
  const t = tRes.data.tournament;

  const sock = ioClient(BASE_URL, { auth: { token }, transports: ['websocket'], reconnection: false });
  await new Promise((r) => sock.on('connect', r));
  sock.emit('join_match', { streamKey: t.stream_key });
  await sleep(200);

  // Match 1: Both Squad 1 (12 kills) and Squad 2 (15 kills) reach >= 20 CR target!
  sock.emit('update_kills', { streamKey: t.stream_key, teamId: t.teams[0].id, delta: 12 });
  sock.emit('update_kills', { streamKey: t.stream_key, teamId: t.teams[1].id, delta: 15 });
  await sleep(300);
  const m1Win = new Promise((r) => sock.once('match_champion_reveal', r));
  sock.emit('declare_match_winner', { streamKey: t.stream_key, teamId: t.teams[0].id });
  const m1Payload = await m1Win;
  assert.equal(m1Payload.isTournamentChampion, false, 'Same-match CR activation must not crown');

  // Advance to Match 2 -> Squad 3 (not CR eligible!) wins Match 2 -> Squad 1 & Squad 2 remain CR eligible!
  assert.equal((await apiJson(`/api/tournaments/${t.id}/next-match`, { method: 'POST', token, body: { map_name: 'Miramar' } })).status, 200);
  await sleep(200);
  const m2Win = new Promise((r) => sock.once('match_champion_reveal', r));
  sock.emit('declare_match_winner', { streamKey: t.stream_key, teamId: t.teams[2].id });
  const m2Payload = await m2Win;
  assert.equal(m2Payload.isTournamentChampion, false, 'Ineligible Squad 3 winning Match 2 does not crown');

  // Advance to Match 3 -> RESTART SERVER MID-TOURNAMENT -> verify CR eligibility persists -> Squad 2 wins Match 3 -> CROWNED!
  assert.equal((await apiJson(`/api/tournaments/${t.id}/next-match`, { method: 'POST', token, body: { map_name: 'Sanhok' } })).status, 200);
  sock.disconnect();
  serverProc.kill('SIGKILL');
  await sleep(600);
  serverProc = spawnProdServer();
  await waitForServer(BASE_URL);

  const afterRestart = await apiJson(`/api/tournaments/${t.id}`, { token });
  const sq2 = afterRestart.data.tournament.teams.find((x) => x.id === t.teams[1].id);
  assert.equal(Boolean(sq2.champion_rush_qualified), true, 'CR qualification persists across server restart');

  const sock2 = ioClient(BASE_URL, { auth: { token }, transports: ['websocket'], reconnection: false });
  await new Promise((r) => sock2.on('connect', r));
  sock2.emit('join_match', { streamKey: t.stream_key });
  await sleep(200);
  const m3Win = new Promise((r) => sock2.once('match_champion_reveal', r));
  sock2.emit('declare_match_winner', { streamKey: t.stream_key, teamId: t.teams[1].id });
  const m3Payload = await m3Win;
  assert.equal(m3Payload.isTournamentChampion, true, 'CR-qualified Squad 2 winning Match 3 after failing Match 2 & server restart crowns champion');

  // Duplicate winner event rejected
  const lockedPromise = new Promise((r) => sock2.once('tournament_locked', r));
  sock2.emit('declare_match_winner', { streamKey: t.stream_key, teamId: t.teams[0].id });
  await lockedPromise;

  // ── 4. Extended 180-Frame Active Transition Profiling on 1080p OBS Overlay ──
  await browser.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await browser.cdp.send('Page.navigate', { url: `${BASE_URL}/overlay/${t.stream_key}?obs=true` });
  await sleep(700);
  await browser.cdp.eval(`window.__rcFrames = []; window.__rcLast = performance.now();
    window.__rcHeapStart = performance.memory ? performance.memory.usedJSHeapSize : 0;
    window.__rcCollecting = true;
    (function tick(now) {
      window.__rcFrames.push(now - window.__rcLast);
      window.__rcLast = now;
      if (window.__rcCollecting && window.__rcFrames.length < 180) requestAnimationFrame(tick);
    })(performance.now());`);

  // Trigger live director transitions during frame capture
  sock2.emit('director_action', { streamKey: t.stream_key, action: 'show_map_intro' });
  await sleep(900);
  sock2.emit('director_action', { streamKey: t.stream_key, action: 'show_top3' });
  await sleep(900);
  sock2.emit('director_action', { streamKey: t.stream_key, action: 'return_gameplay' });
  await sleep(1400);

  const frameReport = await browser.cdp.eval(`(() => {
    window.__rcCollecting = false;
    const f = window.__rcFrames.slice(1).sort((a, b) => a - b);
    const avg = f.reduce((a, b) => a + b, 0) / f.length;
    const p95 = f[Math.floor(f.length * 0.95)] || avg;
    const max = f[f.length - 1] || avg;
    const dropped = f.filter(ms => ms > 20).length;
    const heapEnd = performance.memory ? performance.memory.usedJSHeapSize : 0;
    return {
      samples: f.length,
      avgFrameMs: Number(avg.toFixed(2)),
      p95FrameMs: Number(p95.toFixed(2)),
      maxFrameMs: Number(max.toFixed(2)),
      droppedFramesOver20ms: dropped,
      heapDeltaMB: Number(((heapEnd - (window.__rcHeapStart || 0)) / (1024 * 1024)).toFixed(2)),
    };
  })()`);

  sock2.disconnect();
  assert.equal(browser.cdp.consoleErrors.length, 0, `Zero console errors expected`);
  console.log(JSON.stringify({ status: 'PASS', prodModeVerified: true, frameReport }));
} finally {
  if (browser) browser.close();
  if (serverProc) try { serverProc.kill('SIGKILL'); } catch {}
  if (conn) {
    try { await conn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``); } catch {}
    try { await conn.end(); } catch {}
  }
  try { fs.rmSync(ISOLATED_UPLOAD_DIR, { recursive: true, force: true }); } catch {}
}
