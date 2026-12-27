import { query as defaultQuery, queryOne as defaultQueryOne, execute as defaultExecute } from '../db.js';
import { resolveTeamTag } from './teamTag.js';

export function getKillPointValue(tournament) {
  const parsed = Number(tournament?.kill_point_value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 1;
}

export function getPlacementPointsArray(tournament) {
  try {
    const parsed = JSON.parse(tournament?.placement_points_json || '[]');
    return Array.isArray(parsed) ? parsed.map((p) => Number(p) || 0) : [];
  } catch {
    return [];
  }
}

/**
 * Resolves effective tournament animation settings with explicit Control Panel override precedence:
 * 1. Explicit tournament-level DB override (`true`/`false`, when not null) wins over template defaults.
 * 2. Assigned template defaults (`layout_geometry.mapIntro.enabled`, `winnerStats.enabled`, `eliminationBanner.visible`).
 * 3. Legacy backward-compatible defaults (`false` for mapIntro/winnerStats if older template omitted those keys; `true` for teamElimAnim).
 */
export function resolveTournamentAnimationSettings(tournament, layoutGeometryJsonOrObj = null) {
  let geom = layoutGeometryJsonOrObj;
  if (typeof geom === 'string') {
    try {
      geom = JSON.parse(geom);
    } catch {
      geom = null;
    }
  } else if (!geom && tournament?.layout_geometry_json) {
    try {
      geom =
        typeof tournament.layout_geometry_json === 'string'
          ? JSON.parse(tournament.layout_geometry_json)
          : tournament.layout_geometry_json;
    } catch {
      geom = null;
    }
  }

  const mapIntroDefault =
    geom?.mapIntro && typeof geom.mapIntro === 'object' && geom.mapIntro.enabled !== undefined
      ? Boolean(geom.mapIntro.enabled)
      : false;
  const winnerStatsDefault =
    geom?.winnerStats && typeof geom.winnerStats === 'object' && geom.winnerStats.enabled !== undefined
      ? Boolean(geom.winnerStats.enabled)
      : false;
  const teamElimDefault =
    geom?.eliminationBanner && typeof geom.eliminationBanner === 'object' && geom.eliminationBanner.visible !== undefined
      ? Boolean(geom.eliminationBanner.visible)
      : true;

  const mapIntroEnabled =
    tournament?.map_intro_enabled === null || tournament?.map_intro_enabled === undefined
      ? mapIntroDefault
      : Boolean(tournament.map_intro_enabled);
  const winnerStatsEnabled =
    tournament?.winner_stats_enabled === null || tournament?.winner_stats_enabled === undefined
      ? winnerStatsDefault
      : Boolean(tournament.winner_stats_enabled);
  const teamElimAnimEnabled =
    tournament?.team_elim_anim_enabled === null || tournament?.team_elim_anim_enabled === undefined
      ? teamElimDefault
      : Boolean(tournament.team_elim_anim_enabled);

  return {
    mapIntroEnabled,
    winnerStatsEnabled,
    teamElimAnimEnabled,
  };
}

export function serializeTournamentMeta(tournament, layoutGeometryJsonOrObj = null) {
  if (!tournament) return null;
  const championRushEnabled = Boolean(tournament.champion_rush_enabled);
  const victoryAnimEnabled =
    tournament.victory_animation_enabled === null || tournament.victory_animation_enabled === undefined
      ? true
      : Boolean(tournament.victory_animation_enabled);
  const killLeaderEnabled =
    tournament.kill_leader_enabled === null || tournament.kill_leader_enabled === undefined
      ? true
      : Boolean(tournament.kill_leader_enabled);
  const predictionEnabled =
    tournament.prediction_enabled === null || tournament.prediction_enabled === undefined
      ? true
      : Boolean(tournament.prediction_enabled);
  const respawnEnabled = true;
  const resolvedAnims = resolveTournamentAnimationSettings(tournament, layoutGeometryJsonOrObj);

  return {
    ...tournament,
    kill_point_value: getKillPointValue(tournament),
    placement_points: getPlacementPointsArray(tournament),
    champion_rush_enabled: championRushEnabled,
    champion_rush_target: championRushEnabled && tournament.champion_rush_target
      ? Number(tournament.champion_rush_target)
      : tournament.champion_rush_target
      ? Number(tournament.champion_rush_target)
      : null,
    victory_animation_enabled: victoryAnimEnabled,
    kill_leader_enabled: killLeaderEnabled,
    map_intro_enabled: resolvedAnims.mapIntroEnabled,
    winner_stats_enabled: resolvedAnims.winnerStatsEnabled,
    team_elim_anim_enabled: resolvedAnims.teamElimAnimEnabled,
    prediction_enabled: predictionEnabled,
    respawn_enabled: respawnEnabled,
    champion_team_id: tournament.champion_team_id ? Number(tournament.champion_team_id) : null,
    champion_match_number: tournament.champion_match_number ? Number(tournament.champion_match_number) : null,
    completed_at: tournament.completed_at || null,
  };
}

/**
 * Computes previousMatchesPoints + liveMatchKillPoints for every team
 * in a tournament and sorts with alive-first two-tier comparator.
 */
export async function computeTournamentStandings(tournament, rawTeams = null, db = null) {
  const runQuery = db ? db.query : defaultQuery;
  const teams =
    rawTeams ||
    (await runQuery('SELECT * FROM match_teams WHERE tournament_id = ? ORDER BY slot_number', [
      tournament.id,
    ]));

  const currentMatchNum = Number(tournament.current_match_number) || 1;
  const killPointValue = getKillPointValue(tournament);
  const championRushEnabled = Boolean(tournament.champion_rush_enabled);

  const prevRows = await runQuery(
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
    const isElim = Boolean(t.is_eliminated);

    const playerFields = {};
    for (let i = 1; i <= 4; i++) {
      let st;
      if (isElim) {
        st = 'ELIMINATED';
      } else {
        const rawStatus = String(t[`p${i}_status`] || '').toUpperCase();
        if (rawStatus === 'ALIVE' || rawStatus === 'KNOCKED' || rawStatus === 'ELIMINATED') {
          st = rawStatus;
        } else {
          const alive = t[`p${i}_alive`] === undefined || t[`p${i}_alive`] === null ? true : Boolean(t[`p${i}_alive`]);
          st = !alive ? 'ELIMINATED' : Boolean(t[`p${i}_knocked`]) ? 'KNOCKED' : 'ALIVE';
        }
      }
      playerFields[`p${i}_status`] = st;
      playerFields[`p${i}_alive`] = st !== 'ELIMINATED';
      playerFields[`p${i}_knocked`] = st === 'KNOCKED';
    }

    return {
      ...t,
      team_tag: resolveTeamTag(t.team_name, t.team_tag, t.slot_number),
      team_image_url: t.team_image_url || null,
      is_eliminated: isElim,
      ...playerFields,
      champion_rush_qualified: championRushEnabled ? Boolean(t.champion_rush_qualified) : false,
      champion_rush_match: championRushEnabled && t.champion_rush_match ? Number(t.champion_rush_match) : null,
      champion_rush_qualified_at: championRushEnabled ? t.champion_rush_qualified_at || null : null,
      is_tournament_champion: Number(tournament.champion_team_id) === Number(t.id),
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
export async function computeOverallStandings(tournament, db = null) {
  const runQuery = db ? db.query : defaultQuery;
  const teams = await runQuery(
    'SELECT * FROM match_teams WHERE tournament_id = ? ORDER BY slot_number ASC',
    [tournament.id]
  );

  const results = await runQuery(
    'SELECT * FROM match_results WHERE tournament_id = ? ORDER BY match_number ASC',
    [tournament.id]
  );

  const placementArr = getPlacementPointsArray(tournament);
  const maxPlacementPoints =
    Number(placementArr[0]) || (tournament.game_name === 'Free Fire' ? 12 : 10);
  const championRushEnabled = Boolean(tournament.champion_rush_enabled);

  const agg = {};
  for (const t of teams) {
    agg[t.id] = {
      team_id: t.id,
      slot_number: t.slot_number,
      team_name: t.team_name,
      team_tag: resolveTeamTag(t.team_name, t.team_tag, t.slot_number),
      team_logo_url: t.team_logo_url,
      team_image_url: t.team_image_url || null,
      champion_rush_qualified: championRushEnabled ? Boolean(t.champion_rush_qualified) : false,
      champion_rush_match: championRushEnabled && t.champion_rush_match ? Number(t.champion_rush_match) : null,
      is_tournament_champion: Number(tournament.champion_team_id) === Number(t.id),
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
    if (a.is_tournament_champion !== b.is_tournament_champion) {
      return a.is_tournament_champion ? -1 : 1;
    }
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
  const rows = await defaultQuery(
    `SELECT mr.*, mt.slot_number, mt.team_name, mt.team_tag, mt.team_logo_url, mt.team_image_url
     FROM match_results mr
     JOIN match_teams mt ON mr.team_id = mt.id
     WHERE mr.tournament_id = ?
     ORDER BY mr.match_number ASC, mr.total_match_points DESC, mr.kills DESC, mt.slot_number ASC`,
    [tournamentId]
  );

  const byMatch = {};
  for (const r of rows) {
    const mNum = Number(r.match_number) || 1;
    const resolvedTag = resolveTeamTag(r.team_name, r.team_tag, r.slot_number);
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
        team_tag: resolvedTag,
        team_logo_url: r.team_logo_url,
        team_image_url: r.team_image_url || null,
        kills: Number(r.kills) || 0,
        placement_points: Number(r.placement_points) || 0,
        kill_points: Number(r.kill_points) || 0,
        total_match_points: Number(r.total_match_points) || 0,
      };
    }
    byMatch[mNum].teams.push({
      ...r,
      team_tag: resolvedTag,
    });
  }

  return Object.values(byMatch).sort((a, b) => a.match_number - b.match_number);
}

/**
 * Authoritative server-side Champion Rush qualification evaluator.
 * - Permanent Activation Rule: once qualified, normal score edits NEVER revoke it.
 * - Checks archived match_results chronologically, then confirmed live match kills
 *   for current_match_number (plus any extraConfirmedByTeamId, e.g. Rank 1 placement pts on match win).
 */
export async function evaluateChampionRushQualifications(
  tournamentOrId,
  db = null,
  extraConfirmedByTeamId = {}
) {
  const runQuery = db ? db.query : defaultQuery;
  const runQueryOne = db ? db.queryOne : defaultQueryOne;
  const runExecute = db ? db.execute : defaultExecute;

  const tournament =
    typeof tournamentOrId === 'object'
      ? tournamentOrId
      : await runQueryOne('SELECT * FROM tournaments WHERE id = ?', [tournamentOrId]);

  if (!tournament || !tournament.champion_rush_enabled) {
    return [];
  }

  const target = Number(tournament.champion_rush_target);
  if (!Number.isInteger(target) || target <= 0) {
    return [];
  }

  const currentMatchNum = Number(tournament.current_match_number) || 1;
  const killPointValue = getKillPointValue(tournament);

  const teams = await runQuery(
    'SELECT * FROM match_teams WHERE tournament_id = ? ORDER BY slot_number ASC',
    [tournament.id]
  );

  const results = await runQuery(
    'SELECT team_id, match_number, total_match_points FROM match_results WHERE tournament_id = ? ORDER BY match_number ASC',
    [tournament.id]
  );

  const resultsByTeam = {};
  for (const r of results) {
    if (!resultsByTeam[r.team_id]) resultsByTeam[r.team_id] = [];
    resultsByTeam[r.team_id].push({
      matchNumber: Number(r.match_number) || 1,
      points: Number(r.total_match_points) || 0,
    });
  }

  const newlyQualifiedIds = [];

  for (const team of teams) {
    // Permanent activation rule: never revoke an existing qualification
    if (Boolean(team.champion_rush_qualified)) {
      continue;
    }

    const teamResults = resultsByTeam[team.id] || [];
    let cumulative = 0;
    let activationMatch = null;
    let hasArchivedCurrentMatch = false;

    for (const mr of teamResults) {
      if (mr.matchNumber === currentMatchNum) {
        hasArchivedCurrentMatch = true;
      }
      cumulative += mr.points;
      if (cumulative >= target) {
        activationMatch = mr.matchNumber;
        break;
      }
    }

    // If not reached in archived matches, check confirmed live kills (+ explicit confirmed bonus e.g. Rank 1)
    if (activationMatch === null && !hasArchivedCurrentMatch) {
      const liveKillPts = (Number(team.kills) || 0) * killPointValue;
      const extraBonus = Number(extraConfirmedByTeamId[team.id]) || 0;
      if (cumulative + liveKillPts + extraBonus >= target) {
        activationMatch = currentMatchNum;
      }
    }

    if (activationMatch !== null) {
      await runExecute(
        `UPDATE match_teams
         SET champion_rush_qualified = TRUE,
             champion_rush_match = ?,
             champion_rush_qualified_at = NOW()
         WHERE id = ? AND tournament_id = ? AND champion_rush_qualified = FALSE`,
        [activationMatch, team.id, tournament.id]
      );
      newlyQualifiedIds.push(team.id);
    }
  }

  return newlyQualifiedIds;
}

/**
 * Computes a team's total cumulative points including all archived matches < currentMatchNum
 * plus the current match's kills and optional placement points.
 */
export async function computeTeamCumulativeWithMatch(tournament, team, placementRank = 0, db = null) {
  const runQueryOne = db ? db.queryOne : defaultQueryOne;
  const currentMatchNum = Number(tournament.current_match_number) || 1;
  const killPointValue = getKillPointValue(tournament);
  const placementPointsArr = getPlacementPointsArray(tournament);

  const prevRow = await runQueryOne(
    `SELECT COALESCE(SUM(total_match_points), 0) AS prev_points
     FROM match_results
     WHERE tournament_id = ? AND team_id = ? AND match_number < ?`,
    [tournament.id, team.id, currentMatchNum]
  );

  const prevPts = Number(prevRow?.prev_points) || 0;
  const killPts = (Number(team.kills) || 0) * killPointValue;
  const placePts =
    placementRank >= 1 && placementRank <= placementPointsArr.length
      ? Number(placementPointsArr[placementRank - 1]) || 0
      : 0;

  return {
    previousPoints: prevPts,
    killPoints: killPts,
    placementPoints: placePts,
    currentMatchTotal: killPts + placePts,
    cumulativeTotal: prevPts + killPts + placePts,
  };
}

/**
 * Selects up to Top 3 placed teams strictly from the finalized current match
 * (1st, 2nd, 3rd placement_rank). Never fabricates missing teams and never
 * sorts by cumulative tournament rankings.
 */
export function buildCurrentMatchTop3(tournament, teamRows = []) {
  if (!Array.isArray(teamRows) || teamRows.length === 0) return [];
  const placementArr = getPlacementPointsArray(tournament);
  const killPointValue = getKillPointValue(tournament);

  const ranked = teamRows
    .filter((t) => Number(t.placement_rank) >= 1)
    .sort((a, b) => Number(a.placement_rank) - Number(b.placement_rank))
    .slice(0, 3);

  return ranked.map((t) => {
    const placementRank = Number(t.placement_rank);
    const matchKills = Number(t.kills) || 0;
    const matchPlacementPoints =
      placementRank >= 1 && placementRank <= placementArr.length
        ? Number(placementArr[placementRank - 1]) || 0
        : 0;
    const matchKillPoints = matchKills * killPointValue;
    const matchTotalPoints = matchPlacementPoints + matchKillPoints;

    return {
      team_id: Number(t.id || t.team_id),
      slot_number: Number(t.slot_number) || 0,
      team_name: t.team_name,
      team_tag: resolveTeamTag(t.team_name, t.team_tag, t.slot_number),
      team_logo_url: t.team_logo_url || null,
      team_image_url: t.team_image_url || null,
      placement_rank: placementRank,
      matchKills,
      kill_point_value: killPointValue,
      matchKillPoints,
      matchPlacementPoints,
      matchTotalPoints,
    };
  });
}
