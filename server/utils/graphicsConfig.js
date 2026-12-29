/**
 * Server-side Graphics Timing & Background Config Helpers
 * Kept in sync with client/src/utils/graphicsConfig.js.
 */

export const GRAPHIC_KEYS = [
  'liveLeaderboard',
  'teamElimination',
  'newKillLeader',
  'mapIntro',
  'teamLogoIntro',
  'teamImageIntro',
  'victory',
  'winnerStats',
  'top3Performance',
  'overallLeaderboard',
  'top4Squads',
  'telemetryBar',
  'matchRibbon',
  'headerPill',
];

export const TRIGGER_MODES = ['auto', 'manual', 'manual_auto'];
export const PERSISTENCE_MODES = ['always', 'timed', 'manual'];
export const BACKGROUND_STYLE_IDS = [
  'tactical-grid',
  'championship-arena',
  'digital-competition',
  'minimal-broadcast',
];

export const DEFAULT_BACKGROUND_CONFIG = {
  style: 'tactical-grid',
  intensity: 0.7,
  lowMotion: false,
};

export const DEFAULT_GRAPHICS_TIMING = {
  liveLeaderboard: { enabled: true, triggerMode: 'manual_auto', persistenceMode: 'always', visibleDurationSec: 15, entryDurationMs: 380, exitDurationMs: 300, triggerDelaySec: 0, allowManualDismiss: true },
  teamElimination: { enabled: true, triggerMode: 'auto', persistenceMode: 'timed', visibleDurationSec: 5, entryDurationMs: 380, exitDurationMs: 320, triggerDelaySec: 0, allowManualDismiss: true },
  newKillLeader: { enabled: true, triggerMode: 'auto', persistenceMode: 'timed', visibleDurationSec: 5, entryDurationMs: 360, exitDurationMs: 300, triggerDelaySec: 0, allowManualDismiss: true },
  mapIntro: { enabled: true, triggerMode: 'manual_auto', persistenceMode: 'timed', visibleDurationSec: 8, entryDurationMs: 650, exitDurationMs: 450, triggerDelaySec: 0, allowManualDismiss: true },
  teamLogoIntro: { enabled: true, triggerMode: 'manual', persistenceMode: 'timed', visibleDurationSec: 5, entryDurationMs: 500, exitDurationMs: 400, triggerDelaySec: 0, allowManualDismiss: true },
  teamImageIntro: { enabled: true, triggerMode: 'manual', persistenceMode: 'timed', visibleDurationSec: 5, entryDurationMs: 450, exitDurationMs: 400, triggerDelaySec: 0, allowManualDismiss: true },
  victory: { enabled: true, triggerMode: 'manual_auto', persistenceMode: 'timed', visibleDurationSec: 10, entryDurationMs: 600, exitDurationMs: 450, triggerDelaySec: 0, allowManualDismiss: true },
  winnerStats: { enabled: true, triggerMode: 'manual_auto', persistenceMode: 'timed', visibleDurationSec: 12, entryDurationMs: 550, exitDurationMs: 400, triggerDelaySec: 0.4, allowManualDismiss: true },
  top3Performance: { enabled: true, triggerMode: 'manual_auto', persistenceMode: 'timed', visibleDurationSec: 12, entryDurationMs: 550, exitDurationMs: 400, triggerDelaySec: 0.4, allowManualDismiss: true },
  overallLeaderboard: { enabled: true, triggerMode: 'manual', persistenceMode: 'timed', visibleDurationSec: 15, entryDurationMs: 500, exitDurationMs: 400, triggerDelaySec: 0, allowManualDismiss: true },
  top4Squads: { enabled: true, triggerMode: 'auto', persistenceMode: 'always', visibleDurationSec: 8, entryDurationMs: 360, exitDurationMs: 280, triggerDelaySec: 0, allowManualDismiss: true },
  telemetryBar: { enabled: true, triggerMode: 'manual_auto', persistenceMode: 'always', visibleDurationSec: 10, entryDurationMs: 280, exitDurationMs: 220, triggerDelaySec: 0, allowManualDismiss: true },
  matchRibbon: { enabled: true, triggerMode: 'manual_auto', persistenceMode: 'always', visibleDurationSec: 10, entryDurationMs: 280, exitDurationMs: 220, triggerDelaySec: 0, allowManualDismiss: true },
  headerPill: { enabled: true, triggerMode: 'manual_auto', persistenceMode: 'always', visibleDurationSec: 10, entryDurationMs: 280, exitDurationMs: 220, triggerDelaySec: 0, allowManualDismiss: true },
};

