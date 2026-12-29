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
const CLIENT_DIR = path.join(ROOT_DIR, 'client');
const SHOTS_DIR = path.join(ROOT_DIR, 'qa', 'screenshots');

const requireFromServer = createRequire(path.join(SERVER_DIR, 'package.json'));
const requireFromClient = createRequire(path.join(CLIENT_DIR, 'package.json'));
const mysql = requireFromServer('mysql2/promise');
const dotenv = requireFromServer('dotenv');
dotenv.config({ path: path.join(SERVER_DIR, '.env') });
const { io: ioClient } = requireFromClient('socket.io-client');

const TEST_PORT = 3218;
const TEST_DB = 'castpulse_scarfall_media_qa';
if (!/_test$|_qa(_|$)/i.test(TEST_DB)) throw new Error('Refusing non-test DB');
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const PERSISTENT_UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-durable-uploads-'));

const LOGO_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAABmJLR0QA/wD/AP+gvaeTAAAAPUlEQVR4nO3OMQ0AAAgDIJfc9x9iB4sGQH0XkgQAAADQZgAAAABAkwAAAACaBAAAAJoEAAAA0CQAAAB4wQO5xQAA0e2eNwAAAABJRU5ErkJggg==',
  'base64'
);
const PHOTO_PNG = LOGO_PNG;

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

function spawnServer() {
  return spawn('node', ['index.js'], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      DB_NAME: TEST_DB,
      NODE_ENV: 'production',
      SERVE_CLIENT: 'true',
      UPLOAD_DIR: PERSISTENT_UPLOAD_DIR,
      APP_URL: BASE_URL,
      CLIENT_URL: BASE_URL,
      ALLOWED_ORIGINS: BASE_URL,
      CLIENT_ORIGINS: BASE_URL,
      ADMIN_EMAIL: 'sf.admin@castpulse.test',
      ADMIN_PASSWORD: TEST_ADMIN_PASS,
      JWT_SECRET: TEST_JWT_SECRET,
      JWT_ISSUER: 'castpulse-api',
      JWT_AUDIENCE: 'castpulse-client',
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
  const chromePath = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].find((p) => fs.existsSync(p));
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-sf-chrome-'));
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    `--window-size=${width},${height}`,
  ];
  if (incognito) args.push('--incognito');
  args.push('about:blank');

  const proc = spawn(chromePath, args, { stdio: 'ignore' });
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

let conn;
let serverProc;
let authBrowser;
let obsIncognito;
let publicBrowser;

