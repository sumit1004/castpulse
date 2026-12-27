import crypto from 'crypto';
import {
  getKillPointValue,
  getPlacementPointsArray,
  evaluateChampionRushQualifications,
  computeTeamCumulativeWithMatch,
  buildCurrentMatchTop3,
} from './scoring.js';
import { resolveTeamTag } from './teamTag.js';
import { stampMatchWinnerSnapshots } from './winPredictor.js';
import {
  PLAYER_STATUS,
  normalizePlayerStatus,
  getPlayerStatus,
  getTeamPlayerStatuses,
  buildSyncedPlayerColumns,
  isTeamAllEliminated,
} from './playerState.js';

export async function hasTournamentScoringStarted(tournament, db) {
  const mrCount = await db.queryOne(
    'SELECT COUNT(*) AS cnt FROM match_results WHERE tournament_id = ?',
    [tournament.id]
  );
  if ((mrCount?.cnt || 0) > 0) return true;

  const activeTeams = await db.queryOne(
    `SELECT COUNT(*) AS cnt FROM match_teams
     WHERE tournament_id = ?
       AND (kills > 0 OR is_eliminated = TRUE OR placement_rank IS NOT NULL
            OR p1_alive = FALSE OR p2_alive = FALSE OR p3_alive = FALSE OR p4_alive = FALSE
            OR p1_status != 'ALIVE' OR p2_status != 'ALIVE' OR p3_status != 'ALIVE' OR p4_status != 'ALIVE'
            OR champion_rush_qualified = TRUE)`,
    [tournament.id]
  );
  if ((activeTeams?.cnt || 0) > 0) return true;

  if (
    Number(tournament.current_match_number) > 1 ||
    tournament.status === 'completed' ||
    Boolean(tournament.champion_team_id)
  ) {
    return true;
  }

  return false;
}

export async function hasChampionRushLock(tournament, db) {
  if (tournament.status === 'completed' || Boolean(tournament.champion_team_id)) {
    return true;
  }
  const qualifiedCount = await db.queryOne(
    'SELECT COUNT(*) AS cnt FROM match_teams WHERE tournament_id = ? AND champion_rush_qualified = TRUE',
    [tournament.id]
  );
  return (qualifiedCount?.cnt || 0) > 0;
}

export function assignNextEliminationRank(teams, targetTeamId) {
  const totalTeams = teams.length;
  const usedRanks = new Set(
    teams
      .filter(
        (t) =>
          Number(t.id) !== Number(targetTeamId) &&
          Boolean(t.is_eliminated) &&
          Number(t.placement_rank) > 0
      )
      .map((t) => Number(t.placement_rank))
  );

  let rank = Math.max(2, totalTeams - usedRanks.size);
  if (rank > totalTeams) rank = totalTeams;

  if (!usedRanks.has(rank)) return rank;

  for (let r = totalTeams; r >= 2; r--) {
    if (!usedRanks.has(r)) return r;
  }
  return 2;
}

