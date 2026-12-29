import { query as defaultQuery, queryOne as defaultQueryOne, execute as defaultExecute } from '../db.js';
import { resolveTeamTag } from './teamTag.js';
import { PLAYER_STATUS, getPlayerStatus } from './playerState.js';

/**
 * Provisional Mode A feature weights (pre-calibration deterministic priors).
 * Documented design rationale:
 * - effectiveStrength (2.60): Strongest tactical signal (healthy=1.0, knocked=0.45, dead=0.0).
 * - aliveAdvantage (0.90): Relative manpower edge over surviving lobby mean.
 * - diminishingKills (0.55): Log-compressed current match eliminations (prevents high-kill override of 4v1).
 * - killEfficiency (0.25): Kills per active combatant as mild combat skill signal.
 * - recentMomentum (0.45): Time-decayed sliding window of kills/revives minus recent deaths.
 * - histForm (0.45): Game-separated Bayesian-smoothed historical win & placement rate.
 * - histKills (0.20): Game-separated Bayesian-smoothed historical combat output.
 * - tourneyRankPrior (0.15): Weak prior from cumulative prior-match standing (never geographical position).
 */
export const ESTIMATED_FEATURE_WEIGHTS = {
  effectiveStrength: 2.60,
  aliveAdvantage: 0.90,
  diminishingKills: 0.55,
  killEfficiency: 0.25,
  recentMomentum: 0.45,
  histForm: 0.45,
  histKills: 0.20,
  tourneyRankPrior: 0.15,
};

export const FEATURE_KEYS = Object.keys(ESTIMATED_FEATURE_WEIGHTS);
export const KNOCKED_WEIGHT = 0.45;

// Per-match recent momentum ring buffer (keyed by `${tournamentId}_${matchNumber}`)
const MAX_MATCH_MOMENTUM_ROOMS = 400;
const recentTeamEvents = new Map();
const matchVersionCounters = new Map();

function matchRoomKey(tournamentId, matchNumber) {
  return `${Number(tournamentId) || 0}_${Number(matchNumber) || 1}`;
}

export function bumpMatchStateVersion(tournamentId, matchNumber) {
  const key = matchRoomKey(tournamentId, matchNumber);
  const next = (matchVersionCounters.get(key) || 0) + 1;
  if (matchVersionCounters.size >= MAX_MATCH_MOMENTUM_ROOMS && !matchVersionCounters.has(key)) {
    matchVersionCounters.delete(matchVersionCounters.keys().next().value);
  }
  matchVersionCounters.set(key, next);
  return next;
}

export function getMatchStateVersion(tournamentId, matchNumber) {
  return matchVersionCounters.get(matchRoomKey(tournamentId, matchNumber)) || 1;
}

export function recordTeamMomentumEvent(tournamentId, matchNumber, teamId, eventType, magnitude = 1) {
  const key = matchRoomKey(tournamentId, matchNumber);
  if (!recentTeamEvents.has(key)) {
    if (recentTeamEvents.size >= MAX_MATCH_MOMENTUM_ROOMS) {
      recentTeamEvents.delete(recentTeamEvents.keys().next().value);
    }
    recentTeamEvents.set(key, []);
  }
  const list = recentTeamEvents.get(key);
  const now = Date.now();
  list.push({ teamId: Number(teamId), eventType, magnitude: Number(magnitude) || 1, ts: now });
  // Keep sliding window compact
  while (list.length > 120 || (list.length > 0 && now - list[0].ts > 120000)) {
    list.shift();
  }
}

export function clearMatchPredictionCache(tournamentId, matchNumber = null) {
  if (matchNumber !== null && matchNumber !== undefined) {
    const key = matchRoomKey(tournamentId, matchNumber);
    recentTeamEvents.delete(key);
    matchVersionCounters.delete(key);
    return;
  }
  const prefix = `${Number(tournamentId) || 0}_`;
  for (const k of recentTeamEvents.keys()) {
    if (k.startsWith(prefix)) recentTeamEvents.delete(k);
  }
  for (const k of matchVersionCounters.keys()) {
    if (k.startsWith(prefix)) matchVersionCounters.delete(k);
  }
}

