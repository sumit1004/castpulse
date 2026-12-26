import express from 'express';
import bcrypt from 'bcryptjs';
import { query, queryOne, execute, withTransaction } from '../db.js';
import { authenticateToken, requireSuperAdmin } from '../middleware/auth.js';
import { sendUserAccessGrantedEmail } from '../utils/mailer.js';
import { disconnectUserSockets } from '../socket.js';
import { toPositiveInt } from '../utils/security.js';
import { logger } from '../utils/logger.js';

const router = express.Router();

// Require Super Admin on all /api/admin routes
router.use(authenticateToken, requireSuperAdmin);

/**
 * GET /api/admin/metrics
 * Overview telemetry for Super Admin Dashboard
 */
router.get('/metrics', async (req, res) => {
  try {
    const [activeRow] = await query(`
      SELECT COUNT(*) as count 
      FROM users 
      WHERE role = 'organizer' 
        AND is_active = TRUE 
        AND (access_expires_at IS NULL OR access_expires_at >= NOW())
        AND (access_start_date IS NULL OR access_start_date <= NOW())
    `);

    const [pendingRow] = await query(`
      SELECT COUNT(*) as count 
      FROM access_requests 
      WHERE status = 'pending'
    `);

    const [expiredRow] = await query(`
      SELECT COUNT(*) as count 
      FROM users 
      WHERE role = 'organizer' 
        AND (is_active = FALSE OR (access_expires_at IS NOT NULL AND access_expires_at < NOW()))
    `);

    const [tourneysRow] = await query(`
      SELECT COUNT(*) as count FROM tournaments
    `);

    const [matchesRow] = await query(`
      SELECT COUNT(DISTINCT tournament_id, match_number) as count FROM match_results
    `);

    res.json({
      metrics: {
        activeClients: Number(activeRow?.count || 0),
        pendingRequests: Number(pendingRow?.count || 0),
        expiredOrRevoked: Number(expiredRow?.count || 0),
        totalTournaments: Number(tourneysRow?.count || 0),
        totalMatches: Number(matchesRow?.count || 0),
      },
    });
  } catch (error) {
    console.error('Admin metrics error:', error);
    res.status(500).json({ error: 'Failed to retrieve admin metrics' });
  }
});

/**
 * GET /api/admin/requests
 * List all access requests
 */
router.get('/requests', async (req, res) => {
  try {
    const requests = await query(
      'SELECT * FROM access_requests ORDER BY created_at DESC'
    );
    res.json({ requests });
  } catch (error) {
    console.error('Admin requests error:', error);
    res.status(500).json({ error: 'Failed to fetch access requests' });
  }
});

/**
 * POST /api/admin/grant-access
 * Approve an access request or manually provision a client
 */
