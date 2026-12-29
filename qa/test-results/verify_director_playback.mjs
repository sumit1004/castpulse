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

const TEST_PORT = 3219;
const TEST_DB = 'castpulse_director_qa';
if (!/_test$|_qa(_|$)/i.test(TEST_DB)) throw new Error('Refusing non-test DB');
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const PERSISTENT_UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-dir-uploads-'));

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

async function launchChrome(width, height, port, incognito = false) {
  const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-dir-chrome-'));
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
      ADMIN_EMAIL: 'dir.admin@castpulse.test',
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
    body: JSON.stringify({ email: 'dir.admin@castpulse.test', password: TEST_ADMIN_PASS }),
  });
  const loginData = await loginRes.json();
  assert.equal(loginRes.status, 200);
  const { token, user } = loginData;

  const fd = new FormData();
  fd.append('tournament_name', 'Director QA Cup');
  fd.append('game_name', 'ScarFall');
  fd.append('total_teams', '16');
  fd.append('current_map_name', 'Andaman');
  for (let i = 1; i <= 16; i++) fd.append(`team_name_${i}`, `Team ${i}`);
  const tRes = await fetch(`${BASE_URL}/api/tournaments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
  });
  const tData = await tRes.json();
  assert.equal(tRes.status, 201);
  const t = tData.tournament;

  cpBrowser = await launchChrome(1440, 900, 9511, false);
  await cpBrowser.cdp.send('Page.navigate', { url: `${BASE_URL}/login` });
  await sleep(300);
  await cpBrowser.cdp.eval(`localStorage.setItem('token', ${JSON.stringify(token)}); localStorage.setItem('user', ${JSON.stringify(JSON.stringify(user))});`);
  await cpBrowser.cdp.send('Page.navigate', { url: `${BASE_URL}/dashboard/tournaments/${t.id}/control` });

  obsBrowser = await launchChrome(1920, 1080, 9512, true);
  await obsBrowser.cdp.send('Page.navigate', { url: `${BASE_URL}/overlay/${t.stream_key}?obs=true` });

  for (let i = 0; i < 30; i++) {
    const ready = await cpBrowser.cdp.eval(`Boolean(document.querySelector('.cp-director-box'))`);
    const obsReady = await obsBrowser.cdp.eval(`Boolean(document.querySelector('.obs-overlay-root'))`);
    if (ready && obsReady) break;
    await sleep(200);
  }
  await sleep(800);

  const clickDirBtn = async (label) => {
    const clicked = await cpBrowser.cdp.eval(`(() => {
      const btns = Array.from(document.querySelectorAll('.cp-director-box button'));
      const b = btns.find(el => el.textContent.trim() === ${JSON.stringify(label)});
      if (!b) return false;
      b.click();
      return true;
    })()`);
    assert.equal(clicked, true, `Clicked ${label}`);
  };

  // 1. Map Intro -> verify both Control Panel state AND OBS stage
  await clickDirBtn('Map Intro');
  await sleep(700);
  const cpMiState = await cpBrowser.cdp.eval(`document.querySelector('.cp-director-state')?.textContent || ''`);
  const obsMiStage = await obsBrowser.cdp.eval(`Boolean(document.querySelector('.ov-map-intro-stage'))`);
  assert.ok(cpMiState.includes('MAP_INTRO_PLAYING') || cpMiState.includes('MAPINTRO'), `Unexpected CP state: ${cpMiState}`);
  assert.equal(obsMiStage, true, 'OBS shows Map Intro');

  // 2. Stop -> clears Map Intro, Replay -> replays Map Intro (including after OBS reload via server fallbackGraphic)
  await clickDirBtn('Stop');
  await sleep(400);
  assert.equal(await obsBrowser.cdp.eval(`Boolean(document.querySelector('.ov-map-intro-stage'))`), false, 'Stop hides Map Intro');
  await obsBrowser.cdp.send('Page.reload');
  await sleep(800);
  await clickDirBtn('Replay');
  await sleep(500);
  assert.equal(await obsBrowser.cdp.eval(`Boolean(document.querySelector('.ov-map-intro-stage'))`), true, 'Replay restores Map Intro even after OBS reload');

  // 3. VICTORY
  await clickDirBtn('VICTORY');
  await sleep(500);
  assert.ok((await cpBrowser.cdp.eval(`document.querySelector('.cp-director-state')?.textContent || ''`)).includes('VICTORY'));
  assert.equal(await obsBrowser.cdp.eval(`Boolean(document.querySelector('.ov-champion-stage'))`), true, 'OBS shows Victory');

  // 4. Winner Stats & Top 3 Podium
  await clickDirBtn('Winner Stats');
  await sleep(500);
  assert.ok((await cpBrowser.cdp.eval(`document.querySelector('.cp-director-state')?.textContent || ''`)).includes('WINNERSTATS'));
  assert.equal(await obsBrowser.cdp.eval(`Boolean(document.querySelector('.ov-winner-stats-stage'))`), true, 'OBS shows Winner Stats');

  await clickDirBtn('Top 3 Podium');
  await sleep(500);
  assert.ok((await cpBrowser.cdp.eval(`document.querySelector('.cp-director-state')?.textContent || ''`)).includes('TOP3PERFORMANCE'));
  assert.equal(await obsBrowser.cdp.eval(`Boolean(document.querySelector('.ov-top3-stage'))`), true, 'OBS shows Top 3 Podium');

  // 5. Overall LB -> then Cancel Q -> then RETURN TO MAIN GAMEPLAY SCENE
  await clickDirBtn('Overall LB');
  await sleep(500);
  assert.equal(await obsBrowser.cdp.eval(`Boolean(document.querySelector('.osb-col-table'))`), true, 'OBS shows Overall LB');

  await clickDirBtn('Cancel Q');
  await sleep(200);

  await clickDirBtn('RETURN TO MAIN GAMEPLAY SCENE');
  await sleep(500);
  const cpStateAfterReturn = await cpBrowser.cdp.eval(`document.querySelector('.cp-director-state')?.textContent || ''`);
  assert.ok(cpStateAfterReturn.includes('LIVE_HUD'), `Control Panel returned to LIVE_HUD (got ${cpStateAfterReturn})`);
  assert.equal(await obsBrowser.cdp.eval(`Boolean(document.querySelector('.ov-champion-stage, .ov-map-intro-stage, .ov-winner-stats-stage'))`), false, 'Fullscreen graphics cleared on return');

  console.log('ALL DIRECTOR PLAYBACK CONTROLS VERIFIED END-TO-END!');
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