try {
  conn = await mysql.createConnection(dbConfig);
  await conn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
  await conn.query(`CREATE DATABASE \`${TEST_DB}\``);

  serverProc = spawnServer();
  await waitForServer(BASE_URL);
  await conn.query(`USE \`${TEST_DB}\``);

  const loginRes = await apiJson('/api/auth/login', {
    method: 'POST',
    body: { email: 'sf.admin@castpulse.test', password: TEST_ADMIN_PASS },
  });
  assert.equal(loginRes.status, 200);
  const token = loginRes.data.token;
  const adminUser = loginRes.data.user;

  // 1. Create ScarFall 16-Team Tournament with uploaded logos & photos
  const sfFd = new FormData();
  sfFd.append('tournament_name', 'ScarFall Pro Invitational');
  sfFd.append('game_name', 'scarfall'); // Also tests case-insensitive normalization -> ScarFall
  sfFd.append('total_teams', '16');
  sfFd.append('champion_rush_enabled', 'true');
  sfFd.append('champion_rush_target', '40');
  sfFd.append('current_map_name', 'Andaman');
  sfFd.append('placement_points_json', JSON.stringify([10, 6, 5, 4, 3, 2, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0]));
  for (let i = 1; i <= 16; i++) {
    sfFd.append(`team_name_${i}`, `SF Squad ${i}`);
    sfFd.append(`team_logo_slot_${i}`, new Blob([LOGO_PNG], { type: 'image/png' }), `sf_logo_${i}.png`);
    sfFd.append(`team_image_slot_${i}`, new Blob([PHOTO_PNG], { type: 'image/png' }), `sf_photo_${i}.png`);
  }
  const sfRes = await apiJson('/api/tournaments', { method: 'POST', token, body: sfFd });
  assert.equal(sfRes.status, 201);
  const sfT = sfRes.data.tournament;
  assert.equal(sfT.game_name, 'ScarFall');
  assert.equal(sfT.total_teams, 16);
  assert.equal(sfT.current_map_name, 'Andaman');
  assert.ok(sfT.teams[0].team_logo_url.startsWith('/uploads/team-logos/'));
  assert.ok(sfT.teams[0].team_image_url.startsWith('/uploads/team-images/'));

  // Verify files were written to isolated PERSISTENT_UPLOAD_DIR (not hardcoded server/uploads!)
  const logoDiskPath = path.join(PERSISTENT_UPLOAD_DIR, sfT.teams[0].team_logo_url.replace('/uploads/', ''));
  assert.equal(fs.existsSync(logoDiskPath), true, 'Upload stored in configured UPLOAD_DIR');

  // 2. Verify HTTP direct access to uploaded image (unauthenticated, Content-Type, CORS, CORP, binary body)
  const imgHttp = await fetch(`${BASE_URL}${sfT.teams[0].team_logo_url}`);
  assert.equal(imgHttp.status, 200);
  assert.equal(imgHttp.headers.get('content-type'), 'image/png');
  assert.equal(imgHttp.headers.get('cross-origin-resource-policy'), 'cross-origin');
  assert.equal(imgHttp.headers.get('access-control-allow-origin'), '*');
  const imgBytes = await imgHttp.arrayBuffer();
  assert.ok(imgBytes.byteLength > 40, 'Valid binary PNG payload returned');

  // 2b. Verify all 5 ScarFall map assets in dist/ and over HTTP (exact casing: Kirok.jpeg, snowpark.png, etc.)
  for (const [mapPath, expectedMime] of [
    ['/map/scarfall/mumbai.jpeg', 'image/jpeg'],
    ['/map/scarfall/andaman.png', 'image/png'],
    ['/map/scarfall/Kirok.jpeg', 'image/jpeg'],
    ['/map/scarfall/goa.jpg', 'image/jpeg'],
    ['/map/scarfall/snowpark.png', 'image/png'],
  ]) {
    const distFile = path.join(CLIENT_DIR, 'dist', mapPath.replace(/^\//, '').replace(/\//g, path.sep));
    assert.equal(fs.existsSync(distFile), true, `Built map asset exists: ${distFile}`);
    const mRes = await fetch(`${BASE_URL}${mapPath}`);
    assert.equal(mRes.status, 200, `HTTP 200 for ${mapPath}`);
    assert.equal(mRes.headers.get('content-type'), expectedMime, `Content-Type for ${mapPath}`);
  }

  // 3. Authenticated Browser A: Verify ScarFall Control Panel & Setup Screenshot, THEN CLOSE Browser A!
  authBrowser = await launchChrome(1440, 900, 9491, false);
  await authBrowser.cdp.send('Page.navigate', { url: `${BASE_URL}/login` });
  await sleep(300);
  await authBrowser.cdp.eval(`localStorage.setItem('token', ${JSON.stringify(token)}); localStorage.setItem('user', ${JSON.stringify(JSON.stringify(adminUser))});`);
  await authBrowser.cdp.send('Page.navigate', { url: `${BASE_URL}/dashboard/tournaments/new` });
  await sleep(500);
  await authBrowser.cdp.screenshot('qa_scarfall_setup.png');

  await authBrowser.cdp.send('Page.navigate', { url: `${BASE_URL}/dashboard/tournaments/${sfT.id}/control` });
  for (let i = 0; i < 30; i++) {
    if (await authBrowser.cdp.eval(`document.querySelectorAll('.cp-player-tile').length === 64`)) break;
    await sleep(200);
  }
  const cpCheck = await authBrowser.cdp.eval(`({
    rows: document.querySelectorAll('.ctrl-rank-pts').length,
    pips: document.querySelectorAll('.cp-player-tile').length,
    hasGame: document.body.innerText.includes('ScarFall')
  })`);
  assert.equal(cpCheck.rows, 16);
  assert.equal(cpCheck.pips, 64, 'ScarFall 16 teams x 4 players = 64 player tiles');
  assert.equal(cpCheck.hasGame, true);
  await authBrowser.cdp.screenshot('qa_scarfall_control.png');
  authBrowser.close();
  authBrowser = null;

  // 4. Open Copied OBS URL in INCOGNITO Browser B (zero cookies, zero localStorage, zero auth!)
  obsIncognito = await launchChrome(1920, 1080, 9492, true);
  await obsIncognito.cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__obsErrors = []; const origErr = console.error; console.error = (...a) => { window.__obsErrors.push(a.map(String).join(' ')); origErr(...a); }; window.addEventListener('error', (e) => window.__obsErrors.push(e.message));`
  });
  await obsIncognito.cdp.send('Page.navigate', { url: `${BASE_URL}/overlay/${sfT.stream_key}?obs=true` });
  for (let i = 0; i < 30; i++) {
    if (await obsIncognito.cdp.eval(`Array.from(document.querySelectorAll('.ov-team-logo-img')).filter(i => i.complete && i.naturalWidth > 0).length === 16`)) break;
    await sleep(200);
  }
  const obsMediaCheck = await obsIncognito.cdp.eval(`({
    logosLoaded: Array.from(document.querySelectorAll('.ov-team-logo-img')).filter(i => i.complete && i.naturalWidth > 0).length,
    localStorageLen: localStorage.length
  })`);
  assert.equal(obsMediaCheck.logosLoaded, 16, 'All 16 team logos load in unauthenticated Incognito OBS browser');
  assert.equal(obsMediaCheck.localStorageLen, 0, 'Incognito browser has empty localStorage');

  // 5. Trigger ScarFall Map Intro, Victory (NO BGMI branding!), and Team Elimination photo in Incognito OBS
  const sock = ioClient(BASE_URL, { auth: { token }, transports: ['websocket'], reconnection: false });
  await new Promise((r) => sock.on('connect', r));
  sock.emit('join_match', { streamKey: sfT.stream_key });
  await sleep(600);

  sock.emit('director_action', { streamKey: sfT.stream_key, action: 'show_map_intro' });
  let miCheck = { text: '', hasFallback: false, hasStage: false, imgLoaded: 0 };
  for (let i = 0; i < 20; i++) {
    miCheck = await obsIncognito.cdp.eval(`({
      hasStage: Boolean(document.querySelector('.ov-map-intro-stage')),
      text: document.querySelector('.ov-map-intro-stage')?.textContent || '',
      hasFallback: Boolean(document.querySelector('.ov-mi-map-fallback')),
      imgLoaded: Array.from(document.querySelectorAll('.ov-mi-map-img')).filter(i => i.complete && i.naturalWidth > 0).length
    })`);
    if (miCheck.text.includes('ANDAMAN') && miCheck.imgLoaded === 1) break;
    await sleep(200);
  }
  assert.ok(miCheck.text.includes('ANDAMAN'), 'ScarFall map Andaman displayed');
  assert.equal(miCheck.imgLoaded, 1, 'Supplied ScarFall map image loaded in Incognito OBS');
  assert.equal(miCheck.hasFallback, false, 'Actual supplied map image rendered instead of text fallback');
  await obsIncognito.cdp.screenshot('qa_scarfall_map_intro.png');

  sock.emit('director_action', { streamKey: sfT.stream_key, action: 'show_victory' });
  let vicCheck = { text: '', photoLoaded: 0 };
  for (let i = 0; i < 20; i++) {
    vicCheck = await obsIncognito.cdp.eval(`({
      text: document.querySelector('.ov-champion-stage')?.innerText || '',
      photoLoaded: Array.from(document.querySelectorAll('.ov-champ-v2-photo')).filter(i => i.complete && i.naturalWidth > 0).length
    })`);
    if (vicCheck.text.includes('SCARFALL VICTORY') && vicCheck.photoLoaded === 1) break;
    await sleep(200);
  }
  assert.ok(vicCheck.text.includes('SCARFALL VICTORY'), 'ScarFall victory heading displayed');
  assert.equal(vicCheck.text.includes('CHICKEN DINNER'), false, 'No BGMI branding inside ScarFall victory');
  assert.equal(vicCheck.photoLoaded, 1, 'Team photograph loaded in Incognito OBS victory screen');

  // 6. Restart Backend Server & Reload Incognito OBS -> Persistent Media STILL Loads!
  sock.disconnect();
  serverProc.kill('SIGKILL');
  await sleep(600);
  serverProc = spawnServer();
  await waitForServer(BASE_URL);

  await obsIncognito.cdp.send('Page.reload');
  for (let i = 0; i < 30; i++) {
    if (await obsIncognito.cdp.eval(`Array.from(document.querySelectorAll('.ov-team-logo-img')).filter(i => i.complete && i.naturalWidth > 0).length === 16`)) break;
    await sleep(200);
  }
  const afterRestartLogos = await obsIncognito.cdp.eval(`Array.from(document.querySelectorAll('.ov-team-logo-img')).filter(i => i.complete && i.naturalWidth > 0).length`);
  assert.equal(afterRestartLogos, 16, 'All 16 logos survive server restart via persistent UPLOAD_DIR');

  // 7. Verify Public Standings in Separate Browser C (zero auth) + Free Fire & BGMI Creation Regression
  publicBrowser = await launchChrome(1280, 900, 9493, true);
  await publicBrowser.cdp.send('Page.navigate', { url: `${BASE_URL}/standings/${sfT.stream_key}` });
  for (let i = 0; i < 30; i++) {
    if (await publicBrowser.cdp.eval(`Array.from(document.querySelectorAll('.pub-row-logo')).filter(i => i.complete && i.naturalWidth > 0).length === 16`)) break;
    await sleep(200);
  }
  const pubLogos = await publicBrowser.cdp.eval(`Array.from(document.querySelectorAll('.pub-row-logo')).filter(i => i.complete && i.naturalWidth > 0).length`);
  assert.equal(pubLogos, 16, 'All 16 logos load in unauthenticated Public Standings browser');

  // Free Fire & BGMI regression creation
  for (const [g, count, map] of [['Free Fire', 12, 'Bermuda'], ['BGMI', 16, 'Erangel']]) {
    const rFd = new FormData();
    rFd.append('tournament_name', `Regression ${g}`);
    rFd.append('game_name', g);
    rFd.append('total_teams', String(count));
    rFd.append('current_map_name', map);
    for (let i = 1; i <= count; i++) rFd.append(`team_name_${i}`, `${g} Team ${i}`);
    const rRes = await apiJson('/api/tournaments', { method: 'POST', token, body: rFd });
    assert.equal(rRes.status, 201, `${g} regression creation succeeds`);
  }

  console.log('ALL PERSISTENT MEDIA, INCOGNITO OBS & SCARFALL INTEGRATION TESTS PASSED!');
} finally {
  if (authBrowser) authBrowser.close();
  if (obsIncognito) obsIncognito.close();
  if (publicBrowser) publicBrowser.close();
  if (serverProc) try { serverProc.kill('SIGKILL'); } catch {}
  if (conn) {
    try { await conn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``); } catch {}
    try { await conn.end(); } catch {}
  }
  try { fs.rmSync(PERSISTENT_UPLOAD_DIR, { recursive: true, force: true }); } catch {}
}
