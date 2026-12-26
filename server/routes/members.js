import express from 'express';
import bcrypt from 'bcryptjs';
import { query, queryOne, execute } from '../db.js';
import { authenticateToken, requireOrganizerOrAdmin } from '../middleware/auth.js';
import { disconnectUserSockets } from '../socket.js';
import { sendUserAccessGrantedEmail } from '../utils/mailer.js';
import { parseBool, toPositiveInt } from '../utils/security.js';
import { logger } from '../utils/logger.js';

const router = express.Router();

// All member routes require Organizer or Admin privileges
router.use(authenticateToken);
router.use(requireOrganizerOrAdmin);

function parseSlotAssignment({ assigned_slot_start, assigned_slot_end, enforce_slot_lock }) {
  const rawStart = assigned_slot_start;
  const rawEnd = assigned_slot_end;
  const hasStart = rawStart !== undefined && rawStart !== null && String(rawStart).trim() !== '';
  const hasEnd = rawEnd !== undefined && rawEnd !== null && String(rawEnd).trim() !== '';

  if (!hasStart && !hasEnd) {
    return { valid: true, start: null, end: null, lock: false };
  }
  const start = parseInt(hasStart ? rawStart : rawEnd, 10);
  const end = parseInt(hasEnd ? rawEnd : rawStart, 10);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end > 64 || start > end) {
    return { valid: false, error: 'Assigned slot range must satisfy 1 <= Start <= End <= 64.' };
  }
  return { valid: true, start, end, lock: parseBool(enforce_slot_lock, false) };
}

/**
 * GET /api/members
 * List all operators / crew members for current organizer
 */
router.get('/', async (req, res) => {
  try {
    const requestedOwner = toPositiveInt(req.query.ownerId);
    const ownerId = req.user.role === 'super_admin' && requestedOwner ? requestedOwner : req.user.id;
    const rows = await query(
      `SELECT id, owner_user_id, name, email, can_update_kills, can_manage_players, can_manage_overlay,
              assigned_slot_start, assigned_slot_end, enforce_slot_lock, is_active, created_at 
       FROM team_members 
       WHERE owner_user_id = ? 
       ORDER BY created_at DESC`,
      [ownerId]
    );

    const members = rows.map((m) => ({
      id: m.id,
      ownerUserId: m.owner_user_id,
      name: m.name,
      email: m.email,
      can_update_kills: Boolean(m.can_update_kills),
      can_manage_players: Boolean(m.can_manage_players),
      can_manage_overlay: Boolean(m.can_manage_overlay),
      assigned_slot_start: m.assigned_slot_start ? Number(m.assigned_slot_start) : null,
      assigned_slot_end: m.assigned_slot_end ? Number(m.assigned_slot_end) : null,
      enforce_slot_lock: Boolean(m.enforce_slot_lock),
      is_active: Boolean(m.is_active),
      created_at: m.created_at,
    }));

    res.json({ members });
  } catch (error) {
    logger.error('LIST_MEMBERS_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to fetch production crew members' });
  }
});

/**
 * POST /api/members
 * Add a new production crew operator
 */