function getMomentumScore(tournamentId, matchNumber, teamId, now = Date.now()) {
  const list = recentTeamEvents.get(matchRoomKey(tournamentId, matchNumber));
  if (!list || list.length === 0) return 0;

  let score = 0;
  for (const ev of list) {
    if (ev.teamId !== Number(teamId)) continue;
    const age = Math.max(0, now - ev.ts);
    if (age > 90000) continue;
    const decay = Math.exp(-age / 45000);
    if (ev.eventType === 'kill') score += 0.16 * ev.magnitude * decay;
    else if (ev.eventType === 'revive') score += 0.22 * ev.magnitude * decay;
    else if (ev.eventType === 'respawn') score += 0.20 * ev.magnitude * decay;
    else if (ev.eventType === 'death') score -= 0.24 * ev.magnitude * decay;
    else if (ev.eventType === 'knock') score -= 0.12 * ev.magnitude * decay;
  }
  return Math.max(-0.8, Math.min(0.8, score));
}

export function parseTeamHealth(team) {
  if (Boolean(team?.is_eliminated)) {
    return { aliveCount: 0, knockedCount: 0, healthyCount: 0, effectiveStrength: 0, eliminatedPlayers: 4 };
  }

  let aliveCount = 0;
  let knockedCount = 0;
  let hasExplicitPFlags = false;
  for (let i = 1; i <= 4; i++) {
    if (
      (team?.[`p${i}_status`] !== undefined && team?.[`p${i}_status`] !== null) ||
      (team?.[`p${i}_alive`] !== undefined && team?.[`p${i}_alive`] !== null)
    ) {
      hasExplicitPFlags = true;
    }
    const status = getPlayerStatus(team, i);
    if (status === PLAYER_STATUS.ALIVE) {
      aliveCount += 1;
    } else if (status === PLAYER_STATUS.KNOCKED) {
      aliveCount += 1;
      knockedCount += 1;
    }
  }

  if (!hasExplicitPFlags && Number.isFinite(Number(team?.alive_players))) {
    aliveCount = Math.max(0, Math.min(4, Number(team.alive_players)));
    knockedCount = Math.max(0, Math.min(aliveCount, Number(team.knocked_players) || 0));
  }

  const healthyCount = Math.max(0, aliveCount - knockedCount);
  const effectiveStrength = Math.max(0, Math.min(4, healthyCount + KNOCKED_WEIGHT * knockedCount));
  return {
    aliveCount,
    knockedCount,
    healthyCount,
    effectiveStrength,
    eliminatedPlayers: Math.max(0, 4 - aliveCount),
  };
}

/**
 * Largest-remainder (Hamilton) integer rounding summing to exactly 100.
 * Prevents NaN, negative values, or unconfirmed 100% displays when >= 2 teams remain.
 */
export function roundProbabilitiesTo100(rawProbs, isConfirmedWinner = false) {
  if (!Array.isArray(rawProbs) || rawProbs.length === 0) return [];
  if (rawProbs.length === 1) return [100];

  const clean = rawProbs.map((p) => (Number.isFinite(p) && p > 0 ? p : 0));
  const total = clean.reduce((a, b) => a + b, 0);
  const normalized =
    total > 0 ? clean.map((p) => (p / total) * 100) : clean.map(() => 100 / clean.length);

  const floors = normalized.map((p) => Math.floor(p));
  let remainder = 100 - floors.reduce((a, b) => a + b, 0);
  const order = normalized
    .map((p, idx) => ({ idx, frac: p - Math.floor(p), val: p }))
    .sort((a, b) => b.frac - a.frac || b.val - a.val || a.idx - b.idx);

  for (let i = 0; i < order.length && remainder > 0; i++) {
    floors[order[i].idx] += 1;
    remainder -= 1;
  }

  // Never show 100% for an unconfirmed winner when 2+ teams remain alive
  if (!isConfirmedWinner && rawProbs.length >= 2) {
    const idx100 = floors.findIndex((pct) => pct >= 100);
    if (idx100 !== -1) {
      floors[idx100] = 99;
      const runnerUpIdx = normalized
        .map((p, idx) => ({ idx, p }))
        .filter((item) => item.idx !== idx100)
        .sort((a, b) => b.p - a.p)[0]?.idx;
      if (runnerUpIdx !== undefined) floors[runnerUpIdx] += 1;
    }
  }

  return floors;
}

