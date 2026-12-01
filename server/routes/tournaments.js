import express from 'express';
import crypto from 'crypto';
import { query, queryOne, execute, withTransaction } from '../db.js';
import { authenticateToken, requireOrganizerOrAdmin } from '../middleware/auth.js';
import {
  teamLogoUpload,
  verifyUploadedImages,
  handleUploadError,
  safeDeleteUpload,
} from '../middleware/upload.js';
import { computeTournamentStandings, computeOverallStandings, getMatchesBreakdown } from '../utils/scoring.js';
import { toPositiveInt } from '../utils/security.js';
import { logger } from '../utils/logger.js';
import { io } from '../index.js';

const router = express.Router();

// Get all tournaments for user (or parent organizer for crew members) with aggregate analytics
router.get('/', authenticateToken, async (req, res) => {
  try {
    const ownerId = req.effectiveOrgOwnerId || req.user.id;
    const tournaments = await query(
      `SELECT t.*, tm.template_name,
              COALESCE((SELECT COUNT(DISTINCT mr.match_number) FROM match_results mr WHERE mr.tournament_id = t.id), 0) AS matches_completed,
              COALESCE((SELECT SUM(mr.kills) FROM match_results mr WHERE mr.tournament_id = t.id), 0) AS archived_kills,
              COALESCE((SELECT SUM(mt.kills) FROM match_teams mt WHERE mt.tournament_id = t.id), 0) AS live_kills
       FROM tournaments t
       LEFT JOIN templates tm ON t.template_id = tm.id
       WHERE t.user_id = ?
       ORDER BY t.created_at DESC`,
      [ownerId]
    );
    const parsed = tournaments.map((t) => ({
      ...t,
      matches_completed: Number(t.matches_completed) || 0,
      total_eliminations: (Number(t.archived_kills) || 0) + (Number(t.live_kills) || 0),
      placement_points: t.placement_points_json ? JSON.parse(t.placement_points_json) : [],
    }));
    res.json({ tournaments: parsed });
  } catch (error) {
    logger.error('GET_TOURNAMENTS_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to fetch tournaments' });
  }
});

// Get Tournament Detail Hub (Overall Standings + Match-by-Match Breakdown)
router.get('/:id/hub', authenticateToken, async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid tournament ID' });

    const ownerId = req.effectiveOrgOwnerId || req.user.id;
    const tournament = await queryOne(
      `SELECT t.*, tm.template_name, tm.accent_color, tm.layout_geometry_json,
              o.org_name, o.logo_url as org_logo_url
       FROM tournaments t
       LEFT JOIN templates tm ON t.template_id = tm.id
       LEFT JOIN organizations o ON t.user_id = o.user_id
       WHERE t.id = ? AND t.user_id = ?`,
      [id, ownerId]
    );

    if (!tournament) {
      return res.status(404).json({ error: 'Tournament not found' });
    }

    const overallStandings = await computeOverallStandings(tournament);
    const matchesBreakdown = await getMatchesBreakdown(tournament.id);

    res.json({
      tournament: {
        ...tournament,
        placement_points: JSON.parse(tournament.placement_points_json || '[]'),
      },
      overallStandings,
      matchesBreakdown,
    });
  } catch (error) {
    logger.error('GET_TOURNAMENT_HUB_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to load tournament hub' });
  }
});

