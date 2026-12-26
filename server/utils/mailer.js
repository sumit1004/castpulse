import { Resend } from 'resend';
import dotenv from 'dotenv';
import { escapeHtml } from './security.js';

dotenv.config();

const isProd = process.env.NODE_ENV === 'production';
const resendApiKey = process.env.RESEND_API_KEY;
const isConfigured = Boolean(
  resendApiKey &&
  resendApiKey !== 're_your_resend_api_key_here' &&
  resendApiKey.startsWith('re_')
);

const resend = isConfigured ? new Resend(resendApiKey) : null;

if (!resend) {
  console.warn(
    '[MAILER NOTICE] RESEND_API_KEY is not configured in .env. Transactional emails will not be delivered externally.'
  );
}

const DEFAULT_FROM = process.env.RESEND_FROM_EMAIL || 'CASTPULSE <onboarding@resend.dev>';
const DEFAULT_CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

/**
 * 1. Admin Access Request Alert Email
 */
export async function sendAdminAccessRequestEmail({ name, mobile, email, orgName }) {
  const adminEmail = process.env.ADMIN_NOTIFY_EMAIL || process.env.ADMIN_EMAIL || 'admin@castpulse.com';
  const adminUrl = `${DEFAULT_CLIENT_URL}/admin`;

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

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #090a0f; color: #f1f5f9; padding: 24px; margin: 0; }
          .container { max-width: 580px; margin: 0 auto; background: #111420; border: 1px solid #232938; border-radius: 12px; padding: 32px; box-shadow: 0 10px 30px rgba(0,0,0,0.5); }
          .badge { display: inline-block; background: #ffd000; color: #0b0e14; font-size: 11px; font-weight: 800; padding: 4px 10px; border-radius: 4px; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 16px; }
          h2 { margin: 0 0 16px; color: #ffffff; font-size: 22px; font-weight: 800; }
          .desc { color: #94a3b8; font-size: 14px; line-height: 1.5; margin-bottom: 20px; }
          .field-box { background: #181d2a; border: 1px solid #283144; border-radius: 8px; padding: 16px; margin: 20px 0; }
          .field-row { display: flex; justify-content: space-between; align-items: center; padding: 10px 0; border-bottom: 1px solid #222b3d; }
          .field-row:last-child { border-bottom: none; }
          .label { color: #94a3b8; font-size: 13px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; }
          .value { color: #f8fafc; font-size: 14px; font-weight: 700; }
          .wa-btn { display: inline-flex; align-items: center; gap: 4px; background: #10b981; color: #ffffff; text-decoration: none; font-size: 12px; font-weight: 700; padding: 4px 10px; border-radius: 4px; }
          .admin-btn { display: inline-block; background: #ffd000; color: #090a0f; text-decoration: none; font-weight: 900; font-size: 14px; padding: 12px 28px; border-radius: 6px; margin-top: 18px; text-transform: uppercase; letter-spacing: 1px; }
          .footer { margin-top: 28px; font-size: 12px; color: #64748b; text-align: center; border-top: 1px solid #1c2233; padding-top: 16px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="badge">Super Admin Alert</div>
          <h2>New Studio Access Request</h2>
          <p class="desc">An applicant has requested access to the CASTPULSE production platform.</p>

          <div class="field-box">
            <div class="field-row">
              <span class="label">Full Name</span>
              <span class="value">${safeName}</span>
            </div>
            <div class="field-row">
              <span class="label">Email Address</span>
              <span class="value"><a href="mailto:${safeEmail}" style="color: #38bdf8; text-decoration: none;">${safeEmail}</a></span>
            </div>
            <div class="field-row">
              <span class="label">Mobile Number</span>
              <span class="value">
                <a href="${safeWaUrl}" target="_blank" rel="noopener noreferrer" class="wa-btn">Chat on WhatsApp</a>
                &nbsp;${safeMobile}
              </span>
            </div>
            <div class="field-row">
              <span class="label">Organization / Channel</span>
              <span class="value">${safeOrg}</span>
            </div>
          </div>

          <a href="${safeAdminUrl}" class="admin-btn">Open Super Admin Panel</a>
          <div class="footer">CASTPULSE &bull; Resend Transactional Engine</div>
        </div>
      </body>
    </html>
  `;

  if (!resend) {
    if (!isProd) {
      console.log('\n================== [SIMULATED RESEND EMAIL: ADMIN ALERT] ==================');
      console.log(`To:      ${adminEmail}`);
      console.log(`Subject: ${subject}`);
      console.log('===========================================================================\n');
    }
    return { success: true, simulated: true };
  }

  try {
    const { data, error } = await resend.emails.send({
      from: DEFAULT_FROM,
      to: adminEmail,
      subject,
      html,
    });

    if (error) {
      console.error('[RESEND ERROR] Admin request alert failed:', error.message || error);
      return { success: false, error };
    }

    console.log(`[RESEND] Admin access request alert delivered. ID: ${data?.id}`);
    return { success: true, data };
  } catch (err) {
    console.error('[RESEND EXCEPTION] Failed to send admin alert:', err.message);
    return { success: false, error: err.message };
  }
}

// Backward-compatible alias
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
  const url = loginUrl || `${DEFAULT_CLIENT_URL}/login`;
  const validFrom = startDate || accessStartDate || new Date().toISOString().split('T')[0];
  const validUntil = expiresAt || accessExpiresAt || '30 Days';

  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(email);
  const safePassword = escapeHtml(password);
  const safeUrl = escapeHtml(url);
  const safeValidFrom = escapeHtml(validFrom);
  const safeValidUntil = escapeHtml(validUntil);

  const subject = 'Your CASTPULSE Esports Broadcast Studio Access is Active!';

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #090a0f; color: #f1f5f9; padding: 24px; margin: 0; }
          .container { max-width: 600px; margin: 0 auto; background: #111420; border: 1px solid #232938; border-radius: 12px; padding: 36px; box-shadow: 0 10px 30px rgba(0,0,0,0.5); }
          .logo-bar { font-size: 20px; font-weight: 900; color: #ffd000; letter-spacing: 2px; text-transform: uppercase; margin-bottom: 24px; border-bottom: 1px solid #222938; padding-bottom: 16px; }
          h2 { margin: 0 0 12px; color: #ffffff; font-size: 24px; font-weight: 800; }
          p { color: #cbd5e1; font-size: 15px; line-height: 1.6; margin: 0 0 18px; }
          .creds-box { background: #171c2b; border: 1px solid #ffd000; border-radius: 8px; padding: 20px; margin: 24px 0; }
          .cred-row { display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid #242d42; }
          .cred-row:last-child { border-bottom: none; }
          .label { color: #94a3b8; font-size: 13px; font-weight: 600; text-transform: uppercase; }
          .value { color: #ffd000; font-family: monospace; font-size: 15px; font-weight: 800; }
          .date-val { color: #f8fafc; font-size: 14px; font-weight: 700; }
          .btn { display: inline-block; background: #ffd000; color: #090a0f; text-decoration: none; font-weight: 900; font-size: 15px; padding: 14px 32px; border-radius: 6px; text-transform: uppercase; letter-spacing: 1px; margin-top: 14px; }
          .note { background: rgba(56, 189, 248, 0.1); border-left: 4px solid #38bdf8; padding: 12px 16px; margin-top: 24px; font-size: 13px; color: #bae6fd; border-radius: 0 6px 6px 0; }
          .footer { margin-top: 32px; font-size: 12px; color: #64748b; text-align: center; border-top: 1px solid #1c2233; padding-top: 20px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="logo-bar">CASTPULSE &bull; ESPORTS BROADCAST ENGINE</div>
          <h2>Welcome, ${safeName}!</h2>
          <p>Your operator account has been approved and your CASTPULSE esports production studio access is now active.</p>

          <div class="creds-box">
            <div class="cred-row">
              <span class="label">Login Portal URL</span>
              <span class="date-val"><a href="${safeUrl}" style="color: #38bdf8; text-decoration: none;">${safeUrl}</a></span>
            </div>
            <div class="cred-row">
              <span class="label">Login Email</span>
              <span class="value">${safeEmail}</span>
            </div>
            <div class="cred-row">
              <span class="label">Temporary Password</span>
              <span class="value">${safePassword}</span>
            </div>
            <div class="cred-row">
              <span class="label">Access Valid From</span>
              <span class="date-val">${safeValidFrom}</span>
            </div>
            <div class="cred-row">
              <span class="label">Access Expires On</span>
              <span class="date-val">${safeValidUntil}</span>
            </div>
          </div>

          <a href="${safeUrl}" class="btn">Login to CASTPULSE Studio</a>

          <div class="note">
            <strong>Security Reminder:</strong> Please update your password immediately after your initial login by visiting <em>Settings &rarr; Account Security</em>.
          </div>

          <div class="footer">
            CASTPULSE Production Engine &bull; Resend Email Infrastructure<br>
            Need assistance? Reach out to support directly via WhatsApp or email.
          </div>
        </div>
      </body>
    </html>
  `;

  if (!resend) {
    if (!isProd) {
      console.log('\n================== [SIMULATED RESEND EMAIL: USER WELCOME] ==================');
      console.log(`To:      ${email}`);
      console.log(`Subject: ${subject}`);
      console.log(`Window:  From=${validFrom}, Until=${validUntil} [password redacted]`);
      console.log('============================================================================\n');
    }
    return { success: true, simulated: true };
  }

  try {
    const { data, error } = await resend.emails.send({
      from: DEFAULT_FROM,
      to: email,
      subject,
      html,
    });

    if (error) {
      console.error('[RESEND ERROR] User credentials welcome email failed:', error.message || error);
      return { success: false, error };
    }

    console.log(`[RESEND] User credentials welcome email delivered. ID: ${data?.id}`);
    return { success: true, data };
  } catch (err) {
    console.error('[RESEND EXCEPTION] Failed to send user welcome credentials:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * 3. Password Reset Link Email
 */
export async function sendPasswordResetEmail({ name, email, resetUrl }) {
  const subject = 'Reset Your CASTPULSE Broadcast Studio Password';

  // Only log debug link in non-production environments; never leak tokens to production logs
  if (!isProd) {
    console.log('\n================== [DEV PASSWORD RESET NOTICE] ==================');
    console.log(`To:             ${email}`);
    console.log(`Recipient Name: ${name || 'Operator'}`);
    console.log('=================================================================\n');
  }

  const safeName = escapeHtml(name || 'Operator');
  const safeResetUrl = escapeHtml(resetUrl);

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #090a0f; color: #f1f5f9; padding: 24px; margin: 0; }
          .container { max-width: 540px; margin: 0 auto; background: #111420; border: 1px solid #232938; border-radius: 12px; padding: 32px; box-shadow: 0 10px 30px rgba(0,0,0,0.5); }
          .badge { display: inline-block; background: #ef4444; color: #ffffff; font-size: 11px; font-weight: 800; padding: 4px 10px; border-radius: 4px; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 16px; }
          h2 { margin: 0 0 14px; color: #ffffff; font-size: 22px; font-weight: 800; }
          p { color: #cbd5e1; font-size: 14px; line-height: 1.6; margin: 0 0 16px; }
          .btn { display: inline-block; background: #ffd000; color: #090a0f; text-decoration: none; font-weight: 900; font-size: 14px; padding: 13px 30px; border-radius: 6px; text-transform: uppercase; letter-spacing: 1px; margin: 16px 0; }
          .link-box { word-break: break-all; font-family: monospace; font-size: 12px; color: #94a3b8; background: #181d2a; padding: 12px; border-radius: 6px; border: 1px solid #283144; }
          .footer { margin-top: 28px; font-size: 12px; color: #64748b; text-align: center; border-top: 1px solid #1c2233; padding-top: 16px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="badge">Security Alert</div>
          <h2>Reset Your Password</h2>
          <p>Hello <strong>${safeName}</strong>,</p>
          <p>A request was received to reset your CASTPULSE password. Click the secure button below to set a new password. This link is valid for <strong>15 minutes</strong> only.</p>

          <a href="${safeResetUrl}" class="btn">Reset Password</a>

          <p style="font-size: 13px; color: #94a3b8; margin-top: 20px;">Or copy and paste this URL directly into your browser:</p>
          <div class="link-box">${safeResetUrl}</div>

          <p style="font-size: 13px; color: #64748b; margin-top: 20px;">If you didn't request a password reset, you can safely ignore this email. Your account remains secure.</p>

          <div class="footer">CASTPULSE &bull; Resend Security Delivery</div>
        </div>
      </body>
    </html>
  `;

  if (!resend) {
    return { success: true, simulated: true };
  }

  try {
    const { data, error } = await resend.emails.send({
      from: DEFAULT_FROM,
      to: email,
      subject,
      html,
    });

    if (error) {
      console.error('[RESEND ERROR] Password reset email failed:', error.message || error);
      return { success: false, error };
    }

    console.log(`[RESEND SUCCESS] Password reset email delivered. ID: ${data?.id}`);
    return { success: true, data };
  } catch (err) {
    console.error('[RESEND EXCEPTION] Failed to send password reset:', err.message);
    return { success: false, error: err.message };
  }
}
