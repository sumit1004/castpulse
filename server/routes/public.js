import express from 'express';
import { queryOne } from '../db.js';
import { computeOverallStandings, getMatchesBreakdown } from '../utils/scoring.js';
import { resolveServerThemeColors } from '../utils/broadcastTheme.js';

const router = express.Router();

// Public endpoint for shareable player standings (/standings/:streamKey)
router.get('/standings/:streamKey', async (req, res) => {
  try {
    const { streamKey } = req.params;

    const tournament = await queryOne(
      `SELECT t.*, tm.accent_color, tm.bg_opacity, tm.layout_geometry_json,
              o.org_name, o.tagline, o.logo_url as org_logo_url,
              o.youtube_url, o.instagram_url, o.discord_url
       FROM tournaments t
       LEFT JOIN templates tm ON t.template_id = tm.id
       LEFT JOIN organizations o ON t.user_id = o.user_id
       WHERE t.stream_key = ?`,
      [streamKey]
    );

    if (!tournament) {
      return res.status(404).json({ error: 'Standings not found' });
    }

    const overallStandings = await computeOverallStandings(tournament);
    const matchesBreakdown = await getMatchesBreakdown(tournament.id);
    const championTeam = tournament.champion_team_id
      ? overallStandings.find((t) => Number(t.team_id) === Number(tournament.champion_team_id)) || null
      : null;

    let layoutGeom = {};
    try {
      layoutGeom = tournament.layout_geometry_json ? JSON.parse(tournament.layout_geometry_json) : {};
    } catch {
      layoutGeom = {};
    }

    const themeColors = resolveServerThemeColors(layoutGeom, tournament.accent_color);

    res.json({
      tournament: {
        id: tournament.id,
        tournament_name: tournament.tournament_name,
        game_name: tournament.game_name,
        kill_point_value: Number.isFinite(Number(tournament.kill_point_value)) ? Number(tournament.kill_point_value) : 1,
        placement_points: (() => {
          try {
            return JSON.parse(tournament.placement_points_json || '[]');
          } catch {
            return [];
          }
        })(),
        current_match_number: tournament.current_match_number || 1,
        current_map_name: tournament.current_map_name || 'Erangel',
        status: tournament.status,
        champion_rush_enabled: Boolean(tournament.champion_rush_enabled),
        champion_rush_target: tournament.champion_rush_target ? Number(tournament.champion_rush_target) : null,
        champion_team_id: tournament.champion_team_id ? Number(tournament.champion_team_id) : null,
        champion_match_number: tournament.champion_match_number ? Number(tournament.champion_match_number) : null,
        completed_at: tournament.completed_at || null,
        champion_team: championTeam,
      },
      organization: {
        org_name: tournament.org_name || 'CASTPULSE',
        tagline: tournament.tagline || '',
        logo_url: tournament.org_logo_url || null,
        youtube_url: tournament.youtube_url || '',
        instagram_url: tournament.instagram_url || '',
        discord_url: tournament.discord_url || '',
      },
      themeColors,
      overallStandings,
      matchesBreakdown,
    });
  } catch (error) {
    console.error('Public standings error:', error);
    res.status(500).json({ error: 'Failed to load public standings' });
  }
});

export default router;