/**
 * Pure deterministic softmax scorer over already-extracted normalized team feature vectors.
 */
export function scoreFeatureVectorsSoftmax(featureRows, weights = ESTIMATED_FEATURE_WEIGHTS, temperature = 1.0) {
  if (!Array.isArray(featureRows) || featureRows.length === 0) return [];
  const temp = Math.max(0.25, Math.min(5.0, Number(temperature) || 1.0));

  const logits = featureRows.map((feat) => {
    let z = 0;
    for (const k of FEATURE_KEYS) {
      z += (Number(weights[k]) || 0) * (Number(feat[k]) || 0);
    }
    return z / temp;
  });

  const maxLogit = Math.max(...logits);
  const exps = logits.map((z) => Math.exp(Math.max(-30, Math.min(30, z - maxLogit))));
  const sumExp = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((e) => e / sumExp);
}

async function fetchHistoricalTeamStats(tournament, teams, db) {
  const runQuery = db ? db.query : defaultQuery;
  const currentMatchNum = Number(tournament?.current_match_number) || 1;
  const gameName = tournament?.game_name === 'Free Fire' ? 'Free Fire' : tournament?.game_name === 'ScarFall' ? 'ScarFall' : 'BGMI';
  const totalLobby = Math.max(2, Number(tournament?.total_teams) || teams.length || 16);

  const priorsByTeamId = new Map();
  const teamIds = teams.map((t) => Number(t.id)).filter((id) => id > 0);
  if (teamIds.length === 0 || !tournament?.id) {
    return priorsByTeamId;
  }

  // Strictly gather genuine past matches separated by game_name (no future current_match_number leakage)
  const teamNamesNorm = new Map();
  for (const t of teams) {
    const clean = String(t.team_name || '').trim().toLowerCase();
    if (clean) teamNamesNorm.set(Number(t.id), clean);
  }

  let rows = [];
  try {
    rows = await runQuery(
      `SELECT mr.tournament_id, mr.match_number, mr.team_id, mr.kills, mr.placement_rank,
              mt.team_name, t.total_teams
       FROM match_results mr
       JOIN match_teams mt ON mr.team_id = mt.id
       JOIN tournaments t ON mr.tournament_id = t.id
       WHERE t.game_name = ?
         AND t.user_id = ?
         AND mr.placement_rank > 0
         AND (
           (mr.tournament_id = ? AND mr.match_number < ?)
           OR (mr.tournament_id != ? AND t.status IN ('live', 'completed'))
         )
       ORDER BY mr.tournament_id DESC, mr.match_number DESC
       LIMIT 1000`,
      [gameName, Number(tournament.user_id) || 0, tournament.id, currentMatchNum, tournament.id]
    );
  } catch {
    rows = [];
  }

  const byNormName = new Map();
  for (const r of rows) {
    const key = String(r.team_name || '').trim().toLowerCase();
    if (!key) continue;
    if (!byNormName.has(key)) byNormName.set(key, []);
    byNormName.get(key).push(r);
  }

  const priorWeight = 4;
  const baselineWinRate = 1 / totalLobby;
  const baselineRankNorm = 0.5;
  const baselineKillNorm = 0.25;

  for (const t of teams) {
    const nameKey = teamNamesNorm.get(Number(t.id));
    const history = (nameKey ? byNormName.get(nameKey) : null) || [];
    let wCount = 0;
    let rankSum = 0;
    let killSum = 0;
    let weightTotal = 0;

    // Emphasize recent matches slightly more (exponential recency weight)
    history.slice(0, 12).forEach((h, idx) => {
      const recencyW = idx < 5 ? 1.0 : 0.65;
      const rank = Math.max(1, Number(h.placement_rank) || totalLobby);
      const tSize = Math.max(2, Number(h.total_teams) || totalLobby);
      const rankNorm = 1 - Math.min(1, (rank - 1) / Math.max(1, tSize - 1));
      const killNorm = Math.min(1, Math.log1p(Math.max(0, Number(h.kills) || 0)) / Math.log1p(10));

      wCount += (rank === 1 ? 1 : 0) * recencyW;
      rankSum += rankNorm * recencyW;
      killSum += killNorm * recencyW;
      weightTotal += recencyW;
    });

    const smoothWinRate = (wCount + priorWeight * baselineWinRate) / (weightTotal + priorWeight);
    const smoothRankNorm = (rankSum + priorWeight * baselineRankNorm) / (weightTotal + priorWeight);
    const smoothKillNorm = (killSum + priorWeight * baselineKillNorm) / (weightTotal + priorWeight);

    priorsByTeamId.set(Number(t.id), {
      histMatches: history.length,
      histForm: Math.max(0, Math.min(1, 0.45 * smoothWinRate + 0.55 * smoothRankNorm)),
      histKills: Math.max(0, Math.min(1, smoothKillNorm)),
    });
  }

  return priorsByTeamId;
}