router.post('/grant-access', async (req, res) => {
  try {
    const {
      requestId,
      name,
      email,
      mobile,
      password,
      accessStartDate,
      accessExpiresAt,
      orgName,
    } = req.body;

    if (!email || !password || !name || !mobile) {
      return res.status(400).json({ error: 'Name, email, mobile, and password are required' });
    }

    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: 'Password must be between 8 and 128 characters' });
    }

    const cleanEmail = email.trim().toLowerCase().slice(0, 150);
    const cleanMobile = mobile.trim().slice(0, 20);
    const cleanName = name.trim().slice(0, 100);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Invalid email address format' });
    }

    // Default dates if omitted, with strict validation
    const startDate = accessStartDate ? new Date(accessStartDate) : new Date();
    let expiryDate;
    if (accessExpiresAt) {
      expiryDate = new Date(accessExpiresAt);
    } else {
      expiryDate = new Date(startDate);
      expiryDate.setDate(expiryDate.getDate() + 30);
    }

    if (Number.isNaN(startDate.getTime()) || Number.isNaN(expiryDate.getTime())) {
      return res.status(400).json({ error: 'Invalid start date or expiry date format' });
    }
    if (expiryDate <= startDate) {
      return res.status(400).json({ error: 'Expiry date must be after start date' });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const existingUser = await queryOne('SELECT id, role, token_version FROM users WHERE LOWER(email) = ?', [cleanEmail]);
    if (existingUser && existingUser.role === 'super_admin') {
      return res.status(403).json({ error: 'Cannot modify a Super Admin account through client provisioning.' });
    }

    const userId = await withTransaction(async (tx) => {
      let uid;
      if (existingUser) {
        uid = existingUser.id;
        await tx.execute(
          `UPDATE users 
           SET name = ?, mobile = ?, password_hash = ?, is_active = TRUE, 
               access_start_date = ?, access_expires_at = ?, token_version = token_version + 1
           WHERE id = ?`,
          [cleanName, cleanMobile, passwordHash, startDate, expiryDate, uid]
        );
      } else {
        const result = await tx.execute(
          `INSERT INTO users 
             (name, email, mobile, password_hash, role, is_active, access_start_date, access_expires_at, token_version) 
           VALUES (?, ?, ?, ?, 'organizer', TRUE, ?, ?, 1)`,
          [cleanName, cleanEmail, cleanMobile, passwordHash, startDate, expiryDate]
        );
        uid = result.insertId;
      }

      const existingOrg = await tx.queryOne('SELECT id FROM organizations WHERE user_id = ?', [uid]);
      if (!existingOrg) {
        await tx.execute(
          'INSERT INTO organizations (user_id, org_name) VALUES (?, ?)',
          [uid, (orgName || `${cleanName} Esports`).trim().slice(0, 120)]
        );
      }

      if (requestId) {
        const cleanReqId = toPositiveInt(requestId);
        if (cleanReqId) {
          await tx.execute(
            "UPDATE access_requests SET status = 'approved', admin_notes = 'Approved by administrator' WHERE id = ?",
            [cleanReqId]
          );
        }
      }
      return uid;
    });

    logger.security('ADMIN_ACCESS_GRANTED', {
      adminId: req.user.id,
      targetUserId: userId,
      targetEmail: cleanEmail,
      ip: req.ip,
    });

    // Send Welcome & Credential Email to client
    const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
    const fmtStart = startDate.toISOString().split('T')[0];
    const fmtExpiry = expiryDate.toISOString().split('T')[0];

    try {
      await sendUserAccessGrantedEmail({
        email: cleanEmail,
        name: cleanName,
        password,
        startDate: fmtStart,
        expiresAt: fmtExpiry,
        accessStartDate: fmtStart,
        accessExpiresAt: fmtExpiry,
        loginUrl: `${clientUrl}/login`,
      });
    } catch (mailErr) {
      console.error('Failed to dispatch user welcome email:', mailErr.message);
    }

    res.json({
      success: true,
      message: 'Client access granted successfully and credentials emailed!',
      user: {
        id: userId,
        email: cleanEmail,
        name: cleanName,
        accessStartDate: fmtStart,
        accessExpiresAt: fmtExpiry,
      },
    });
  } catch (error) {
    console.error('Grant access error:', error);
    res.status(500).json({ error: 'Failed to grant studio access' });
  }
});

/**
 * POST /api/admin/requests/:id/reject
 */
router.post('/requests/:id/reject', async (req, res) => {
  try {
    const { id } = req.params;
    const { notes } = req.body;
    await execute(
      "UPDATE access_requests SET status = 'rejected', admin_notes = ? WHERE id = ?",
      [notes || 'Rejected by administrator', id]
    );
    res.json({ success: true, message: 'Request marked as rejected' });
  } catch (error) {
    console.error('Reject request error:', error);
    res.status(500).json({ error: 'Failed to reject access request' });
  }
});

/**
 * GET /api/admin/users
 * Returns list of all clients with subscription status and usage
 */
