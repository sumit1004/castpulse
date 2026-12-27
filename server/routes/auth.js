import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { queryOne, execute, withTransaction } from '../db.js';
import { authenticateToken, generateToken } from '../middleware/auth.js';
import { authLimiter, requestAccessLimiter } from '../middleware/rateLimit.js';
import {
  sendAdminAccessRequestEmail,
  sendPasswordResetEmail,
  sendPasswordResetConfirmationEmail,
  getPublicAppUrl,
} from '../utils/mailer.js';
import { logger } from '../utils/logger.js';
import { disconnectUserSockets } from '../socket.js';

const router = express.Router();

/**
 * POST /api/auth/request-access
 * Submit an application for broadcast studio access
 */
router.post('/request-access', requestAccessLimiter, async (req, res) => {
  try {
    const { name, mobile, email, orgName } = req.body;

    if (!name || !mobile || !email) {
      return res.status(400).json({ error: 'Full name, mobile number, and email address are required' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanMobile = mobile.trim();
    const cleanName = name.trim();
    const cleanOrg = (orgName || '').trim().slice(0, 120);

    // Basic email format check
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please provide a valid email address' });
    }

    // Check if client is already registered and active
    const existingUser = await queryOne('SELECT id, is_active FROM users WHERE email = ?', [cleanEmail]);
    if (existingUser && existingUser.is_active) {
      return res.status(400).json({
        error: 'An active account already exists with this email address. Please proceed to login.',
      });
    }

    // Store request in access_requests
    const result = await execute(
      'INSERT INTO access_requests (name, mobile, email, org_name, status) VALUES (?, ?, ?, ?, "pending")',
      [cleanName, cleanMobile, cleanEmail, cleanOrg]
    );

    // Notify Super Admin asynchronously
    try {
      await sendAdminAccessRequestEmail({
        name: cleanName,
        mobile: cleanMobile,
        email: cleanEmail,
        orgName: cleanOrg,
      });
    } catch (mailErr) {
      console.error('Failed to dispatch admin notification email:', mailErr.message);
    }

    res.status(201).json({
      success: true,
      message: 'Request Received! Our team will contact you on WhatsApp/Email shortly to activate your broadcast studio access.',
    });
  } catch (error) {
    console.error('Request access error:', error);
    res.status(500).json({ error: 'Failed to submit access request. Please try again later.' });
  }
});

/**
 * POST /api/auth/login
 * Unified Login for Organizers, Super Admins, and Production Crew Members
 */
router.post('/login', authLimiter, async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const user = await queryOne('SELECT * FROM users WHERE LOWER(email) = ?', [cleanEmail]);

    if (!user) {
      // Check team_members table for crew operators
      const member = await queryOne('SELECT * FROM team_members WHERE LOWER(email) = ?', [cleanEmail]);
      if (!member) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      const validMemberPassword = await bcrypt.compare(password, member.password_hash);
      if (!validMemberPassword) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      if (!member.is_active) {
        return res.status(403).json({
          code: 'ACCOUNT_DEACTIVATED',
          error: 'Your operator account has been deactivated. Please contact your organization administrator.',
        });
      }

      // Check parent owner status and access validity
      const owner = await queryOne(
        'SELECT id, role, is_active, access_start_date, access_expires_at FROM users WHERE id = ?',
        [member.owner_user_id]
      );

      if (!owner || !owner.is_active) {
        return res.status(403).json({
          code: 'ACCOUNT_DEACTIVATED',
          error: 'The studio account for this organization is currently deactivated.',
        });
      }

      const now = new Date();
      if (owner.access_start_date && new Date(owner.access_start_date) > now) {
        return res.status(403).json({
          code: 'ACCESS_SCHEDULED',
          error: `Studio access for this organization is scheduled to begin on ${new Date(owner.access_start_date).toLocaleDateString()}.`,
        });
      }
      if (owner.access_expires_at && new Date(owner.access_expires_at) < now) {
        return res.status(403).json({
          code: 'ACCESS_EXPIRED',
          error: 'The production studio subscription for this organization has expired. Contact your administrator.',
        });
      }

      const permissions = {
        can_update_kills: Boolean(member.can_update_kills),
        can_manage_players: Boolean(member.can_manage_players),
        can_manage_overlay: Boolean(member.can_manage_overlay),
      };

      const slotAssignment = {
        start: member.assigned_slot_start ? Number(member.assigned_slot_start) : null,
        end: member.assigned_slot_end ? Number(member.assigned_slot_end) : null,
        enforceLock: Boolean(member.enforce_slot_lock),
      };

      const token = generateToken({
        id: member.id,
        role: 'crew_member',
        owner_user_id: member.owner_user_id,
        permissions,
        token_version: member.token_version,
      });

      return res.json({
        token,
        user: {
          id: member.id,
          name: member.name,
          email: member.email,
          role: 'crew_member',
          ownerUserId: member.owner_user_id,
          permissions,
          slotAssignment,
          isSuperAdmin: false,
        },
      });
    }

    // Regular organizer or super_admin from users table
    const validPassword = await bcrypt.compare(password, user.password_hash);
    if (!validPassword) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    // Active status verification
    if (!user.is_active) {
      return res.status(403).json({
        code: 'ACCOUNT_DEACTIVATED',
        error: 'Your account has been deactivated. Please contact support.',
      });
    }

    // Expiry check ONLY for organizers (Super Admin is never expired or blocked by date checks)
    if (user.role === 'organizer') {
      const now = new Date();
      if (user.access_start_date && new Date(user.access_start_date) > now) {
        return res.status(403).json({
          code: 'ACCESS_SCHEDULED',
          error: `Your studio access is scheduled to begin on ${new Date(user.access_start_date).toLocaleDateString()}.`,
        });
      }
      if (user.access_expires_at && new Date(user.access_expires_at) < now) {
        return res.status(403).json({
          code: 'ACCESS_EXPIRED',
          error: 'Your studio access has expired. Please contact an administrator to renew.',
        });
      }
    }

    const permissions = {
      can_update_kills: true,
      can_manage_players: true,
      can_manage_overlay: true,
    };

    const token = generateToken({
      ...user,
      permissions,
    });

    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        mobile: user.mobile,
        role: user.role,
        access_start_date: user.access_start_date,
        access_expires_at: user.access_expires_at,
        permissions,
        isSuperAdmin: user.role === 'super_admin',
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Login failed' });
  }
});

