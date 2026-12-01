import { query } from '../db.js';

/**
 * Computes previousMatchesPoints + liveMatchKillPoints for every team
 * in a tournament and sorts with alive-first two-tier comparator.
 */
export async function computeTournamentStandings(tournament, rawTeams = null) {
  const teams =
    rawTeams ||
    (await query('SELECT * FROM match_teams WHERE tournament_id = ? ORDER BY slot_number', [
      tournament.id,
    ]));

  const currentMatchNum = Number(tournament.current_match_number) || 1;
  const killPointValue = Number(tournament.kill_point_value) || 1;

  const prevRows = await query(
    `SELECT team_id, COALESCE(SUM(total_match_points), 0) AS prev_points
     FROM match_results
     WHERE tournament_id = ? AND match_number < ?
     GROUP BY team_id`,
    [tournament.id, currentMatchNum]
  );

  const prevMap = {};
  for (const row of prevRows) {
    prevMap[row.team_id] = Number(row.prev_points) || 0;
  }

  const enriched = teams.map((t) => {
    const previousMatchesPoints = prevMap[t.id] || 0;
    const liveMatchKillPoints = (Number(t.kills) || 0) * killPointValue;
    const displayedTotalPoints = previousMatchesPoints + liveMatchKillPoints;

    return {
      ...t,
      previous_points: previousMatchesPoints,
      live_kill_points: liveMatchKillPoints,
      total_points: displayedTotalPoints,
    };
  });

  enriched.sort((a, b) => {
    const aElim = Boolean(a.is_eliminated);
    const bElim = Boolean(b.is_eliminated);
    if (aElim !== bElim) return aElim ? 1 : -1;
    if (b.total_points !== a.total_points) return b.total_points - a.total_points;
    if ((b.kills || 0) !== (a.kills || 0)) return (b.kills || 0) - (a.kills || 0);
    return (a.slot_number || 0) - (b.slot_number || 0);
  });

  enriched.forEach((t, idx) => {
    t.rank = idx + 1;
  });

  return enriched;
}

/**
 * Computes cumulative Overall Standings across all recorded match_results
 * (M, WWCD/BOOYAH, POS PTS, KILLS, TOTAL PTS).
 */
export async function computeOverallStandings(tournament) {
  const teams = await query(
    'SELECT * FROM match_teams WHERE tournament_id = ? ORDER BY slot_number ASC',
    [tournament.id]
  );

  const results = await query(
    'SELECT * FROM match_results WHERE tournament_id = ? ORDER BY match_number ASC',
    [tournament.id]
  );

  let placementArr = [];
  try {
    placementArr = JSON.parse(tournament.placement_points_json || '[]');
  } catch {
    placementArr = [];
  }
  const maxPlacementPoints =
    Number(placementArr[0]) || (tournament.game_name === 'Free Fire' ? 12 : 10);

  const agg = {};
  for (const t of teams) {
    agg[t.id] = {
      team_id: t.id,
      slot_number: t.slot_number,
      team_name: t.team_name,
      team_tag: t.team_tag,
      team_logo_url: t.team_logo_url,
      matches_played: 0,
      wins_count: 0,
      placement_points: 0,
      kills: 0,
      kill_points: 0,
      total_points: 0,
    };
  }

  for (const r of results) {
    const entry = agg[r.team_id];
    if (!entry) continue;
    const pRank = Number(r.placement_rank) || 0;
    const pPts = Number(r.placement_points) || 0;
    const kills = Number(r.kills) || 0;
    const kPts = Number(r.kill_points) || 0;
    const totalPts = Number(r.total_match_points) || 0;

    if (pRank > 0 || kills > 0 || totalPts > 0) {
      entry.matches_played += 1;
    }
    if (pRank === 1 || (maxPlacementPoints > 0 && pPts === maxPlacementPoints)) {
      entry.wins_count += 1;
    }
    entry.placement_points += pPts;
    entry.kills += kills;
    entry.kill_points += kPts;
    entry.total_points += totalPts;
  }

  const standings = Object.values(agg);
  standings.sort((a, b) => {
    if (b.total_points !== a.total_points) return b.total_points - a.total_points;
    if (b.wins_count !== a.wins_count) return b.wins_count - a.wins_count;
    if (b.placement_points !== a.placement_points) return b.placement_points - a.placement_points;
    if (b.kills !== a.kills) return b.kills - a.kills;
    return (a.slot_number || 0) - (b.slot_number || 0);
  });

  standings.forEach((row, idx) => {
    row.rank = idx + 1;
  });

  return standings;
}

/**
 * Returns match-by-match breakdown grouped by match_number.
 */
export async function getMatchesBreakdown(tournamentId) {
  const rows = await query(
    `SELECT mr.*, mt.slot_number, mt.team_name, mt.team_tag, mt.team_logo_url
     FROM match_results mr
     JOIN match_teams mt ON mr.team_id = mt.id
     WHERE mr.tournament_id = ?
     ORDER BY mr.match_number ASC, mr.total_match_points DESC, mr.kills DESC, mt.slot_number ASC`,
    [tournamentId]
  );

  const byMatch = {};
  for (const r of rows) {
    const mNum = Number(r.match_number) || 1;
    if (!byMatch[mNum]) {
      byMatch[mNum] = {
        match_number: mNum,
        map_name: r.map_name || '',
        winner: null,
        teams: [],
      };
    }
    if (Number(r.placement_rank) === 1 && !byMatch[mNum].winner) {
      byMatch[mNum].winner = {
        team_id: r.team_id,
        team_name: r.team_name,
        team_tag: r.team_tag,
        team_logo_url: r.team_logo_url,
      };
    }
    byMatch[mNum].teams.push(r);
  }

  return Object.values(byMatch).sort((a, b) => a.match_number - b.match_number);
}
