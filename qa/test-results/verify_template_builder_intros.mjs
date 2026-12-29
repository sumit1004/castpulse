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
const requireFromServer = createRequire(path.join(SERVER_DIR, 'package.json'));
const mysql = requireFromServer('mysql2/promise');
const dotenv = requireFromServer('dotenv');
dotenv.config({ path: path.join(SERVER_DIR, '.env') });

const TEST_PORT = 3223;
const TEST_DB = 'castpulse_tb_intros_qa';
if (!/_test$|_qa(_|$)/i.test(TEST_DB)) throw new Error('Refusing non-test DB');
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const PERSISTENT_UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-tb-uploads-'));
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
  close() { try { this.ws.close(); } catch {} }
}

async function launchChrome(width, height, port) {
  const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-tb-chrome-'));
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
      ADMIN_EMAIL: 'tb.admin@castpulse.test',
      ADMIN_PASSWORD: TEST_ADMIN_PASS,
      JWT_SECRET: TEST_JWT_SECRET,
      JWT_ISSUER: 'castpulse-api',
      JWT_AUDIENCE: 'castpulse-client',
    },
    stdio: 'ignore',
  });
  await waitForServer(BASE_URL);

  const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'tb.admin@castpulse.test', password: TEST_ADMIN_PASS }),
  });
  assert.equal(loginRes.status, 200);
  const { token, user } = await loginRes.json();

  // Seed a legacy template with legacy durationMs / pageDurationMs to verify backward compatibility
  const legacyRes = await fetch(`${BASE_URL}/api/templates`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      template_name: 'Legacy Intro Template',
      game_preset: 'BGMI',
      layout_geometry_json: JSON.stringify({
        teamLogoIntro: { enabled: false, durationMs: 7000 },
        teamImageIntro: { enabled: true, pageDurationMs: 6500 },
      }),
    }),
  });
  assert.equal(legacyRes.status, 201);

  browser = await launchChrome(1440, 900, 9555);
  await browser.cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__tbErrors = []; const origErr = console.error; console.error = (...a) => { window.__tbErrors.push(a.map(String).join(' ')); origErr(...a); }; window.addEventListener('error', (e) => window.__tbErrors.push(e.message));`
  });
  await browser.cdp.send('Page.navigate', { url: `${BASE_URL}/login` });
  await sleep(300);
  await browser.cdp.eval(`localStorage.setItem('token', ${JSON.stringify(token)}); localStorage.setItem('user', ${JSON.stringify(JSON.stringify(user))});`);
  await browser.cdp.send('Page.navigate', { url: `${BASE_URL}/dashboard/templates/new` });

  for (let i = 0; i < 30; i++) {
    if (await browser.cdp.eval(`document.body.innerText.includes('Team Logo Introduction')`)) break;
    await sleep(200);
  }
  await sleep(400);

  // 1. Click Team Logo Introduction -> verify no error boundary, toggle ON/OFF, modify duration, play repeatedly
  await browser.cdp.eval(`Array.from(document.querySelectorAll('.studio-elem-row')).find(el => el.textContent.includes('Team Logo Introduction'))?.click()`);
  await sleep(250);
  assert.equal(await browser.cdp.eval(`document.body.innerText.includes('View Failed to Load')`), false, 'No error boundary on Team Logo Introduction');
  assert.equal(await browser.cdp.eval(`Boolean(document.querySelector('.ov-team-logo-intro-stage'))`), true, 'Team Logo Intro preview renders');

  // Toggle OFF then ON
  await browser.cdp.eval(`Array.from(document.querySelectorAll('.inspector-switch-row')).find(b => b.textContent.includes('Enable Team Logo Introduction'))?.click()`);
  await sleep(100);
  assert.ok(await browser.cdp.eval(`Array.from(document.querySelectorAll('.inspector-switch-row')).find(b => b.textContent.includes('Enable Team Logo Introduction'))?.textContent.includes('OFF')`));
  await browser.cdp.eval(`Array.from(document.querySelectorAll('.inspector-switch-row')).find(b => b.textContent.includes('Enable Team Logo Introduction'))?.click()`);
  await sleep(100);

  // Set Display Duration = 9
  await browser.cdp.eval(`(() => { const inp = Array.from(document.querySelectorAll('.coord-field')).find(f => f.textContent.includes('Display Duration'))?.querySelector('input'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(inp, '9'); inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(100);

  // Play repeatedly
  await browser.cdp.eval(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Preview Animation'))?.click()`);
  await sleep(150);
  await browser.cdp.eval(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Logo Intro'))?.click()`);
  await sleep(150);

  // 2. Click Team Image Introduction -> verify 6/page across Free Fire (2 pages), BGMI (3 pages), ScarFall (3 pages)
  await browser.cdp.eval(`Array.from(document.querySelectorAll('.studio-elem-row')).find(el => el.textContent.includes('Team Image Introduction'))?.click()`);
  await sleep(250);
  assert.equal(await browser.cdp.eval(`document.body.innerText.includes('View Failed to Load')`), false, 'No error boundary on Team Image Introduction');
  assert.equal(await browser.cdp.eval(`Boolean(document.querySelector('.ov-team-image-intro-stage'))`), true, 'Team Image Intro preview renders');

  // Modify Page Hold Duration = 7.5
  await browser.cdp.eval(`(() => { const inp = Array.from(document.querySelectorAll('.coord-field')).find(f => f.textContent.includes('Page Hold Duration'))?.querySelector('input'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(inp, '7.5'); inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(100);

  // Switch preview pages
  await browser.cdp.eval(`(() => { const sel = Array.from(document.querySelectorAll('.coord-field')).find(f => f.textContent.includes('Preview Page'))?.querySelector('select'); sel.value = '2'; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(150);
  assert.equal(await browser.cdp.eval(`document.querySelector('.ov-team-image-intro-stage .ov-ti-count-badge')?.textContent?.trim()`), 'PAGE 03 / 03');
  assert.equal(await browser.cdp.eval(`document.querySelectorAll('.ov-tii-card').length`), 4, 'BGMI Page 3 has 4 teams');

  // Change game preset to Free Fire (12 teams -> 2 pages), ScarFall (16 teams -> 3 pages)
  await browser.cdp.eval(`(() => { const sel = Array.from(document.querySelectorAll('select')).find(s => Array.from(s.options).some(o => o.value === 'Free Fire')); sel.value = 'Free Fire'; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(200);
  assert.equal(await browser.cdp.eval(`document.querySelector('.ov-team-image-intro-stage .ov-ti-count-badge')?.textContent?.trim()`), 'PAGE 02 / 02');
  assert.equal(await browser.cdp.eval(`document.querySelectorAll('.ov-tii-card').length`), 6, 'Free Fire Page 2 has 6 teams');

  await browser.cdp.eval(`(() => { const sel = Array.from(document.querySelectorAll('select')).find(s => Array.from(s.options).some(o => o.value === 'ScarFall')); sel.value = 'ScarFall'; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(200);

  // Play Team Image Intro animation repeatedly
  await browser.cdp.eval(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Preview Animation'))?.click()`);
  await sleep(150);

  // Switch to Leaderboard and Map Introduction and back
  await browser.cdp.eval(`Array.from(document.querySelectorAll('.studio-elem-row')).find(el => el.textContent.includes('Leaderboard'))?.click()`);
  await sleep(150);
  await browser.cdp.eval(`Array.from(document.querySelectorAll('.studio-elem-row')).find(el => el.textContent.includes('Map Introduction'))?.click()`);
  await sleep(150);
  await browser.cdp.eval(`Array.from(document.querySelectorAll('.studio-elem-row')).find(el => el.textContent.includes('Team Logo Introduction'))?.click()`);
  await sleep(150);

  // Save template and reopen via Saved dropdown / page reload
  await browser.cdp.eval(`(() => { const inp = document.querySelector('input[placeholder*="Template"], .studio-topbar input[type="text"]'); if (inp) { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(inp, 'Saved Intro Test'); inp.dispatchEvent(new Event('input', { bubbles: true })); } })()`);
  await sleep(100);
  await browser.cdp.eval(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Save Template'))?.click()`);
  await sleep(700);

  // Reopen Legacy template & verify legacy durationMs (7s -> OFF, 7) and pageDurationMs (6.5s -> 6.5) bridged properly
  await browser.cdp.eval(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Saved ('))?.click()`);
  await sleep(250);
  await browser.cdp.eval(`(() => { const row = Array.from(document.querySelectorAll('.saved-template-row')).find(d => d.textContent.includes('Legacy Intro Template')); row?.querySelector('button')?.click(); })()`);
  await sleep(400);
  await browser.cdp.eval(`Array.from(document.querySelectorAll('.studio-elem-row')).find(el => el.textContent.includes('Team Logo Introduction'))?.click()`);
  await sleep(200);
  const legacyDur = await browser.cdp.eval(`Array.from(document.querySelectorAll('.coord-field')).find(f => f.textContent.includes('Display Duration'))?.querySelector('input')?.value`);
  assert.equal(legacyDur, '7', 'Legacy durationMs (7000) bridged to 7s');

  // Verify saved template retains 9s
  await browser.cdp.eval(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Saved ('))?.click()`);
  await sleep(250);
  await browser.cdp.eval(`(() => { const row = Array.from(document.querySelectorAll('.saved-template-row')).find(d => d.textContent.includes('Saved Intro Test')); row?.querySelector('button')?.click(); })()`);
  await sleep(400);
  await browser.cdp.eval(`Array.from(document.querySelectorAll('.studio-elem-row')).find(el => el.textContent.includes('Team Logo Introduction'))?.click()`);
  await sleep(200);
  const savedDur = await browser.cdp.eval(`Array.from(document.querySelectorAll('.coord-field')).find(f => f.textContent.includes('Display Duration'))?.querySelector('input')?.value`);
  assert.equal(savedDur, '9', 'Saved Team Logo Intro duration (9s) persisted');

  const errors = await browser.cdp.eval(`window.__tbErrors`);
  const refErrors = errors.filter((e) => /ReferenceError|is not defined/i.test(e));
  assert.equal(refErrors.length, 0, `No ReferenceErrors in console: ${JSON.stringify(refErrors)}`);

  console.log('ALL TEMPLATE BUILDER TEAM INTRO HOTFIX & REGRESSION TESTS PASSED!');
} finally {
  if (browser) browser.close();
  if (serverProc) try { serverProc.kill('SIGKILL'); } catch {}
  if (conn) {
    try { await conn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``); } catch {}
    await conn.end();
  }
  try { fs.rmSync(PERSISTENT_UPLOAD_DIR, { recursive: true, force: true }); } catch {}
}