export async function concludeMatchWithWinnerTx(tx, lockedTournament, winnerTeamId) {
  const teams = await tx.query(
    'SELECT * FROM match_teams WHERE tournament_id = ? ORDER BY slot_number ASC FOR UPDATE',
    [lockedTournament.id]
  );

  const winnerRow = teams.find((t) => Number(t.id) === Number(winnerTeamId));
  if (!winnerRow) {
    const err = new Error('Winning team does not belong to this tournament.');
    err.code = 'INVALID_TEAM';
    throw err;
  }

  const currentMatchNum = Number(lockedTournament.current_match_number) || 1;
  const championRushEnabled = Boolean(lockedTournament.champion_rush_enabled);
  const wasQualifiedBeforeCurrentMatch =
    championRushEnabled &&
    Boolean(winnerRow.champion_rush_qualified) &&
    Number(winnerRow.champion_rush_match || 999999) < currentMatchNum;

  // Assign rank 1 and restore surviving players cleanly from knocked -> alive without altering eliminated players
  await tx.execute(
    `UPDATE match_teams
     SET is_eliminated = FALSE,
         placement_rank = 1,
         p1_knocked = FALSE, p2_knocked = FALSE, p3_knocked = FALSE, p4_knocked = FALSE,
         p1_status = CASE WHEN p1_status = 'ELIMINATED' OR p1_alive = FALSE THEN 'ELIMINATED' ELSE 'ALIVE' END,
         p2_status = CASE WHEN p2_status = 'ELIMINATED' OR p2_alive = FALSE THEN 'ELIMINATED' ELSE 'ALIVE' END,
         p3_status = CASE WHEN p3_status = 'ELIMINATED' OR p3_alive = FALSE THEN 'ELIMINATED' ELSE 'ALIVE' END,
         p4_status = CASE WHEN p4_status = 'ELIMINATED' OR p4_alive = FALSE THEN 'ELIMINATED' ELSE 'ALIVE' END
     WHERE id = ? AND tournament_id = ?`,
    [winnerRow.id, lockedTournament.id]
  );

  // Eliminate all remaining non-eliminated teams with sequential unique ranks
  const updatedRanksById = new Map();
  for (const t of teams) {
    if (Number(t.id) === Number(winnerRow.id)) {
      updatedRanksById.set(t.id, 1);
    } else if (t.is_eliminated && Number(t.placement_rank) > 1) {
      updatedRanksById.set(t.id, Number(t.placement_rank));
    }
  }

  const usedRanks = new Set(Array.from(updatedRanksById.values()));
  const otherSorted = teams
    .filter((t) => Number(t.id) !== Number(winnerRow.id))
    .sort((a, b) => (b.kills || 0) - (a.kills || 0) || (a.slot_number || 0) - (b.slot_number || 0));

  let nextRank = 2;
  for (const t of otherSorted) {
    if (!t.is_eliminated || !t.placement_rank || Number(t.placement_rank) === 1) {
      while (usedRanks.has(nextRank)) nextRank++;
      usedRanks.add(nextRank);
      updatedRanksById.set(t.id, nextRank);
      await tx.execute(
        `UPDATE match_teams
         SET is_eliminated = TRUE, placement_rank = ?,
             p1_alive = FALSE, p2_alive = FALSE, p3_alive = FALSE, p4_alive = FALSE,
             p1_knocked = FALSE, p2_knocked = FALSE, p3_knocked = FALSE, p4_knocked = FALSE,
             p1_status = 'ELIMINATED', p2_status = 'ELIMINATED', p3_status = 'ELIMINATED', p4_status = 'ELIMINATED'
         WHERE id = ? AND tournament_id = ?`,
        [nextRank, t.id, lockedTournament.id]
      );
    }
  }

  // Stamp verified winner onto any late-game prediction snapshots recorded for this match
  await stampMatchWinnerSnapshots(lockedTournament.id, currentMatchNum, winnerRow.id, tx);

  const placementArr = getPlacementPointsArray(lockedTournament);
  const firstPlacePts = Number(placementArr[0]) || 0;
  const killPointValue = getKillPointValue(lockedTournament);

  // If not yet tournament champion, evaluate whether Rank 1 placement + kills activates Champion Rush in this match
  if (!wasQualifiedBeforeCurrentMatch && championRushEnabled) {
    await evaluateChampionRushQualifications(lockedTournament, tx, {
      [winnerRow.id]: firstPlacePts,
    });
  }

  const refreshedWinner = await tx.queryOne(
    'SELECT * FROM match_teams WHERE id = ? AND tournament_id = ?',
    [winnerRow.id, lockedTournament.id]
  );

  const cumInfo = await computeTeamCumulativeWithMatch(lockedTournament, refreshedWinner, 1, tx);

  if (wasQualifiedBeforeCurrentMatch) {
    // Persist final match results for all teams into match_results
    const finalTeams = await tx.query(
      'SELECT * FROM match_teams WHERE tournament_id = ? ORDER BY slot_number ASC',
      [lockedTournament.id]
    );
    for (const ft of finalTeams) {
      const rank = Number(ft.placement_rank) || updatedRanksById.get(ft.id) || 0;
      const pPts = rank >= 1 && rank <= placementArr.length ? Number(placementArr[rank - 1]) || 0 : 0;
      const kills = Number(ft.kills) || 0;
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
        [
          lockedTournament.id,
          currentMatchNum,
          lockedTournament.current_map_name || '',
          ft.id,
          kills,
          rank,
          pPts,
          kPts,
          totalMatchPts,
        ]
      );
    }

    await tx.execute(
      `UPDATE tournaments
       SET champion_team_id = ?,
           champion_match_number = ?,
           status = 'completed',
           completed_at = NOW()
       WHERE id = ?`,
      [refreshedWinner.id, currentMatchNum, lockedTournament.id]
    );
  }

  const finalTeamsForTop3 = await tx.query(
    'SELECT * FROM match_teams WHERE tournament_id = ? ORDER BY placement_rank ASC, slot_number ASC',
    [lockedTournament.id]
  );
  const top3Teams = buildCurrentMatchTop3(lockedTournament, finalTeamsForTop3);

  return {
    ...refreshedWinner,
    team_tag: resolveTeamTag(refreshedWinner.team_name, refreshedWinner.team_tag, refreshedWinner.slot_number),
    champion_rush_qualified: championRushEnabled ? Boolean(refreshedWinner.champion_rush_qualified) : false,
    champion_rush_match: championRushEnabled && refreshedWinner.champion_rush_match
      ? Number(refreshedWinner.champion_rush_match)
      : null,
    matchKills: Number(refreshedWinner.kills) || 0,
    matchPlacementPoints: firstPlacePts,
    matchTotalPoints: cumInfo.currentMatchTotal,
    totalPoints: cumInfo.cumulativeTotal,
    finalCumulativePoints: cumInfo.cumulativeTotal,
    matchNumber: currentMatchNum,
    mapName: lockedTournament.current_map_name || '',
    tournamentName: lockedTournament.tournament_name,
    gameName: lockedTournament.game_name,
    isTournamentChampion: wasQualifiedBeforeCurrentMatch,
    top3Teams,
    eventId: crypto.randomUUID(),
  };
}

