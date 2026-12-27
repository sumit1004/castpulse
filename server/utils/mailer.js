import nodemailer from 'nodemailer';
import dotenv from 'dotenv';
import { escapeHtml } from './security.js';
import { logger } from './logger.js';

dotenv.config();

let cachedTransporter = null;
let cachedConfigKey = null;
let testTransportOverride = null;

function parseSmtpConfig(env = process.env) {
  const host = (env.SMTP_HOST || '').trim();
  const portRaw = parseInt(env.SMTP_PORT || '587', 10);
  const port = Number.isInteger(portRaw) && portRaw > 0 && portRaw <= 65535 ? portRaw : 587;
  const secure =
    env.SMTP_SECURE !== undefined
      ? String(env.SMTP_SECURE).trim().toLowerCase() === 'true'
      : port === 465;
  const user = (env.SMTP_USER || '').trim();
  const pass = env.SMTP_PASS || '';
  const fromEmail = (env.SMTP_FROM_EMAIL || user || 'noreply@castpulse.com').trim();
  const fromName = (env.SMTP_FROM_NAME || 'CastPulse').trim().replace(/[\r\n<>"]/g, '') || 'CastPulse';

  const isConfigured = Boolean(
    host &&
      user &&
      pass &&
      !host.includes('your_smtp') &&
      !user.includes('your_smtp') &&
      !pass.includes('your_smtp')
  );

  return {
    host,
    port,
    secure,
    user,
    pass,
    fromEmail,
    fromName,
    fromHeader: `"${fromName}" <${fromEmail}>`,
    isConfigured,
  };
}

export function getPublicAppUrl(env = process.env) {
  const raw = (env.APP_URL || env.CLIENT_URL || 'http://localhost:5173').trim();
  return raw.replace(/\/+$/, '');
}

export function classifySmtpError(err) {
  if (!err) return 'DELIVERY_FAILED';
  const code = String(err.code || '').toUpperCase();
  const responseCode = Number(err.responseCode || 0);
  const msg = String(err.message || '').toLowerCase();

  if (code === 'INVALID_CONFIG' || msg.includes('not configured')) return 'INVALID_CONFIG';
  if (code === 'EAUTH' || responseCode === 535 || responseCode === 534 || msg.includes('authentication') || msg.includes('invalid login')) {
    return 'AUTH_FAILED';
  }
  if (code === 'ETIMEDOUT' || code === 'ESOCKET' || msg.includes('timeout')) {
    return 'CONNECTION_TIMEOUT';
  }
  if (code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'ECONNRESET' || responseCode === 421) {
    return 'CONNECTION_REJECTED';
  }
  if (responseCode >= 550 && (msg.includes('sender') || msg.includes('mail from'))) {
    return 'SENDER_REJECTED';
  }
  if (responseCode >= 550 || code === 'EENVELOPE' || msg.includes('recipient')) {
    return 'RECIPIENT_REJECTED';
  }
  return 'DELIVERY_FAILED';
}

export function setTestTransporter(transport) {
  testTransportOverride = transport || null;
}

export function resetTransporterForTests() {
  testTransportOverride = null;
  cachedTransporter = null;
  cachedConfigKey = null;
}

export function getSmtpTransporter() {
  if (testTransportOverride) return testTransportOverride;

  const cfg = parseSmtpConfig();
  if (!cfg.isConfigured) return null;

  const key = `${cfg.host}:${cfg.port}:${cfg.secure}:${cfg.user}:${cfg.fromEmail}`;
  if (cachedTransporter && cachedConfigKey === key) {
    return cachedTransporter;
  }

  cachedTransporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    requireTLS: !cfg.secure && cfg.port === 587,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
    tls: {
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2',
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
  cachedConfigKey = key;
  return cachedTransporter;
}

export async function verifySmtpConfiguration() {
  const cfg = parseSmtpConfig();
  if (!cfg.isConfigured && !testTransportOverride) {
    return { ok: false, errorType: 'INVALID_CONFIG', message: 'SMTP environment variables are not configured.' };
  }
  const transporter = getSmtpTransporter();
  try {
    if (typeof transporter.verify === 'function') {
      await transporter.verify();
    }
    return { ok: true, host: cfg.host, port: cfg.port, secure: cfg.secure, from: cfg.fromHeader };
  } catch (err) {
    const errorType = classifySmtpError(err);
    logger.error('SMTP_VERIFY_FAILED', { errorType, message: err.message });
    return { ok: false, errorType, message: err.message };
  }
}

async function dispatchSmtpMail({ to, subject, html, text, category }) {
  const cfg = parseSmtpConfig();
  const transporter = getSmtpTransporter();

  if (!transporter) {
    logger.warn('SMTP_NOT_CONFIGURED', { category, message: 'SMTP credentials missing; email not dispatched.' });
    return {
      success: false,
      simulated: process.env.NODE_ENV !== 'production',
      errorType: 'INVALID_CONFIG',
      error: 'SMTP transport is not configured.',
    };
  }

  try {
    const info = await transporter.sendMail({
      from: cfg.fromHeader,
      to,
      subject,
      html,
      text,
    });
    logger.info('SMTP_MAIL_ACCEPTED', {
      category,
      messageId: info?.messageId || null,
      acceptedCount: Array.isArray(info?.accepted) ? info.accepted.length : 1,
    });
    return { success: true, data: { messageId: info?.messageId || null } };
  } catch (err) {
    const errorType = classifySmtpError(err);
    logger.error('SMTP_MAIL_FAILED', {
      category,
      errorType,
      code: err.code || null,
      responseCode: err.responseCode || null,
      message: err.message,
    });
    return { success: false, errorType, error: err.message };
  }
}

function wrapEmailLayout({ badge, badgeBg = '#ffd000', badgeColor = '#090b10', heading, bodyHtml, footerNote }) {
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
  </head>
  <body style="margin:0;padding:20px 12px;background-color:#090b10;color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:580px;margin:0 auto;background-color:#111622;border:1px solid #232a3b;border-radius:8px;">
      <tr>
        <td style="padding:28px 24px;">
          <div style="font-size:15px;font-weight:900;letter-spacing:2px;color:#ffd000;text-transform:uppercase;margin-bottom:16px;border-bottom:1px solid #1e2536;padding-bottom:12px;">
            CASTPULSE
          </div>
          <span style="display:inline-block;background-color:${badgeBg};color:${badgeColor};font-size:11px;font-weight:800;padding:4px 10px;border-radius:4px;text-transform:uppercase;letter-spacing:1px;margin-bottom:14px;">
            ${escapeHtml(badge)}
          </span>
          <h1 style="margin:0 0 14px;color:#ffffff;font-size:22px;font-weight:800;line-height:1.25;">
            ${escapeHtml(heading)}
          </h1>
          ${bodyHtml}
          <div style="margin-top:26px;padding-top:16px;border-top:1px solid #1e2536;font-size:12px;color:#64748b;text-align:center;">
            ${escapeHtml(footerNote || 'CastPulse Esports Broadcast Platform')}
          </div>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/**
 * 1. Admin Access Request Alert Email
 */
export async function sendAdminAccessRequestEmail({ name, mobile, email, orgName }) {
  const adminEmail = process.env.ADMIN_NOTIFY_EMAIL || process.env.ADMIN_EMAIL || 'admin@castpulse.com';
  const adminUrl = `${getPublicAppUrl()}/admin`;

  const cleanPhone = (mobile || '').replace(/[^0-9]/g, '');
  const waUrl = cleanPhone
    ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(`Hello ${name}, regarding your CASTPULSE access application:`)}`
    : `tel:${encodeURIComponent(mobile || '')}`;

  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(email);
  const safeMobile = escapeHtml(mobile);
  const safeOrg = escapeHtml(orgName || 'Individual Organizer');
  const safeAdminUrl = escapeHtml(adminUrl);
  const safeWaUrl = escapeHtml(waUrl);

  const subject = `[CASTPULSE] New Access Request: ${String(name || '').replace(/[\r\n]/g, '')} (${String(orgName || 'Individual').replace(/[\r\n]/g, '')})`;

  const html = wrapEmailLayout({
    badge: 'Super Admin Alert',
    heading: 'New Studio Access Request',
    bodyHtml: `
      <p style="margin:0 0 18px;color:#cbd5e1;font-size:14px;line-height:1.6;">
        An applicant has requested access to the CastPulse broadcast production platform.
      </p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#171d2c;border:1px solid #263044;border-radius:6px;margin-bottom:20px;">
        <tr><td style="padding:10px 14px;border-bottom:1px solid #222b3d;color:#94a3b8;font-size:12px;font-weight:700;">FULL NAME</td><td style="padding:10px 14px;border-bottom:1px solid #222b3d;color:#ffffff;font-size:14px;font-weight:700;text-align:right;">${safeName}</td></tr>
        <tr><td style="padding:10px 14px;border-bottom:1px solid #222b3d;color:#94a3b8;font-size:12px;font-weight:700;">EMAIL</td><td style="padding:10px 14px;border-bottom:1px solid #222b3d;color:#38bdf8;font-size:14px;font-weight:700;text-align:right;">${safeEmail}</td></tr>
        <tr><td style="padding:10px 14px;border-bottom:1px solid #222b3d;color:#94a3b8;font-size:12px;font-weight:700;">MOBILE</td><td style="padding:10px 14px;border-bottom:1px solid #222b3d;color:#ffffff;font-size:14px;font-weight:700;text-align:right;"><a href="${safeWaUrl}" style="color:#34d399;text-decoration:none;">WhatsApp</a> &bull; ${safeMobile}</td></tr>
        <tr><td style="padding:10px 14px;color:#94a3b8;font-size:12px;font-weight:700;">ORGANIZATION</td><td style="padding:10px 14px;color:#ffffff;font-size:14px;font-weight:700;text-align:right;">${safeOrg}</td></tr>
      </table>
      <a href="${safeAdminUrl}" style="display:inline-block;background-color:#ffd000;color:#090b10;text-decoration:none;font-weight:800;font-size:14px;padding:12px 24px;border-radius:6px;">
        Open Super Admin Panel
      </a>
    `,
    footerNote: 'CastPulse Admin Notification • SMTP Delivery',
  });

  const text = [
    'CASTPULSE — New Studio Access Request',
    `Name: ${name}`,
    `Email: ${email}`,
    `Mobile: ${mobile}`,
    `Organization: ${orgName || 'Individual Organizer'}`,
    `Review in Admin Panel: ${adminUrl}`,
  ].join('\n');

  return dispatchSmtpMail({ to: adminEmail, subject, html, text, category: 'admin_access_request' });
}

export const sendAdminNewRequestEmail = sendAdminAccessRequestEmail;

/**
 * 2. User Access Granted Welcome Credentials Email
 */
export async function sendUserAccessGrantedEmail({
  name,
  email,
  password,
  startDate,
  expiresAt,
  accessStartDate,
  accessExpiresAt,
  loginUrl,
}) {
  const url = loginUrl || `${getPublicAppUrl()}/login`;
  const validFrom = startDate || accessStartDate || new Date().toISOString().split('T')[0];
  const validUntil = expiresAt || accessExpiresAt || '30 Days';

  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(email);
  const safePassword = escapeHtml(password);
  const safeUrl = escapeHtml(url);
  const safeValidFrom = escapeHtml(validFrom);
  const safeValidUntil = escapeHtml(validUntil);

  const subject = 'Your CASTPULSE Broadcast Studio Access is Active';

  const html = wrapEmailLayout({
    badge: 'Access Approved',
    heading: `Welcome, ${name || 'Operator'}`,
    bodyHtml: `
      <p style="margin:0 0 18px;color:#cbd5e1;font-size:14px;line-height:1.6;">
        Your CastPulse broadcast studio account has been approved and activated.
      </p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#171d2c;border:1px solid #ffd000;border-radius:6px;margin-bottom:20px;">
        <tr><td style="padding:10px 14px;border-bottom:1px solid #222b3d;color:#94a3b8;font-size:12px;font-weight:700;">PORTAL URL</td><td style="padding:10px 14px;border-bottom:1px solid #222b3d;text-align:right;"><a href="${safeUrl}" style="color:#38bdf8;font-size:13px;text-decoration:none;">${safeUrl}</a></td></tr>
        <tr><td style="padding:10px 14px;border-bottom:1px solid #222b3d;color:#94a3b8;font-size:12px;font-weight:700;">LOGIN EMAIL</td><td style="padding:10px 14px;border-bottom:1px solid #222b3d;color:#ffd000;font-family:monospace;font-size:13px;font-weight:800;text-align:right;">${safeEmail}</td></tr>
        <tr><td style="padding:10px 14px;border-bottom:1px solid #222b3d;color:#94a3b8;font-size:12px;font-weight:700;">TEMPORARY PASSWORD</td><td style="padding:10px 14px;border-bottom:1px solid #222b3d;color:#ffd000;font-family:monospace;font-size:13px;font-weight:800;text-align:right;">${safePassword}</td></tr>
        <tr><td style="padding:10px 14px;border-bottom:1px solid #222b3d;color:#94a3b8;font-size:12px;font-weight:700;">VALID FROM</td><td style="padding:10px 14px;border-bottom:1px solid #222b3d;color:#ffffff;font-size:13px;text-align:right;">${safeValidFrom}</td></tr>
        <tr><td style="padding:10px 14px;color:#94a3b8;font-size:12px;font-weight:700;">EXPIRES ON</td><td style="padding:10px 14px;color:#ffffff;font-size:13px;text-align:right;">${safeValidUntil}</td></tr>
      </table>
      <a href="${safeUrl}" style="display:inline-block;background-color:#ffd000;color:#090b10;text-decoration:none;font-weight:800;font-size:14px;padding:12px 24px;border-radius:6px;">
        Login to Studio
      </a>
      <p style="margin:18px 0 0;color:#94a3b8;font-size:13px;line-height:1.5;">
        Security Reminder: Please update your temporary password immediately after signing in.
      </p>
    `,
    footerNote: 'CastPulse Account Onboarding • SMTP Delivery',
  });

  const text = [
    `Welcome to CASTPULSE, ${name || 'Operator'}!`,
    `Portal URL: ${url}`,
    `Email: ${email}`,
    `Temporary Password: ${password}`,
    `Valid From: ${validFrom}`,
    `Expires On: ${validUntil}`,
    'Please update your password after your first login.',
  ].join('\n');

  return dispatchSmtpMail({ to: email, subject, html, text, category: 'user_welcome' });
}

/**
 * 3. Password Reset Link Email
 */
export async function sendPasswordResetEmail({ name, email, resetUrl, expiresMinutes = 30 }) {
  const subject = 'Reset Your CASTPULSE Studio Password';
  const safeName = escapeHtml(name || 'Operator');
  const safeResetUrl = escapeHtml(resetUrl);
  const mins = Number(expiresMinutes) || 30;

  const html = wrapEmailLayout({
    badge: 'Password Recovery',
    badgeBg: '#ef4444',
    badgeColor: '#ffffff',
    heading: 'Reset Your Password',
    bodyHtml: `
      <p style="margin:0 0 14px;color:#cbd5e1;font-size:14px;line-height:1.6;">
        Hello <strong style="color:#ffffff;">${safeName}</strong>,
      </p>
      <p style="margin:0 0 20px;color:#cbd5e1;font-size:14px;line-height:1.6;">
        We received a request to reset your CastPulse account password. Click the button below to choose a new password. This single-use link expires in <strong style="color:#ffd000;">${mins} minutes</strong>.
      </p>
      <a href="${safeResetUrl}" style="display:inline-block;background-color:#ffd000;color:#090b10;text-decoration:none;font-weight:800;font-size:14px;padding:13px 26px;border-radius:6px;margin-bottom:20px;">
        Reset Password
      </a>
      <p style="margin:0 0 8px;color:#94a3b8;font-size:12px;">
        If the button does not work, copy and paste this link into your browser:
      </p>
      <div style="word-break:break-all;font-family:monospace;font-size:12px;color:#94a3b8;background-color:#171d2c;padding:12px;border-radius:6px;border:1px solid #263044;margin-bottom:18px;">
        ${safeResetUrl}
      </div>
      <p style="margin:0;color:#64748b;font-size:12px;line-height:1.5;">
        Security Notice: If you did not request a password reset, you can safely ignore this email. Your existing password remains unchanged.
      </p>
    `,
    footerNote: 'CastPulse Security • Single-Use Password Recovery',
  });

  const text = [
    `Hello ${name || 'Operator'},`,
    '',
    'We received a request to reset your CastPulse account password.',
    `Use this single-use link within ${mins} minutes to set a new password:`,
    resetUrl,
    '',
    'If you did not request this reset, you can safely ignore this email.',
  ].join('\n');

  return dispatchSmtpMail({ to: email, subject, html, text, category: 'password_reset' });
}

/**
 * 4. Password Reset Confirmation Email
 */
export async function sendPasswordResetConfirmationEmail({ name, email }) {
  const loginUrl = `${getPublicAppUrl()}/login`;
  const subject = 'Your CASTPULSE Password Was Updated';
  const safeName = escapeHtml(name || 'Operator');
  const safeLoginUrl = escapeHtml(loginUrl);

  const html = wrapEmailLayout({
    badge: 'Security Confirmation',
    badgeBg: '#10b981',
    badgeColor: '#052e16',
    heading: 'Password Successfully Updated',
    bodyHtml: `
      <p style="margin:0 0 14px;color:#cbd5e1;font-size:14px;line-height:1.6;">
        Hello <strong style="color:#ffffff;">${safeName}</strong>,
      </p>
      <p style="margin:0 0 20px;color:#cbd5e1;font-size:14px;line-height:1.6;">
        Your CastPulse account password was just updated, and any previous active sessions have been signed out for your security.
      </p>
      <a href="${safeLoginUrl}" style="display:inline-block;background-color:#ffd000;color:#090b10;text-decoration:none;font-weight:800;font-size:14px;padding:12px 24px;border-radius:6px;margin-bottom:16px;">
        Sign In to CastPulse
      </a>
      <p style="margin:0;color:#64748b;font-size:12px;line-height:1.5;">
        If you did not make this change, contact your CastPulse administrator immediately.
      </p>
    `,
    footerNote: 'CastPulse Security • Account Protection',
  });

  const text = [
    `Hello ${name || 'Operator'},`,
    'Your CastPulse account password was updated and previous active sessions were invalidated.',
    `Sign in at: ${loginUrl}`,
    'If you did not authorize this change, contact your administrator immediately.',
  ].join('\n');

  return dispatchSmtpMail({ to: email, subject, html, text, category: 'password_reset_confirmation' });
}