// Get single tournament with teams
router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid tournament ID' });

    const ownerId = req.effectiveOrgOwnerId || req.user.id;
    const tournament = await queryOne(
      `SELECT t.*, tm.template_name, tm.leaderboard_position, tm.top4_position, tm.sponsor_position,
              tm.show_rank, tm.show_logo, tm.show_alive_dots, tm.show_kills, tm.show_total_pts,
              tm.accent_color, tm.bg_opacity, tm.sponsor_logos_json
       FROM tournaments t
       LEFT JOIN templates tm ON t.template_id = tm.id
       WHERE t.id = ? AND t.user_id = ?`,
      [id, ownerId]
    );

    if (!tournament) {
      return res.status(404).json({ error: 'Tournament not found' });
    }

    const rawTeams = await query(
      'SELECT * FROM match_teams WHERE tournament_id = ? ORDER BY slot_number',
      [id]
    );
    const teams = await computeTournamentStandings(tournament, rawTeams);

    res.json({
      tournament: {
        ...tournament,
        placement_points: JSON.parse(tournament.placement_points_json || '[]'),
        sponsor_logos: tournament.sponsor_logos_json ? JSON.parse(tournament.sponsor_logos_json) : [],
        teams,
      },
    });
  } catch (error) {
    logger.error('GET_TOURNAMENT_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to fetch tournament' });
  }
});

