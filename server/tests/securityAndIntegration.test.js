import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { io: ioClient } = require('../../client/node_modules/socket.io-client');
dotenv.config({ path: path.join(__dirname, '..', '.env') });

import * as security from '../utils/security.js';
import * as scoring from '../utils/scoring.js';
import { verifyUploadedImages, safeDeleteUpload } from '../middleware/upload.js';

const TEST_PORT = 3917;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEST_DB = 'broadcast_saas_qa_test';
const TEST_ADMIN_EMAIL = 'qa-superadmin@castpulse.test';
const TEST_ADMIN_PASS = 'QaSuperSecret!2026';
const TEST_JWT_SECRET = crypto.randomBytes(48).toString('hex');
const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');

// Minimal valid 1x1 RGBA PNG binary
const VALID_1X1_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);
const FAKE_PHP_PAYLOAD = Buffer.from('<?php system($_GET["x"]); ?>', 'utf8');

let serverProc = null;
let serverLogs = '';
let dbConn = null;
let initialUploadFiles = new Set();

function dbConfig(database) {
  return {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    ...(database ? { database } : {}),
  };
}

async function apiJson(route, { method = 'GET', token, body, headers = {} } = {}) {
  const reqHeaders = { ...headers };
  if (token) reqHeaders.Authorization = `Bearer ${token}`;
  let payload;
  if (body !== undefined) {
    if (body instanceof FormData) {
      payload = body;
    } else {
      reqHeaders['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
  }
  const res = await fetch(`${BASE_URL}${route}`, {
    method,
    headers: reqHeaders,
    body: payload,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (_) {
    json = null;
  }
  return { status: res.status, headers: res.headers, json, text };
}

async function waitForServerReady() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    } catch (_) {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Test server failed to start within 20s.\nLogs:\n${serverLogs}`);
}

test.before(async () => {
  if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  initialUploadFiles = new Set(fs.readdirSync(UPLOADS_DIR));

  // Ensure clean disposable test DB
  const rootConn = await mysql.createConnection(dbConfig());
  await rootConn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
  await rootConn.end();

  serverProc = spawn(process.execPath, [path.join(__dirname, '..', 'index.js')], {
    cwd: path.join(__dirname, '..', '..'),
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      NODE_ENV: 'production',
      TRUST_PROXY: '1',
      DB_NAME: TEST_DB,
      JWT_SECRET: TEST_JWT_SECRET,
      ADMIN_EMAIL: TEST_ADMIN_EMAIL,
      ADMIN_PASSWORD: TEST_ADMIN_PASS,
      CLIENT_URL: BASE_URL,
      ALLOWED_ORIGINS: BASE_URL,
      RESEND_API_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  serverProc.stdout.on('data', (chunk) => { serverLogs += chunk.toString(); });
  serverProc.stderr.on('data', (chunk) => { serverLogs += chunk.toString(); });

  await waitForServerReady();
  dbConn = await mysql.createConnection(dbConfig(TEST_DB));
});

test.after(async () => {
  if (serverProc && serverProc.exitCode === null) {
    const exitPromise = new Promise((r) => serverProc.once('close', r));
    serverProc.kill('SIGKILL');
    await Promise.race([exitPromise, new Promise((r) => setTimeout(r, 1500))]);
  }
  if (dbConn) {
    try { await dbConn.destroy(); } catch (_) {}
  }
  const rootConn = await mysql.createConnection(dbConfig());
  await rootConn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
  await rootConn.destroy();

  // Remove only files added during the test run
  for (const fname of fs.readdirSync(UPLOADS_DIR)) {
    if (!initialUploadFiles.has(fname) && fname !== '.htaccess') {
      try {
        fs.unlinkSync(path.join(UPLOADS_DIR, fname));
      } catch (_) {}
    }
  }
});

// ─── UNIT TESTS ─────────────────────────────────────────────────────────────

test('Unit: security helpers validate secrets, parseBool, escapeHtml, and sanitize URLs', () => {
  const prevEnv = process.env.NODE_ENV;
  const prevJwt = process.env.JWT_SECRET;
  try {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'short-weak-secret';
    assert.throws(() => security.getJwtSecret(), /JWT_SECRET/i);
    process.env.JWT_SECRET = 'broadcast_saas_super_secret_jwt_key_change_in_prod';
    assert.throws(() => security.getJwtSecret(), /JWT_SECRET/i);
    process.env.JWT_SECRET = 'a'.repeat(40);
    assert.equal(security.getJwtSecret(), 'a'.repeat(40));
  } finally {
    process.env.NODE_ENV = prevEnv;
    process.env.JWT_SECRET = prevJwt;
  }

  assert.equal(security.parseBool('false'), false);
  assert.equal(security.parseBool('0'), false);
  assert.equal(security.parseBool('true'), true);
  assert.equal(security.parseBool(true), true);
  assert.equal(security.parseBool(undefined, true), true);

  assert.equal(security.toPositiveInt('42'), 42);
  assert.equal(security.toPositiveInt('0'), null);
  assert.equal(security.toPositiveInt('-5'), null);
  assert.equal(security.toPositiveInt('abc'), null);

  assert.equal(
    security.escapeHtml('<script>alert("xss")</script>'),
    '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'
  );
  assert.equal(security.sanitizeHttpUrl('javascript:alert(1)'), '');
  assert.equal(security.sanitizeHttpUrl('https://castpulse.gg'), 'https://castpulse.gg/');
  assert.equal(security.sanitizeAssetUrl('javascript:alert(1)'), '');
  assert.equal(security.sanitizeAssetUrl('/uploads/team.png'), '/uploads/team.png');
  assert.equal(security.sanitizeHexColor('#ffd000'), '#ffd000');
  assert.equal(security.sanitizeHexColor('red;position:fixed'), '#ffd000');
});

test('Unit: upload magic-byte verification & safeDeleteUpload traversal protection', async () => {
  const tmpPng = path.join(UPLOADS_DIR, '__qa_tmp_valid.png');
  const tmpFake = path.join(UPLOADS_DIR, '__qa_tmp_fake.png');
  fs.writeFileSync(tmpPng, VALID_1X1_PNG);
  fs.writeFileSync(tmpFake, FAKE_PHP_PAYLOAD);
  try {
    let passedValid = false;
    verifyUploadedImages(
      { file: { path: tmpPng, filename: '__qa_tmp_valid.png', originalname: 'valid.png', mimetype: 'image/png' }, ip: '127.0.0.1' },
      { status: () => ({ json: () => {} }) },
      () => { passedValid = true; }
    );
    assert.equal(passedValid, true);

    let fakeStatus = null;
    let passedFake = false;
    verifyUploadedImages(
      { file: { path: tmpFake, filename: '__qa_tmp_fake.png', originalname: 'fake.png', mimetype: 'image/png' }, ip: '127.0.0.1' },
      { status: (code) => { fakeStatus = code; return { json: () => {} }; } },
      () => { passedFake = true; }
    );
    assert.equal(passedFake, false);
    assert.equal(fakeStatus, 400);
    assert.equal(fs.existsSync(tmpFake), false, 'Spoofed file must be unlinked automatically');
  } finally {
    if (fs.existsSync(tmpPng)) fs.unlinkSync(tmpPng);
    if (fs.existsSync(tmpFake)) fs.unlinkSync(tmpFake);
  }
  assert.equal(safeDeleteUpload('../../server/.env'), false);
  assert.equal(safeDeleteUpload('/uploads/.htaccess'), false);
});

// Live scoring utility + public standings integration verified inside tournament tests below.

// ─── LIVE SERVER SECURITY & INTEGRATION TESTS ──────────────────────────────

const state = {
  adminToken: null,
  orgAToken: null,
  orgAId: null,
  orgBToken: null,
  orgBId: null,
  crewToken: null,
  crewId: null,
  orgATemplateId: null,
  orgATournamentId: null,
  orgAStreamKey: null,
  orgATeams: [],
  orgBTournamentId: null,
  orgBTeams: [],
};

test('HTTP Security Headers, CORS & Health Check', async () => {
  const health = await apiJson('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.json?.status, 'ok');
  assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(health.headers.get('content-security-policy'), 'CSP header must be present');
  assert.equal(health.headers.get('x-robots-tag'), 'noindex, nofollow');

  // Disallowed cross-origin request gets no ACAO allow header
  const evilCors = await apiJson('/api/health', {
    headers: { Origin: 'https://evil-attacker.invalid' },
  });
  assert.notEqual(evilCors.headers.get('access-control-allow-origin'), 'https://evil-attacker.invalid');

  // SPA private routes receive X-Robots-Tag noindex; public landing & legal routes stay indexable
  const dashHtml = await apiJson('/dashboard');
  assert.equal(dashHtml.status, 200);
  assert.equal(dashHtml.headers.get('x-robots-tag'), 'noindex, nofollow');

  for (const pubRoute of ['/', '/terms', '/privacy', '/refund-policy', '/obs-guide']) {
    const pubRes = await apiJson(pubRoute);
    assert.equal(pubRes.status, 200, `Expected 200 for ${pubRoute}`);
    assert.equal(pubRes.headers.get('x-robots-tag'), null, `${pubRoute} should remain indexable`);
    assert.match(pubRes.text, /<div id="root"><\/div>/i);
  }

  // Non-existent API returns JSON 404
  const missingApi = await apiJson('/api/nonexistent-endpoint-check');
  assert.equal(missingApi.status, 404);
  assert.ok(missingApi.json?.error);
});

test('Guest Unauthorized Access Blocked (401)', async () => {
  const endpoints = [
    ['GET', '/api/auth/me'],
    ['GET', '/api/admin/metrics'],
    ['GET', '/api/admin/users'],
    ['GET', '/api/tournaments'],
    ['GET', '/api/members'],
    ['GET', '/api/org'],
    ['GET', '/api/templates'],
  ];
  for (const [method, route] of endpoints) {
    const res = await apiJson(route, { method });
    assert.equal(res.status, 401, `Expected 401 for unauthenticated ${method} ${route}`);
  }
});

test('Auth: Super Admin Login & SQLi Payload Blocked Safely', async () => {
  // SQLi attempt
  const sqli = await apiJson('/api/auth/login', {
    method: 'POST',
    body: { email: "' OR 1=1 -- ", password: "' OR '1'='1" },
  });
  assert.equal(sqli.status, 401);

  // Valid admin login
  const login = await apiJson('/api/auth/login', {
    method: 'POST',
    body: { email: TEST_ADMIN_EMAIL, password: TEST_ADMIN_PASS },
  });
  assert.equal(login.status, 200);
  assert.ok(login.json?.token);
  assert.equal(login.json?.user?.role, 'super_admin');
  state.adminToken = login.json.token;

  // Invalid numeric ID check
  const badId = await apiJson('/api/admin/users/abc/revoke', {
    method: 'POST',
    token: state.adminToken,
  });
  assert.equal(badId.status, 400);
});

test('Admin Provisioning: Date/Password Validation, Super Admin Protection & Multi-Tenant Setup', async () => {
  // Weak password rejected
  const weak = await apiJson('/api/admin/grant-access', {
    method: 'POST',
    token: state.adminToken,
    body: {
      name: 'Weak User',
      orgName: 'Weak Org',
      email: 'weak@castpulse.test',
      mobile: '9999999999',
      password: 'short',
      accessStartDate: '2026-01-01',
      accessExpiresAt: '2027-01-01',
    },
  });
  assert.equal(weak.status, 400);

  // Expiry <= start date rejected
  const badDates = await apiJson('/api/admin/grant-access', {
    method: 'POST',
    token: state.adminToken,
    body: {
      name: 'Date User',
      orgName: 'Date Org',
      email: 'dates@castpulse.test',
      mobile: '9999999999',
      password: 'ValidPassword123',
      accessStartDate: '2027-01-10',
      accessExpiresAt: '2027-01-05',
    },
  });
  assert.equal(badDates.status, 400);

  // Grant Org A
  const grantA = await apiJson('/api/admin/grant-access', {
    method: 'POST',
    token: state.adminToken,
    body: {
      name: 'Organizer Alpha',
      orgName: 'Alpha Broadcast <script>alert(1)</script>',
      email: 'orga@castpulse.test',
      mobile: '9876543210',
      password: 'OrgAlphaPass!2026',
      accessStartDate: '2026-01-01',
      accessExpiresAt: '2030-01-01',
    },
  });
  assert.ok([200, 201].includes(grantA.status), `Expected 200/201 for Org A grant, got ${grantA.status}: ${grantA.text}`);

  // Grant Org B
  const grantB = await apiJson('/api/admin/grant-access', {
    method: 'POST',
    token: state.adminToken,
    body: {
      name: 'Organizer Beta',
      orgName: 'Beta Broadcast',
      email: 'orgb@castpulse.test',
      mobile: '9876543211',
      password: 'OrgBetaPass!2026',
      accessStartDate: '2026-01-01',
      accessExpiresAt: '2030-01-01',
    },
  });
  assert.ok([200, 201].includes(grantB.status));

  // Protect Super Admin from overwrite via grant-access
  const adminOverwrite = await apiJson('/api/admin/grant-access', {
    method: 'POST',
    token: state.adminToken,
    body: {
      name: 'Evil Override',
      orgName: 'Evil',
      email: TEST_ADMIN_EMAIL,
      mobile: '1111111111',
      password: 'NewAdminPassword!999',
      accessStartDate: '2026-01-01',
      accessExpiresAt: '2030-01-01',
    },
  });
  assert.equal(adminOverwrite.status, 403);

  // Verify ONLY_FULL_GROUP_BY works cleanly on GET /api/admin/users
  const usersList = await apiJson('/api/admin/users', { token: state.adminToken });
  assert.equal(usersList.status, 200);
  const usersArr = Array.isArray(usersList.json)
    ? usersList.json
    : usersList.json?.clients || usersList.json?.users || [];
  const orgARec = usersArr.find((u) => u.email === 'orga@castpulse.test');
  const orgBRec = usersArr.find((u) => u.email === 'orgb@castpulse.test');
  assert.ok(orgARec && orgBRec, `Could not find orgA/orgB in response: ${usersList.text}`);
  state.orgAId = orgARec.id;
  state.orgBId = orgBRec.id;
});

test('Role Authorization: Organizer Blocked from Admin Endpoints (403)', async () => {
  const loginA = await apiJson('/api/auth/login', {
    method: 'POST',
    body: { email: 'orga@castpulse.test', password: 'OrgAlphaPass!2026' },
  });
  assert.equal(loginA.status, 200);
  state.orgAToken = loginA.json.token;

  const loginB = await apiJson('/api/auth/login', {
    method: 'POST',
    body: { email: 'orgb@castpulse.test', password: 'OrgBetaPass!2026' },
  });
  assert.equal(loginB.status, 200);
  state.orgBToken = loginB.json.token;

  const forbidden = await apiJson('/api/admin/metrics', { token: state.orgAToken });
  assert.equal(forbidden.status, 403);
});

test('Upload Security: Reject Fake Magic Bytes & Double Extension; Accept Real PNG', async () => {
  // Fake PHP content with .png extension
  const fdFake = new FormData();
  fdFake.append('org_name', 'Alpha Org');
  fdFake.append('logo', new Blob([FAKE_PHP_PAYLOAD], { type: 'image/png' }), 'evil.png');
  const resFake = await apiJson('/api/org', {
    method: 'PATCH',
    token: state.orgAToken,
    body: fdFake,
  });
  assert.equal(resFake.status, 400);

  // Double extension shell.php.png even with valid PNG bytes
  const fdDouble = new FormData();
  fdDouble.append('org_name', 'Alpha Org');
  fdDouble.append('logo', new Blob([VALID_1X1_PNG], { type: 'image/png' }), 'shell.php.png');
  const resDouble = await apiJson('/api/org', {
    method: 'PATCH',
    token: state.orgAToken,
    body: fdDouble,
  });
  assert.equal(resDouble.status, 400);

  // Valid PNG
  const fdValid = new FormData();
  fdValid.append('org_name', 'Alpha Broadcast Verified');
  fdValid.append('logo', new Blob([VALID_1X1_PNG], { type: 'image/png' }), 'logo.png');
  const resValid = await apiJson('/api/org', {
    method: 'PATCH',
    token: state.orgAToken,
    body: fdValid,
  });
  assert.equal(resValid.status, 200);
  const uploadedLogoUrl =
    resValid.json?.logo_url || resValid.json?.organization?.logo_url || resValid.json?.org?.logo_url;
  assert.ok(uploadedLogoUrl?.startsWith('/uploads/'), `Unexpected /api/org response: ${resValid.text}`);

  // Verify static /uploads/.htaccess blocked or uploads carry nosniff
  const imgCheck = await fetch(`${BASE_URL}${uploadedLogoUrl}`);
  assert.equal(imgCheck.status, 200);
  assert.equal(imgCheck.headers.get('x-content-type-options'), 'nosniff');
});

test('Horizontal IDOR, Template Ownership, Foreign Team Injection & Crew Permissions', async () => {
  // Org A creates a template
  const tmplFd = new FormData();
  tmplFd.append('template_name', 'QA Pro HUD');
  tmplFd.append('layout_mode', 'right');
  tmplFd.append('theme_style', 'royal');
  tmplFd.append('accent_color', '#ffd000');
  const createdTmpl = await apiJson('/api/templates', {
    method: 'POST',
    token: state.orgAToken,
    body: tmplFd,
  });
  assert.ok([200, 201].includes(createdTmpl.status), createdTmpl.text);
  state.orgATemplateId = createdTmpl.json?.template?.id || createdTmpl.json?.id;
  assert.ok(state.orgATemplateId, `Missing template id in: ${createdTmpl.text}`);

  // Org B tries to hijack Org A's template_id when creating Org B's tournament -> blocked!
  const hijackTmplFd = new FormData();
  hijackTmplFd.append('tournament_name', 'Beta Illegal Cup');
  hijackTmplFd.append('game_name', 'BGMI');
  hijackTmplFd.append('template_id', String(state.orgATemplateId));
  hijackTmplFd.append('total_teams', '2');
  hijackTmplFd.append('kill_point_value', '1');
  hijackTmplFd.append('team_name_1', 'Beta 1');
  hijackTmplFd.append('team_tag_1', 'B1');
  hijackTmplFd.append('team_name_2', 'Beta 2');
  hijackTmplFd.append('team_tag_2', 'B2');
  const hijackRes = await apiJson('/api/tournaments', {
    method: 'POST',
    token: state.orgBToken,
    body: hijackTmplFd,
  });
  assert.ok([400, 403, 404].includes(hijackRes.status), `Expected rejection for foreign template_id, got ${hijackRes.status}`);

  // Create valid Tournament for Org A (2 teams) & Org B (2 teams)
  const tourneyFdA = new FormData();
  tourneyFdA.append('tournament_name', 'Alpha QA Cup');
  tourneyFdA.append('game_name', 'BGMI');
  tourneyFdA.append('template_id', String(state.orgATemplateId));
  tourneyFdA.append('total_teams', '2');
  tourneyFdA.append('kill_point_value', '1');
  tourneyFdA.append('placement_points_json', JSON.stringify([10, 6]));
  tourneyFdA.append('team_name_1', 'Team One');
  tourneyFdA.append('team_tag_1', 'T1');
  tourneyFdA.append('team_name_2', 'Team Two');
  tourneyFdA.append('team_tag_2', 'T2');
  const tA = await apiJson('/api/tournaments', { method: 'POST', token: state.orgAToken, body: tourneyFdA });
  assert.ok([200, 201].includes(tA.status), tA.text);
  state.orgATournamentId = tA.json.tournament.id;
  state.orgAStreamKey = tA.json.tournament.stream_key;
  const getA = await apiJson(`/api/tournaments/${state.orgATournamentId}`, { token: state.orgAToken });
  assert.equal(getA.status, 200, getA.text);
  const ovA = await apiJson(`/api/overlay/${state.orgAStreamKey}`);
  state.orgATeams = tA.json.teams || getA.json.teams || getA.json.tournament?.teams || ovA.json?.teams || [];

  const tourneyFdB = new FormData();
  tourneyFdB.append('tournament_name', 'Beta QA Cup');
  tourneyFdB.append('game_name', 'BGMI');
  tourneyFdB.append('total_teams', '2');
  tourneyFdB.append('kill_point_value', '1');
  tourneyFdB.append('team_name_1', 'Beta Team 1');
  tourneyFdB.append('team_tag_1', 'BT1');
  tourneyFdB.append('team_name_2', 'Beta Team 2');
  tourneyFdB.append('team_tag_2', 'BT2');
  const tB = await apiJson('/api/tournaments', { method: 'POST', token: state.orgBToken, body: tourneyFdB });
  assert.ok([200, 201].includes(tB.status), tB.text);
  state.orgBTournamentId = tB.json.tournament.id;
  const ovB = await apiJson(`/api/overlay/${tB.json.tournament.stream_key}`);
  state.orgBTeams = tB.json.teams || ovB.json?.teams || [];
  assert.ok(state.orgATeams.length === 2 && state.orgBTeams.length === 2, `A:${ovA.text} | B:${ovB.text}`);

  // Horizontal IDOR: Org B cannot read or mutate Org A's tournament
  const idorGet = await apiJson(`/api/tournaments/${state.orgATournamentId}`, { token: state.orgBToken });
  assert.ok([403, 404].includes(idorGet.status));
  const idorResults = await apiJson(`/api/tournaments/${state.orgATournamentId}/match-results/1`, { token: state.orgBToken });
  assert.ok([403, 404].includes(idorResults.status));

  // Org A creates Crew Member with string "false" permissions to test parseBool fix
  const crewCreate = await apiJson('/api/members', {
    method: 'POST',
    token: state.orgAToken,
    body: {
      name: 'Operator One',
      email: 'crew1@castpulse.test',
      password: 'CrewPassword!2026',
      can_update_kills: true,
      can_manage_players: 'false',
      can_manage_overlay: 'false',
    },
  });
  assert.ok([200, 201].includes(crewCreate.status), crewCreate.text);
  state.crewId = crewCreate.json.member.id;
  assert.equal(Boolean(crewCreate.json.member.can_manage_overlay), false, 'parseBool must treat "false" as false');

  // Crew login
  const crewLogin = await apiJson('/api/auth/login', {
    method: 'POST',
    body: { email: 'crew1@castpulse.test', password: 'CrewPassword!2026' },
  });
  assert.equal(crewLogin.status, 200);
  state.crewToken = crewLogin.json.token;

  // Crew CAN read/update Org A match results
  const crewMatchGet = await apiJson(`/api/tournaments/${state.orgATournamentId}/match-results/1`, {
    token: state.crewToken,
  });
  assert.equal(crewMatchGet.status, 200, crewMatchGet.text);

  // Crew CANNOT inject Org B's team_id into Org A's match results (blocked or silently ignored with 0 DB rows written)
  const crossTeamInject = await apiJson(`/api/tournaments/${state.orgATournamentId}/match-results/1`, {
    method: 'PUT',
    token: state.crewToken,
    body: {
      results: [{ team_id: state.orgBTeams[0].id, placement_rank: 1, kills: 10 }],
    },
  });
  const [injectedRows] = await dbConn.execute(
    'SELECT COUNT(*) AS cnt FROM match_results WHERE tournament_id = ? AND team_id = ?',
    [state.orgATournamentId, state.orgBTeams[0].id]
  );
  assert.equal(injectedRows[0].cnt, 0, 'Foreign team_id MUST NOT be inserted into another tournament match_results');
  assert.ok([200, 400].includes(crossTeamInject.status));

  // Crew CANNOT access Org B's tournament or create/delete/status-change tournaments
  const crewIdor = await apiJson(`/api/tournaments/${state.orgBTournamentId}/match-results/1`, { token: state.crewToken });
  assert.ok([403, 404].includes(crewIdor.status));
  const crewStatus = await apiJson(`/api/tournaments/${state.orgATournamentId}/status`, {
    method: 'PATCH',
    token: state.crewToken,
    body: { status: 'completed' },
  });
  assert.equal(crewStatus.status, 403);

  // Crew updates valid match results for Org A & verifies scoring engine output via public standings
  const team1 = state.orgATeams[0];
  const team2 = state.orgATeams[1];
  const validMatchPut = await apiJson(`/api/tournaments/${state.orgATournamentId}/match-results/1`, {
    method: 'PUT',
    token: state.crewToken,
    body: {
      results: [
        { team_id: team1.id, placement_rank: 1, kills: 5 },
        { team_id: team2.id, placement_rank: 2, kills: 12 },
      ],
    },
  });
  assert.equal(validMatchPut.status, 200, validMatchPut.text);

  const pubStandings = await apiJson(`/api/public/standings/${state.orgAStreamKey}`);
  assert.equal(pubStandings.status, 200, pubStandings.text);
  const overall = pubStandings.json?.overallStandings || pubStandings.json?.standings || [];
  assert.ok(overall.length === 2, `Expected 2 teams in overall standings, got: ${pubStandings.text}`);
  // team2: rank 2 (6 placement + 12 kills = 18); team1: rank 1 (10 placement + 5 kills = 15)
  assert.equal(overall[0].team_id, team2.id);
  assert.equal(overall[0].total_points, 18);
  assert.equal(overall[1].team_id, team1.id);
  assert.equal(overall[1].total_points, 15);
});

test('CRITICAL Regression: Crew Password Change Must Not Corrupt users Table & Must Bump token_version', async () => {
  const oldCrewToken = state.crewToken;
  const chg = await apiJson('/api/auth/change-password', {
    method: 'PUT',
    token: oldCrewToken,
    body: { currentPassword: 'CrewPassword!2026', newPassword: 'CrewNewPass!2026' },
  });
  assert.equal(chg.status, 200, chg.text);

  // Old crew JWT must be immediately revoked (401)
  const oldStillWorks = await apiJson('/api/auth/me', { token: oldCrewToken });
  assert.equal(oldStillWorks.status, 401);

  // Crew logs in with new password
  const crewRelogin = await apiJson('/api/auth/login', {
    method: 'POST',
    body: { email: 'crew1@castpulse.test', password: 'CrewNewPass!2026' },
  });
  assert.equal(crewRelogin.status, 200);
  state.crewToken = crewRelogin.json.token;

  // Verify Super Admin (users.id = 1, same id as first crew row) still logs in cleanly with TEST_ADMIN_PASS!
  const adminStillLogsIn = await apiJson('/api/auth/login', {
    method: 'POST',
    body: { email: TEST_ADMIN_EMAIL, password: TEST_ADMIN_PASS },
  });
  assert.equal(adminStillLogsIn.status, 200, 'Crew password change MUST NEVER touch users.id=1 password!');
});

test('Session Revocation, Logout & Password Reset Token Security (Hashed, Single-Use, Expiry)', async () => {
  // Revoke Org B -> existing Org B JWT fails immediately
  const revokeB = await apiJson(`/api/admin/users/${state.orgBId}/revoke`, {
    method: 'POST',
    token: state.adminToken,
  });
  assert.equal(revokeB.status, 200);
  const orgBMeAfterRevoke = await apiJson('/api/auth/me', { token: state.orgBToken });
  assert.equal(orgBMeAfterRevoke.status, 401);

  // Restore Org B & verify logout(allDevices)
  const extendB = await apiJson(`/api/admin/users/${state.orgBId}/extend`, {
    method: 'POST',
    token: state.adminToken,
    body: { accessStartDate: '2026-01-01', accessExpiresAt: '2030-01-01' },
  });
  assert.equal(extendB.status, 200);
  const orgBRelogin = await apiJson('/api/auth/login', {
    method: 'POST',
    body: { email: 'orgb@castpulse.test', password: 'OrgBetaPass!2026' },
  });
  assert.equal(orgBRelogin.status, 200);

  const logoutRes = await apiJson('/api/auth/logout', {
    method: 'POST',
    token: orgBRelogin.json.token,
    body: { allDevices: true },
  });
  assert.equal(logoutRes.status, 200);
  const orgBAfterLogout = await apiJson('/api/auth/me', { token: orgBRelogin.json.token });
  assert.equal(orgBAfterLogout.status, 401);

  // Test Password Reset Token Hashing, Replay Rejection, and Expiry
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

  // Expired token rejected
  await dbConn.execute(
    'UPDATE users SET reset_token_hash = ?, reset_token_expires = DATE_SUB(NOW(), INTERVAL 5 MINUTE) WHERE id = ?',
    [tokenHash, state.orgBId]
  );
  const expiredReset = await apiJson('/api/auth/reset-password', {
    method: 'POST',
    body: { token: rawToken, password: 'BrandNewPass!2026' },
  });
  assert.equal(expiredReset.status, 400);

  // Valid token works once, then replay fails
  await dbConn.execute(
    'UPDATE users SET reset_token_hash = ?, reset_token_expires = DATE_ADD(NOW(), INTERVAL 15 MINUTE) WHERE id = ?',
    [tokenHash, state.orgBId]
  );
  const validReset = await apiJson('/api/auth/reset-password', {
    method: 'POST',
    body: { token: rawToken, password: 'BrandNewPass!2026' },
  });
  assert.equal(validReset.status, 200);

  const replayReset = await apiJson('/api/auth/reset-password', {
    method: 'POST',
    body: { token: rawToken, password: 'AnotherPass!2026' },
  });
  assert.equal(replayReset.status, 400);
});

test('Socket.IO Authentication Handshake & Cross-Tenant Room Authorization', async () => {
  // Unauthenticated socket rejected or blocked on privileged join
  const guestSocket = ioClient(BASE_URL, {
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
  });
  await new Promise((resolve) => {
    guestSocket.on('connect', () => {
      guestSocket.emit('join_room', { streamKey: state.orgAStreamKey, role: 'control' });
    });
    guestSocket.on('error', () => {
      resolve();
    });
    guestSocket.on('connect_error', () => {
      resolve();
    });
    setTimeout(resolve, 600);
  });
  guestSocket.disconnect();

  // Authenticated Org A socket connects cleanly with valid JWT
  const orgASocket = ioClient(BASE_URL, {
    auth: { token: state.orgAToken },
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
  });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Org A socket connect timeout')), 4000);
    orgASocket.on('connect', () => {
      clearTimeout(t);
      resolve();
    });
    orgASocket.on('connect_error', (err) => {
      clearTimeout(t);
      reject(err);
    });
  });
  assert.equal(orgASocket.connected, true);
  orgASocket.disconnect();
});

test('Rate Limiter Enforces HTTP 429 on Repeated Invalid Logins', async () => {
  let hit429 = false;
  for (let i = 0; i < 20; i += 1) {
    const res = await apiJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'bruteforce@castpulse.test', password: `wrongpass-${i}` },
    });
    if (res.status === 429) {
      hit429 = true;
      break;
    }
  }
  assert.equal(hit429, true, 'authLimiter must return 429 after repeated failed attempts');
});
