import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import test from 'node:test';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const TEST_DB = 'castpulse_smtp_recovery_test';
process.env.DB_NAME = TEST_DB;
process.env.NODE_ENV = 'test';
process.env.APP_URL = 'https://studio.castpulse.test/';
process.env.CLIENT_URL = 'https://studio.castpulse.test';
process.env.RESET_TOKEN_EXPIRES_MINUTES = '30';
process.env.JWT_SECRET = 'test-smtp-recovery-secret-1234567890abcdef';
process.env.JWT_ISSUER = 'castpulse-api';
process.env.JWT_AUDIENCE = 'castpulse-client';

let adminConn = await mysql.createConnection({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD ?? '',
});
await adminConn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
await adminConn.query(`CREATE DATABASE \`${TEST_DB}\``);

const {
  classifySmtpError,
  getPublicAppUrl,
  setTestTransporter,
  resetTransporterForTests,
  verifySmtpConfiguration,
  sendAdminAccessRequestEmail,
  sendPasswordResetEmail,
} = await import('../utils/mailer.js');
const express = (await import('express')).default;
const { getPool, queryOne, execute } = await import('../db.js');
const authRoutes = (await import('../routes/auth.js')).default;

const sentEmails = [];
let server;
let baseUrl;

async function reqJson(route, { method = 'GET', body = null, headers = {} } = {}) {
  const h = { ...headers };
  let payload;
  if (body !== null) {
    h['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${route}`, { method, headers: h, body: payload });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

test.before(async () => {
  await getPool();

  setTestTransporter({
    verify: async () => true,
    sendMail: async (mail) => {
      sentEmails.push(mail);
      return { messageId: `<mock-${sentEmails.length}@castpulse.test>`, accepted: [mail.to] };
    },
  });

  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  resetTransporterForTests();
  if (server) await new Promise((resolve) => server.close(resolve));
  const pool = await getPool().catch(() => null);
  if (pool) await pool.end();
  if (adminConn) {
    await adminConn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
    await adminConn.end();
  }
});

test('Unit: getPublicAppUrl strips trailing slashes and never uses request headers', () => {
  assert.equal(getPublicAppUrl({ APP_URL: 'https://castpulse.gg///' }), 'https://castpulse.gg');
  assert.equal(getPublicAppUrl({ CLIENT_URL: 'https://app.castpulse.gg/' }), 'https://app.castpulse.gg');
});

test('Unit: classifySmtpError differentiates auth, timeout, connection, sender & recipient errors', () => {
  assert.equal(classifySmtpError({ code: 'EAUTH', responseCode: 535, message: 'Invalid login' }), 'AUTH_FAILED');
  assert.equal(classifySmtpError({ code: 'ETIMEDOUT', message: 'Connection timeout' }), 'CONNECTION_TIMEOUT');
  assert.equal(classifySmtpError({ code: 'ECONNREFUSED', message: 'connect ECONNREFUSED' }), 'CONNECTION_REJECTED');
  assert.equal(classifySmtpError({ responseCode: 550, message: 'Sender address rejected' }), 'SENDER_REJECTED');
  assert.equal(classifySmtpError({ responseCode: 550, message: 'Recipient address rejected' }), 'RECIPIENT_REJECTED');
});

test('Unit: verifySmtpConfiguration & email templates produce HTML + plain text without Resend', async () => {
  const verify = await verifySmtpConfiguration();
  assert.equal(verify.ok, true);

  sentEmails.length = 0;
  const r1 = await sendPasswordResetEmail({
    name: 'Test Org',
    email: 'org@castpulse.test',
    resetUrl: 'https://studio.castpulse.test/reset-password/abc123',
    expiresMinutes: 30,
  });
  assert.equal(r1.success, true);
  assert.equal(sentEmails.length, 1);
  assert.ok(sentEmails[0].html.includes('Reset Password'));
  assert.ok(sentEmails[0].html.includes('30 minutes'));
  assert.ok(sentEmails[0].text.includes('https://studio.castpulse.test/reset-password/abc123'));
  assert.equal(sentEmails[0].html.toLowerCase().includes('resend'), false);
});

test('Unit: SMTP failure handling reports structured errorType without throwing', async () => {
  setTestTransporter({
    sendMail: async () => {
      const err = new Error('535 Authentication failed');
      err.code = 'EAUTH';
      err.responseCode = 535;
      throw err;
    },
  });
  const failRes = await sendAdminAccessRequestEmail({
    name: 'Applicant',
    mobile: '+919999900001',
    email: 'app@castpulse.test',
    orgName: 'Alpha Org',
  });
  assert.equal(failRes.success, false);
  assert.equal(failRes.errorType, 'AUTH_FAILED');

  // Restore mock transport
  setTestTransporter({
    verify: async () => true,
    sendMail: async (mail) => {
      sentEmails.push(mail);
      return { messageId: `<mock-${sentEmails.length}@castpulse.test>`, accepted: [mail.to] };
    },
  });
});

test('Integration: Request Access works via SMTP without breaking existing flow', async () => {
  sentEmails.length = 0;
  const res = await reqJson('/api/auth/request-access', {
    method: 'POST',
    body: {
      name: 'Access Tester',
      mobile: '+919999988888',
      email: 'access.tester@castpulse.test',
      orgName: 'Test Arena',
    },
  });
  assert.equal(res.status, 201);
  assert.equal(res.data.success, true);
  assert.equal(sentEmails.length, 1);
  assert.ok(sentEmails[0].subject.includes('New Access Request'));
  assert.ok(sentEmails[0].text.includes('Test Arena'));
});

test('Integration: Complete Forgot Password -> Reset Password -> Atomic Single-Use & Account Restrictions', async () => {
  const oldPass = 'OldPassword@123';
  const newPass = 'NewPassword@456';
  const hash = await bcrypt.hash(oldPass, 10);

  await execute(
    `INSERT INTO users (name, email, mobile, password_hash, role, is_active, access_start_date, access_expires_at, token_version)
     VALUES ('Active Org', 'active.org@castpulse.test', '+919000000001', ?, 'organizer', TRUE, DATE_SUB(NOW(), INTERVAL 1 DAY), DATE_ADD(NOW(), INTERVAL 30 DAY), 1)`,
    [hash]
  );
  await execute(
    `INSERT INTO users (name, email, mobile, password_hash, role, is_active, access_start_date, access_expires_at, token_version)
     VALUES ('Suspended Org', 'suspended.org@castpulse.test', '+919000000002', ?, 'organizer', FALSE, DATE_SUB(NOW(), INTERVAL 1 DAY), DATE_ADD(NOW(), INTERVAL 30 DAY), 1)`,
    [hash]
  );

  // 1. Unknown email -> generic 200, zero emails sent
  sentEmails.length = 0;
  const unknownRes = await reqJson('/api/auth/forgot-password', {
    method: 'POST',
    body: { email: 'nobody@castpulse.test' },
  });
  assert.equal(unknownRes.status, 200);
  assert.equal(sentEmails.length, 0);

  // 2. Suspended account -> generic 200, zero emails sent (no bypass!)
  const suspRes = await reqJson('/api/auth/forgot-password', {
    method: 'POST',
    body: { email: 'suspended.org@castpulse.test' },
  });
  assert.equal(suspRes.status, 200);
  assert.equal(sentEmails.length, 0);

  // 3. Eligible active account -> issue token 1, then re-issue token 2 (invalidating token 1!)
  const fp1 = await reqJson('/api/auth/forgot-password', {
    method: 'POST',
    headers: { Host: 'evil-spoofed-host.com' },
    body: { email: 'active.org@castpulse.test' },
  });
  assert.equal(fp1.status, 200);
  assert.equal(sentEmails.length, 1);
  const match1 = sentEmails[0].text.match(/https:\/\/studio\.castpulse\.test\/reset-password\/([a-f0-9]{64})/);
  assert.ok(match1, 'Reset link must use APP_URL and never spoofed Host or localhost');
  const token1 = match1[1];

  const fp2 = await reqJson('/api/auth/forgot-password', {
    method: 'POST',
    body: { email: 'active.org@castpulse.test' },
  });
  assert.equal(fp2.status, 200);
  assert.equal(sentEmails.length, 2);
  const token2 = sentEmails[1].text.match(/\/reset-password\/([a-f0-9]{64})/)[1];
  assert.notEqual(token1, token2);

  // Confirm DB stores hash, not raw token
  const dbUser = await queryOne('SELECT reset_token_hash FROM users WHERE email = ?', ['active.org@castpulse.test']);
  assert.notEqual(dbUser.reset_token_hash, token2);
  assert.equal(dbUser.reset_token_hash, crypto.createHash('sha256').update(token2).digest('hex'));

  // 4. Older token1 must now fail
  const oldTokRes = await reqJson('/api/auth/reset-password', {
    method: 'POST',
    body: { token: token1, newPassword: newPass, confirmPassword: newPass },
  });
  assert.equal(oldTokRes.status, 400);

  // 5. Password mismatch must fail
  const mismatchRes = await reqJson('/api/auth/reset-password', {
    method: 'POST',
    body: { token: token2, newPassword: newPass, confirmPassword: 'DifferentPassword1!' },
  });
  assert.equal(mismatchRes.status, 400);

  // 6. Concurrent reset attempts with token2 -> strictly ONE succeeds
  const [c1, c2] = await Promise.all([
    reqJson('/api/auth/reset-password', { method: 'POST', body: { token: token2, newPassword: newPass, confirmPassword: newPass } }),
    reqJson('/api/auth/reset-password', { method: 'POST', body: { token: token2, newPassword: newPass, confirmPassword: newPass } }),
  ]);
  const statuses = [c1.status, c2.status].sort();
  assert.deepEqual(statuses, [200, 400], 'Concurrent token consumption must be atomic single-use');

  // 7. Reused token2 must fail
  const reuseRes = await reqJson('/api/auth/reset-password', {
    method: 'POST',
    body: { token: token2, newPassword: newPass, confirmPassword: newPass },
  });
  assert.equal(reuseRes.status, 400);

  // 8. Old password fails; new password succeeds
  const oldLogin = await reqJson('/api/auth/login', {
    method: 'POST',
    body: { email: 'active.org@castpulse.test', password: oldPass },
  });
  assert.equal(oldLogin.status, 401);

  const newLogin = await reqJson('/api/auth/login', {
    method: 'POST',
    body: { email: 'active.org@castpulse.test', password: newPass },
  });
  assert.equal(newLogin.status, 200);
  assert.ok(newLogin.data.token);

  // 9. Expired token must fail
  const expRaw = crypto.randomBytes(32).toString('hex');
  const expHash = crypto.createHash('sha256').update(expRaw).digest('hex');
  await execute(
    'UPDATE users SET reset_token_hash = ?, reset_token_expires = DATE_SUB(NOW(), INTERVAL 5 MINUTE) WHERE email = ?',
    [expHash, 'active.org@castpulse.test']
  );
  const expRes = await reqJson('/api/auth/reset-password', {
    method: 'POST',
    body: { token: expRaw, newPassword: newPass, confirmPassword: newPass },
  });
  assert.equal(expRes.status, 400);
});

test('Integration: Rate limiter enforces HTTP 429 on repeated forgot-password bursts', async () => {
  let saw429 = false;
  for (let i = 0; i < 110; i++) {
    const r = await reqJson('/api/auth/forgot-password', {
      method: 'POST',
      body: { email: 'ratelimit@castpulse.test' },
    });
    if (r.status === 429) {
      saw429 = true;
      break;
    }
  }
  assert.equal(saw429, true, 'authLimiter must return 429 on excessive password recovery bursts');
});
