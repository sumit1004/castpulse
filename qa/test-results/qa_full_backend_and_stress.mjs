import assert from 'node:assert/strict';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const SERVER_DIR = 'd:\\Completed project\\Broadcast Saas\\server';
const CLIENT_DIR = 'd:\\Completed project\\Broadcast Saas\\client';
const requireFromServer = createRequire(path.join(SERVER_DIR, 'package.json'));
const requireFromClient = createRequire(path.join(CLIENT_DIR, 'package.json'));
const mysql = requireFromServer('mysql2/promise');
const bcrypt = requireFromServer('bcryptjs');
const dotenv = requireFromServer('dotenv');
dotenv.config({ path: path.join(SERVER_DIR, '.env') });
const { io: ioClient } = requireFromClient('socket.io-client');

const TEST_PORT = 3211;
const TEST_DB = 'castpulse_qa_audit';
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
  const t0 = performance.now();
  const res = await fetch(`${BASE_URL}${route}`, { method, headers, body: payload });
  const latencyMs = performance.now() - t0;
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, latencyMs };
}

let conn;
let serverProc;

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
      JWT_SECRET: 'qa-audit-secret-key-1234567890abcdef',
      JWT_ISSUER: 'castpulse-api',
      JWT_AUDIENCE: 'castpulse-client',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await waitForServer(BASE_URL);
  await conn.query(`USE \`${TEST_DB}\``);

  const orgEmail = 'qa.org@castpulse.test';
  const passHash = await bcrypt.hash('QaOrgPass@123', 10);
  const [uRes] = await conn.query(
    `INSERT INTO users (name, email, mobile, password_hash, role, is_active, access_start_date, access_expires_at, token_version)
     VALUES ('QA Organizer', ?, '+919111122222', ?, 'organizer', TRUE, DATE_SUB(NOW(), INTERVAL 1 DAY), DATE_ADD(NOW(), INTERVAL 30 DAY), 1)`,
    [orgEmail, passHash]
  );
  const orgUserId = uRes.insertId;
  await conn.query(`INSERT INTO organizations (user_id, org_name, tagline) VALUES (?, 'QA Esports', 'Audit Org')`, [orgUserId]);

  const loginRes = await apiJson('/api/auth/login', {
    method: 'POST',
    body: { email: orgEmail, password: 'QaOrgPass@123' },
  });
  assert.equal(loginRes.status, 200);
  const orgToken = loginRes.data.token;

  // 1. Negative API validations
  assert.equal((await apiJson('/api/tournaments/999999', { token: orgToken })).status, 404);
  assert.equal((await apiJson('/api/templates/999999', { token: orgToken })).status, 404);
  assert.equal((await apiJson('/api/overlay/invalid-stream-key')).status, 404);
  assert.equal((await apiJson('/api/public/standings/invalid-stream-key')).status, 404);
  assert.equal((await apiJson('/api/tournaments', { method: 'POST', token: orgToken, body: {} })).status, 400);

  // 2. Maps Catalog, Org Profile, Templates CRUD
  const mapsRes = await apiJson('/api/tournaments/maps/catalog', { token: orgToken });
  assert.equal(mapsRes.status, 200);
  assert.ok(mapsRes.data.catalog.BGMI.length >= 9);

  const orgPatch = await apiJson('/api/org', {
    method: 'PATCH',
    token: orgToken,
    body: { org_name: 'QA Esports Updated', tagline: 'Verified Broadcasts' },
  });
  assert.equal(orgPatch.status, 200);

  const tplRes = await apiJson('/api/templates', {
    method: 'POST',
    token: orgToken,
    body: {
      template_name: 'QA Pro Template',
      game_preset: 'BGMI',
      layout_geometry_json: JSON.stringify({ themeColors: { themeId: 'cyber-cyan' } }),
    },
  });
  assert.equal(tplRes.status, 201);
  const tplId = tplRes.data.template.id;

  // 3. Create Champion Rush BGMI Tournament (target = 25, kill_point_value = 2)
  const fd = new FormData();
  fd.append('tournament_name', 'QA Champion Rush Cup');
  fd.append('game_name', 'BGMI');
  fd.append('total_teams', '12');
  fd.append('template_id', String(tplId));
  fd.append('kill_point_value', '2');
  fd.append('champion_rush_enabled', 'true');
  fd.append('champion_rush_target', '25');
  fd.append('current_map_name', 'Erangel');
  fd.append('placement_points_json', JSON.stringify([10, 6, 5, 4, 3, 2, 1, 1, 0, 0, 0, 0]));
  for (let i = 1; i <= 12; i++) fd.append(`team_name_${i}`, `QA Team ${i}`);

  const tRes = await apiJson('/api/tournaments', { method: 'POST', token: orgToken, body: fd });
  assert.equal(tRes.status, 201);
  const t = tRes.data.tournament;

  // 4. Socket.IO Concurrent Stress + Duplicate clientEventId + Champion Rush Multi-Match Test
  const sock = ioClient(BASE_URL, { auth: { token: orgToken }, transports: ['websocket'], reconnection: false });
  await new Promise((r) => sock.on('connect', r));
  sock.emit('join_match', { streamKey: t.stream_key });
  await sleep(250);

  // Send 20 concurrent +1 kill updates across teams + 1 duplicate clientEventId
  const t0 = performance.now();
  const team1Id = t.teams[0].id;
  for (let k = 0; k < 10; k++) {
    sock.emit('update_kills', { streamKey: t.stream_key, teamId: team1Id, delta: 1, clientEventId: `qa-k-${k}` });
  }
  // Duplicate event ID must be deduplicated
  sock.emit('update_kills', { streamKey: t.stream_key, teamId: team1Id, delta: 5, clientEventId: 'qa-k-0' });
  await sleep(700);
  const killBurstMs = Math.round(performance.now() - t0);

  const afterBurst = await apiJson(`/api/tournaments/${t.id}`, { token: orgToken });
  const team1 = afterBurst.data.tournament.teams.find((x) => x.id === team1Id);
  assert.equal(team1.kills, 10, 'Concurrent +10 kills accurate and duplicate clientEventId ignored');
  // 10 kills * 2 = 20 pts (below CR target 25)
  assert.equal(team1.total_points, 20);

  // Declare Team 1 winner of Match 1 -> 20 + 10 = 30 pts (>= 25 CR target), activates CR in Match 1 (NOT champion yet!)
  const w1 = new Promise((r) => sock.once('match_champion_reveal', r));
  sock.emit('declare_match_winner', { streamKey: t.stream_key, teamId: team1Id });
  const w1Payload = await w1;
  assert.equal(w1Payload.isTournamentChampion, false, 'Same-match CR activation must NOT crown champion immediately');

  // Advance to Match 2 & win Match 2 -> MUST crown Team 1 as Tournament Champion!
  const nm = await apiJson(`/api/tournaments/${t.id}/next-match`, {
    method: 'POST',
    token: orgToken,
    body: { map_name: 'Miramar' },
  });
  assert.equal(nm.status, 200);
  await sleep(250);

  const w2 = new Promise((r) => sock.once('match_champion_reveal', r));
  sock.emit('declare_match_winner', { streamKey: t.stream_key, teamId: team1Id });
  const w2Payload = await w2;
  assert.equal(w2Payload.isTournamentChampion, true, 'Winning subsequent match after CR activation crowns Tournament Champion');

  // Reopen & Reset Points -> clears CR & history cleanly
  assert.equal((await apiJson(`/api/tournaments/${t.id}/reopen`, { method: 'POST', token: orgToken })).status, 200);
  assert.equal((await apiJson(`/api/tournaments/${t.id}/reset-points`, { method: 'POST', token: orgToken })).status, 200);
  const afterReset = await apiJson(`/api/tournaments/${t.id}`, { token: orgToken });
  assert.equal(afterReset.data.tournament.champion_team_id, null);
  assert.equal(afterReset.data.tournament.teams[0].total_points, 0);

  // 5. Burst HTTP Read Load Test (30 concurrent public & overlay reads)
  const loadStart = performance.now();
  const loadResults = await Promise.all(
    Array.from({ length: 30 }, (_, i) =>
      apiJson(i % 2 === 0 ? `/api/public/standings/${t.stream_key}` : `/api/overlay/${t.stream_key}`)
    )
  );
  const loadTotalMs = Math.round(performance.now() - loadStart);
  const maxLat = Math.round(Math.max(...loadResults.map((r) => r.latencyMs)));
  assert.ok(loadResults.every((r) => r.status === 200), 'All 30 concurrent public/overlay requests returned 200');

  // Cleanup template & tournament
  assert.equal((await apiJson(`/api/tournaments/${t.id}`, { method: 'DELETE', token: orgToken })).status, 200);
  assert.equal((await apiJson(`/api/templates/${tplId}`, { method: 'DELETE', token: orgToken })).status, 200);

  sock.disconnect();
  console.log(JSON.stringify({
    status: 'PASS',
    killBurstMs,
    concurrent30ReadsTotalMs: loadTotalMs,
    concurrent30ReadsMaxLatencyMs: maxLat,
  }));
} finally {
  if (serverProc) try { serverProc.kill('SIGKILL'); } catch {}
  if (conn) {
    try { await conn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``); } catch {}
    try { await conn.end(); } catch {}
  }
}