export async function eliminateTeamTx(tx, lockedTournament, teamId) {
  const teams = await tx.query(
    'SELECT * FROM match_teams WHERE tournament_id = ? ORDER BY slot_number ASC FOR UPDATE',
    [lockedTournament.id]
  );

  const target = teams.find((t) => Number(t.id) === Number(teamId));
  if (!target) {
    return { notFound: true };
  }

  if (Boolean(target.is_eliminated)) {
    return { alreadyEliminated: true, team: target };
  }

  const currentMatchNum = Number(lockedTournament.current_match_number) || 1;
  const preStatuses = getTeamPlayerStatuses(target);
  let snapshotStatuses = preStatuses.some((s) => s !== PLAYER_STATUS.ELIMINATED) ? preStatuses : null;

  if (!snapshotStatuses) {
    const lastElim = await tx.queryOne(
      `SELECT player_index, from_status
       FROM player_lifecycle_events
       WHERE tournament_id = ? AND match_number = ? AND team_id = ? AND action_type = 'ELIMINATE'
       ORDER BY id DESC LIMIT 1`,
      [lockedTournament.id, currentMatchNum, target.id]
    );
    const pIdx = Number(lastElim?.player_index);
    const prior = lastElim?.from_status ? normalizePlayerStatus(lastElim.from_status) : null;
    if (pIdx >= 1 && pIdx <= 4 && prior && prior !== PLAYER_STATUS.ELIMINATED) {
      const rec = [PLAYER_STATUS.ELIMINATED, PLAYER_STATUS.ELIMINATED, PLAYER_STATUS.ELIMINATED, PLAYER_STATUS.ELIMINATED];
      rec[pIdx - 1] = prior;
      snapshotStatuses = rec;
    }
  }

  const preElimJson = snapshotStatuses ? JSON.stringify(snapshotStatuses) : null;
  const placementRank = assignNextEliminationRank(teams, target.id);

  await tx.execute(
    `UPDATE match_teams
     SET is_eliminated = TRUE, placement_rank = ?,
         pre_elim_statuses = ?,
         p1_alive = FALSE, p2_alive = FALSE, p3_alive = FALSE, p4_alive = FALSE,
         p1_knocked = FALSE, p2_knocked = FALSE, p3_knocked = FALSE, p4_knocked = FALSE,
         p1_status = 'ELIMINATED', p2_status = 'ELIMINATED', p3_status = 'ELIMINATED', p4_status = 'ELIMINATED'
     WHERE id = ? AND tournament_id = ?`,
    [placementRank, preElimJson, target.id, lockedTournament.id]
  );

  const teamsAfter = await tx.query(
    'SELECT * FROM match_teams WHERE tournament_id = ? ORDER BY slot_number ASC',
    [lockedTournament.id]
  );

  await evaluateChampionRushQualifications(lockedTournament, tx);

  const surviving = teamsAfter.filter((t) => !t.is_eliminated);
  let winnerPayload = null;
  if (surviving.length === 1) {
    winnerPayload = await concludeMatchWithWinnerTx(tx, lockedTournament, surviving[0].id);
  }

  return {
    alreadyEliminated: false,
    placementRank,
    isFinalElimination: Boolean(winnerPayload),
    matchNumber: currentMatchNum,
    eliminatedTeam: {
      ...target,
      team_tag: resolveTeamTag(target.team_name, target.team_tag, target.slot_number),
      is_eliminated: true,
      placement_rank: placementRank,
      pre_elim_statuses: preElimJson,
      p1_alive: false,
      p2_alive: false,
      p3_alive: false,
      p4_alive: false,
      p1_knocked: false,
      p2_knocked: false,
      p3_knocked: false,
      p4_knocked: false,
      p1_status: 'ELIMINATED',
      p2_status: 'ELIMINATED',
      p3_status: 'ELIMINATED',
      p4_status: 'ELIMINATED',
    },
    eventId: crypto.randomUUID(),
    winnerPayload,
  };
}

