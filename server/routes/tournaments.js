import express from 'express';
import crypto from 'crypto';
import { query, queryOne, execute, withTransaction } from '../db.js';
import { authenticateToken, requireOrganizerOrAdmin } from '../middleware/auth.js';
import {
  tournamentAssetsUpload,
  verifyUploadedImages,
  handleUploadError,
  cleanupUploadedFiles,
  safeDeleteUpload,
} from '../middleware/upload.js';
import {
  computeTournamentStandings,
  computeOverallStandings,
  getMatchesBreakdown,
  evaluateChampionRushQualifications,
  serializeTournamentMeta,
} from '../utils/scoring.js';
import { hasTournamentScoringStarted, hasChampionRushLock } from '../utils/matchEngine.js';
import { resolveTeamTag } from '../utils/teamTag.js';
import { toPositiveInt, parseBool } from '../utils/security.js';
import { logger } from '../utils/logger.js';
import { io } from '../index.js';
import {
  getOrCreateRoomState,
  clearRoomMatchEndingState,
  broadcastPredictionState,
} from '../socket.js';
import {
  clearMatchPredictionCache,
  trainAndEvaluatePredictionModel,
} from '../utils/winPredictor.js';
import { GAME_MAP_CATALOG, resolveMapEntry } from '../utils/mapCatalog.js';

const router = express.Router();

async function fetchTournamentWithLayout(id, userId = null) {
  const sql = userId
    ? `SELECT t.*, tm.template_name, tm.leaderboard_position, tm.top4_position, tm.sponsor_position,
              tm.show_rank, tm.show_logo, tm.show_alive_dots, tm.show_kills, tm.show_total_pts,
              tm.accent_color, tm.bg_opacity, tm.sponsor_logos_json, tm.layout_geometry_json
       FROM tournaments t
       LEFT JOIN templates tm ON t.template_id = tm.id
       WHERE t.id = ? AND t.user_id = ?`
    : `SELECT t.*, tm.template_name, tm.leaderboard_position, tm.top4_position, tm.sponsor_position,
              tm.show_rank, tm.show_logo, tm.show_alive_dots, tm.show_kills, tm.show_total_pts,
              tm.accent_color, tm.bg_opacity, tm.sponsor_logos_json, tm.layout_geometry_json
       FROM tournaments t
       LEFT JOIN templates tm ON t.template_id = tm.id
       WHERE t.id = ?`;
  return queryOne(sql, userId ? [id, userId] : [id]);
}

// Shared validated map catalog endpoint (contains supplied BGMI & Free Fire maps + availability flags)
router.get('/maps/catalog', (req, res) => {
  res.json({ catalog: GAME_MAP_CATALOG });
});

function normalizeGameName(raw) {
  if (raw === 'Free Fire MAX' || raw === 'Free Fire') return 'Free Fire';
  if (raw === 'BGMI') return 'BGMI';
  return null;
}

function parseKillPointValue(raw, fallback = 1) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 100) return null;
  return parsed;
}

function parseChampionRushConfig(body) {
  const enabled = parseBool(body.champion_rush_enabled, false);
  if (!enabled) {
    return { valid: true, enabled: false, target: null };
  }
  const rawTarget = body.champion_rush_target;
  if (rawTarget === undefined || rawTarget === null || String(rawTarget).trim() === '') {
    return { valid: false, error: 'Champion Rush Target Points is required when Champion Rush is enabled.' };
  }
  const str = String(rawTarget).trim();
  if (!/^\d+$/.test(str)) {
    return { valid: false, error: 'Champion Rush Target Points must be a positive whole number.' };
  }
  const target = parseInt(str, 10);
  if (!Number.isInteger(target) || target <= 0 || target > 100000) {
    return { valid: false, error: 'Champion Rush Target Points must be greater than 0.' };
  }
  return { valid: true, enabled: true, target };
}

