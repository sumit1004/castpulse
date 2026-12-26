/**
 * Shared 3-state player status resolution utilities for Frontend Overlays,
 * Control Panel, and Template Builder previews.
 */

export const PLAYER_STATUS = Object.freeze({
  ALIVE: 'ALIVE',
  KNOCKED: 'KNOCKED',
  ELIMINATED: 'ELIMINATED',
});

export function normalizePlayerStatus(raw) {
  const upper = String(raw || '').trim().toUpperCase();
  if (
    upper === PLAYER_STATUS.ALIVE ||
    upper === PLAYER_STATUS.KNOCKED ||
    upper === PLAYER_STATUS.ELIMINATED
  ) {
    return upper;
  }
  return null;
}

/**
 * Resolves a single player's authoritative status (ALIVE | KNOCKED | ELIMINATED)
 * preserving individual player index order (P1..P4).
 */
export function getPlayerStatus(team, playerIndex) {
  if (Boolean(team?.is_eliminated)) {
    return PLAYER_STATUS.ELIMINATED;
  }

  const explicit = normalizePlayerStatus(team?.[`p${playerIndex}_status`]);
  if (explicit) {
    return explicit;
  }

  const rawAlive = team?.[`p${playerIndex}_alive`];
  const isAlive = rawAlive !== false && rawAlive !== 0;
  if (!isAlive) {
    return PLAYER_STATUS.ELIMINATED;
  }

  if (Boolean(team?.[`p${playerIndex}_knocked`])) {
    return PLAYER_STATUS.KNOCKED;
  }

  return PLAYER_STATUS.ALIVE;
}

export function getTeamPlayerStatuses(team) {
  return [1, 2, 3, 4].map((pIdx) => getPlayerStatus(team, pIdx));
}

export function countTeamHealth(team) {
  if (!team || Boolean(team.is_eliminated)) {
    return { active: 0, knocked: 0, eliminated: 4, surviving: 0 };
  }
  let active = 0;
  let knocked = 0;
  let eliminated = 0;
  for (let i = 1; i <= 4; i++) {
    const st = getPlayerStatus(team, i);
    if (st === PLAYER_STATUS.ALIVE) active += 1;
    else if (st === PLAYER_STATUS.KNOCKED) knocked += 1;
    else eliminated += 1;
  }
  return {
    active,
    knocked,
    eliminated,
    surviving: active + knocked,
  };
}

export function buildSyncedPlayerPatch(statuses) {
  const patch = {};
  for (let i = 1; i <= 4; i++) {
    const st = normalizePlayerStatus(statuses[i - 1]) || PLAYER_STATUS.ALIVE;
    patch[`p${i}_status`] = st;
    patch[`p${i}_alive`] = st !== PLAYER_STATUS.ELIMINATED;
    patch[`p${i}_knocked`] = st === PLAYER_STATUS.KNOCKED;
  }
  return patch;
}

/**
 * Helper to derive explicit ordered P1..P4 statuses from aggregate (alive, knocked)
 * when editing sample simulation sliders.
 */
export function buildStatusesFromSampleCounts(aliveCount, knockedCount) {
  const alive = Math.max(0, Math.min(4, Number(aliveCount) || 0));
  const knocked = Math.max(0, Math.min(alive, Number(knockedCount) || 0));
  const healthy = alive - knocked;
  return [1, 2, 3, 4].map((idx) => {
    if (idx <= healthy) return PLAYER_STATUS.ALIVE;
    if (idx <= healthy + knocked) return PLAYER_STATUS.KNOCKED;
    return PLAYER_STATUS.ELIMINATED;
  });
}