router.post('/', async (req, res) => {
  try {
    const {
      name,
      email,
      password,
      can_update_kills = true,
      can_manage_players = true,
      can_manage_overlay = false,
      assigned_slot_start = null,
      assigned_slot_end = null,
      enforce_slot_lock = false,
    } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ error: 'Operator name, email address, and password are required' });
    }

    const cleanName = String(name).trim().slice(0, 100);
    const cleanEmail = String(email).trim().toLowerCase().slice(0, 150);

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please provide a valid email address' });
    }

    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: 'Password must be between 8 and 128 characters' });
    }

    const existingUser = await queryOne('SELECT id FROM users WHERE LOWER(email) = ?', [cleanEmail]);
    if (existingUser) {
      return res.status(400).json({
        error: 'An account already exists with this email address in the system.',
      });
    }

    const existingMember = await queryOne('SELECT id FROM team_members WHERE LOWER(email) = ?', [cleanEmail]);
    if (existingMember) {
      return res.status(400).json({
        error: 'A crew operator already exists with this email address.',
      });
    }

    const permKills = parseBool(can_update_kills, true);
    const permPlayers = parseBool(can_manage_players, true);
    const permOverlay = parseBool(can_manage_overlay, false);
    const slotCfg = parseSlotAssignment({ assigned_slot_start, assigned_slot_end, enforce_slot_lock });
    if (!slotCfg.valid) {
      return res.status(400).json({ error: slotCfg.error });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const ownerId = req.user.id;

    const result = await execute(
      `INSERT INTO team_members (
        owner_user_id, name, email, password_hash,
        can_update_kills, can_manage_players, can_manage_overlay,
        assigned_slot_start, assigned_slot_end, enforce_slot_lock,
        is_active, token_version
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE, 1)`,
      [
        ownerId, cleanName, cleanEmail, passwordHash,
        permKills, permPlayers, permOverlay,
        slotCfg.start, slotCfg.end, slotCfg.lock,
      ]
    );

    const newMemberId = result.insertId;

    logger.security('CREW_MEMBER_CREATED', {
      ownerId,
      memberId: newMemberId,
      email: cleanEmail,
      ip: req.ip,
    });

    try {
      await sendUserAccessGrantedEmail({
        name: cleanName,
        email: cleanEmail,
        password,
        accessStartDate: 'Active Immediately',
        accessExpiresAt: 'Managed by Organizer',
      });
    } catch (mailErr) {
      logger.warn('CREW_WELCOME_EMAIL_FAILED', { message: mailErr.message });
    }

    res.status(201).json({
      success: true,
      message: 'Production crew operator added successfully!',
      member: {
        id: newMemberId,
        ownerUserId: ownerId,
        name: cleanName,
        email: cleanEmail,
        can_update_kills: permKills,
        can_manage_players: permPlayers,
        can_manage_overlay: permOverlay,
        assigned_slot_start: slotCfg.start,
        assigned_slot_end: slotCfg.end,
        enforce_slot_lock: slotCfg.lock,
        is_active: true,
      },
    });
  } catch (error) {
    logger.error('ADD_MEMBER_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to add production crew operator' });
  }
});

/**
 * PUT /api/members/:id
 * Update operator permissions or active status
 */