async function getActiveTrainedModel(gameName, db) {
  const runQueryOne = db ? db.queryOne : defaultQueryOne;
  try {
    const row = await runQueryOne(
      'SELECT * FROM prediction_models WHERE game_name = ? AND is_active = TRUE LIMIT 1',
      [gameName === 'Free Fire' ? 'Free Fire' : gameName === 'ScarFall' ? 'ScarFall' : 'BGMI']
    );
    if (!row) return null;
    const weights = JSON.parse(row.weights_json || '{}');
    if (!weights || typeof weights !== 'object') return null;
    return {
      weights: { ...ESTIMATED_FEATURE_WEIGHTS, ...weights },
      temperature: Number(row.temperature) || 1.0,
      sampleCount: Number(row.sample_count) || 0,
      matchCount: Number(row.match_count) || 0,
      logLoss: row.log_loss !== null ? Number(row.log_loss) : null,
      brierScore: row.brier_score !== null ? Number(row.brier_score) : null,
    };
  } catch {
    return null;
  }
}

/**
 * Authoritative server-side Win Probability computation for all surviving teams.
 */
export async function computeWinPrediction(tournament, teams, options = {}) {
  const db = options.db || null;
  const totalTeams = Math.max(1, Number(tournament?.total_teams) || teams?.length || 16);
  const currentMatchNum = Number(tournament?.current_match_number) || 1;
  const matchStateVersion =
    options.matchStateVersion ?? getMatchStateVersion(tournament?.id, currentMatchNum);
  const gameName = tournament?.game_name === 'Free Fire' ? 'Free Fire' : tournament?.game_name === 'ScarFall' ? 'ScarFall' : 'BGMI';
  const predictionEnabled =
    tournament?.prediction_enabled === undefined || tournament?.prediction_enabled === null
      ? true
      : Boolean(tournament.prediction_enabled);

  const safeTeams = Array.isArray(teams) ? teams : [];
  const surviving = safeTeams.filter((t) => !Boolean(t.is_eliminated));
  const remainingCount = surviving.length;
  const nowTs = Date.now();

  const trainedModel = !options.forceEstimated ? await getActiveTrainedModel(gameName, db) : null;
  const mode = trainedModel ? 'calibrated' : 'estimated';

  if (remainingCount === 0) {
    return {
      active: false,
      enabled: predictionEnabled,
      tournamentId: Number(tournament?.id) || null,
      matchNumber: currentMatchNum,
      remainingCount: 0,
      mode,
      matchStateVersion,
      calculatedAt: nowTs,
      confirmedWinnerTeamId: null,
      teams: [],
    };
  }

  // Confirmed 1 remaining team -> internally mark 100% winner, prediction UI stays hidden in victory sequence
  if (remainingCount === 1) {
    const winner = surviving[0];
    const h = parseTeamHealth(winner);
    return {
      active: false,
      enabled: predictionEnabled,
      tournamentId: Number(tournament?.id) || null,
      matchNumber: currentMatchNum,
      remainingCount: 1,
      mode,
      matchStateVersion,
      calculatedAt: nowTs,
      confirmedWinnerTeamId: Number(winner.id),
      teams: [
        {
          team_id: Number(winner.id),
          slot_number: winner.slot_number,
          team_name: winner.team_name,
          team_tag: resolveTeamTag(winner.team_name, winner.team_tag, winner.slot_number),
          team_logo_url: winner.team_logo_url || null,
          alive_players: h.aliveCount,
          knocked_players: h.knockedCount,
          healthy_players: h.healthyCount,
          kills: Number(winner.kills) || 0,
          raw_probability: 1.0,
          win_probability: 100,
          is_confirmed_winner: true,
        },
      ],
    };
  }

  // 5+ surviving teams -> prediction overlay inactive & hidden
  if (remainingCount > 4) {
    return {
      active: false,
      enabled: predictionEnabled,
      tournamentId: Number(tournament?.id) || null,
      matchNumber: currentMatchNum,
      remainingCount,
      mode,
      matchStateVersion,
      calculatedAt: nowTs,
      confirmedWinnerTeamId: null,
      teams: [],
    };
  }

  // 2..4 surviving teams -> compute full deterministic features + probabilities
  const histStatsMap = options.skipHistoryDb
    ? new Map()
    : await fetchHistoricalTeamStats(tournament, surviving, db);

  const healthList = surviving.map((t) => parseTeamHealth(t));
  const meanEffectiveStrength =
    healthList.reduce((acc, h) => acc + h.effectiveStrength, 0) / Math.max(1, healthList.length);

  // Rank surviving teams by prior cumulative standings ONLY (limited prior signal)
  const prevScores = [...surviving]
    .map((t) => ({ id: Number(t.id), prevPts: Number(t.previous_points) || 0 }))
    .sort((a, b) => b.prevPts - a.prevPts);
  const rankMap = new Map();
  prevScores.forEach((p, idx) => {
    const hasAnyPrev = p.prevPts > 0;
    const score = hasAnyPrev ? 1 - idx / Math.max(1, prevScores.length - 1) : 0.5;
    rankMap.set(p.id, score);
  });

  const survivalProgress = (totalTeams - remainingCount) / Math.max(1, totalTeams - 1);

  const featureRows = surviving.map((team, idx) => {
    const health = healthList[idx];
    const kills = Math.max(0, Number(team.kills) || 0);
    const activeDenom = Math.max(1, health.healthyCount + 0.5 * health.knockedCount);
    const killsPerActive = kills / activeDenom;

    const hist = histStatsMap.get(Number(team.id)) || {
      histMatches: 0,
      histForm: 0.5,
      histKills: 0.25,
    };

    const features = {
      effectiveStrength: health.effectiveStrength / 4.0,
      aliveAdvantage: Math.max(
        -1.5,
        Math.min(1.5, health.effectiveStrength / Math.max(0.5, meanEffectiveStrength) - 1.0)
      ),
      diminishingKills: Math.min(1.35, Math.log1p(kills) / Math.log1p(12)),
      killEfficiency: Math.min(1.0, killsPerActive / 4.0),
      recentMomentum: options.skipMomentum
        ? 0
        : getMomentumScore(tournament?.id, currentMatchNum, team.id, nowTs),
      histForm: hist.histForm,
      histKills: hist.histKills,
      tourneyRankPrior: rankMap.get(Number(team.id)) ?? 0.5,
      // Metadata saved alongside snapshot features (never weighted directly)
      survivalProgress,
      aliveCount: health.aliveCount,
      knockedCount: health.knockedCount,
      kills,
    };

    return features;
  });

  const rawProbs = trainedModel
    ? scoreFeatureVectorsSoftmax(featureRows, trainedModel.weights, trainedModel.temperature)
    : scoreFeatureVectorsSoftmax(featureRows, ESTIMATED_FEATURE_WEIGHTS, 1.0);

  const displayPcts = roundProbabilitiesTo100(rawProbs, false);

  const predictedTeams = surviving.map((team, idx) => {
    const health = healthList[idx];
    return {
      team_id: Number(team.id),
      slot_number: Number(team.slot_number) || idx + 1,
      team_name: team.team_name,
      team_tag: resolveTeamTag(team.team_name, team.team_tag, team.slot_number || idx + 1),
      team_logo_url: team.team_logo_url || null,
      alive_players: health.aliveCount,
      knocked_players: health.knockedCount,
      healthy_players: health.healthyCount,
      eliminated_players: health.eliminatedPlayers,
      kills: Math.max(0, Number(team.kills) || 0),
      raw_probability: Number(rawProbs[idx].toFixed(6)),
      win_probability: displayPcts[idx],
      is_confirmed_winner: false,
      features: featureRows[idx],
    };
  });

  return {
    active: predictionEnabled,
    enabled: predictionEnabled,
    tournamentId: Number(tournament?.id) || null,
    matchNumber: currentMatchNum,
    remainingCount,
    mode,
    matchStateVersion,
    calculatedAt: nowTs,
    confirmedWinnerTeamId: null,
    teams: predictedTeams,
  };
}