/**
 * GET /api/auth/me
 * Retrieve current authenticated session
 */
router.get('/me', authenticateToken, async (req, res) => {
  if (req.user.role === 'crew_member') {
    return res.json({
      id: req.user.id,
      name: req.user.name,
      email: req.user.email,
      role: 'crew_member',
      ownerUserId: req.user.owner_user_id,
      permissions: req.user.permissions,
      slotAssignment: req.user.slotAssignment || { start: null, end: null, enforceLock: false },
      isSuperAdmin: false,
    });
  }

  const { id, name, email, mobile, role, access_start_date, access_expires_at } = req.user;
  res.json({
    id,
    name,
    email,
    mobile,
    role,
    access_start_date,
    access_expires_at,
    permissions: req.user.permissions || {
      can_update_kills: true,
      can_manage_players: true,
      can_manage_overlay: true,
    },
    isSuperAdmin: role === 'super_admin',
  });
});

/**
 * Helper: verify account is active & within organizer access window
 */
function isAccountEligibleForRecovery(user) {
  if (!user || !user.is_active) return false;
  if (user.role === 'organizer') {
    const now = new Date();
    if (user.access_start_date && new Date(user.access_start_date) > now) return false;
    if (user.access_expires_at && new Date(user.access_expires_at) < now) return false;
  }
  return true;
}

/**
 * POST /api/auth/forgot-password
 * Send secure single-use password reset link (default 30 minutes)
 */