router.put('/:id', async (req, res) => {
  try {
    const memberId = toPositiveInt(req.params.id);
    if (!memberId) return res.status(400).json({ error: 'Invalid crew operator ID' });

    const ownerId = req.user.id;
    const member = await queryOne(
      'SELECT * FROM team_members WHERE id = ? AND (owner_user_id = ? OR ? = TRUE)',
      [memberId, ownerId, req.user.role === 'super_admin']
    );

    if (!member) {
      return res.status(404).json({ error: 'Crew operator not found' });
    }

    const {
      name,
      password,
      can_update_kills,
      can_manage_players,
      can_manage_overlay,
      assigned_slot_start,
      assigned_slot_end,
      enforce_slot_lock,
      is_active,
    } = req.body;

    const updates = [];
    const params = [];

    if (name !== undefined) {
      const cleanName = String(name).trim().slice(0, 100);
      if (!cleanName) return res.status(400).json({ error: 'Operator name cannot be empty' });
      updates.push('name = ?');
      params.push(cleanName);
    }

    if (password) {
      if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
        return res.status(400).json({ error: 'Password must be between 8 and 128 characters' });
      }
      const hash = await bcrypt.hash(password, 12);
      updates.push('password_hash = ?');
      params.push(hash);
    }

    if (can_update_kills !== undefined) {
      updates.push('can_update_kills = ?');
      params.push(parseBool(can_update_kills, true));
    }

    if (can_manage_players !== undefined) {
      updates.push('can_manage_players = ?');
      params.push(parseBool(can_manage_players, true));
    }

    if (can_manage_overlay !== undefined) {
      updates.push('can_manage_overlay = ?');
      params.push(parseBool(can_manage_overlay, false));
    }

    if (assigned_slot_start !== undefined || assigned_slot_end !== undefined || enforce_slot_lock !== undefined) {
      const slotCfg = parseSlotAssignment({
        assigned_slot_start: assigned_slot_start !== undefined ? assigned_slot_start : member.assigned_slot_start,
        assigned_slot_end: assigned_slot_end !== undefined ? assigned_slot_end : member.assigned_slot_end,
        enforce_slot_lock: enforce_slot_lock !== undefined ? enforce_slot_lock : member.enforce_slot_lock,
      });
      if (!slotCfg.valid) {
        return res.status(400).json({ error: slotCfg.error });
      }
      updates.push('assigned_slot_start = ?');
      params.push(slotCfg.start);
      updates.push('assigned_slot_end = ?');
      params.push(slotCfg.end);
      updates.push('enforce_slot_lock = ?');
      params.push(slotCfg.lock);
    }

    if (is_active !== undefined) {
      const activeBool = parseBool(is_active, true);
      updates.push('is_active = ?');
      params.push(activeBool);

      if (!activeBool) {
        disconnectUserSockets(member.id);
      }
    }

    updates.push('token_version = token_version + 1');

    if (updates.length > 0) {
      params.push(memberId);
      await execute(`UPDATE team_members SET ${updates.join(', ')} WHERE id = ?`, params);
    }

    logger.security('CREW_MEMBER_UPDATED', {
      ownerId,
      memberId,
      ip: req.ip,
    });

    const updated = await queryOne(
      `SELECT id, owner_user_id, name, email, can_update_kills, can_manage_players, can_manage_overlay,
              assigned_slot_start, assigned_slot_end, enforce_slot_lock, is_active
       FROM team_members WHERE id = ?`,
      [memberId]
    );

    res.json({
      success: true,
      message: 'Operator updated successfully',
      member: {
        id: updated.id,
        ownerUserId: updated.owner_user_id,
        name: updated.name,
        email: updated.email,
        can_update_kills: Boolean(updated.can_update_kills),
        can_manage_players: Boolean(updated.can_manage_players),
        can_manage_overlay: Boolean(updated.can_manage_overlay),
        assigned_slot_start: updated.assigned_slot_start ? Number(updated.assigned_slot_start) : null,
        assigned_slot_end: updated.assigned_slot_end ? Number(updated.assigned_slot_end) : null,
        enforce_slot_lock: Boolean(updated.enforce_slot_lock),
        is_active: Boolean(updated.is_active),
      },
    });
  } catch (error) {
    logger.error('UPDATE_MEMBER_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to update operator' });
  }
});

/**
 * DELETE /api/members/:id
 * Remove crew operator and invalidate sockets
 */
router.delete('/:id', async (req, res) => {
  try {
    const memberId = toPositiveInt(req.params.id);
    if (!memberId) return res.status(400).json({ error: 'Invalid crew operator ID' });

    const ownerId = req.user.id;
    const member = await queryOne(
      'SELECT id FROM team_members WHERE id = ? AND (owner_user_id = ? OR ? = TRUE)',
      [memberId, ownerId, req.user.role === 'super_admin']
    );

    if (!member) {
      return res.status(404).json({ error: 'Crew operator not found' });
    }

    disconnectUserSockets(member.id);
    await execute('DELETE FROM team_members WHERE id = ?', [memberId]);

    logger.security('CREW_MEMBER_DELETED', { ownerId, memberId, ip: req.ip });

    res.json({ success: true, message: 'Operator removed successfully' });
  } catch (error) {
    logger.error('DELETE_MEMBER_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to delete operator' });
  }
});

export default router;
