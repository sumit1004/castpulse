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

const TEST_PORT = 3220;
const TEST_DB = 'castpulse_team_intro_qa';
if (!/_test$|_qa(_|$)/i.test(TEST_DB)) throw new Error('Refusing non-test DB');
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const PERSISTENT_UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-ti-uploads-'));

const LOGO_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAABmJLR0QA/wD/AP+gvaeTAAAAPUlEQVR4nO3OMQ0AAAgDIJfc9x9iB4sGQH0XkgQAAADQZgAAAABAkwAAAACaBAAAAJoEAAAA0CQAAAB4wQO5xQAA0e2eNwAAAABJRU5ErkJggg==',
  'base64'
);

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

async function launchChrome(width, height, port, incognito = false) {
  const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-ti-chrome-'));
  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    `--window-size=${width},${height}`,
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
  ];
  if (incognito) args.push('--incognito');
  args.push('about:blank');
  const proc = spawn(chromePath, args, { stdio: 'ignore' });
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
  return {
    cdp,
    close: () => {
      cdp.close();
      try { proc.kill('SIGKILL'); } catch {}
      try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
    },
  };
}

let conn, serverProc, cpBrowser, obsBrowser;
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
      ADMIN_EMAIL: 'ti.admin@castpulse.test',
      ADMIN_PASSWORD: TEST_ADMIN_PASS,
      JWT_SECRET: TEST_JWT_SECRET,
      JWT_ISSUER: 'castpulse-api',
      JWT_AUDIENCE: 'castpulse-client',
    },
    stdio: 'ignore',
  });
  await waitForServer(BASE_URL);
  await conn.query(`USE \`${TEST_DB}\``);

  const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'ti.admin@castpulse.test', password: TEST_ADMIN_PASS }),
  });
  assert.equal(loginRes.status, 200);
  const { token, user } = await loginRes.json();

  // Create Free Fire 12-team tournament & ScarFall 16-team tournament (slot 16 intentionally has no photo for fallback test)
  const createTourney = async (gameName, count, mapName) => {
    const fd = new FormData();
    fd.append('tournament_name', `${gameName} Intro Cup`);
    fd.append('game_name', gameName);
    fd.append('total_teams', String(count));
    fd.append('current_map_name', mapName);
    for (let i = 1; i <= count; i++) {
      fd.append(`team_name_${i}`, `${gameName} Squad ${i}`);
      fd.append(`team_logo_slot_${i}`, new Blob([LOGO_PNG], { type: 'image/png' }), `logo_${i}.png`);
      if (!(gameName === 'ScarFall' && i === 16)) {
        fd.append(`team_image_slot_${i}`, new Blob([LOGO_PNG], { type: 'image/png' }), `photo_${i}.png`);
      }
    }
    const res = await fetch(`${BASE_URL}/api/tournaments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: fd,
    });
    assert.equal(res.status, 201);
    return (await res.json()).tournament;
  };

  const ffT = await createTourney('Free Fire', 12, 'Bermuda');
  const sfT = await createTourney('ScarFall', 16, 'Andaman');

  cpBrowser = await launchChrome(1440, 900, 9521, false);
  await cpBrowser.cdp.send('Page.navigate', { url: `${BASE_URL}/login` });
  await sleep(300);
  await cpBrowser.cdp.eval(`localStorage.setItem('token', ${JSON.stringify(token)}); localStorage.setItem('user', ${JSON.stringify(JSON.stringify(user))});`);

  // Screenshot Template Builder with Team Logo Intro & Team Image Intro
  await cpBrowser.cdp.send('Page.navigate', { url: `${BASE_URL}/dashboard/templates/new` });
  for (let i = 0; i < 30; i++) {
    if (await cpBrowser.cdp.eval(`document.body.innerText.includes('Team Logo Introduction')`)) break;
    await sleep(200);
  }
  await cpBrowser.cdp.eval(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Team Logo Introduction'))?.click()`);
  await sleep(400);
  await cpBrowser.cdp.screenshot('qa_team_intro_template.png');

  // 1. Verify Free Fire 12-team Team Logo Intro (4x3) & Team Image Intro (2 pages) in Incognito OBS
  await cpBrowser.cdp.send('Page.navigate', { url: `${BASE_URL}/dashboard/tournaments/${ffT.id}/control` });
  obsBrowser = await launchChrome(1920, 1080, 9522, true);
  await obsBrowser.cdp.send('Page.navigate', { url: `${BASE_URL}/overlay/${ffT.stream_key}?obs=true` });
  for (let i = 0; i < 30; i++) {
    const r1 = await cpBrowser.cdp.eval(`document.body.innerText.includes('SHOW TEAM LOGO INTRO')`);
    const r2 = await obsBrowser.cdp.eval(`Boolean(document.querySelector('.obs-overlay-root'))`);
    if (r1 && r2) break;
    await sleep(200);
  }
  await sleep(700);

  await cpBrowser.cdp.eval(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'SHOW TEAM LOGO INTRO')?.click()`);
  await sleep(700);
  const ffLogoCheck = await obsBrowser.cdp.eval(`({
    heading: document.querySelector('.ov-team-logo-intro-stage .ov-ti-heading')?.textContent || '',
    cards: document.querySelectorAll('.ov-tli-card').length,
    logosLoaded: Array.from(document.querySelectorAll('.ov-tli-logo-img')).filter(i => i.complete && i.naturalWidth > 0).length,
    hasCols4Rows3: Boolean(document.querySelector('.ov-tli-grid.cols-4.rows-3')),
    localStorageLen: localStorage.length
  })`);
  assert.equal(ffLogoCheck.heading, 'PARTICIPATING TEAMS');
  assert.equal(ffLogoCheck.cards, 12);
  assert.equal(ffLogoCheck.logosLoaded, 12);
  assert.equal(ffLogoCheck.hasCols4Rows3, true);
  assert.equal(ffLogoCheck.localStorageLen, 0);
  await obsBrowser.cdp.screenshot('qa_team_logo_intro_12.png');

  // Stop FF Team Logo Intro using the same button
  await cpBrowser.cdp.eval(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'STOP TEAM LOGO INTRO')?.click()`);
  await sleep(400);
  assert.equal(await obsBrowser.cdp.eval(`Boolean(document.querySelector('.ov-team-logo-intro-stage'))`), false);

  // Trigger FF Team Image Intro (Page 1 of 2)
  await cpBrowser.cdp.eval(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'SHOW TEAMS IMAGE')?.click()`);
  await sleep(700);
  const ffImgP1 = await obsBrowser.cdp.eval(`({
    heading: document.querySelector('.ov-team-image-intro-stage .ov-ti-heading')?.textContent || '',
    badge: document.querySelector('.ov-team-image-intro-stage .ov-ti-count-badge')?.textContent || '',
    cards: document.querySelectorAll('.ov-tii-card').length,
    photosLoaded: Array.from(document.querySelectorAll('.ov-tii-photo-img')).filter(i => i.complete && i.naturalWidth > 0).length
  })`);
  assert.equal(ffImgP1.heading, 'MEET THE TEAMS');
  assert.equal(ffImgP1.badge, 'PAGE 01 / 02');
  assert.equal(ffImgP1.cards, 6);
  assert.equal(ffImgP1.photosLoaded, 6);
  await obsBrowser.cdp.screenshot('qa_team_image_intro_p1.png');

  // Wait for auto pagination to Page 2 / 2 (~5s hold)
  for (let i = 0; i < 30; i++) {
    const b = await obsBrowser.cdp.eval(`document.querySelector('.ov-team-image-intro-stage .ov-ti-count-badge')?.textContent || ''`);
    if (b === 'PAGE 02 / 02') break;
    await sleep(300);
  }
  assert.equal(await obsBrowser.cdp.eval(`document.querySelector('.ov-team-image-intro-stage .ov-ti-count-badge')?.textContent || ''`), 'PAGE 02 / 02');

  // Wait for completion -> returns to transparent output (no stage)
  for (let i = 0; i < 30; i++) {
    if (!(await obsBrowser.cdp.eval(`Boolean(document.querySelector('.ov-team-image-intro-stage'))`))) break;
    await sleep(300);
  }
  assert.equal(await obsBrowser.cdp.eval(`Boolean(document.querySelector('.ov-team-image-intro-stage'))`), false);

  // 2. Verify ScarFall 16-team Control Panel, Team Logo Intro (4x4), and Team Image Intro (3 pages, 6+6+4) + CLEAN SCREEN
  await cpBrowser.cdp.send('Page.navigate', { url: `${BASE_URL}/dashboard/tournaments/${sfT.id}/control` });
  await obsBrowser.cdp.send('Page.navigate', { url: `${BASE_URL}/overlay/${sfT.stream_key}?obs=true` });
  for (let i = 0; i < 30; i++) {
    const r1 = await cpBrowser.cdp.eval(`document.body.innerText.includes('SHOW TEAM LOGO INTRO')`);
    const r2 = await obsBrowser.cdp.eval(`Boolean(document.querySelector('.obs-overlay-root'))`);
    if (r1 && r2) break;
    await sleep(200);
  }
  await sleep(700);
  await cpBrowser.cdp.screenshot('qa_team_intro_control.png');

  await cpBrowser.cdp.eval(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'SHOW TEAM LOGO INTRO')?.click()`);
  await sleep(700);
  const sfLogoCheck = await obsBrowser.cdp.eval(`({
    cards: document.querySelectorAll('.ov-tli-card').length,
    hasCols4Rows4: Boolean(document.querySelector('.ov-tli-grid.cols-4.rows-4'))
  })`);
  assert.equal(sfLogoCheck.cards, 16);
  assert.equal(sfLogoCheck.hasCols4Rows4, true);
  await obsBrowser.cdp.screenshot('qa_team_logo_intro_16.png');

  await cpBrowser.cdp.eval(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'STOP TEAM LOGO INTRO')?.click()`);
  await sleep(400);

  await cpBrowser.cdp.eval(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'SHOW TEAMS IMAGE')?.click()`);
  // Wait through Page 1 -> Page 2 -> Page 3 (4 teams centered .count-4 + missing photo fallback on slot 16)
  for (let i = 0; i < 45; i++) {
    const b = await obsBrowser.cdp.eval(`document.querySelector('.ov-team-image-intro-stage .ov-ti-count-badge')?.textContent || ''`);
    if (b === 'PAGE 03 / 03') break;
    await sleep(300);
  }
  await sleep(600);
  const sfImgP3 = await obsBrowser.cdp.eval(`({
    badge: document.querySelector('.ov-team-image-intro-stage .ov-ti-count-badge')?.textContent || '',
    cards: document.querySelectorAll('.ov-tii-card').length,
    isCentered4: Boolean(document.querySelector('.ov-tii-grid.count-4')),
    fallbackCards: document.querySelectorAll('.ov-tii-card.no-photo').length
  })`);
  assert.equal(sfImgP3.badge, 'PAGE 03 / 03');
  assert.equal(sfImgP3.cards, 4);
  assert.equal(sfImgP3.isCentered4, true);
  assert.equal(sfImgP3.fallbackCards, 1, 'Slot 16 missing photo uses theme fallback panel');
  await obsBrowser.cdp.screenshot('qa_team_image_intro_p3_4teams.png');

  // Test CLEAN SCREEN mid-playback
  await cpBrowser.cdp.eval(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('CLEAN SCREEN'))?.click()`);
  await sleep(400);
  assert.equal(await obsBrowser.cdp.eval(`Boolean(document.querySelector('.ov-team-image-intro-stage'))`), false, 'CLEAN SCREEN clears active Team Image Intro');

  console.log('ALL TEAM LOGO & TEAM IMAGE INTRO TESTS PASSED!');
} finally {
  if (cpBrowser) cpBrowser.close();
  if (obsBrowser) obsBrowser.close();
  if (serverProc) try { serverProc.kill('SIGKILL'); } catch {}
  if (conn) {
    try { await conn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``); } catch {}
    await conn.end();
  }
  try { fs.rmSync(PERSISTENT_UPLOAD_DIR, { recursive: true, force: true }); } catch {}
}