router.post('/forgot-password', authLimiter, async (req, res) => {
  try {
    const { email } = req.body || {};
    if (!email || typeof email !== 'string') {
      return res.status(400).json({ error: 'Email address is required' });
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please provide a valid email address' });
    }

    const user = await queryOne(
      'SELECT id, name, email, role, is_active, access_start_date, access_expires_at FROM users WHERE LOWER(email) = ?',
      [cleanEmail]
    );

    const rawMins = parseInt(process.env.RESET_TOKEN_EXPIRES_MINUTES || '30', 10);
    const expiresMinutes = Number.isInteger(rawMins) ? Math.max(5, Math.min(60, rawMins)) : 30;

    // Avoid user enumeration: always return generic success response
    if (user && isAccountEligibleForRecovery(user)) {
      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

      // Overwriting reset_token_hash atomically invalidates any older reset token for this user
      await execute(
        'UPDATE users SET reset_token_hash = ?, reset_token_expires = DATE_ADD(NOW(), INTERVAL ? MINUTE) WHERE id = ?',
        [tokenHash, expiresMinutes, user.id]
      );

      const appUrl = getPublicAppUrl();
      const resetUrl = `${appUrl}/reset-password/${rawToken}`;

      const mailRes = await sendPasswordResetEmail({
        email: user.email,
        name: user.name,
        resetUrl,
        expiresMinutes,
      });

      if (!mailRes?.success) {
        logger.error('FORGOT_PASSWORD_EMAIL_DISPATCH_FAILED', {
          userId: user.id,
          errorType: mailRes?.errorType || 'DELIVERY_FAILED',
        });
      }
    } else if (user && !isAccountEligibleForRecovery(user)) {
      logger.security('PASSWORD_RESET_INELIGIBLE_ACCOUNT', { userId: user.id, ip: req.ip });
    }

    res.json({
      success: true,
      message: 'If an eligible account exists with that email address, a password reset link has been sent.',
    });
  } catch (error) {
    logger.error('FORGOT_PASSWORD_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to process password reset request' });
  }
});

/**
 * Reset password handler (Shared for both /reset-password and /reset-password/:token)
 * Uses transactional row locking + conditional UPDATE for atomic single-use consumption.
 */
const handleResetPassword = async (req, res) => {
  try {
    const rawToken = req.body?.token || req.params?.token || req.query?.token;
    const newPassword = req.body?.newPassword || req.body?.password;
    const confirmPassword = req.body?.confirmPassword;

    if (!rawToken || !newPassword) {
      return res.status(400).json({ error: 'Reset token and new password are required' });
    }

    if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
      return res.status(400).json({ error: 'Password must be between 8 and 128 characters' });
    }

    if (confirmPassword !== undefined && confirmPassword !== newPassword) {
      return res.status(400).json({ error: 'Passwords do not match' });
    }

    const tokenHash = crypto.createHash('sha256').update(String(rawToken).trim()).digest('hex');
    const passwordHash = await bcrypt.hash(newPassword, 12);

    const txResult = await withTransaction(async (tx) => {
      const user = await tx.queryOne(
        'SELECT id, name, email, role, is_active, access_start_date, access_expires_at FROM users WHERE reset_token_hash = ? AND reset_token_expires > NOW() FOR UPDATE',
        [tokenHash]
      );

      if (!user) {
        return { status: 'invalid' };
      }

      if (!isAccountEligibleForRecovery(user)) {
        await tx.execute(
          'UPDATE users SET reset_token_hash = NULL, reset_token_expires = NULL WHERE id = ?',
          [user.id]
        );
        return { status: 'ineligible', userId: user.id };
      }

      const upd = await tx.execute(
        `UPDATE users 
         SET password_hash = ?, 
             reset_token_hash = NULL, 
             reset_token_expires = NULL, 
             token_version = COALESCE(token_version, 1) + 1 
         WHERE id = ? AND reset_token_hash = ?`,
        [passwordHash, user.id, tokenHash]
      );

      if (!upd || upd.affectedRows !== 1) {
        return { status: 'invalid' };
      }

      return { status: 'ok', user };
    });

    if (txResult.status === 'invalid') {
      logger.security('PASSWORD_RESET_INVALID_TOKEN', { ip: req.ip });
      return res.status(400).json({
        error: 'Password reset link is invalid or has expired. Please request a new one.',
      });
    }

    if (txResult.status === 'ineligible') {
      logger.security('PASSWORD_RESET_INELIGIBLE_ACCOUNT', { userId: txResult.userId, ip: req.ip });
      return res.status(403).json({
        error: 'This account is currently inactive or expired. Please contact an administrator.',
      });
    }

    disconnectUserSockets(txResult.user.id);
    logger.security('PASSWORD_RESET_SUCCESS', { userId: txResult.user.id, ip: req.ip });

    // Send confirmation email asynchronously without blocking response
    sendPasswordResetConfirmationEmail({
      name: txResult.user.name,
      email: txResult.user.email,
    }).catch(() => {});

    res.json({
      success: true,
      message: 'Password updated successfully. Please log in.',
    });
  } catch (error) {
    logger.error('PASSWORD_RESET_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to reset password' });
  }
};

