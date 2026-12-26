import jwt from 'jsonwebtoken';
import { queryOne } from '../db.js';
import { getJwtSecret, JWT_ISSUER, JWT_AUDIENCE } from '../utils/security.js';
import { logger } from '../utils/logger.js';

export async function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access token required' });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret(), {
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });

    if (decoded.role === 'crew_member') {
      // 1. Authenticate Crew Member from team_members table
      const member = await queryOne(
        `SELECT id, owner_user_id, name, email, can_update_kills, can_manage_players, can_manage_overlay,
                assigned_slot_start, assigned_slot_end, enforce_slot_lock, is_active, token_version
         FROM team_members WHERE id = ?`,
        [decoded.userId]
      );

      if (!member) {
        return res.status(401).json({ code: 'INVALID_TOKEN', error: 'Crew operator account not found.' });
      }

      if (decoded.tokenVersion !== undefined && decoded.tokenVersion !== member.token_version) {
        return res.status(401).json({
          code: 'TOKEN_REVOKED',
          error: 'Your operator session has been invalidated or updated. Please log in again.',
        });
      }

      if (!member.is_active) {
        return res.status(403).json({
          code: 'ACCOUNT_DEACTIVATED',
          error: 'Your production crew operator account has been deactivated.',
        });
      }

      // Check parent owner's status and access dates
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
          error: `Studio access for this organization begins on ${new Date(owner.access_start_date).toLocaleDateString()}.`,
        });
      }

      if (owner.access_expires_at && new Date(owner.access_expires_at) < now) {
        return res.status(403).json({
          code: 'ACCESS_EXPIRED',
          error: 'The studio access subscription for this organization has expired.',
        });
      }

      req.user = {
        ...member,
        role: 'crew_member',
        slotAssignment: {
          start: member.assigned_slot_start ? Number(member.assigned_slot_start) : null,
          end: member.assigned_slot_end ? Number(member.assigned_slot_end) : null,
          enforceLock: Boolean(member.enforce_slot_lock),
        },
        permissions: {
          can_update_kills: Boolean(member.can_update_kills),
          can_manage_players: Boolean(member.can_manage_players),
          can_manage_overlay: Boolean(member.can_manage_overlay),
        },
      };
      req.effectiveOrgOwnerId = member.owner_user_id;
      return next();
    }

    // 2. Authenticate Regular User / Super Admin from users table (do NOT attach password_hash onto req.user)
    const user = await queryOne(
      'SELECT id, name, email, mobile, role, is_active, access_start_date, access_expires_at, token_version FROM users WHERE id = ?',
      [decoded.userId]
    );

    if (!user) {
      return res.status(401).json({ error: 'User not found' });
    }

    if (decoded.tokenVersion !== undefined && decoded.tokenVersion !== user.token_version) {
      return res.status(401).json({
        code: 'TOKEN_REVOKED',
        error: 'Your session has been invalidated or expired due to an account update. Please log in again.',
      });
    }

    if (!user.is_active) {
      return res.status(403).json({
        code: 'ACCOUNT_DEACTIVATED',
        error: 'Your studio account has been deactivated. Please contact an administrator.',
      });
    }

    if (user.role === 'organizer') {
      const now = new Date();
      if (user.access_start_date && new Date(user.access_start_date) > now) {
        return res.status(403).json({
          code: 'ACCESS_SCHEDULED',
          error: `Your studio access is scheduled to begin on ${user.access_start_date}.`,
        });
      }
      if (user.access_expires_at && new Date(user.access_expires_at) < now) {
        return res.status(403).json({
          code: 'ACCESS_EXPIRED',
          error: 'Your studio access has expired. Contact admin to renew.',
        });
      }
    }

    req.user = {
      ...user,
      permissions: {
        can_update_kills: true,
        can_manage_players: true,
        can_manage_overlay: true,
      },
    };
    req.effectiveOrgOwnerId = user.id;
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({ code: 'TOKEN_EXPIRED', error: 'Token expired' });
    }
    logger.security('INVALID_JWT_ATTEMPT', { ip: req.ip, reason: error.message });
    return res.status(401).json({ code: 'INVALID_TOKEN', error: 'Invalid or malformed token' });
  }
}

export function requireSuperAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'super_admin') {
    logger.security('FORBIDDEN_SUPER_ADMIN_ACCESS', {
      userId: req.user?.id || null,
      role: req.user?.role || null,
      ip: req.ip,
      path: req.originalUrl,
    });
    return res.status(403).json({
      code: 'FORBIDDEN',
      error: 'Access denied: Super Admin privileges required.',
    });
  }
  next();
}

export function requireOrganizerOrAdmin(req, res, next) {
  if (!req.user || req.user.role === 'crew_member') {
    logger.security('FORBIDDEN_CREW_ADMIN_ACTION', {
      userId: req.user?.id || null,
      role: req.user?.role || null,
      ip: req.ip,
      path: req.originalUrl,
    });
    return res.status(403).json({
      code: 'FORBIDDEN',
      error: 'Access denied: Production crew members cannot perform administrative actions.',
    });
  }
  next();
}

export function generateToken(user) {
  const userId = typeof user === 'object' ? user.id : user;
  const tokenVersion = typeof user === 'object' ? (user.token_version || 1) : 1;
  const role = typeof user === 'object' ? (user.role || 'organizer') : 'organizer';
  const ownerUserId = typeof user === 'object' ? (user.owner_user_id || user.ownerUserId || null) : null;
  const permissions = typeof user === 'object' ? user.permissions : undefined;

  return jwt.sign(
    { userId, role, ownerUserId, permissions, tokenVersion },
    getJwtSecret(),
    {
      algorithm: 'HS256',
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      expiresIn: process.env.JWT_EXPIRES_IN || '7d',
    }
  );
}