// Create tournament with teams (Organizers & Admins only, Atomic Transaction)
router.post(
  '/',
  authenticateToken,
  requireOrganizerOrAdmin,
  teamLogoUpload.any(),
  verifyUploadedImages,
  async (req, res) => {
    try {
      const {
        tournament_name,
        game_name,
        template_id,
        total_teams,
        kill_point_value = 1,
        placement_points_json,
        current_match_number = 1,
        current_map_name,
        match_label,
      } = req.body;

      if (!tournament_name || !String(tournament_name).trim() || !game_name || !total_teams) {
        return res.status(400).json({ error: 'Tournament name, game, and total teams required' });
      }

      if (!['BGMI', 'Free Fire'].includes(game_name)) {
        return res.status(400).json({ error: 'Invalid game name' });
      }

      const teamsCount = parseInt(total_teams, 10);
      if (!Number.isInteger(teamsCount) || teamsCount < 2 || teamsCount > 64) {
        return res.status(400).json({ error: 'Total teams must be an integer between 2 and 64' });
      }

      const killVal = Math.min(100, Math.max(0, parseInt(kill_point_value, 10) || 1));

      let placementPoints = [];
      try {
        const parsedPts = placement_points_json ? JSON.parse(placement_points_json) : [];
        if (Array.isArray(parsedPts)) {
          placementPoints = parsedPts.map((p) => Math.min(1000, Math.max(0, parseInt(p, 10) || 0)));
        }
      } catch {
        return res.status(400).json({ error: 'Invalid placement_points_json format' });
      }

      let verifiedTemplateId = null;
      if (template_id) {
        const parsedTplId = toPositiveInt(template_id);
        if (!parsedTplId) {
          return res.status(400).json({ error: 'Invalid template_id' });
        }
        // Prevent IDOR: ensure caller owns the template
        const ownedTemplate = await queryOne('SELECT id FROM templates WHERE id = ? AND user_id = ?', [
          parsedTplId,
          req.user.id,
        ]);
        if (!ownedTemplate) {
          return res.status(403).json({ error: 'Access denied to the selected template' });
        }
        verifiedTemplateId = ownedTemplate.id;
      }

      const streamKey = crypto.randomBytes(16).toString('hex');
      const startMatchNum = Math.max(1, parseInt(current_match_number, 10) || 1);
      const mapName = String(current_map_name || (game_name === 'Free Fire' ? 'Bermuda' : 'Erangel'))
        .trim()
        .slice(0, 80);
      const initialMatchLabel = String(match_label || `GAME ${startMatchNum}`).trim().slice(0, 80);
      const cleanTourneyName = String(tournament_name).trim().slice(0, 200);

      // Process team logos
      const teamLogos = {};
      if (req.files && Array.isArray(req.files)) {
        req.files.forEach((file) => {
          const fieldName = file.fieldname;
          const slotExplicitMatch = fieldName.match(/team_logo_slot_(\d+)/i);
          if (slotExplicitMatch) {
            const slot = parseInt(slotExplicitMatch[1], 10);
            teamLogos[slot] = `/uploads/team-logos/${file.filename}`;
            return;
          }

          const slotIndexMatch = fieldName.match(/team_logo_(\d+)/i);
          if (slotIndexMatch) {
            const rawNum = parseInt(slotIndexMatch[1], 10);
            const slot = rawNum + 1;
            if (!teamLogos[slot]) {
              teamLogos[slot] = `/uploads/team-logos/${file.filename}`;
            }
          }
        });
      }

      const tournamentId = await withTransaction(async (tx) => {
        const tournamentResult = await tx.execute(
          `INSERT INTO tournaments (
            user_id, template_id, tournament_name, game_name, total_teams,
            kill_point_value, placement_points_json, stream_key,
            current_match_number, current_map_name, match_label
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            req.user.id,
            verifiedTemplateId,
            cleanTourneyName,
            game_name,
            teamsCount,
            killVal,
            JSON.stringify(placementPoints),
            streamKey,
            startMatchNum,
            mapName,
            initialMatchLabel,
          ]
        );

        const tid = tournamentResult.insertId;
        const teamData = req.body;

        for (let i = 1; i <= teamsCount; i++) {
          const teamName = String(teamData[`team_name_${i}`] || `Team ${i}`).trim().slice(0, 120);
          const teamTag = String(teamData[`team_tag_${i}`] || `T${i}`).trim().toUpperCase().slice(0, 4);
          const teamLogoUrl = teamLogos[i] || null;

          await tx.execute(
            `INSERT INTO match_teams (tournament_id, slot_number, team_name, team_tag, team_logo_url)
             VALUES (?, ?, ?, ?, ?)`,
            [tid, i, teamName, teamTag, teamLogoUrl]
          );
        }

        return tid;
      });

      const tournament = await queryOne('SELECT * FROM tournaments WHERE id = ?', [tournamentId]);
      const teams = await query('SELECT * FROM match_teams WHERE tournament_id = ? ORDER BY slot_number', [
        tournamentId,
      ]);

      res.status(201).json({
        tournament: {
          ...tournament,
          placement_points: placementPoints,
          teams,
        },
      });
    } catch (error) {
      logger.error('CREATE_TOURNAMENT_ERROR', { message: error.message });
      res.status(500).json({ error: 'Failed to create tournament' });
    }
  },
  handleUploadError
);

// Update tournament status (Organizers & Admins only)
router.patch('/:id/status', authenticateToken, requireOrganizerOrAdmin, async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid tournament ID' });

    const { status } = req.body;
    if (!['upcoming', 'live', 'completed'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const result = await execute(
      'UPDATE tournaments SET status = ? WHERE id = ? AND user_id = ?',
      [status, id, req.user.id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Tournament not found' });
    }

    res.json({ success: true });
  } catch (error) {
    logger.error('UPDATE_STATUS_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to update status' });
  }
});

// Advance to next match: archive current match results & reset live match_teams atomically
router.post('/:id/next-match', authenticateToken, async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid tournament ID' });

    if (req.user.role === 'crew_member' && !req.user.permissions?.can_manage_overlay) {
      return res.status(403).json({ error: 'Permission denied: can_manage_overlay required' });
    }

    const ownerId = req.effectiveOrgOwnerId || req.user.id;
    const tournament = await queryOne(
      'SELECT * FROM tournaments WHERE id = ? AND user_id = ?',
      [id, ownerId]
    );
    if (!tournament) {
      return res.status(404).json({ error: 'Tournament not found' });
    }

    const curMatch = Number(tournament.current_match_number) || 1;
    const nextMatchNum = Math.max(1, parseInt(req.body?.next_match_number, 10) || curMatch + 1);
    const nextMapName = String(req.body?.map_name || tournament.current_map_name || 'Erangel')
      .trim()
      .slice(0, 80);
    const nextMatchLabel = `GAME ${nextMatchNum}`;

    const placementPoints = JSON.parse(tournament.placement_points_json || '[]');
    const killPointValue = Number(tournament.kill_point_value) || 1;

    await withTransaction(async (tx) => {
      const liveTeams = await tx.query('SELECT * FROM match_teams WHERE tournament_id = ?', [
        tournament.id,
      ]);

      for (const t of liveTeams) {
        const rank = Number(t.placement_rank) || 0;
        const pPts =
          rank >= 1 && rank <= placementPoints.length ? Number(placementPoints[rank - 1]) || 0 : 0;
        const kills = Number(t.kills) || 0;
        const kPts = kills * killPointValue;
        const totalMatchPts = pPts + kPts;

        await tx.execute(
          `INSERT IGNORE INTO match_results (
            tournament_id, match_number, map_name, team_id, kills,
            placement_rank, placement_points, kill_points, total_match_points
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            tournament.id,
            curMatch,
            tournament.current_map_name || '',
            t.id,
            kills,
            rank,
            pPts,
            kPts,
            totalMatchPts,
          ]
        );
      }

      await tx.execute(
        'UPDATE tournaments SET current_match_number = ?, current_map_name = ?, match_label = ? WHERE id = ?',
        [nextMatchNum, nextMapName, nextMatchLabel, tournament.id]
      );

      await tx.execute(
        `UPDATE match_teams SET
          kills = 0,
          placement_rank = NULL,
          is_eliminated = FALSE,
          p1_alive = TRUE,
          p2_alive = TRUE,
          p3_alive = TRUE,
          p4_alive = TRUE
         WHERE tournament_id = ?`,
        [tournament.id]
      );
    });

    const updatedTournament = await queryOne('SELECT * FROM tournaments WHERE id = ?', [tournament.id]);
    const teams = await computeTournamentStandings(updatedTournament);
    const overallStandings = await computeOverallStandings(updatedTournament);

    const roomName = `stream_${tournament.stream_key}`;
    io.to(roomName).emit('match_state', { teams });
    io.to(roomName).emit('match_state_updated', { teams });
    io.to(roomName).emit('match_updated', {
      tournament: updatedTournament,
      teams,
      overallStandings,
      current_match_number: nextMatchNum,
      current_map_name: nextMapName,
    });
    io.to(roomName).emit('match_meta_updated', {
      matchLabel: nextMatchLabel,
      stageLabel: updatedTournament.stage_label || 'GRAND FINALS',
    });

    res.json({
      tournament: {
        ...updatedTournament,
        placement_points: placementPoints,
        teams,
      },
    });
  } catch (error) {
    logger.error('NEXT_MATCH_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to advance to next match' });
  }
});