router.get('/users', async (req, res) => {
  try {
    const rows = await query(`
      SELECT 
        u.id,
        u.name,
        u.email,
        u.mobile,
        u.role,
        u.is_active,
        u.access_start_date,
        u.access_expires_at,
        u.created_at,
        o.org_name,
        o.logo_url,
        COUNT(DISTINCT t.id) as total_tournaments,
        COUNT(DISTINCT mr.id) as total_matches
      FROM users u
      LEFT JOIN organizations o ON o.user_id = u.id
      LEFT JOIN tournaments t ON t.user_id = u.id
      LEFT JOIN match_results mr ON mr.tournament_id = t.id
      WHERE u.role = 'organizer'
      GROUP BY u.id, o.org_name, o.logo_url
      ORDER BY u.created_at DESC
    `);

    const now = new Date();
    const clients = rows.map((u) => {
      let status = 'ACTIVE';
      let daysRemaining = null;

      if (!u.is_active) {
        status = 'REVOKED';
      } else if (u.access_expires_at && new Date(u.access_expires_at) < now) {
        status = 'EXPIRED';
      } else if (u.access_start_date && new Date(u.access_start_date) > now) {
        status = 'SCHEDULED';
      } else if (u.access_expires_at) {
        const msDiff = new Date(u.access_expires_at) - now;
        daysRemaining = Math.max(0, Math.ceil(msDiff / (1000 * 60 * 60 * 24)));
      }

      return {
        ...u,
        status,
        daysRemaining,
      };
    });

    res.json({ clients });
  } catch (error) {
    console.error('Admin users list error:', error);
    res.status(500).json({ error: 'Failed to fetch clients list' });
  }
});

/**
 * POST /api/admin/users/:id/revoke
 * Immediately revokes user access and invalidates their tokens
 */
router.post('/users/:id/revoke', async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid user ID' });

    const user = await queryOne('SELECT id, role FROM users WHERE id = ?', [id]);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (user.role === 'super_admin') {
      return res.status(400).json({ error: 'Cannot revoke super admin' });
    }

    await execute(
      `UPDATE users 
       SET is_active = FALSE, access_expires_at = NOW(), token_version = token_version + 1 
       WHERE id = ?`,
      [id]
    );

    disconnectUserSockets(id);
    logger.security('ADMIN_ACCESS_REVOKED', { adminId: req.user.id, targetUserId: id, ip: req.ip });

    res.json({ success: true, message: 'User access revoked and active sessions invalidated.' });
  } catch (error) {
    logger.error('ADMIN_REVOKE_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to revoke access' });
  }
});

/**
 * POST /api/admin/users/:id/extend
 * Extend or re-activate access dates
 */
router.post('/users/:id/extend', async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid user ID' });

    const { accessStartDate, accessExpiresAt } = req.body;

    if (!accessExpiresAt) {
      return res.status(400).json({ error: 'Expiry date is required' });
    }

    const startDate = accessStartDate ? new Date(accessStartDate) : new Date();
    const expiryDate = new Date(accessExpiresAt);

    if (Number.isNaN(startDate.getTime()) || Number.isNaN(expiryDate.getTime())) {
      return res.status(400).json({ error: 'Invalid start date or expiry date format' });
    }

    const target = await queryOne('SELECT id, role FROM users WHERE id = ?', [id]);
    if (!target) return res.status(404).json({ error: 'User not found' });
    if (target.role === 'super_admin') {
      return res.status(403).json({ error: 'Cannot modify Super Admin access dates' });
    }

    await execute(
      `UPDATE users 
       SET is_active = TRUE, access_start_date = ?, access_expires_at = ? 
       WHERE id = ?`,
      [startDate, expiryDate, id]
    );

    logger.security('ADMIN_ACCESS_EXTENDED', {
      adminId: req.user.id,
      targetUserId: id,
      accessExpiresAt: expiryDate.toISOString().split('T')[0],
      ip: req.ip,
    });

    res.json({
      success: true,
      message: 'Access period extended successfully',
      accessStartDate: startDate.toISOString().split('T')[0],
      accessExpiresAt: expiryDate.toISOString().split('T')[0],
    });
  } catch (error) {
    logger.error('ADMIN_EXTEND_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to extend access' });
  }
});

export default router;