/**
 * Restores an eliminated team to active status without silently reopening a
 * completed match/tournament or fabricating player availability where prior state is known.
 */
export async function reviveTeamTx(tx, lockedTournament, teamId) {
  const currentMatchNum = Number(lockedTournament.current_match_number) || 1;
  const archived = await tx.queryOne(
    'SELECT id FROM match_results WHERE tournament_id = ? AND match_number = ? LIMIT 1',
    [lockedTournament.id, currentMatchNum]
  );
  const existingWinner = await tx.queryOne(
    'SELECT id FROM match_teams WHERE tournament_id = ? AND placement_rank = 1 LIMIT 1',
    [lockedTournament.id]
  );
  if (archived || existingWinner) {
    return { matchCompleted: true };
  }

  const target = await tx.queryOne(
    'SELECT * FROM match_teams WHERE id = ? AND tournament_id = ? FOR UPDATE',
    [teamId, lockedTournament.id]
  );
  if (!target) {
    return { notFound: true };
  }
  if (!Boolean(target.is_eliminated)) {
    return { alreadyActive: true, team: target };
  }

  let restoredStatuses = null;
  if (target.pre_elim_statuses) {
    try {
      const parsed = JSON.parse(target.pre_elim_statuses);
      if (Array.isArray(parsed) && parsed.length === 4) {
        const normalized = parsed.map((s) => normalizePlayerStatus(s));
        if (normalized.some((s) => s !== PLAYER_STATUS.ELIMINATED)) {
          restoredStatuses = normalized;
        }
      }
    } catch {}
  }

  if (!restoredStatuses) {
    const lastElim = await tx.queryOne(
      `SELECT player_index, from_status
       FROM player_lifecycle_events
       WHERE tournament_id = ? AND match_number = ? AND team_id = ? AND action_type = 'ELIMINATE'
       ORDER BY id DESC LIMIT 1`,
      [lockedTournament.id, currentMatchNum, target.id]
    );
    const pIdx = Number(lastElim?.player_index);
    const prior = lastElim?.from_status ? normalizePlayerStatus(lastElim.from_status) : null;
    if (pIdx >= 1 && pIdx <= 4 && prior && prior !== PLAYER_STATUS.ELIMINATED) {
      restoredStatuses = [PLAYER_STATUS.ELIMINATED, PLAYER_STATUS.ELIMINATED, PLAYER_STATUS.ELIMINATED, PLAYER_STATUS.ELIMINATED];
      restoredStatuses[pIdx - 1] = prior;
    }
  }

  if (!restoredStatuses) {
    restoredStatuses = [PLAYER_STATUS.ALIVE, PLAYER_STATUS.ALIVE, PLAYER_STATUS.ALIVE, PLAYER_STATUS.ALIVE];
  }

  const cols = buildSyncedPlayerColumns(restoredStatuses);
  await tx.execute(
    `UPDATE match_teams
     SET is_eliminated = FALSE,
         placement_rank = NULL,
         pre_elim_statuses = NULL,
         p1_alive = ?, p2_alive = ?, p3_alive = ?, p4_alive = ?,
         p1_knocked = ?, p2_knocked = ?, p3_knocked = ?, p4_knocked = ?,
         p1_status = ?, p2_status = ?, p3_status = ?, p4_status = ?,
         version = version + 1
     WHERE id = ? AND tournament_id = ?`,
    [
      cols.p1_alive, cols.p2_alive, cols.p3_alive, cols.p4_alive,
      cols.p1_knocked, cols.p2_knocked, cols.p3_knocked, cols.p4_knocked,
      cols.p1_status, cols.p2_status, cols.p3_status, cols.p4_status,
      target.id, lockedTournament.id,
    ]
  );

  return {
    matchCompleted: false,
    notFound: false,
    alreadyActive: false,
    restoredStatuses,
  };
}