function extractUploadedTeamAssets(files) {
  const logosBySlot = {};
  const imagesBySlot = {};
  const logosByTeamId = {};
  const imagesByTeamId = {};

  if (!Array.isArray(files)) {
    return { logosBySlot, imagesBySlot, logosByTeamId, imagesByTeamId };
  }

  for (const file of files) {
    const fieldName = file.fieldname || '';

    const logoIdMatch = fieldName.match(/^team_logo_id_(\d+)$/i);
    if (logoIdMatch) {
      logosByTeamId[parseInt(logoIdMatch[1], 10)] = `/uploads/team-logos/${file.filename}`;
      continue;
    }

    const imageIdMatch = fieldName.match(/^team_image_id_(\d+)$/i);
    if (imageIdMatch) {
      imagesByTeamId[parseInt(imageIdMatch[1], 10)] = `/uploads/team-images/${file.filename}`;
      continue;
    }

    const logoSlotMatch = fieldName.match(/^team_logo_slot_(\d+)$/i);
    if (logoSlotMatch) {
      logosBySlot[parseInt(logoSlotMatch[1], 10)] = `/uploads/team-logos/${file.filename}`;
      continue;
    }

    const imageSlotMatch = fieldName.match(/^team_image_slot_(\d+)$/i);
    if (imageSlotMatch) {
      imagesBySlot[parseInt(imageSlotMatch[1], 10)] = `/uploads/team-images/${file.filename}`;
      continue;
    }

    const logoIdxMatch = fieldName.match(/^team_logo_(\d+)$/i);
    if (logoIdxMatch) {
      const slot = parseInt(logoIdxMatch[1], 10) + 1;
      if (!logosBySlot[slot]) {
        logosBySlot[slot] = `/uploads/team-logos/${file.filename}`;
      }
      continue;
    }

    const imageIdxMatch = fieldName.match(/^team_image_(\d+)$/i);
    if (imageIdxMatch) {
      const slot = parseInt(imageIdxMatch[1], 10) + 1;
      if (!imagesBySlot[slot]) {
        imagesBySlot[slot] = `/uploads/team-images/${file.filename}`;
      }
    }
  }

  return { logosBySlot, imagesBySlot, logosByTeamId, imagesByTeamId };
}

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
      ...serializeTournamentMeta(t),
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
    const championTeam = tournament.champion_team_id
      ? overallStandings.find((r) => Number(r.team_id) === Number(tournament.champion_team_id)) || null
      : null;

    res.json({
      tournament: {
        ...serializeTournamentMeta(tournament),
        placement_points: JSON.parse(tournament.placement_points_json || '[]'),
        champion_team: championTeam,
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
    const tournament = await fetchTournamentWithLayout(id, ownerId);

    if (!tournament) {
      return res.status(404).json({ error: 'Tournament not found' });
    }

    const rawTeams = await query(
      'SELECT * FROM match_teams WHERE tournament_id = ? ORDER BY slot_number',
      [id]
    );
    const teams = await computeTournamentStandings(tournament, rawTeams);
    const dbShim = { queryOne, query, execute };
    const [scoringStarted, crLocked] = await Promise.all([
      hasTournamentScoringStarted(tournament, dbShim),
      hasChampionRushLock(tournament, dbShim),
    ]);

    const overallStandings = tournament.champion_team_id
      ? await computeOverallStandings(tournament)
      : [];
    const championTeam = tournament.champion_team_id
      ? overallStandings.find((r) => Number(r.team_id) === Number(tournament.champion_team_id)) || null
      : null;

    res.json({
      tournament: {
        ...serializeTournamentMeta(tournament),
        placement_points: JSON.parse(tournament.placement_points_json || '[]'),
        sponsor_logos: tournament.sponsor_logos_json ? JSON.parse(tournament.sponsor_logos_json) : [],
        has_scoring_started: scoringStarted,
        has_champion_rush_lock: crLocked,
        champion_team: championTeam,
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
  tournamentAssetsUpload,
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
        stage_label = 'GRAND FINALS',
      } = req.body;

      const normalizedGame = normalizeGameName(game_name);
      if (!tournament_name || !String(tournament_name).trim() || !normalizedGame || !total_teams) {
        cleanupUploadedFiles(req);
        return res.status(400).json({ error: 'Tournament name, valid game, and total teams required' });
      }

      const teamsCount = parseInt(total_teams, 10);
      if (!Number.isInteger(teamsCount) || teamsCount < 2 || teamsCount > 64) {
        cleanupUploadedFiles(req);
        return res.status(400).json({ error: 'Total teams must be an integer between 2 and 64' });
      }

      const killVal = parseKillPointValue(kill_point_value, 1);
      if (killVal === null) {
        cleanupUploadedFiles(req);
        return res.status(400).json({ error: 'Kill point value must be a non-negative integer (0-100)' });
      }

      const crConfig = parseChampionRushConfig(req.body);
      if (!crConfig.valid) {
        cleanupUploadedFiles(req);
        return res.status(400).json({ error: crConfig.error });
      }

      let placementPoints = [];
      try {
        const parsedPts = placement_points_json ? JSON.parse(placement_points_json) : [];
        if (Array.isArray(parsedPts)) {
          placementPoints = parsedPts.map((p) => Math.min(1000, Math.max(0, parseInt(p, 10) || 0)));
        }
      } catch {
        cleanupUploadedFiles(req);
        return res.status(400).json({ error: 'Invalid placement_points_json format' });
      }

      let verifiedTemplateId = null;
      if (template_id) {
        const parsedTplId = toPositiveInt(template_id);
        if (!parsedTplId) {
          cleanupUploadedFiles(req);
          return res.status(400).json({ error: 'Invalid template_id' });
        }
        const ownedTemplate = await queryOne('SELECT id FROM templates WHERE id = ? AND user_id = ?', [
          parsedTplId,
          req.user.id,
        ]);
        if (!ownedTemplate) {
          cleanupUploadedFiles(req);
          return res.status(403).json({ error: 'Access denied to the selected template' });
        }
        verifiedTemplateId = ownedTemplate.id;
      }

      const streamKey = crypto.randomBytes(16).toString('hex');
      const startMatchNum = Math.max(1, parseInt(current_match_number, 10) || 1);
      const resolvedMap = resolveMapEntry(
        normalizedGame,
        String(current_map_name || (normalizedGame === 'Free Fire' ? 'Bermuda' : 'Erangel')).trim().slice(0, 80)
      );
      const mapName = resolvedMap.name;
      const initialMatchLabel = String(match_label || `GAME ${startMatchNum}`).trim().slice(0, 80);
      const cleanStageLabel = String(stage_label || 'GRAND FINALS').trim().slice(0, 80);
      const cleanTourneyName = String(tournament_name).trim().slice(0, 200);
      const victoryAnimEnabled = parseBool(req.body.victory_animation_enabled, true);
      const respawnEnabled = parseBool(req.body.respawn_enabled, true);

      const { logosBySlot, imagesBySlot } = extractUploadedTeamAssets(req.files);
      const usedAssetUrls = new Set();

      const tournamentId = await withTransaction(async (tx) => {
        const tournamentResult = await tx.execute(
          `INSERT INTO tournaments (
            user_id, template_id, tournament_name, game_name, total_teams,
            kill_point_value, placement_points_json, stream_key,
            current_match_number, current_map_name, match_label, stage_label,
            champion_rush_enabled, champion_rush_target, victory_animation_enabled, respawn_enabled
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            req.user.id,
            verifiedTemplateId,
            cleanTourneyName,
            normalizedGame,
            teamsCount,
            killVal,
            JSON.stringify(placementPoints),
            streamKey,
            startMatchNum,
            mapName,
            initialMatchLabel,
            cleanStageLabel,
            crConfig.enabled,
            crConfig.target,
            victoryAnimEnabled,
            respawnEnabled,
          ]
        );

        const tid = tournamentResult.insertId;
        const teamData = req.body;

        for (let i = 1; i <= teamsCount; i++) {
          const teamName = String(teamData[`team_name_${i}`] || `Team ${i}`).trim().slice(0, 120);
          const rawTag = teamData[`team_tag_${i}`];
          const teamTag = resolveTeamTag(teamName, rawTag, i);
          const teamLogoUrl = logosBySlot[i] || null;
          const teamImageUrl = imagesBySlot[i] || null;
          if (teamLogoUrl) usedAssetUrls.add(teamLogoUrl);
          if (teamImageUrl) usedAssetUrls.add(teamImageUrl);

          await tx.execute(
            `INSERT INTO match_teams (tournament_id, slot_number, team_name, team_tag, team_logo_url, team_image_url)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [tid, i, teamName, teamTag, teamLogoUrl, teamImageUrl]
          );
        }

        return tid;
      });

      // Clean up any stray uploaded files that did not correspond to a valid slot 1..teamsCount
      if (Array.isArray(req.files)) {
        for (const f of req.files) {
          const folder = /team_image/i.test(f.fieldname || '') ? 'team-images' : 'team-logos';
          const relUrl = `/uploads/${folder}/${f.filename}`;
          if (!usedAssetUrls.has(relUrl)) {
            safeDeleteUpload(relUrl);
          }
        }
      }

      const tournament = await fetchTournamentWithLayout(tournamentId);
      const teams = await computeTournamentStandings(tournament);

      res.status(201).json({
        tournament: {
          ...serializeTournamentMeta(tournament),
          placement_points: placementPoints,
          teams,
        },
      });
    } catch (error) {
      cleanupUploadedFiles(req);
      logger.error('CREATE_TOURNAMENT_ERROR', { message: error.message });
      res.status(500).json({ error: 'Failed to create tournament' });
    }
  },
  handleUploadError
);

// Update existing tournament & roster assets safely (Organizers & Admins only)
const handleUpdateTournament = async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) {
      cleanupUploadedFiles(req);
      return res.status(400).json({ error: 'Invalid tournament ID' });
    }

    const existing = await queryOne(
      'SELECT * FROM tournaments WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );
    if (!existing) {
      cleanupUploadedFiles(req);
      return res.status(404).json({ error: 'Tournament not found' });
    }

    const { logosBySlot, imagesBySlot, logosByTeamId, imagesByTeamId } = extractUploadedTeamAssets(req.files);
    const filesToDeleteAfterCommit = [];
    const usedNewAssetUrls = new Set();

    await withTransaction(async (tx) => {
      const lockedTourney = await tx.queryOne('SELECT * FROM tournaments WHERE id = ? FOR UPDATE', [id]);
      const existingTeams = await tx.query(
        'SELECT * FROM match_teams WHERE tournament_id = ? ORDER BY slot_number ASC FOR UPDATE',
        [id]
      );

      const scoringStarted = await hasTournamentScoringStarted(lockedTourney, tx);
      const crLocked = await hasChampionRushLock(lockedTourney, tx);

      const cleanTourneyName =
        req.body.tournament_name !== undefined
          ? String(req.body.tournament_name).trim().slice(0, 200)
          : lockedTourney.tournament_name;
      if (!cleanTourneyName) {
        const err = new Error('Tournament name cannot be empty.');
        err.status = 400;
        throw err;
      }

      // Game name check
      let nextGameName = lockedTourney.game_name;
      if (req.body.game_name !== undefined) {
        const normalized = normalizeGameName(req.body.game_name);
        if (!normalized) {
          const err = new Error('Invalid game name.');
          err.status = 400;
          throw err;
        }
        if (scoringStarted && normalized !== lockedTourney.game_name) {
          const err = new Error('Game type cannot be changed after tournament scoring has started.');
          err.status = 400;
          throw err;
        }
        nextGameName = normalized;
      }

      // Total teams check
      let nextTotalTeams = Number(lockedTourney.total_teams);
      if (req.body.total_teams !== undefined) {
        const parsedCount = parseInt(req.body.total_teams, 10);
        if (!Number.isInteger(parsedCount) || parsedCount < 2 || parsedCount > 64) {
          const err = new Error('Total teams must be an integer between 2 and 64.');
          err.status = 400;
          throw err;
        }
        if (scoringStarted && parsedCount !== Number(lockedTourney.total_teams)) {
          const err = new Error('Lobby size cannot be changed after tournament scoring has started.');
          err.status = 400;
          throw err;
        }
        nextTotalTeams = parsedCount;
      }

      // Template ownership check
      let nextTemplateId = lockedTourney.template_id;
      if (req.body.template_id !== undefined) {
        if (!req.body.template_id) {
          nextTemplateId = null;
        } else {
          const parsedTplId = toPositiveInt(req.body.template_id);
          if (!parsedTplId) {
            const err = new Error('Invalid template_id.');
            err.status = 400;
            throw err;
          }
          const ownedTemplate = await tx.queryOne('SELECT id FROM templates WHERE id = ? AND user_id = ?', [
            parsedTplId,
            req.user.id,
          ]);
          if (!ownedTemplate) {
            const err = new Error('Access denied to the selected template.');
            err.status = 403;
            throw err;
          }
          nextTemplateId = ownedTemplate.id;
        }
      }

      // Kill point value
      let nextKillPointValue = Number.isFinite(Number(lockedTourney.kill_point_value))
        ? Number(lockedTourney.kill_point_value)
        : 1;
      if (req.body.kill_point_value !== undefined) {
        const parsedKill = parseKillPointValue(req.body.kill_point_value, nextKillPointValue);
        if (parsedKill === null) {
          const err = new Error('Kill point value must be an integer between 0 and 100.');
          err.status = 400;
          throw err;
        }
        nextKillPointValue = parsedKill;
      }

      // Placement points JSON
      let nextPlacementJson = lockedTourney.placement_points_json;
      if (req.body.placement_points_json !== undefined) {
        try {
          const parsedPts = JSON.parse(req.body.placement_points_json);
          if (!Array.isArray(parsedPts)) throw new Error('Not array');
          const sanitized = parsedPts.map((p) => Math.min(1000, Math.max(0, parseInt(p, 10) || 0)));
          nextPlacementJson = JSON.stringify(sanitized);
        } catch {
          const err = new Error('Invalid placement_points_json format.');
          err.status = 400;
          throw err;
        }
      }

      // Champion Rush config safety check
      let nextCrEnabled = Boolean(lockedTourney.champion_rush_enabled);
      let nextCrTarget = lockedTourney.champion_rush_target ? Number(lockedTourney.champion_rush_target) : null;
      if (req.body.champion_rush_enabled !== undefined || req.body.champion_rush_target !== undefined) {
        const crPayload = {
          champion_rush_enabled:
            req.body.champion_rush_enabled !== undefined
              ? req.body.champion_rush_enabled
              : nextCrEnabled,
          champion_rush_target:
            req.body.champion_rush_target !== undefined
              ? req.body.champion_rush_target
              : nextCrTarget,
        };
        const crCheck = parseChampionRushConfig(crPayload);
        if (!crCheck.valid) {
          const err = new Error(crCheck.error);
          err.status = 400;
          throw err;
        }

        const isChangingCr =
          crCheck.enabled !== nextCrEnabled ||
          (crCheck.enabled && Number(crCheck.target) !== Number(nextCrTarget));

        if (isChangingCr && crLocked) {
          const err = new Error(
            'Champion Rush format cannot be altered after teams have qualified or a tournament champion is crowned. Reset tournament points first.'
          );
          err.status = 400;
          throw err;
        }

        nextCrEnabled = crCheck.enabled;
        nextCrTarget = crCheck.target;
      }

      const rawMapInput =
        req.body.current_map_name !== undefined
          ? String(req.body.current_map_name).trim().slice(0, 80) || lockedTourney.current_map_name
          : lockedTourney.current_map_name;
      const nextMapName = resolveMapEntry(nextGameName, rawMapInput).name;
      const nextMatchLabel =
        req.body.match_label !== undefined
          ? String(req.body.match_label).trim().slice(0, 80) || lockedTourney.match_label
          : lockedTourney.match_label;
      const nextStageLabel =
        req.body.stage_label !== undefined
          ? String(req.body.stage_label).trim().slice(0, 80) || lockedTourney.stage_label
          : lockedTourney.stage_label;
      const nextRespawnEnabled =
        req.body.respawn_enabled !== undefined
          ? parseBool(req.body.respawn_enabled, true)
          : lockedTourney.respawn_enabled === null || lockedTourney.respawn_enabled === undefined
            ? true
            : Boolean(lockedTourney.respawn_enabled);

      await tx.execute(
        `UPDATE tournaments
         SET tournament_name = ?,
             game_name = ?,
             template_id = ?,
             total_teams = ?,
             kill_point_value = ?,
             placement_points_json = ?,
             current_map_name = ?,
             match_label = ?,
             stage_label = ?,
             champion_rush_enabled = ?,
             champion_rush_target = ?,
             respawn_enabled = ?
         WHERE id = ? AND user_id = ?`,
        [
          cleanTourneyName,
          nextGameName,
          nextTemplateId,
          nextTotalTeams,
          nextKillPointValue,
          nextPlacementJson,
          nextMapName,
          nextMatchLabel,
          nextStageLabel,
          nextCrEnabled,
          nextCrTarget,
          nextRespawnEnabled,
          id,
          req.user.id,
        ]
      );

      // Update existing teams (preserving team IDs, slot numbers, scores, and existing assets unless replaced/removed)
      const teamBySlot = new Map();
      for (const et of existingTeams) {
        teamBySlot.set(Number(et.slot_number), et);
      }

      for (let slot = 1; slot <= nextTotalTeams; slot++) {
        const existingTeam = teamBySlot.get(slot);
        if (existingTeam) {
          const teamId = existingTeam.id;
          const nameInput = req.body[`team_name_id_${teamId}`] ?? req.body[`team_name_${slot}`];
          const tagInput = req.body[`team_tag_id_${teamId}`] ?? req.body[`team_tag_${slot}`];

          const nextName =
            nameInput !== undefined
              ? String(nameInput).trim().slice(0, 120) || existingTeam.team_name
              : existingTeam.team_name;
          const nextTag =
            tagInput !== undefined
              ? resolveTeamTag(nextName, tagInput, slot)
              : resolveTeamTag(nextName, existingTeam.team_tag, slot);

          const removeLogo =
            parseBool(req.body[`remove_team_logo_id_${teamId}`], false) ||
            parseBool(req.body[`remove_team_logo_slot_${slot}`], false);
          const removeImage =
            parseBool(req.body[`remove_team_image_id_${teamId}`], false) ||
            parseBool(req.body[`remove_team_image_slot_${slot}`], false);

          const newLogo = logosByTeamId[teamId] || logosBySlot[slot] || null;
          const newImage = imagesByTeamId[teamId] || imagesBySlot[slot] || null;

          let nextLogoUrl = existingTeam.team_logo_url;
          if (newLogo) {
            if (existingTeam.team_logo_url) filesToDeleteAfterCommit.push(existingTeam.team_logo_url);
            nextLogoUrl = newLogo;
            usedNewAssetUrls.add(newLogo);
          } else if (removeLogo) {
            if (existingTeam.team_logo_url) filesToDeleteAfterCommit.push(existingTeam.team_logo_url);
            nextLogoUrl = null;
          }

          let nextImageUrl = existingTeam.team_image_url;
          if (newImage) {
            if (existingTeam.team_image_url) filesToDeleteAfterCommit.push(existingTeam.team_image_url);
            nextImageUrl = newImage;
            usedNewAssetUrls.add(newImage);
          } else if (removeImage) {
            if (existingTeam.team_image_url) filesToDeleteAfterCommit.push(existingTeam.team_image_url);
            nextImageUrl = null;
          }

          await tx.execute(
            `UPDATE match_teams
             SET team_name = ?, team_tag = ?, team_logo_url = ?, team_image_url = ?
             WHERE id = ? AND tournament_id = ?`,
            [nextName, nextTag, nextLogoUrl, nextImageUrl, teamId, id]
          );
        } else {
          // Only possible before scoring starts when increasing lobby size
          const nameInput = req.body[`team_name_${slot}`] || `Team ${slot}`;
          const tagInput = req.body[`team_tag_${slot}`];
          const nextName = String(nameInput).trim().slice(0, 120);
          const nextTag = resolveTeamTag(nextName, tagInput, slot);
          const newLogo = logosBySlot[slot] || null;
          const newImage = imagesBySlot[slot] || null;
          if (newLogo) usedNewAssetUrls.add(newLogo);
          if (newImage) usedNewAssetUrls.add(newImage);

          await tx.execute(
            `INSERT INTO match_teams (tournament_id, slot_number, team_name, team_tag, team_logo_url, team_image_url)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [id, slot, nextName, nextTag, newLogo, newImage]
          );
        }
      }

      // If lobby size shrank before scoring started, remove trailing slots & schedule asset cleanup
      if (!scoringStarted && existingTeams.length > nextTotalTeams) {
        for (const et of existingTeams) {
          if (Number(et.slot_number) > nextTotalTeams) {
            if (et.team_logo_url) filesToDeleteAfterCommit.push(et.team_logo_url);
            if (et.team_image_url) filesToDeleteAfterCommit.push(et.team_image_url);
          }
        }
        await tx.execute('DELETE FROM match_teams WHERE tournament_id = ? AND slot_number > ?', [
          id,
          nextTotalTeams,
        ]);
      }

      if (nextCrEnabled) {
        const refreshedForEval = await tx.queryOne('SELECT * FROM tournaments WHERE id = ?', [id]);
        await evaluateChampionRushQualifications(refreshedForEval, tx);
      }
    });

    for (const oldPath of filesToDeleteAfterCommit) {
      safeDeleteUpload(oldPath);
    }
    if (Array.isArray(req.files)) {
      for (const f of req.files) {
        const folder = /team_image/i.test(f.fieldname || '') ? 'team-images' : 'team-logos';
        const relUrl = `/uploads/${folder}/${f.filename}`;
        if (!usedNewAssetUrls.has(relUrl)) {
          safeDeleteUpload(relUrl);
        }
      }
    }

    const updatedTournament = await fetchTournamentWithLayout(id);
    const serializedTourney = serializeTournamentMeta(updatedTournament);
    const teams = await computeTournamentStandings(updatedTournament);
    const overallStandings = await computeOverallStandings(updatedTournament);
    const placementPoints = JSON.parse(updatedTournament.placement_points_json || '[]');

    const roomName = `stream_${updatedTournament.stream_key}`;
    io.to(roomName).emit('tournament_updated', {
      tournament: {
        ...serializedTourney,
        placement_points: placementPoints,
      },
      teams,
      overallStandings,
    });
    io.to(roomName).emit('match_state_updated', {
      teams,
      tournament: serializedTourney,
    });
    io.to(roomName).emit('match_updated', {
      tournament: {
        ...serializedTourney,
        placement_points: placementPoints,
      },
      teams,
      overallStandings,
    });
    io.to(roomName).emit('match_meta_updated', {
      matchLabel: updatedTournament.match_label || `GAME ${updatedTournament.current_match_number || 1}`,
      stageLabel: updatedTournament.stage_label || 'GRAND FINALS',
    });

    res.json({
      success: true,
      tournament: {
        ...serializedTourney,
        placement_points: placementPoints,
        teams,
      },
    });
  } catch (error) {
    cleanupUploadedFiles(req);
    const status = error.status || 500;
    if (status >= 500) {
      logger.error('UPDATE_TOURNAMENT_ERROR', { message: error.message });
    }
    res.status(status).json({ error: error.message || 'Failed to update tournament' });
  }
};

router.put(
  '/:id',
  authenticateToken,
  requireOrganizerOrAdmin,
  tournamentAssetsUpload,
  verifyUploadedImages,
  handleUpdateTournament,
  handleUploadError
);

router.patch(
  '/:id',
  authenticateToken,
  requireOrganizerOrAdmin,
  tournamentAssetsUpload,
  verifyUploadedImages,
  handleUpdateTournament,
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

    if (tournament.status === 'completed' || Boolean(tournament.champion_team_id)) {
      return res.status(409).json({
        error: 'Tournament is completed with a confirmed Champion. Reset points or reopen the tournament before starting a new match.',
      });
    }

    const curMatch = Number(tournament.current_match_number) || 1;
    const nextMatchNum = Math.max(1, parseInt(req.body?.next_match_number, 10) || curMatch + 1);
    const rawNextMap = String(
      req.body?.map_name || tournament.current_map_name || (tournament.game_name === 'Free Fire' ? 'Bermuda' : 'Erangel')
    )
      .trim()
      .slice(0, 80);
    const nextMapEntry = resolveMapEntry(tournament.game_name, rawNextMap);
    const nextMapName = nextMapEntry.name;
    const nextMatchLabel = `GAME ${nextMatchNum}`;

    const placementPoints = JSON.parse(tournament.placement_points_json || '[]');
    const killPointValue = Number.isFinite(Number(tournament.kill_point_value))
      ? Number(tournament.kill_point_value)
      : 1;

    await withTransaction(async (tx) => {
      const lockedTourney = await tx.queryOne('SELECT * FROM tournaments WHERE id = ? FOR UPDATE', [id]);
      if (lockedTourney.status === 'completed' || Boolean(lockedTourney.champion_team_id)) {
        const err = new Error('Tournament is already completed.');
        err.status = 409;
        throw err;
      }

      const liveTeams = await tx.query('SELECT * FROM match_teams WHERE tournament_id = ? FOR UPDATE', [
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

      // Evaluate Champion Rush before advancing match number so activation match reflects curMatch if reached via archived points
      await evaluateChampionRushQualifications(lockedTourney, tx);

      await tx.execute(
        'UPDATE tournaments SET current_match_number = ?, current_map_name = ?, match_label = ? WHERE id = ?',
        [nextMatchNum, nextMapName, nextMatchLabel, tournament.id]
      );

      await tx.execute(
        'DELETE FROM match_kill_leader_state WHERE tournament_id = ? AND match_number >= ?',
        [tournament.id, nextMatchNum]
      );

      // Reset ONLY per-match fields; preserve Champion Rush qualification permanently
      await tx.execute(
        `UPDATE match_teams SET
          kills = 0,
          placement_rank = NULL,
          is_eliminated = FALSE,
          pre_elim_statuses = NULL,
          p1_alive = TRUE,
          p2_alive = TRUE,
          p3_alive = TRUE,
          p4_alive = TRUE,
          p1_knocked = FALSE,
          p2_knocked = FALSE,
          p3_knocked = FALSE,
          p4_knocked = FALSE,
          p1_status = 'ALIVE',
          p2_status = 'ALIVE',
          p3_status = 'ALIVE',
          p4_status = 'ALIVE'
         WHERE tournament_id = ?`,
        [tournament.id]
      );
    });

    clearMatchPredictionCache(tournament.id, curMatch);
    const roomState = clearRoomMatchEndingState(tournament.stream_key, true);

    const updatedTournament = await fetchTournamentWithLayout(tournament.id);
    const serializedTourney = serializeTournamentMeta(updatedTournament);
    const teams = await computeTournamentStandings(updatedTournament);
    const overallStandings = await computeOverallStandings(updatedTournament);

    const roomName = `stream_${tournament.stream_key}`;
    io.to(roomName).emit('animations_cleared', { reason: 'next_match' });
    io.to(roomName).emit('presentation_state_updated', roomState.presentation);
    io.to(roomName).emit('overlay_controls_updated', roomState.controls);
    io.to(roomName).emit('match_state', { teams, tournament: serializedTourney });
    io.to(roomName).emit('match_state_updated', { teams, tournament: serializedTourney });
    io.to(roomName).emit('match_updated', {
      tournament: serializedTourney,
      teams,
      overallStandings,
      current_match_number: nextMatchNum,
      current_map_name: nextMapName,
    });
    io.to(roomName).emit('match_meta_updated', {
      matchLabel: nextMatchLabel,
      stageLabel: updatedTournament.stage_label || 'GRAND FINALS',
    });
    await broadcastPredictionState(io, tournament.stream_key, updatedTournament, teams, {
      recordSnapshot: false,
    });

    res.json({
      tournament: {
        ...serializedTourney,
        placement_points: placementPoints,
        teams,
      },
    });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) logger.error('NEXT_MATCH_ERROR', { message: error.message });
    res.status(status).json({ error: error.message || 'Failed to advance to next match' });
  }
});

// Get match results for a specific match number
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
      `SELECT mr.*, mt.slot_number, mt.team_name, mt.team_tag, mt.team_logo_url, mt.team_image_url
       FROM match_results mr
       JOIN match_teams mt ON mr.team_id = mt.id
       WHERE mr.tournament_id = ? AND mr.match_number = ?
       ORDER BY mt.slot_number ASC`,
      [tournament.id, matchNum]
    );

    res.json({
      matchNumber: matchNum,
      results: results.map((r) => ({
        ...r,
        team_tag: resolveTeamTag(r.team_name, r.team_tag, r.slot_number),
      })),
    });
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

    if (tournament.status === 'completed' || Boolean(tournament.champion_team_id)) {
      return res.status(409).json({
        error: 'Tournament is completed with a confirmed Champion. Reset points or reopen tournament to edit match results.',
      });
    }

    const matchNum = Math.max(1, parseInt(req.params.matchNumber, 10) || 1);
    const results = Array.isArray(req.body?.results) ? req.body.results : [];
    const mapName = String(req.body?.map_name || tournament.current_map_name || '').trim().slice(0, 80);
    const placementPoints = JSON.parse(tournament.placement_points_json || '[]');
    const killPointValue = Number.isFinite(Number(tournament.kill_point_value))
      ? Number(tournament.kill_point_value)
      : 1;

    await withTransaction(async (tx) => {
      const validTeamRows = await tx.query('SELECT id FROM match_teams WHERE tournament_id = ? FOR UPDATE', [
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

      await evaluateChampionRushQualifications(tournament, tx);

      // Keep prediction snapshot labels aligned when historical match winner is corrected
      const topWinner = results.find((r) => parseInt(r.placement_rank, 10) === 1 && validTeamIds.has(toPositiveInt(r.team_id)));
      if (topWinner) {
        await tx.execute(
          'UPDATE prediction_snapshots SET verified_winner_team_id = ? WHERE tournament_id = ? AND match_number = ?',
          [toPositiveInt(topWinner.team_id), tournament.id, matchNum]
        );
      }
    });

    const refreshedTournament = await queryOne('SELECT * FROM tournaments WHERE id = ?', [tournament.id]);
    const serializedTourney = serializeTournamentMeta(refreshedTournament);
    const teams = await computeTournamentStandings(refreshedTournament);
    const overallStandings = await computeOverallStandings(refreshedTournament);

    io.to(`stream_${tournament.stream_key}`).emit('match_updated', {
      tournament: serializedTourney,
      teams,
      overallStandings,
      matchNumber: matchNum,
    });
    io.to(`stream_${tournament.stream_key}`).emit('match_state_updated', {
      teams,
      tournament: serializedTourney,
    });
    await broadcastPredictionState(io, tournament.stream_key, refreshedTournament, teams, {
      recordSnapshot: false,
    });

    res.json({
      success: true,
      matchNumber: matchNum,
      tournament: serializedTourney,
      teams,
      overallStandings,
    });
  } catch (error) {
    logger.error('UPDATE_MATCH_RESULTS_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to update match results' });
  }
});

// Complete Tournament Points Reset (Organizers & Admins only, Atomic Transaction)
router.post('/:id/reset-points', authenticateToken, requireOrganizerOrAdmin, async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid tournament ID' });

    const existing = await queryOne(
      'SELECT * FROM tournaments WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );
    if (!existing) {
      return res.status(404).json({ error: 'Tournament not found' });
    }

    await withTransaction(async (tx) => {
      const lockedTourney = await tx.queryOne('SELECT * FROM tournaments WHERE id = ? FOR UPDATE', [id]);
      if (!lockedTourney) {
        const err = new Error('Tournament not found');
        err.status = 404;
        throw err;
      }

      await tx.execute('DELETE FROM match_results WHERE tournament_id = ?', [id]);
      await tx.execute('DELETE FROM prediction_snapshots WHERE tournament_id = ?', [id]);
      await tx.execute('DELETE FROM player_lifecycle_events WHERE tournament_id = ?', [id]);
      await tx.execute('DELETE FROM match_kill_leader_state WHERE tournament_id = ?', [id]);

      await tx.execute(
        `UPDATE match_teams SET
          kills = 0,
          placement_rank = NULL,
          is_eliminated = FALSE,
          pre_elim_statuses = NULL,
          p1_alive = TRUE,
          p2_alive = TRUE,
          p3_alive = TRUE,
          p4_alive = TRUE,
          p1_knocked = FALSE,
          p2_knocked = FALSE,
          p3_knocked = FALSE,
          p4_knocked = FALSE,
          p1_status = 'ALIVE',
          p2_status = 'ALIVE',
          p3_status = 'ALIVE',
          p4_status = 'ALIVE',
          champion_rush_qualified = FALSE,
          champion_rush_match = NULL,
          champion_rush_qualified_at = NULL
         WHERE tournament_id = ?`,
        [id]
      );

      await tx.execute(
        `UPDATE tournaments SET
          champion_team_id = NULL,
          champion_match_number = NULL,
          completed_at = NULL,
          status = CASE WHEN status = 'completed' THEN 'live' ELSE status END
         WHERE id = ?`,
        [id]
      );
    });

    clearMatchPredictionCache(id);
    const roomState = clearRoomMatchEndingState(existing.stream_key, true);

    const updatedTournament = await fetchTournamentWithLayout(id);
    const serializedTourney = serializeTournamentMeta(updatedTournament);
    const teams = await computeTournamentStandings(updatedTournament);
    const overallStandings = await computeOverallStandings(updatedTournament);
    const placementPoints = JSON.parse(updatedTournament.placement_points_json || '[]');

    const roomName = `stream_${updatedTournament.stream_key}`;
    io.to(roomName).emit('animations_cleared', { reason: 'points_reset' });
    io.to(roomName).emit('presentation_state_updated', roomState.presentation);
    io.to(roomName).emit('overlay_controls_updated', roomState.controls);
    io.to(roomName).emit('tournament_points_reset', {
      tournament: {
        ...serializedTourney,
        placement_points: placementPoints,
      },
      teams,
      overallStandings,
    });
    io.to(roomName).emit('match_state', { teams, tournament: serializedTourney });
    io.to(roomName).emit('match_state_updated', { teams, tournament: serializedTourney });
    io.to(roomName).emit('match_updated', {
      tournament: {
        ...serializedTourney,
        placement_points: placementPoints,
      },
      teams,
      overallStandings,
    });
    await broadcastPredictionState(io, updatedTournament.stream_key, updatedTournament, teams, {
      recordSnapshot: false,
    });

    logger.security('TOURNAMENT_POINTS_RESET', {
      userId: req.user.id,
      tournamentId: id,
      ip: req.ip,
    });

    res.json({
      success: true,
      message: 'All tournament points and Champion Rush progress have been reset.',
      tournament: {
        ...serializedTourney,
        placement_points: placementPoints,
        teams,
      },
      overallStandings,
    });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) logger.error('RESET_POINTS_ERROR', { message: error.message });
    res.status(status).json({ error: error.message || 'Failed to reset tournament points' });
  }
});

// Deliberate Reopen of Completed Tournament (Organizers & Admins only)
router.post('/:id/reopen', authenticateToken, requireOrganizerOrAdmin, async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid tournament ID' });

    const existing = await queryOne(
      'SELECT * FROM tournaments WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );
    if (!existing) {
      return res.status(404).json({ error: 'Tournament not found' });
    }

    await execute(
      `UPDATE tournaments
       SET status = 'live',
           champion_team_id = NULL,
           champion_match_number = NULL,
           completed_at = NULL
       WHERE id = ? AND user_id = ?`,
      [id, req.user.id]
    );

    const updatedTournament = await fetchTournamentWithLayout(id);
    const serializedTourney = serializeTournamentMeta(updatedTournament);
    const teams = await computeTournamentStandings(updatedTournament);
    const overallStandings = await computeOverallStandings(updatedTournament);

    const roomState = clearRoomMatchEndingState(updatedTournament.stream_key, true);
    const roomName = `stream_${updatedTournament.stream_key}`;
    io.to(roomName).emit('animations_cleared', { reason: 'reopen' });
    io.to(roomName).emit('presentation_state_updated', roomState.presentation);
    io.to(roomName).emit('overlay_controls_updated', roomState.controls);
    io.to(roomName).emit('match_updated', {
      tournament: serializedTourney,
      teams,
      overallStandings,
    });
    io.to(roomName).emit('match_state_updated', { teams, tournament: serializedTourney });
    await broadcastPredictionState(io, updatedTournament.stream_key, updatedTournament, teams, {
      recordSnapshot: false,
    });

    res.json({
      success: true,
      tournament: {
        ...serializedTourney,
        placement_points: JSON.parse(updatedTournament.placement_points_json || '[]'),
        teams,
      },
    });
  } catch (error) {
    logger.error('REOPEN_TOURNAMENT_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to reopen tournament' });
  }
});

// Persist Victory Animation Toggle via REST as well (Organizers or overlay-permitted crew)
router.patch('/:id/victory-animation', authenticateToken, async (req, res) => {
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

    const enabled = parseBool(req.body?.enabled, true);
    await execute('UPDATE tournaments SET victory_animation_enabled = ? WHERE id = ?', [enabled, id]);

    const roomState = getOrCreateRoomState(tournament.stream_key);
    roomState.controls.victoryAnimationEnabled = enabled;

    const roomName = `stream_${tournament.stream_key}`;
    io.to(roomName).emit('victory_animation_toggled', { victoryAnimationEnabled: enabled });
    io.to(roomName).emit('overlay_controls_updated', roomState.controls);

    res.json({ success: true, victory_animation_enabled: enabled });
  } catch (error) {
    logger.error('TOGGLE_VICTORY_ANIM_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to update victory animation setting' });
  }
});

// Persist New Kill Leader Animation Toggle via REST
router.patch('/:id/kill-leader', authenticateToken, async (req, res) => {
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

    const enabled = parseBool(req.body?.enabled, true);
    await execute('UPDATE tournaments SET kill_leader_enabled = ? WHERE id = ?', [enabled, id]);

    const roomState = getOrCreateRoomState(tournament.stream_key);
    roomState.controls.killLeaderEnabled = enabled;

    const roomName = `stream_${tournament.stream_key}`;
    io.to(roomName).emit('kill_leader_toggled', { killLeaderEnabled: enabled });
    io.to(roomName).emit('overlay_controls_updated', roomState.controls);

    res.json({ success: true, kill_leader_enabled: enabled });
  } catch (error) {
    logger.error('TOGGLE_KILL_LEADER_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to update New Kill Leader setting' });
  }
});

// Persist Map Introduction Toggle via REST (explicit tournament override)
router.patch('/:id/map-intro', authenticateToken, async (req, res) => {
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

    const enabled = parseBool(req.body?.enabled, false);
    await execute('UPDATE tournaments SET map_intro_enabled = ? WHERE id = ?', [enabled, id]);

    const roomState = getOrCreateRoomState(tournament.stream_key);
    roomState.controls.mapIntroEnabled = enabled;

    const roomName = `stream_${tournament.stream_key}`;
    io.to(roomName).emit('map_intro_toggled', { mapIntroEnabled: enabled });
    io.to(roomName).emit('overlay_controls_updated', roomState.controls);

    res.json({ success: true, map_intro_enabled: enabled });
  } catch (error) {
    logger.error('TOGGLE_MAP_INTRO_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to update Map Introduction setting' });
  }
});

// Persist Winner Statistics Toggle via REST (explicit tournament override)
router.patch('/:id/winner-stats', authenticateToken, async (req, res) => {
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

    const enabled = parseBool(req.body?.enabled, false);
    await execute('UPDATE tournaments SET winner_stats_enabled = ? WHERE id = ?', [enabled, id]);

    const roomState = getOrCreateRoomState(tournament.stream_key);
    roomState.controls.winnerStatsEnabled = enabled;

    const roomName = `stream_${tournament.stream_key}`;
    io.to(roomName).emit('winner_stats_toggled', { winnerStatsEnabled: enabled });
    io.to(roomName).emit('overlay_controls_updated', roomState.controls);

    res.json({ success: true, winner_stats_enabled: enabled });
  } catch (error) {
    logger.error('TOGGLE_WINNER_STATS_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to update Winner Statistics setting' });
  }
});

// Persist Team Elimination Animation Toggle via REST (explicit tournament override; scoring/elimination unaffected)
router.patch('/:id/team-elim-anim', authenticateToken, async (req, res) => {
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

    const enabled = parseBool(req.body?.enabled, true);
    await execute('UPDATE tournaments SET team_elim_anim_enabled = ? WHERE id = ?', [enabled, id]);

    const roomState = getOrCreateRoomState(tournament.stream_key);
    roomState.controls.teamElimAnimEnabled = enabled;

    const roomName = `stream_${tournament.stream_key}`;
    io.to(roomName).emit('team_elim_anim_toggled', { teamElimAnimEnabled: enabled });
    io.to(roomName).emit('overlay_controls_updated', roomState.controls);

    res.json({ success: true, team_elim_anim_enabled: enabled });
  } catch (error) {
    logger.error('TOGGLE_TEAM_ELIM_ANIM_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to update Team Elimination Animation setting' });
  }
});

// Persist Live Win Prediction Toggle via REST (Organizers or overlay-permitted crew)
router.patch('/:id/prediction', authenticateToken, async (req, res) => {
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

    const enabled = parseBool(req.body?.enabled, true);
    await execute('UPDATE tournaments SET prediction_enabled = ? WHERE id = ?', [enabled, id]);

    const updatedTournament = await queryOne('SELECT * FROM tournaments WHERE id = ?', [id]);
    const teams = await computeTournamentStandings(updatedTournament);
    const roomState = getOrCreateRoomState(tournament.stream_key);
    roomState.controls.predictionEnabled = enabled;

    const roomName = `stream_${tournament.stream_key}`;
    const prediction = await broadcastPredictionState(
      io,
      tournament.stream_key,
      updatedTournament,
      teams,
      { recordSnapshot: false }
    );
    io.to(roomName).emit('prediction_toggled', { predictionEnabled: enabled });
    io.to(roomName).emit('overlay_controls_updated', roomState.controls);

    res.json({ success: true, prediction_enabled: enabled, prediction });
  } catch (error) {
    logger.error('TOGGLE_PREDICTION_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to update win prediction setting' });
  }
});

// Persist Respawn/Recall Rules Toggle via REST (Organizers or permitted crew)
router.patch('/:id/respawn', authenticateToken, async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid tournament ID' });

    if (
      req.user.role === 'crew_member' &&
      !req.user.permissions?.can_manage_players &&
      !req.user.permissions?.can_manage_overlay
    ) {
      return res.status(403).json({ error: 'Permission denied' });
    }

    const ownerId = req.effectiveOrgOwnerId || req.user.id;
    const tournament = await queryOne(
      'SELECT * FROM tournaments WHERE id = ? AND user_id = ?',
      [id, ownerId]
    );
    if (!tournament) {
      return res.status(404).json({ error: 'Tournament not found' });
    }

    const enabled = parseBool(req.body?.enabled, true);
    await execute('UPDATE tournaments SET respawn_enabled = ? WHERE id = ?', [enabled, id]);

    const roomState = getOrCreateRoomState(tournament.stream_key);
    roomState.controls.respawnEnabled = enabled;

    const roomName = `stream_${tournament.stream_key}`;
    io.to(roomName).emit('respawn_enabled_toggled', { respawnEnabled: enabled });
    io.to(roomName).emit('overlay_controls_updated', roomState.controls);

    res.json({ success: true, respawn_enabled: enabled });
  } catch (error) {
    logger.error('TOGGLE_RESPAWN_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to update respawn setting' });
  }
});

// Evaluate or trigger Mode B prediction calibration on collected genuine snapshots
router.get('/:id/prediction/status', authenticateToken, async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid tournament ID' });
    const ownerId = req.effectiveOrgOwnerId || req.user.id;
    const tournament = await queryOne('SELECT * FROM tournaments WHERE id = ? AND user_id = ?', [id, ownerId]);
    if (!tournament) return res.status(404).json({ error: 'Tournament not found' });

    const gameName = tournament.game_name === 'Free Fire' ? 'Free Fire' : 'BGMI';
    const activeModel = await queryOne('SELECT * FROM prediction_models WHERE game_name = ?', [gameName]);
    const snapStats = await queryOne(
      `SELECT COUNT(*) AS totalSnapshots,
              SUM(CASE WHEN verified_winner_team_id IS NOT NULL THEN 1 ELSE 0 END) AS verifiedSnapshots,
              COUNT(DISTINCT CONCAT(tournament_id, '_', match_number)) AS distinctMatches
       FROM prediction_snapshots WHERE game_name = ?`,
      [gameName]
    );

    res.json({
      gameName,
      activeMode: activeModel?.is_active ? 'calibrated' : 'estimated',
      model: activeModel || null,
      snapshots: {
        total: Number(snapStats?.totalSnapshots) || 0,
        verified: Number(snapStats?.verifiedSnapshots) || 0,
        distinctMatches: Number(snapStats?.distinctMatches) || 0,
      },
    });
  } catch (error) {
    logger.error('PREDICTION_STATUS_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to inspect prediction model status' });
  }
});

router.post('/:id/prediction/train', authenticateToken, requireOrganizerOrAdmin, async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid tournament ID' });
    const tournament = await queryOne('SELECT * FROM tournaments WHERE id = ? AND user_id = ?', [id, req.user.id]);
    if (!tournament) return res.status(404).json({ error: 'Tournament not found' });

    const result = await trainAndEvaluatePredictionModel(tournament.game_name);
    res.json(result);
  } catch (error) {
    logger.error('PREDICTION_TRAIN_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to train prediction model' });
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

    const teamRows = await query(
      'SELECT team_logo_url, team_image_url FROM match_teams WHERE tournament_id = ?',
      [id]
    );

    const result = await execute('DELETE FROM tournaments WHERE id = ? AND user_id = ?', [
      id,
      req.user.id,
    ]);

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Tournament not found' });
    }

    for (const row of teamRows) {
      if (row.team_logo_url) safeDeleteUpload(row.team_logo_url);
      if (row.team_image_url) safeDeleteUpload(row.team_image_url);
    }

    res.json({ success: true, message: 'Tournament deleted successfully' });
  } catch (error) {
    logger.error('DELETE_TOURNAMENT_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to delete tournament' });
  }
});

export default router;
