/**
 * Centralized Game Registry for CastPulse (Frontend)
 * Single source of truth for BGMI, Free Fire, and ScarFall configurations.
 */

export const GAME_CONFIGS = {
  BGMI: {
    id: 'BGMI',
    name: 'BGMI',
    displayName: 'BGMI',
    defaultTeams: 16,
    squadSize: 4,
    defaultKillPointValue: 1,
    defaultPlacementPoints: [10, 6, 5, 4, 3, 2, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0],
    victoryTitle: 'WINNER WINNER CHICKEN DINNER',
    victoryShort: 'WWCD',
  },
  'Free Fire': {
    id: 'Free Fire',
    name: 'Free Fire',
    displayName: 'Free Fire MAX',
    defaultTeams: 12,
    squadSize: 4,
    defaultKillPointValue: 1,
    defaultPlacementPoints: [12, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0],
    victoryTitle: 'BOOYAH!',
    victoryShort: 'BOOYAH',
  },
  ScarFall: {
    id: 'ScarFall',
    name: 'ScarFall',
    displayName: 'ScarFall',
    defaultTeams: 16,
    squadSize: 4,
    defaultKillPointValue: 1,
    defaultPlacementPoints: [10, 6, 5, 4, 3, 2, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0],
    victoryTitle: 'SCARFALL VICTORY',
    victoryShort: 'WIN',
  },
};

export const SUPPORTED_GAME_LIST = [
  GAME_CONFIGS.BGMI,
  GAME_CONFIGS['Free Fire'],
  GAME_CONFIGS.ScarFall,
];

export function normalizeGameName(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'free fire' || s === 'free fire max' || s === 'freefire' || s === 'ff') {
    return 'Free Fire';
  }
  if (s === 'scarfall' || s === 'scar fall' || s === 'scarfall 2.0' || s === 'sf') {
    return 'ScarFall';
  }
  if (s === 'bgmi' || s === 'pubg' || s === 'pubg mobile') {
    return 'BGMI';
  }
  return null;
}

export function getGameConfig(gameName) {
  const normalized = normalizeGameName(gameName) || 'BGMI';
  return GAME_CONFIGS[normalized] || GAME_CONFIGS.BGMI;
}
