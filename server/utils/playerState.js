/**
 * Authoritative 3-state player lifecycle helpers for CastPulse (Backend).
 * Distinguishes ALIVE, KNOCKED, and ELIMINATED cleanly without overloading booleans.
 */

export const PLAYER_STATUS = Object.freeze({
  ALIVE: 'ALIVE',
  KNOCKED: 'KNOCKED',
  ELIMINATED: 'ELIMINATED',
});

const VALID_STATUSES = new Set([
  PLAYER_STATUS.ALIVE,
  PLAYER_STATUS.KNOCKED,
  PLAYER_STATUS.ELIMINATED,
]);

export function normalizePlayerStatus(raw) {
  const upper = String(raw || '').trim().toUpperCase();
  return VALID_STATUSES.has(upper) ? upper : null;
}

/**
 * Resolves a single player's authoritative status from team row data.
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
  return [1, 2, 3, 4].map((idx) => getPlayerStatus(team, idx));
}

/**
 * Builds synchronized DB & API columns (p{i}_status + legacy p{i}_alive / p{i}_knocked)
 * from an array of 4 statuses.
 */
export function buildSyncedPlayerColumns(statuses) {
  const out = {};
  for (let i = 1; i <= 4; i++) {
    const status = normalizePlayerStatus(statuses[i - 1]) || PLAYER_STATUS.ALIVE;
    out[`p${i}_status`] = status;
    out[`p${i}_alive`] = status !== PLAYER_STATUS.ELIMINATED;
    out[`p${i}_knocked`] = status === PLAYER_STATUS.KNOCKED;
  }
  return out;
}

export function isTeamAllEliminated(statuses) {
  return Array.isArray(statuses) && statuses.length === 4 && statuses.every((s) => s === PLAYER_STATUS.ELIMINATED);
}