/**
 * Safely logs a late-game prediction snapshot (2..4 surviving teams) for future calibration.
 * Bounded per match so uncontrolled DB growth cannot occur.
 */
export async function recordPredictionSnapshot(tournament, prediction, db = null) {
  if (!tournament?.id || !prediction?.teams || prediction.remainingCount < 2 || prediction.remainingCount > 4) {
    return;
  }
  const runQueryOne = db ? db.queryOne : defaultQueryOne;
  const runExecute = db ? db.execute : defaultExecute;

  try {
    const existingCount = await runQueryOne(
      'SELECT COUNT(*) AS cnt FROM prediction_snapshots WHERE tournament_id = ? AND match_number = ?',
      [tournament.id, Number(tournament.current_match_number) || 1]
    );
    if ((existingCount?.cnt || 0) >= 24) {
      return;
    }

    const compactFeatures = prediction.teams.map((t) => ({
      team_id: t.team_id,
      features: t.features,
    }));
    const probs = prediction.teams.map((t) => ({
      team_id: t.team_id,
      raw_probability: t.raw_probability,
      win_probability: t.win_probability,
    }));

    await runExecute(
      `INSERT INTO prediction_snapshots (
        tournament_id, match_number, game_name, match_state_version,
        surviving_count, features_json, predicted_probs_json, prediction_mode
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tournament.id,
        Number(tournament.current_match_number) || 1,
        tournament.game_name === 'Free Fire' ? 'Free Fire' : tournament.game_name === 'ScarFall' ? 'ScarFall' : 'BGMI',
        Number(prediction.matchStateVersion) || 1,
        prediction.remainingCount,
        JSON.stringify(compactFeatures),
        JSON.stringify(probs),
        prediction.mode === 'calibrated' ? 'calibrated' : 'estimated',
      ]
    );
  } catch (err) {
    console.warn('Prediction snapshot store skipped:', err.message);
  }
}

export async function stampMatchWinnerSnapshots(tournamentId, matchNumber, winnerTeamId, db = null) {
  const runExecute = db ? db.execute : defaultExecute;
  try {
    await runExecute(
      `UPDATE prediction_snapshots
       SET verified_winner_team_id = ?
       WHERE tournament_id = ? AND match_number = ?`,
      [Number(winnerTeamId), Number(tournamentId), Number(matchNumber) || 1]
    );
  } catch (err) {
    console.warn('Prediction snapshot winner stamp notice:', err.message);
  }
}

/**
 * Computes statistical metrics (Log Loss, Brier Score, Reliability Bins) on a held-out test split
 * and compares against Equal-Probability and Alive-Player-Proportional baselines.
 */
export function evaluateSnapshotsOutOfSample(testSnapshots, weights, temperature = 1.0) {
  const eps = 1e-9;
  let modelLogLossSum = 0;
  let modelBrierSum = 0;
  let equalLogLossSum = 0;
  let equalBrierSum = 0;
  let aliveLogLossSum = 0;
  let aliveBrierSum = 0;
  let count = 0;

  const bins = Array.from({ length: 5 }, (_, idx) => ({
    range: `${idx * 20}-${(idx + 1) * 20}%`,
    count: 0,
    predSum: 0,
    actualWinSum: 0,
  }));

  for (const snap of testSnapshots) {
    const items = snap.items;
    const winnerIdx = items.findIndex((it) => Number(it.team_id) === Number(snap.winnerId));
    if (winnerIdx === -1 || items.length < 2) continue;

    const k = items.length;
    const probs = scoreFeatureVectorsSoftmax(
      items.map((it) => it.features),
      weights,
      temperature
    );

    const equalProbs = items.map(() => 1 / k);
    const aliveWeights = items.map((it) => Math.max(0.1, Number(it.features.effectiveStrength) * 4 || 0.1));
    const aliveSum = aliveWeights.reduce((a, b) => a + b, 0);
    const aliveProbs = aliveWeights.map((w) => w / aliveSum);

    modelLogLossSum += -Math.log(Math.max(eps, probs[winnerIdx]));
    equalLogLossSum += -Math.log(Math.max(eps, equalProbs[winnerIdx]));
    aliveLogLossSum += -Math.log(Math.max(eps, aliveProbs[winnerIdx]));

    for (let i = 0; i < k; i++) {
      const y = i === winnerIdx ? 1 : 0;
      modelBrierSum += (probs[i] - y) ** 2;
      equalBrierSum += (equalProbs[i] - y) ** 2;
      aliveBrierSum += (aliveProbs[i] - y) ** 2;

      const binIdx = Math.min(4, Math.floor(probs[i] * 5));
      bins[binIdx].count += 1;
      bins[binIdx].predSum += probs[i];
      bins[binIdx].actualWinSum += y;
    }

    count += 1;
  }

  if (count === 0) return null;

  return {
    evaluatedSnapshots: count,
    modelLogLoss: Number((modelLogLossSum / count).toFixed(5)),
    modelBrierScore: Number((modelBrierSum / count).toFixed(5)),
    equalLogLoss: Number((equalLogLossSum / count).toFixed(5)),
    equalBrierScore: Number((equalBrierSum / count).toFixed(5)),
    aliveLogLoss: Number((aliveLogLossSum / count).toFixed(5)),
    aliveBrierScore: Number((aliveBrierSum / count).toFixed(5)),
    calibrationBins: bins.map((b) => ({
      range: b.range,
      count: b.count,
      avgPredicted: b.count > 0 ? Number((b.predSum / b.count).toFixed(4)) : null,
      empiricalWinRate: b.count > 0 ? Number((b.actualWinSum / b.count).toFixed(4)) : null,
    })),
  };
}

/**
 * Grouped Conditional Softmax trainer + held-out match evaluator (Mode B).
 * Strictly enforces train/test split by match identity and baseline superiority before promotion.
 */
export function fitGroupedSoftmaxModel(trainSnapshots, valSnapshots = []) {
  const weights = { ...ESTIMATED_FEATURE_WEIGHTS };
  const lr = 0.08;
  const l2 = 0.02;
  const epochs = 80;

  for (let epoch = 0; epoch < epochs; epoch++) {
    const grads = Object.fromEntries(FEATURE_KEYS.map((k) => [k, 0]));
    let n = 0;
    for (const snap of trainSnapshots) {
      const items = snap.items;
      const winnerIdx = items.findIndex((it) => Number(it.team_id) === Number(snap.winnerId));
      if (winnerIdx === -1 || items.length < 2) continue;

      const probs = scoreFeatureVectorsSoftmax(
        items.map((it) => it.features),
        weights,
        1.0
      );
      for (let i = 0; i < items.length; i++) {
        const y = i === winnerIdx ? 1 : 0;
        const diff = probs[i] - y;
        for (const k of FEATURE_KEYS) {
          grads[k] += diff * (Number(items[i].features[k]) || 0);
        }
      }
      n += 1;
    }

    if (n === 0) break;
    for (const k of FEATURE_KEYS) {
      const priorDiff = weights[k] - ESTIMATED_FEATURE_WEIGHTS[k];
      weights[k] -= lr * (grads[k] / n + l2 * priorDiff);
      // Keep core weights sane & non-inverted for live robustness
      weights[k] = Math.max(0.05, Math.min(6.0, weights[k]));
    }
  }

  // Temperature calibration on validation set (or training set if val not provided)
  const calSet = valSnapshots.length > 0 ? valSnapshots : trainSnapshots;
  let bestTemp = 1.0;
  let bestLoss = Infinity;
  for (const candTemp of [0.6, 0.75, 0.9, 1.0, 1.15, 1.35, 1.6, 2.0]) {
    const metrics = evaluateSnapshotsOutOfSample(calSet, weights, candTemp);
    if (metrics && metrics.modelLogLoss < bestLoss) {
      bestLoss = metrics.modelLogLoss;
      bestTemp = candTemp;
    }
  }

  return { weights, temperature: bestTemp };
}

export async function trainAndEvaluatePredictionModel(gameName, options = {}) {
  const cleanGame = gameName === 'Free Fire' ? 'Free Fire' : gameName === 'ScarFall' ? 'ScarFall' : 'BGMI';
  const minSnapshots = Number(options.minSnapshots) || 40;
  const minMatches = Number(options.minMatches) || 15;
  const db = options.db || null;
  const runQuery = db ? db.query : defaultQuery;
  const runExecute = db ? db.execute : defaultExecute;

  const rawRows = await runQuery(
    `SELECT * FROM prediction_snapshots
     WHERE game_name = ? AND verified_winner_team_id IS NOT NULL
     ORDER BY created_at ASC, id ASC`,
    [cleanGame]
  );

  // Group into distinct matches so no match leaks across train & test sets
  const matchKeys = [];
  const byMatchKey = new Map();
  for (const r of rawRows) {
    let items = [];
    try {
      items = JSON.parse(r.features_json || '[]');
    } catch {
      items = [];
    }
    if (!Array.isArray(items) || items.length < 2) continue;

    const mKey = `${r.tournament_id}_${r.match_number}`;
    if (!byMatchKey.has(mKey)) {
      byMatchKey.set(mKey, []);
      matchKeys.push(mKey);
    }
    byMatchKey.get(mKey).push({
      id: r.id,
      winnerId: Number(r.verified_winner_team_id),
      items,
    });
  }

  if (rawRows.length < minSnapshots || matchKeys.length < minMatches) {
    return {
      promoted: false,
      reason: `Insufficient verified historical matches (${matchKeys.length}/${minMatches} matches, ${rawRows.length}/${minSnapshots} snapshots). Remaining in Mode A (Estimated).`,
      sampleCount: rawRows.length,
      matchCount: matchKeys.length,
      evaluation: null,
    };
  }

  const splitIdx = Math.max(1, Math.floor(matchKeys.length * 0.7));
  const trainValKeys = matchKeys.slice(0, splitIdx);
  const testKeys = matchKeys.slice(splitIdx);

  const valIdx = Math.max(1, Math.floor(trainValKeys.length * 0.8));
  const trainKeys = trainValKeys.slice(0, valIdx);
  const valKeys = trainValKeys.slice(valIdx);

  const collect = (keys) => keys.flatMap((k) => byMatchKey.get(k) || []);
  const trainSnaps = collect(trainKeys);
  const valSnaps = collect(valKeys);
  const testSnaps = collect(testKeys);

  const fitted = fitGroupedSoftmaxModel(trainSnaps, valSnaps);
  const evalMetrics = evaluateSnapshotsOutOfSample(testSnaps, fitted.weights, fitted.temperature);

  const beatsEqual = evalMetrics && evalMetrics.modelLogLoss < evalMetrics.equalLogLoss;
  const beatsAlive =
    evalMetrics &&
    evalMetrics.modelLogLoss < evalMetrics.aliveLogLoss &&
    evalMetrics.modelBrierScore <= evalMetrics.aliveBrierScore;
  const promoted = Boolean(evalMetrics && beatsEqual && beatsAlive);

  if (!options.dryRun) {
    await runExecute(
      `INSERT INTO prediction_models (
        game_name, weights_json, temperature, sample_count, match_count,
        log_loss, brier_score, baseline_log_loss, baseline_brier_score, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        weights_json = VALUES(weights_json),
        temperature = VALUES(temperature),
        sample_count = VALUES(sample_count),
        match_count = VALUES(match_count),
        log_loss = VALUES(log_loss),
        brier_score = VALUES(brier_score),
        baseline_log_loss = VALUES(baseline_log_loss),
        baseline_brier_score = VALUES(baseline_brier_score),
        is_active = VALUES(is_active)`,
      [
        cleanGame,
        JSON.stringify(fitted.weights),
        fitted.temperature,
        rawRows.length,
        matchKeys.length,
        evalMetrics?.modelLogLoss ?? null,
        evalMetrics?.modelBrierScore ?? null,
        evalMetrics?.aliveLogLoss ?? null,
        evalMetrics?.aliveBrierScore ?? null,
        promoted,
      ]
    );
  }

  return {
    promoted,
    gameName: cleanGame,
    sampleCount: rawRows.length,
    matchCount: matchKeys.length,
    weights: fitted.weights,
    temperature: fitted.temperature,
    evaluation: evalMetrics,
    reason: promoted
      ? 'Calibrated Mode B outperformed both equal and alive-player baselines on unseen held-out matches.'
      : 'Model did not beat baseline metrics cleanly on held-out matches; Mode A remains active.',
  };
}
