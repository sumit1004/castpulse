import express from 'express';
import { queryOne, query } from '../db.js';
import {
  computeTournamentStandings,
  computeOverallStandings,
  getMatchesBreakdown,
  resolveTournamentAnimationSettings,
} from '../utils/scoring.js';
import { computeWinPrediction } from '../utils/winPredictor.js';
import { resolveMapEntry } from '../utils/mapCatalog.js';
import { resolveServerThemeColors } from '../utils/broadcastTheme.js';

const router = express.Router();

// Public endpoint for OBS overlay initial state load
router.get('/:streamKey', async (req, res) => {
  try {
    const { streamKey } = req.params;

    const tournament = await queryOne(
      `SELECT t.*, tm.template_name, tm.game_preset, tm.leaderboard_position, tm.top4_position,
              tm.sponsor_position, tm.org_watermark_position,
              tm.show_rank, tm.show_logo, tm.show_alive_dots, tm.show_kills, tm.show_total_pts,
              tm.max_leaderboard_teams, tm.accent_color, tm.bg_opacity, tm.sponsor_logos_json,
              tm.layout_geometry_json, tm.extra_elements_json,
              o.org_name, o.tagline, o.logo_url as org_logo_url
       FROM tournaments t
       LEFT JOIN templates tm ON t.template_id = tm.id
       LEFT JOIN organizations o ON t.user_id = o.user_id
       WHERE t.stream_key = ?`,
      [streamKey]
    );

    if (!tournament) {
      return res.status(404).json({ error: 'Stream not found' });
    }

    const placementPoints = JSON.parse(tournament.placement_points_json || '[]');
    const rawTeams = await query(
      'SELECT * FROM match_teams WHERE tournament_id = ? ORDER BY slot_number',
      [tournament.id]
    );
    const teamsWithPoints = await computeTournamentStandings(tournament, rawTeams);
    const overallStandings = await computeOverallStandings(tournament);
    const matchesBreakdown = await getMatchesBreakdown(tournament.id);
    const prediction = await computeWinPrediction(tournament, teamsWithPoints);
    const championTeam = tournament.champion_team_id
      ? overallStandings.find((t) => Number(t.team_id) === Number(tournament.champion_team_id)) || null
      : null;

    const parsedLayoutGeom = tournament.layout_geometry_json ? JSON.parse(tournament.layout_geometry_json) : null;
    const resolvedAnims = resolveTournamentAnimationSettings(tournament, parsedLayoutGeom);
    const resolvedMap = resolveMapEntry(tournament.game_name, tournament.current_map_name);
    const themeColors = resolveServerThemeColors(parsedLayoutGeom, tournament.accent_color);

    res.json({
      tournament: {
        id: tournament.id,
        tournament_name: tournament.tournament_name,
        game_name: tournament.game_name,
        kill_point_value: Number.isFinite(Number(tournament.kill_point_value)) ? Number(tournament.kill_point_value) : 1,
        placement_points: placementPoints,
        current_match_number: tournament.current_match_number || 1,
        current_map_name: resolvedMap.name,
        map_entry: resolvedMap,
        match_label: tournament.match_label || 'GAME 1',
        stage_label: tournament.stage_label || 'GRAND FINALS',
        status: tournament.status,
        champion_rush_enabled: Boolean(tournament.champion_rush_enabled),
        champion_rush_target: tournament.champion_rush_target ? Number(tournament.champion_rush_target) : null,
        victory_animation_enabled:
          tournament.victory_animation_enabled === null || tournament.victory_animation_enabled === undefined
            ? true
            : Boolean(tournament.victory_animation_enabled),
        kill_leader_enabled:
          tournament.kill_leader_enabled === null || tournament.kill_leader_enabled === undefined
            ? true
            : Boolean(tournament.kill_leader_enabled),
        map_intro_enabled: resolvedAnims.mapIntroEnabled,
        winner_stats_enabled: resolvedAnims.winnerStatsEnabled,
        team_elim_anim_enabled: resolvedAnims.teamElimAnimEnabled,
        prediction_enabled:
          tournament.prediction_enabled === null || tournament.prediction_enabled === undefined
            ? true
            : Boolean(tournament.prediction_enabled),
        respawn_enabled: true,
        champion_team_id: tournament.champion_team_id ? Number(tournament.champion_team_id) : null,
        champion_match_number: tournament.champion_match_number ? Number(tournament.champion_match_number) : null,
        completed_at: tournament.completed_at || null,
        champion_team: championTeam,
      },
      template: {
        leaderboard_position: tournament.leaderboard_position || 'top-right',
        top4_position: tournament.top4_position || 'bottom-right',
        sponsor_position: tournament.sponsor_position || 'top-left',
        org_watermark_position: tournament.org_watermark_position || 'top-left',
        show_rank: tournament.show_rank === null || tournament.show_rank === undefined ? true : Boolean(tournament.show_rank),
        show_logo: tournament.show_logo === null || tournament.show_logo === undefined ? true : Boolean(tournament.show_logo),
        show_alive_dots: tournament.show_alive_dots === null || tournament.show_alive_dots === undefined ? true : Boolean(tournament.show_alive_dots),
        show_kills: tournament.show_kills === null || tournament.show_kills === undefined ? true : Boolean(tournament.show_kills),
        show_total_pts: tournament.show_total_pts === null || tournament.show_total_pts === undefined ? false : Boolean(tournament.show_total_pts),
        max_leaderboard_teams: Number(tournament.max_leaderboard_teams) || 16,
        accent_color: tournament.accent_color || '#ffd000',
        bg_opacity: tournament.bg_opacity !== null && tournament.bg_opacity !== undefined ? Number(tournament.bg_opacity) : 0.92,
        sponsor_logos: tournament.sponsor_logos_json ? JSON.parse(tournament.sponsor_logos_json) : [],
        layout_geometry: parsedLayoutGeom,
        extra_elements: tournament.extra_elements_json ? JSON.parse(tournament.extra_elements_json) : [],
      },
      organization: {
        org_name: tournament.org_name,
        tagline: tournament.tagline,
        logo_url: tournament.org_logo_url,
      },
      teams: teamsWithPoints,
      overallStandings,
      matchesBreakdown,
      themeColors,
      prediction,
    });
  } catch (error) {
    console.error('Overlay load error:', error);
    res.status(500).json({ error: 'Failed to load overlay data' });
  }
});

export default router;
