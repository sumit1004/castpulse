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

const TEST_PORT = 3221;
const TEST_DB = 'castpulse_compact_console_qa';
if (!/_test$|_qa(_|$)/i.test(TEST_DB)) throw new Error('Refusing non-test DB');
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const PERSISTENT_UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-cc-uploads-'));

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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-cc-chrome-'));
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
      ADMIN_EMAIL: 'cc.admin@castpulse.test',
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
    body: JSON.stringify({ email: 'cc.admin@castpulse.test', password: TEST_ADMIN_PASS }),
  });
  assert.equal(loginRes.status, 200);
  const { token, user } = await loginRes.json();

  const createTourney = async (gameName, count, mapName) => {
    const fd = new FormData();
    fd.append('tournament_name', `${gameName} Console Cup`);
    fd.append('game_name', gameName);
    fd.append('total_teams', String(count));
    fd.append('current_map_name', mapName);
    for (let i = 1; i <= count; i++) fd.append(`team_name_${i}`, `${gameName} Team ${i}`);
    const res = await fetch(`${BASE_URL}/api/tournaments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: fd,
    });
    assert.equal(res.status, 201);
    return (await res.json()).tournament;
  };

  const ffT = await createTourney('Free Fire', 12, 'Bermuda');
  const bgmiT = await createTourney('BGMI', 16, 'Erangel');

  cpBrowser = await launchChrome(1920, 1080, 9531, false);
  await cpBrowser.cdp.send('Page.navigate', { url: `${BASE_URL}/login` });
  await sleep(300);
  await cpBrowser.cdp.eval(`localStorage.setItem('token', ${JSON.stringify(token)}); localStorage.setItem('user', ${JSON.stringify(JSON.stringify(user))});`);

  // Viewport matrix across 12-team and 16-team
  const viewports = [
    [1920, 1080],
    [1600, 900],
    [1366, 768],
    [1280, 720],
  ];

  const viewportResults = [];
  for (const tourney of [ffT, bgmiT]) {
    await cpBrowser.cdp.send('Page.navigate', { url: `${BASE_URL}/dashboard/tournaments/${tourney.id}/control` });
    for (let i = 0; i < 30; i++) {
      if (await cpBrowser.cdp.eval(`Boolean(document.querySelector('.cp-bc-tabs'))`)) break;
      await sleep(200);
    }
    await sleep(400);

    for (const [w, h] of viewports) {
      await cpBrowser.cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      await sleep(250);

      const metrics = await cpBrowser.cdp.eval(`(() => {
        const rp = document.querySelector('.control-right-panel');
        const mc = document.querySelector('.monitor-card');
        const qt = document.querySelector('.quick-triggers-card');
        const timer = document.querySelector('.timer-control-bar');
        const rpRect = rp.getBoundingClientRect();
        const mcRect = mc.getBoundingClientRect();
        const qtRect = qt.getBoundingClientRect();
        const timerRect = timer.getBoundingClientRect();
        return {
          rpScrollH: rp.scrollHeight,
          rpClientH: rp.clientHeight,
          rightPanelFitsNoScroll: rp.scrollHeight <= rp.clientHeight + 2,
          previewTop: mcRect.top,
          controlsBottom: qtRect.bottom,
          timerTopBefore: timerRect.top,
          docScrollH: document.documentElement.scrollHeight,
          viewportH: window.innerHeight,
        };
      })()`);

      // Switch through all 3 tabs and check layout stability
      await cpBrowser.cdp.eval(`Array.from(document.querySelectorAll('.cp-bc-tab')).find(b => b.textContent.trim() === 'Presentations')?.click()`);
      await sleep(100);
      const presTimerTop = await cpBrowser.cdp.eval(`document.querySelector('.timer-control-bar').getBoundingClientRect().top`);
      const presScrollH = await cpBrowser.cdp.eval(`document.querySelector('.control-right-panel').scrollHeight <= document.querySelector('.control-right-panel').clientHeight + 2`);

      await cpBrowser.cdp.eval(`Array.from(document.querySelectorAll('.cp-bc-tab')).find(b => b.textContent.trim() === 'Settings')?.click()`);
      await sleep(100);
      const setTimerTop = await cpBrowser.cdp.eval(`document.querySelector('.timer-control-bar').getBoundingClientRect().top`);
      const setScrollH = await cpBrowser.cdp.eval(`document.querySelector('.control-right-panel').scrollHeight <= document.querySelector('.control-right-panel').clientHeight + 2`);

      await cpBrowser.cdp.eval(`Array.from(document.querySelectorAll('.cp-bc-tab')).find(b => b.textContent.trim() === 'Live HUD')?.click()`);
      await sleep(100);

      assert.equal(Math.abs(presTimerTop - metrics.timerTopBefore) < 2, true, `${tourney.game_name} ${w}x${h} timer stable on Presentations tab`);
      assert.equal(Math.abs(setTimerTop - metrics.timerTopBefore) < 2, true, `${tourney.game_name} ${w}x${h} timer stable on Settings tab`);

      viewportResults.push({
        game: tourney.game_name,
        teams: tourney.total_teams,
        viewport: `${w}x${h}`,
        rpScrollH: metrics.rpScrollH,
        rpClientH: metrics.rpClientH,
        liveHudFits: metrics.rightPanelFitsNoScroll,
        presFits: presScrollH,
        settingsFits: setScrollH,
      });

      if (tourney.id === bgmiT.id && w === 1366 && h === 768) {
        await cpBrowser.cdp.screenshot('qa_console_1366x768.png');
      }
      if (tourney.id === bgmiT.id && w === 1280 && h === 720) {
        await cpBrowser.cdp.screenshot('qa_console_1280x720.png');
      }
    }
  }
  console.log('VIEWPORT_RESULTS:', JSON.stringify(viewportResults));

  // Capture 1600x900 screenshots of all 3 tabs + run functional checks with Incognito OBS
  await cpBrowser.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(250);
  await cpBrowser.cdp.screenshot('qa_console_live_hud.png');

  await cpBrowser.cdp.eval(`Array.from(document.querySelectorAll('.cp-bc-tab')).find(b => b.textContent.trim() === 'Presentations')?.click()`);
  await sleep(200);
  await cpBrowser.cdp.screenshot('qa_console_presentations.png');

  // Verify refresh preserves selected tab
  await cpBrowser.cdp.send('Page.reload');
  for (let i = 0; i < 30; i++) {
    if (await cpBrowser.cdp.eval(`Boolean(document.querySelector('.cp-bc-tabs'))`)) break;
    await sleep(200);
  }
  const activeTabAfterReload = await cpBrowser.cdp.eval(`document.querySelector('.cp-bc-tab.is-active')?.textContent?.trim()`);
  assert.equal(activeTabAfterReload, 'Presentations', 'Selected tab persists across browser refresh');

  await cpBrowser.cdp.eval(`Array.from(document.querySelectorAll('.cp-bc-tab')).find(b => b.textContent.trim() === 'Settings')?.click()`);
  await sleep(200);
  await cpBrowser.cdp.screenshot('qa_console_settings.png');

  // Connect Incognito OBS and verify functional controls
  obsBrowser = await launchChrome(1920, 1080, 9532, true);
  await obsBrowser.cdp.send('Page.navigate', { url: `${BASE_URL}/overlay/${bgmiT.stream_key}?obs=true` });
  for (let i = 0; i < 30; i++) {
    if (await obsBrowser.cdp.eval(`Boolean(document.querySelector('.obs-overlay-root'))`)) break;
    await sleep(200);
  }
  await sleep(600);

  // Click Team Logo Intro directly -> plays Team Logo Intro on OBS
  await cpBrowser.cdp.eval(`Array.from(document.querySelectorAll('.cp-bc-tab')).find(b => b.textContent.trim() === 'Presentations')?.click()`);
  await sleep(150);
  await cpBrowser.cdp.eval(`Array.from(document.querySelectorAll('.cp-bc-pres-btn')).find(b => b.textContent.trim() === 'Team Logo Intro')?.click()`);
  await sleep(600);
  assert.equal(await obsBrowser.cdp.eval(`Boolean(document.querySelector('.ov-team-logo-intro-stage'))`), true, 'Team Logo Intro button triggers presentation in OBS');

  // Click Stop -> stops it
  await cpBrowser.cdp.eval(`Array.from(document.querySelectorAll('.cp-bc-playback-row button')).find(b => b.textContent.trim() === 'Stop')?.click()`);
  await sleep(400);
  assert.equal(await obsBrowser.cdp.eval(`Boolean(document.querySelector('.ov-team-logo-intro-stage'))`), false, 'Stop clears presentation in OBS');

  // Click Replay -> replays it
  const replayBtnDisabled = await cpBrowser.cdp.eval(`Array.from(document.querySelectorAll('.cp-bc-playback-row button')).find(b => b.textContent.trim() === 'Replay')?.disabled`);
  assert.equal(replayBtnDisabled, false, 'Replay button is enabled');
  await cpBrowser.cdp.eval(`Array.from(document.querySelectorAll('.cp-bc-playback-row button')).find(b => b.textContent.trim() === 'Replay')?.click()`);
  await sleep(900);
  assert.equal(await obsBrowser.cdp.eval(`Boolean(document.querySelector('.ov-team-logo-intro-stage'))`), true, 'Replay restores presentation in OBS');

  // Click RETURN TO MAIN GAMEPLAY SCENE
  await cpBrowser.cdp.eval(`document.querySelector('.cp-dir-return-btn')?.click()`);
  await sleep(400);
  assert.equal(await obsBrowser.cdp.eval(`Boolean(document.querySelector('.ov-team-logo-intro-stage'))`), false, 'Return to gameplay clears presentation');

  // Timer Set & CLEAN SCREEN
  await cpBrowser.cdp.eval(`(() => { const inp = document.querySelector('.timer-set-input'); const nativeSet = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; nativeSet.call(inp, '12:34'); inp.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await sleep(100);
  await cpBrowser.cdp.eval(`document.querySelector('.timer-control-bar button[type="submit"]')?.click()`);
  await sleep(300);
  assert.equal(await cpBrowser.cdp.eval(`document.querySelector('.timer-readout')?.textContent?.trim()`), '12:34', 'Timer Set updates readout');

  console.log('ALL COMPACT BROADCAST CONSOLE VIEWPORT & FUNCTIONAL TESTS PASSED!');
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