/**
 * POST /api/auth/reset-password & POST /api/auth/reset-password/:token
 * Public routes (No auth middleware!)
 */
router.post('/reset-password', authLimiter, handleResetPassword);
router.post('/reset-password/:token', authLimiter, handleResetPassword);

/**
 * PUT /api/auth/change-password
 * Authenticated password update (supports both users & crew_members safely)
 */
router.put('/change-password', authenticateToken, authLimiter, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current password and new password are required' });
    }

    if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
      return res.status(400).json({ error: 'New password must be between 8 and 128 characters' });
    }

    if (req.user.role === 'crew_member') {
      const member = await queryOne(
        'SELECT id, owner_user_id, password_hash, token_version, can_update_kills, can_manage_players, can_manage_overlay FROM team_members WHERE id = ?',
        [req.user.id]
      );
      if (!member) {
        return res.status(404).json({ error: 'Operator account not found' });
      }

      const isValid = await bcrypt.compare(currentPassword, member.password_hash);
      if (!isValid) {
        logger.security('CHANGE_PASSWORD_FAILED', { userId: req.user.id, role: 'crew_member', ip: req.ip });
        return res.status(400).json({ error: 'Current password is incorrect' });
      }

      const newHash = await bcrypt.hash(newPassword, 12);
      const nextTokenVersion = (member.token_version || 1) + 1;

      await execute(
        'UPDATE team_members SET password_hash = ?, token_version = ? WHERE id = ?',
        [newHash, nextTokenVersion, member.id]
      );

      logger.security('PASSWORD_CHANGED', { userId: member.id, role: 'crew_member', ip: req.ip });

      const updatedToken = generateToken({
        id: member.id,
        role: 'crew_member',
        owner_user_id: member.owner_user_id,
        permissions: {
          can_update_kills: Boolean(member.can_update_kills),
          can_manage_players: Boolean(member.can_manage_players),
          can_manage_overlay: Boolean(member.can_manage_overlay),
        },
        token_version: nextTokenVersion,
      });

      return res.json({
        success: true,
        message: 'Password updated successfully!',
        token: updatedToken,
      });
    }

    // Verify current password in users table
    const user = await queryOne('SELECT password_hash, token_version FROM users WHERE id = ?', [req.user.id]);
    if (!user) {
      return res.status(404).json({ error: 'User account not found' });
    }

    const isValid = await bcrypt.compare(currentPassword, user.password_hash);
    if (!isValid) {
      logger.security('CHANGE_PASSWORD_FAILED', { userId: req.user.id, role: req.user.role, ip: req.ip });
      return res.status(400).json({ error: 'Current password is incorrect' });
    }

    const newHash = await bcrypt.hash(newPassword, 12);
    const nextTokenVersion = (user.token_version || 1) + 1;

    await execute(
      'UPDATE users SET password_hash = ?, token_version = ? WHERE id = ?',
      [newHash, nextTokenVersion, req.user.id]
    );

    logger.security('PASSWORD_CHANGED', { userId: req.user.id, role: req.user.role, ip: req.ip });

    const updatedToken = generateToken({
      id: req.user.id,
      role: req.user.role,
      permissions: req.user.permissions,
      token_version: nextTokenVersion,
    });

    res.json({
      success: true,
      message: 'Password updated successfully!',
      token: updatedToken,
    });
  } catch (error) {
    logger.error('CHANGE_PASSWORD_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to change password' });
  }
});

/**
 * POST /api/auth/logout
 * Explicitly invalidates active tokens when allDevices is requested
 */
router.post('/logout', authenticateToken, async (req, res) => {
  try {
    if (req.body?.allDevices) {
      if (req.user.role === 'crew_member') {
        await execute('UPDATE team_members SET token_version = token_version + 1 WHERE id = ?', [req.user.id]);
      } else {
        await execute('UPDATE users SET token_version = token_version + 1 WHERE id = ?', [req.user.id]);
      }
      disconnectUserSockets(req.user.id);
    }
    logger.security('AUTH_LOGOUT', { userId: req.user.id, role: req.user.role, allDevices: Boolean(req.body?.allDevices) });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Logout failed' });
  }
});

export default router;