// Get match results for a specific match number (Supports Crew Members within their Organizer tenant)
router.get('/:id/match-results/:matchNumber', authenticateToken, async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid tournament ID' });

    const ownerId = req.effectiveOrgOwnerId || req.user.id;
    const tournament = await queryOne(
      'SELECT * FROM tournaments WHERE id = ? AND user_id = ?',
      [id, ownerId]
    );
    if (!tournament) {
      return res.status(404).json({ error: 'Tournament not found' });
    }

    const matchNum = Math.max(1, parseInt(req.params.matchNumber, 10) || 1);
    const results = await query(
      `SELECT mr.*, mt.slot_number, mt.team_name, mt.team_tag, mt.team_logo_url
       FROM match_results mr
       JOIN match_teams mt ON mr.team_id = mt.id
       WHERE mr.tournament_id = ? AND mr.match_number = ?
       ORDER BY mt.slot_number ASC`,
      [tournament.id, matchNum]
    );

    res.json({ matchNumber: matchNum, results });
  } catch (error) {
    logger.error('GET_MATCH_RESULTS_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to fetch match results' });
  }
});

// Save/update verified match results & broadcast updated cumulative leaderboard
router.put('/:id/match-results/:matchNumber', authenticateToken, async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid tournament ID' });

    if (
      req.user.role === 'crew_member' &&
      !req.user.permissions?.can_update_kills &&
      !req.user.permissions?.can_manage_players
    ) {
      return res.status(403).json({
        error: 'Permission denied: Kills or Players permission required to update points table.',
      });
    }

    const ownerId = req.effectiveOrgOwnerId || req.user.id;
    const tournament = await queryOne(
      'SELECT * FROM tournaments WHERE id = ? AND user_id = ?',
      [id, ownerId]
    );
    if (!tournament) {
      return res.status(404).json({ error: 'Tournament not found' });
    }

    const matchNum = Math.max(1, parseInt(req.params.matchNumber, 10) || 1);
    const results = Array.isArray(req.body?.results) ? req.body.results : [];
    const mapName = String(req.body?.map_name || tournament.current_map_name || '').trim().slice(0, 80);
    const placementPoints = JSON.parse(tournament.placement_points_json || '[]');
    const killPointValue = Number(tournament.kill_point_value) || 1;

    await withTransaction(async (tx) => {
      // Prevent cross-tournament team_id IDOR: fetch valid team IDs for this tournament
      const validTeamRows = await tx.query('SELECT id FROM match_teams WHERE tournament_id = ?', [
        tournament.id,
      ]);
      const validTeamIds = new Set(validTeamRows.map((r) => Number(r.id)));

      for (const row of results) {
        const teamId = toPositiveInt(row.team_id);
        if (!teamId || !validTeamIds.has(teamId)) continue;

        const kills = Math.min(200, Math.max(0, parseInt(row.kills, 10) || 0));
        const rank = Math.min(64, Math.max(0, parseInt(row.placement_rank, 10) || 0));
        const pPts =
          rank >= 1 && rank <= placementPoints.length ? Number(placementPoints[rank - 1]) || 0 : 0;
        const kPts = kills * killPointValue;
        const totalMatchPts = pPts + kPts;

        await tx.execute(
          `INSERT INTO match_results (
            tournament_id, match_number, map_name, team_id, kills,
            placement_rank, placement_points, kill_points, total_match_points
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE
            map_name = VALUES(map_name),
            kills = VALUES(kills),
            placement_rank = VALUES(placement_rank),
            placement_points = VALUES(placement_points),
            kill_points = VALUES(kill_points),
            total_match_points = VALUES(total_match_points)`,
          [tournament.id, matchNum, mapName, teamId, kills, rank, pPts, kPts, totalMatchPts]
        );
      }
    });

    const teams = await computeTournamentStandings(tournament);
    const overallStandings = await computeOverallStandings(tournament);

    io.to(`stream_${tournament.stream_key}`).emit('match_updated', {
      teams,
      overallStandings,
      matchNumber: matchNum,
    });
    io.to(`stream_${tournament.stream_key}`).emit('match_state_updated', { teams });

    res.json({ success: true, matchNumber: matchNum, teams, overallStandings });
  } catch (error) {
    logger.error('UPDATE_MATCH_RESULTS_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to update match results' });
  }
});

// Delete tournament (Organizers & Admins only)
router.delete('/:id', authenticateToken, requireOrganizerOrAdmin, async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid tournament ID' });

    const tournament = await queryOne('SELECT id FROM tournaments WHERE id = ? AND user_id = ?', [
      id,
      req.user.id,
    ]);
    if (!tournament) {
      return res.status(404).json({ error: 'Tournament not found' });
    }

    const teamRows = await query('SELECT team_logo_url FROM match_teams WHERE tournament_id = ?', [id]);

    const result = await execute('DELETE FROM tournaments WHERE id = ? AND user_id = ?', [
      id,
      req.user.id,
    ]);

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Tournament not found' });
    }

    // Clean up uploaded team logos after deletion
    for (const row of teamRows) {
      if (row.team_logo_url) {
        safeDeleteUpload(row.team_logo_url);
      }
    }

    res.json({ success: true, message: 'Tournament deleted successfully' });
  } catch (error) {
    logger.error('DELETE_TOURNAMENT_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to delete tournament' });
  }
});

export default router;