/**
 * Validates and applies an authoritative 3-state player lifecycle transition atomically.
 * Transitions:
 * - KNOCK:      ALIVE -> KNOCKED
 * - REVIVE:     KNOCKED -> ALIVE
 * - ELIMINATE:  ALIVE | KNOCKED -> ELIMINATED (triggers team elimination only if all 4 reach ELIMINATED)
 * - RESPAWN:    ELIMINATED -> ALIVE (only while team active, respawn_enabled=true, match not archived/completed)
 * - CORRECTION: ANY -> targetStatus (authorized correction; can recover an accidentally eliminated squad before match archival)
 */
export async function applyPlayerLifecycleTransitionTx(
  tx,
  lockedTourney,
  {
    teamId,
    playerIndex,
    action,
    targetStatus = null,
    expectedStatus = null,
    expectedVersion = null,
    clientEventId = null,
    actorUserId = null,
    actorName = null,
  }
) {
  const cleanIdx = parseInt(playerIndex, 10);
  if (!Number.isInteger(cleanIdx) || cleanIdx < 1 || cleanIdx > 4) {
    return { valid: false, code: 'INVALID_PLAYER', message: 'Invalid player index (1-4 required).' };
  }

  const teamRow = await tx.queryOne(
    'SELECT * FROM match_teams WHERE id = ? AND tournament_id = ? FOR UPDATE',
    [teamId, lockedTourney.id]
  );
  if (!teamRow) {
    return { valid: false, code: 'NOT_FOUND', message: 'Team not found in this tournament.' };
  }

  const currentMatchNum = Number(lockedTourney.current_match_number) || 1;
  const normalizedAction = String(action || '').trim().toUpperCase();
  const statuses = getTeamPlayerStatuses(teamRow);
  const fromStatus = statuses[cleanIdx - 1];
  const isTeamElim = Boolean(teamRow.is_eliminated);
  const currentVersion = Number(teamRow.version) || 1;

  // Reject stale conflicting actions before modifying anything so a newer state is never overwritten
  const normalizedExpected = expectedStatus ? normalizePlayerStatus(expectedStatus) : null;
  if (normalizedExpected && normalizedExpected !== fromStatus) {
    return {
      valid: false,
      code: 'STATE_CONFLICT',
      message: `Slot #${teamRow.slot_number} P${cleanIdx} already changed to ${fromStatus} by another operator.`,
      currentStatus: fromStatus,
      currentVersion,
    };
  }
  if (expectedVersion !== null && expectedVersion !== undefined && Number(expectedVersion) !== currentVersion) {
    return {
      valid: false,
      code: 'VERSION_CONFLICT',
      message: `Slot #${teamRow.slot_number} was updated concurrently (v${currentVersion}). Refreshing live state.`,
      currentStatus: fromStatus,
      currentVersion,
    };
  }

  let nextStatus = null;
  let eventType = normalizedAction;
  let isCorrection = false;
  let momentumType = null;
  let shouldRecoverTeam = false;

  if (normalizedAction === 'KNOCK') {
    if (isTeamElim || fromStatus !== PLAYER_STATUS.ALIVE) {
      return {
        valid: false,
        code: 'INVALID_TRANSITION',
        message: `Cannot knock P${cleanIdx} from ${fromStatus}${isTeamElim ? ' (team eliminated)' : ''}.`,
      };
    }
    nextStatus = PLAYER_STATUS.KNOCKED;
    momentumType = 'knock';
  } else if (normalizedAction === 'REVIVE') {
    if (isTeamElim || fromStatus !== PLAYER_STATUS.KNOCKED) {
      return {
        valid: false,
        code: 'INVALID_TRANSITION',
        message: `Cannot revive P${cleanIdx} from ${fromStatus}. Revive requires KNOCKED state.`,
      };
    }
    nextStatus = PLAYER_STATUS.ALIVE;
    momentumType = 'revive';
  } else if (normalizedAction === 'ELIMINATE') {
    if (isTeamElim || fromStatus === PLAYER_STATUS.ELIMINATED) {
      return {
        valid: false,
        code: 'DUPLICATE_ELIMINATION',
        message: `P${cleanIdx} is already ELIMINATED.`,
      };
    }
    nextStatus = PLAYER_STATUS.ELIMINATED;
    momentumType = 'death';
  } else if (normalizedAction === 'RESPAWN') {
    if (fromStatus !== PLAYER_STATUS.ELIMINATED) {
      return {
        valid: false,
        code: 'INVALID_TRANSITION',
        message: `Cannot respawn P${cleanIdx}: player is ${fromStatus}, not ELIMINATED.`,
      };
    }
    if (isTeamElim) {
      return {
        valid: false,
        code: 'TEAM_ELIMINATED_REQUIRES_CORRECTION',
        message: 'Squad is already eliminated. Use authorized Correction / Squad Recovery if accidental.',
      };
    }
    nextStatus = PLAYER_STATUS.ALIVE;
    momentumType = 'respawn';
  } else if (normalizedAction === 'CORRECTION') {
    const cleanTarget = normalizePlayerStatus(targetStatus);
    if (!cleanTarget || cleanTarget === fromStatus) {
      return {
        valid: false,
        code: 'INVALID_CORRECTION',
        message: `Correction target must differ from current status (${fromStatus}).`,
      };
    }
    // Check if current match results have already been sealed into match_results
    if (isTeamElim && cleanTarget !== PLAYER_STATUS.ELIMINATED) {
      const archived = await tx.queryOne(
        'SELECT COUNT(*) AS cnt FROM match_results WHERE tournament_id = ? AND match_number = ?',
        [lockedTourney.id, currentMatchNum]
      );
      if ((archived?.cnt || 0) > 0) {
        return {
          valid: false,
          code: 'MATCH_ARCHIVED',
          message: 'Match results are already finalized. Corrections cannot reopen archived matches.',
        };
      }
      shouldRecoverTeam = true;
    }
    nextStatus = cleanTarget;
    eventType = 'CORRECTION';
    isCorrection = true;
  } else {
    return { valid: false, code: 'UNKNOWN_ACTION', message: `Unsupported lifecycle action: ${action}` };
  }

  const nextStatuses = [...statuses];
  nextStatuses[cleanIdx - 1] = nextStatus;
  const cols = buildSyncedPlayerColumns(nextStatuses);

  await tx.execute(
    `UPDATE match_teams
     SET p${cleanIdx}_status = ?,
         p${cleanIdx}_alive = ?,
         p${cleanIdx}_knocked = ?,
         version = version + 1
     WHERE id = ? AND tournament_id = ?`,
    [
      cols[`p${cleanIdx}_status`],
      cols[`p${cleanIdx}_alive`],
      cols[`p${cleanIdx}_knocked`],
      teamRow.id,
      lockedTourney.id,
    ]
  );

  // If recovering an accidentally eliminated squad via authorized CORRECTION, restore active team status safely
  if (shouldRecoverTeam) {
    await tx.execute(
      'UPDATE match_teams SET is_eliminated = FALSE, placement_rank = NULL, pre_elim_statuses = NULL WHERE id = ? AND tournament_id = ?',
      [teamRow.id, lockedTourney.id]
    );
    await tx.execute(
      'UPDATE match_teams SET placement_rank = NULL WHERE tournament_id = ? AND is_eliminated = FALSE AND placement_rank = 1',
      [lockedTourney.id]
    );
  }

  // Record authoritative lifecycle event (audit trail distinguishing REVIVE vs RESPAWN vs CORRECTION)
  await tx.execute(
    `INSERT INTO player_lifecycle_events (
      tournament_id, match_number, team_id, player_index,
      action_type, from_status, to_status, is_correction, actor_user_id, actor_name, client_event_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      lockedTourney.id,
      currentMatchNum,
      teamRow.id,
      cleanIdx,
      eventType,
      fromStatus,
      nextStatus,
      isCorrection,
      actorUserId || null,
      actorName ? String(actorName).slice(0, 100) : null,
      clientEventId ? String(clientEventId).slice(0, 80) : null,
    ]
  );

  // Only mark team eliminated when ALL 4 players reach ELIMINATED (never just because active/healthy === 0 with knocked remaining!)
  let elimResult = null;
  if (nextStatus === PLAYER_STATUS.ELIMINATED && !isTeamElim && isTeamAllEliminated(nextStatuses)) {
    elimResult = await eliminateTeamTx(tx, lockedTourney, teamRow.id);
  }

  return {
    valid: true,
    teamId: Number(teamRow.id),
    slotNumber: Number(teamRow.slot_number),
    teamTag: resolveTeamTag(teamRow.team_name, teamRow.team_tag, teamRow.slot_number),
    playerIndex: cleanIdx,
    action: eventType,
    fromStatus,
    toStatus: nextStatus,
    isCorrection,
    wasTeamRecovered: shouldRecoverTeam,
    newVersion: currentVersion + 1,
    actorName: actorName ? String(actorName).slice(0, 100) : null,
    momentumType,
    elimResult,
  };
}

/**
 * Evaluates and persists authoritative current-match New Kill Leader state inside the active scoring transaction:
 * - No minimum threshold: first confirmed kill in the match (1+) establishes initial leader and triggers animation.
 * - Includes all participating teams (including eliminated teams whose confirmed kills remain valid).
 * - Incumbent leader increasing its own kills updates highest_kills without triggering a new animation.
 * - Another team tying the incumbent retains the incumbent without triggering a new animation.
 * - Another team surpassing the incumbent (strictly higher confirmed kills) becomes the new kill leader and triggers animation.
 * - Negative scoring corrections recalculate authoritative state silently without triggering animations; if no unique leader exists and incumbent fell behind, clears leadership cleanly.
 */
export async function evaluateKillLeaderTx(tx, lockedTournament, updatedTeamId, delta) {
  if (!lockedTournament) {
    return { triggered: false, cancelled: false, state: null };
  }
  if (lockedTournament.status === 'completed' || Boolean(lockedTournament.champion_team_id)) {
    return { triggered: false, cancelled: false, state: null };
  }

  const currentMatchNum = Number(lockedTournament.current_match_number) || 1;
  const cleanUpdatedTeamId = updatedTeamId ? Number(updatedTeamId) : null;
  const cleanDelta = Number(delta) || 0;

  // Ensure authoritative row exists and lock it alongside current-match team kill counts
  await tx.execute(
    `INSERT IGNORE INTO match_kill_leader_state (
      tournament_id, match_number, match_generation, leader_team_id, highest_kills, event_seq, last_event_id, state_version
    ) VALUES (?, ?, 1, NULL, 0, 0, NULL, 1)`,
    [lockedTournament.id, currentMatchNum]
  );

  const stateRow = await tx.queryOne(
    `SELECT * FROM match_kill_leader_state
     WHERE tournament_id = ? AND match_number = ?
     FOR UPDATE`,
    [lockedTournament.id, currentMatchNum]
  );

  const allTeams = await tx.query(
    'SELECT * FROM match_teams WHERE tournament_id = ? ORDER BY slot_number ASC FOR UPDATE',
    [lockedTournament.id]
  );

  const prevLeaderId = stateRow?.leader_team_id ? Number(stateRow.leader_team_id) : null;
  const prevHighest = Number(stateRow?.highest_kills) || 0;
  const prevSeq = Number(stateRow?.event_seq) || 0;
  const prevVersion = Number(stateRow?.state_version) || 1;
  const matchGeneration = Number(stateRow?.match_generation) || 1;

  const maxKills = allTeams.reduce((max, t) => Math.max(max, Number(t.kills) || 0), 0);
  const topTeams = maxKills > 0 ? allTeams.filter((t) => (Number(t.kills) || 0) === maxKills) : [];

  let nextLeaderId = prevLeaderId;
  let nextHighest = maxKills;
  let nextSeq = prevSeq;
  let nextEventId = stateRow?.last_event_id || null;
  let triggered = false;
  let cancelled = false;
  let leaderTeamRow = null;

  if (cleanDelta < 0) {
    // Scoring correction: silently recalculate authoritative state without triggering a celebration
    if (maxKills <= 0) {
      nextLeaderId = null;
      nextHighest = 0;
    } else if (prevLeaderId && topTeams.some((t) => Number(t.id) === prevLeaderId)) {
      nextLeaderId = prevLeaderId;
    } else if (topTeams.length === 1) {
      nextLeaderId = Number(topTeams[0].id);
    } else {
      // Ambiguous tie after a correction demoted the incumbent -> clear incumbent leadership until uniquely surpassed
      nextLeaderId = null;
    }

    if (prevLeaderId && nextLeaderId !== prevLeaderId) {
      cancelled = true;
    }
  } else if (cleanDelta > 0) {
    if (maxKills <= 0) {
      nextLeaderId = null;
      nextHighest = 0;
    } else if (prevLeaderId && topTeams.some((t) => Number(t.id) === prevLeaderId)) {
      // Either incumbent added kills OR another team merely tied the incumbent -> retain incumbent, no animation
      nextLeaderId = prevLeaderId;
    } else if (topTeams.length === 1) {
      // Strictly highest unique leading team (first kill of match, or surpassing previous leader / tie)
      const winnerRow = topTeams[0];
      nextLeaderId = Number(winnerRow.id);
      if (nextLeaderId !== prevLeaderId) {
        nextSeq = prevSeq + 1;
        nextEventId = crypto.randomUUID();
        triggered = true;
        leaderTeamRow = winnerRow;
      }
    } else {
      // Multiple teams tied without an active incumbent among them -> no unique leader yet
      nextLeaderId = null;
    }
  } else {
    // No kill delta
    return {
      triggered: false,
      cancelled: false,
      state: {
        tournamentId: Number(lockedTournament.id),
        matchNumber: currentMatchNum,
        matchGeneration,
        leaderTeamId: prevLeaderId,
        highestKills: prevHighest,
        eventSeq: prevSeq,
        lastEventId: nextEventId,
        stateVersion: prevVersion,
      },
    };
  }

  const stateChanged =
    nextLeaderId !== prevLeaderId ||
    nextHighest !== prevHighest ||
    nextSeq !== prevSeq ||
    nextEventId !== (stateRow?.last_event_id || null);

  const nextVersion = stateChanged ? prevVersion + 1 : prevVersion;

  if (stateChanged) {
    await tx.execute(
      `UPDATE match_kill_leader_state
       SET leader_team_id = ?,
           highest_kills = ?,
           event_seq = ?,
           last_event_id = ?,
           state_version = ?
       WHERE id = ?`,
      [nextLeaderId, nextHighest, nextSeq, nextEventId, nextVersion, stateRow.id]
    );
  }

  const nextState = {
    tournamentId: Number(lockedTournament.id),
    matchNumber: currentMatchNum,
    matchGeneration,
    leaderTeamId: nextLeaderId,
    highestKills: nextHighest,
    eventSeq: nextSeq,
    lastEventId: nextEventId,
    stateVersion: nextVersion,
  };

  let killLeaderPayload = null;
  if (triggered && leaderTeamRow) {
    const teamTag = resolveTeamTag(leaderTeamRow.team_name, leaderTeamRow.team_tag, leaderTeamRow.slot_number);
    killLeaderPayload = {
      eventId: nextEventId,
      eventSeq: nextSeq,
      stateVersion: nextVersion,
      matchGeneration,
      tournamentId: Number(lockedTournament.id),
      matchNumber: currentMatchNum,
      teamId: Number(leaderTeamRow.id),
      slotNumber: Number(leaderTeamRow.slot_number),
      teamTag,
      teamLogoUrl: leaderTeamRow.team_logo_url || null,
      kills: nextHighest,
      updatedTeamId: cleanUpdatedTeamId,
    };
  }

  return {
    triggered,
    cancelled,
    state: nextState,
    killLeaderPayload,
    cancelPayload: cancelled
      ? {
          tournamentId: Number(lockedTournament.id),
          matchNumber: currentMatchNum,
          demotedTeamId: prevLeaderId,
          newLeaderTeamId: nextLeaderId,
          stateVersion: nextVersion,
        }
      : null,
  };
}