function clampNum(v, min, max, d) {
  const n = Number(v);
  if (!Number.isFinite(n)) return d;
  return Math.max(min, Math.min(max, n));
}

export function resolveServerGraphicsTiming(layoutGeometry = null) {
  const saved = layoutGeometry?.graphicsTiming || {};
  const result = {};
  for (const key of GRAPHIC_KEYS) {
    const fb = DEFAULT_GRAPHICS_TIMING[key];
    const raw = saved[key] || {};
    const legacyPatch = {};
    if (key === 'teamLogoIntro') {
      if (raw.enabled === undefined && layoutGeometry?.teamLogoIntro?.enabled !== undefined) {
        legacyPatch.enabled = Boolean(layoutGeometry.teamLogoIntro.enabled);
      }
      if (raw.visibleDurationSec === undefined && layoutGeometry?.teamLogoIntro?.durationMs) {
        legacyPatch.visibleDurationSec = Math.max(2, Number(layoutGeometry.teamLogoIntro.durationMs) / 1000);
      }
    } else if (key === 'teamImageIntro') {
      if (raw.enabled === undefined && layoutGeometry?.teamImageIntro?.enabled !== undefined) {
        legacyPatch.enabled = Boolean(layoutGeometry.teamImageIntro.enabled);
      }
      const legacyPageMs = layoutGeometry?.teamImageIntro?.pageDurationMs ?? layoutGeometry?.teamImageIntro?.durationMs;
      if (raw.visibleDurationSec === undefined && legacyPageMs) {
        legacyPatch.visibleDurationSec = Math.max(2, Number(legacyPageMs) / 1000);
      }
    }
    const mergedRaw = { ...legacyPatch, ...raw };
    result[key] = {
      enabled: mergedRaw.enabled !== undefined ? Boolean(mergedRaw.enabled) : fb.enabled,
      triggerMode: TRIGGER_MODES.includes(mergedRaw.triggerMode) ? mergedRaw.triggerMode : fb.triggerMode,
      persistenceMode: PERSISTENCE_MODES.includes(mergedRaw.persistenceMode) ? mergedRaw.persistenceMode : fb.persistenceMode,
      visibleDurationSec: clampNum(mergedRaw.visibleDurationSec, 1, 120, fb.visibleDurationSec),
      entryDurationMs: Math.round(clampNum(mergedRaw.entryDurationMs, 0, 3000, fb.entryDurationMs)),
      exitDurationMs: Math.round(clampNum(mergedRaw.exitDurationMs, 0, 3000, fb.exitDurationMs)),
      triggerDelaySec: clampNum(mergedRaw.triggerDelaySec, 0, 30, fb.triggerDelaySec),
      allowManualDismiss: mergedRaw.allowManualDismiss !== undefined ? Boolean(mergedRaw.allowManualDismiss) : fb.allowManualDismiss,
    };
  }
  return result;
}

export function resolveServerBackgroundConfig(layoutGeometry = null) {
  const raw = layoutGeometry?.backgroundConfig || {};
  return {
    style: BACKGROUND_STYLE_IDS.includes(raw.style) ? raw.style : DEFAULT_BACKGROUND_CONFIG.style,
    intensity: clampNum(raw.intensity, 0, 1, DEFAULT_BACKGROUND_CONFIG.intensity),
    lowMotion: Boolean(raw.lowMotion),
  };
}
