/**
 * Shared Graphics Timing, Trigger Mode, Background & Extra-Graphic Scene Config
 * Single source of truth for CastPulse client (TemplateBuilder, ControlPanel,
 * ObsOverlay, OverlayRenderer, Playback Controller).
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

export const BACKGROUND_STYLES = [
  { id: 'tactical-grid', name: 'Tactical Grid', desc: 'Animated perspective floor grid with angular architectural panels' },
  { id: 'championship-arena', name: 'Championship Arena', desc: 'Dimensional stage beams & slow-moving championship monoliths' },
  { id: 'digital-competition', name: 'Digital Competition', desc: 'Layered technical patterns & directional geometric rails' },
  { id: 'minimal-broadcast', name: 'Minimal Broadcast', desc: 'Solid theme colors with crisp static geometry & max readability' },
];

export const EXTRA_GRAPHIC_SCENES = [
  { id: 'gameplay', label: 'Main Gameplay' },
  { id: 'map_intro', label: 'Map Introduction' },
  { id: 'victory', label: 'BOOYAH / WWCD' },
  { id: 'winner_stats', label: 'Winner Statistics' },
  { id: 'top3', label: 'Top 3 Podium' },
  { id: 'overall_standings', label: 'Overall Leaderboard' },
  { id: 'all', label: 'All Scenes' },
];

export const EXTRA_ANCHOR_PRESETS = [
  { id: 'top-left', label: 'Top Left', x: 36, y: 36 },
  { id: 'top-right', label: 'Top Right', x: 1884, y: 36 },
  { id: 'bottom-left', label: 'Bottom Left', x: 36, y: 1044 },
  { id: 'bottom-right', label: 'Bottom Right', x: 1884, y: 1044 },
  { id: 'center', label: 'Custom / Center', x: 960, y: 540 },
];

export const DEFAULT_BACKGROUND_CONFIG = {
  style: 'tactical-grid',
  intensity: 0.7, // 0..1
  lowMotion: false,
};

export const DEFAULT_GRAPHICS_TIMING = {
  liveLeaderboard: {
    label: 'Live Leaderboard',
    category: 'hud',
    enabled: true,
    triggerMode: 'manual_auto',
    persistenceMode: 'always',
    visibleDurationSec: 15,
    entryDurationMs: 380,
    exitDurationMs: 300,
    triggerDelaySec: 0,
    allowManualDismiss: true,
  },
  teamElimination: {
    label: 'Team Elimination',
    category: 'event',
    enabled: true,
    triggerMode: 'auto',
    persistenceMode: 'timed',
    visibleDurationSec: 5,
    entryDurationMs: 380,
    exitDurationMs: 320,
    triggerDelaySec: 0,
    allowManualDismiss: true,
  },
  newKillLeader: {
    label: 'New Kill Leader',
    category: 'event',
    enabled: true,
    triggerMode: 'auto',
    persistenceMode: 'timed',
    visibleDurationSec: 5,
    entryDurationMs: 360,
    exitDurationMs: 300,
    triggerDelaySec: 0,
    allowManualDismiss: true,
  },
  mapIntro: {
    label: 'Map Introduction',
    category: 'fullscreen',
    enabled: true,
    triggerMode: 'manual_auto',
    persistenceMode: 'timed',
    visibleDurationSec: 8,
    entryDurationMs: 650,
    exitDurationMs: 450,
    triggerDelaySec: 0,
    allowManualDismiss: true,
  },
  teamLogoIntro: {
    label: 'Team Logo Introduction',
    category: 'fullscreen',
    enabled: true,
    triggerMode: 'manual',
    persistenceMode: 'timed',
    visibleDurationSec: 5,
    entryDurationMs: 500,
    exitDurationMs: 400,
    triggerDelaySec: 0,
    allowManualDismiss: true,
  },
  teamImageIntro: {
    label: 'Team Image Introduction',
    category: 'fullscreen',
    enabled: true,
    triggerMode: 'manual',
    persistenceMode: 'timed',
    visibleDurationSec: 5,
    entryDurationMs: 450,
    exitDurationMs: 400,
    triggerDelaySec: 0,
    allowManualDismiss: true,
  },
  victory: {
    label: 'BOOYAH / Chicken Dinner',
    category: 'fullscreen',
    enabled: true,
    triggerMode: 'manual_auto',
    persistenceMode: 'timed',
    visibleDurationSec: 10,
    entryDurationMs: 600,
    exitDurationMs: 450,
    triggerDelaySec: 0,
    allowManualDismiss: true,
  },
  winnerStats: {
    label: 'Winner Statistics',
    category: 'fullscreen',
    enabled: true,
    triggerMode: 'manual_auto',
    persistenceMode: 'timed',
    visibleDurationSec: 12,
    entryDurationMs: 550,
    exitDurationMs: 400,
    triggerDelaySec: 0.4,
    allowManualDismiss: true,
  },
  top3Performance: {
    label: 'Top 3 Teams Performance',
    category: 'fullscreen',
    enabled: true,
    triggerMode: 'manual_auto',
    persistenceMode: 'timed',
    visibleDurationSec: 12,
    entryDurationMs: 550,
    exitDurationMs: 400,
    triggerDelaySec: 0.4,
    allowManualDismiss: true,
  },
  overallLeaderboard: {
    label: 'Overall Leaderboard',
    category: 'fullscreen',
    enabled: true,
    triggerMode: 'manual',
    persistenceMode: 'timed',
    visibleDurationSec: 15,
    entryDurationMs: 500,
    exitDurationMs: 400,
    triggerDelaySec: 0,
    allowManualDismiss: true,
  },
  top4Squads: {
    label: 'Top-4 Squads',
    category: 'hud',
    enabled: true,
    triggerMode: 'auto',
    persistenceMode: 'always',
    visibleDurationSec: 8,
    entryDurationMs: 360,
    exitDurationMs: 280,
    triggerDelaySec: 0,
    allowManualDismiss: true,
  },
  telemetryBar: {
    label: 'Telemetry Bar',
    category: 'hud',
    enabled: true,
    triggerMode: 'manual_auto',
    persistenceMode: 'always',
    visibleDurationSec: 10,
    entryDurationMs: 280,
    exitDurationMs: 220,
    triggerDelaySec: 0,
    allowManualDismiss: true,
  },
  matchRibbon: {
    label: 'Match Ribbon',
    category: 'hud',
    enabled: true,
    triggerMode: 'manual_auto',
    persistenceMode: 'always',
    visibleDurationSec: 10,
    entryDurationMs: 280,
    exitDurationMs: 220,
    triggerDelaySec: 0,
    allowManualDismiss: true,
  },
  headerPill: {
    label: 'Header Pill',
    category: 'hud',
    enabled: true,
    triggerMode: 'manual_auto',
    persistenceMode: 'always',
    visibleDurationSec: 10,
    entryDurationMs: 280,
    exitDurationMs: 220,
    triggerDelaySec: 0,
    allowManualDismiss: true,
  },
};

export function clampTimingEntry(raw = {}, fallback = DEFAULT_GRAPHICS_TIMING.teamElimination) {
  const safeNum = (v, min, max, d) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return d;
    return Math.max(min, Math.min(max, n));
  };
  return {
    label: fallback.label,
    category: fallback.category,
    enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : fallback.enabled,
    triggerMode: TRIGGER_MODES.includes(raw.triggerMode) ? raw.triggerMode : fallback.triggerMode,
    persistenceMode: PERSISTENCE_MODES.includes(raw.persistenceMode)
      ? raw.persistenceMode
      : fallback.persistenceMode,
    visibleDurationSec: safeNum(raw.visibleDurationSec, 1, 120, fallback.visibleDurationSec),
    entryDurationMs: Math.round(safeNum(raw.entryDurationMs, 0, 3000, fallback.entryDurationMs)),
    exitDurationMs: Math.round(safeNum(raw.exitDurationMs, 0, 3000, fallback.exitDurationMs)),
    triggerDelaySec: safeNum(raw.triggerDelaySec, 0, 30, fallback.triggerDelaySec),
    allowManualDismiss:
      raw.allowManualDismiss !== undefined ? Boolean(raw.allowManualDismiss) : fallback.allowManualDismiss,
  };
}

export function resolveGraphicsTiming(layoutGeometry = null) {
  const saved = layoutGeometry?.graphicsTiming || {};
  const result = {};
  for (const key of GRAPHIC_KEYS) {
    const fallback = DEFAULT_GRAPHICS_TIMING[key];
    // Legacy duration bridging for backward compatibility
    const legacyPatch = {};
    if (key === 'teamElimination' && saved[key]?.visibleDurationSec === undefined && layoutGeometry?.eliminationBanner?.durationMs) {
      legacyPatch.visibleDurationSec = Math.max(1, Math.round(Number(layoutGeometry.eliminationBanner.durationMs) / 1000));
    }
    if (key === 'newKillLeader' && saved[key]?.visibleDurationSec === undefined && layoutGeometry?.newKillLeader?.durationMs) {
      legacyPatch.visibleDurationSec = Math.max(1, Math.round(Number(layoutGeometry.newKillLeader.durationMs) / 1000));
    }
    if (key === 'mapIntro' && saved[key]?.visibleDurationSec === undefined && layoutGeometry?.mapIntro?.durationMs) {
      legacyPatch.visibleDurationSec = Math.max(2, Math.round(Number(layoutGeometry.mapIntro.durationMs) / 1000));
    }
    if (key === 'teamLogoIntro') {
      if (saved[key]?.enabled === undefined && layoutGeometry?.teamLogoIntro?.enabled !== undefined) {
        legacyPatch.enabled = Boolean(layoutGeometry.teamLogoIntro.enabled);
      }
      if (saved[key]?.visibleDurationSec === undefined && layoutGeometry?.teamLogoIntro?.durationMs) {
        legacyPatch.visibleDurationSec = Math.max(2, Number(layoutGeometry.teamLogoIntro.durationMs) / 1000);
      }
    }
    if (key === 'teamImageIntro') {
      if (saved[key]?.enabled === undefined && layoutGeometry?.teamImageIntro?.enabled !== undefined) {
        legacyPatch.enabled = Boolean(layoutGeometry.teamImageIntro.enabled);
      }
      const legacyPageMs = layoutGeometry?.teamImageIntro?.pageDurationMs ?? layoutGeometry?.teamImageIntro?.durationMs;
      if (saved[key]?.visibleDurationSec === undefined && legacyPageMs) {
        legacyPatch.visibleDurationSec = Math.max(2, Number(legacyPageMs) / 1000);
      }
    }
    if (key === 'top3Performance' && saved[key]?.visibleDurationSec === undefined && layoutGeometry?.winnerStats?.durationMs) {
      legacyPatch.visibleDurationSec = Math.max(4, Math.round(Number(layoutGeometry.winnerStats.durationMs) / 1000));
    }
    result[key] = clampTimingEntry({ ...legacyPatch, ...(saved[key] || {}) }, fallback);
  }
  return result;
}

export function resolveBackgroundConfig(layoutGeometry = null) {
  const raw = layoutGeometry?.backgroundConfig || {};
  const validStyleIds = BACKGROUND_STYLES.map((s) => s.id);
  const style = validStyleIds.includes(raw.style) ? raw.style : DEFAULT_BACKGROUND_CONFIG.style;
  const intensityNum = Number(raw.intensity);
  const intensity = Number.isFinite(intensityNum)
    ? Math.max(0, Math.min(1, intensityNum))
    : DEFAULT_BACKGROUND_CONFIG.intensity;
  return {
    style,
    intensity,
    lowMotion: Boolean(raw.lowMotion),
  };
}

/**
 * Total playback duration in ms = entry + visible + exit.
 * Visible duration strictly excludes entry & exit animation durations.
 */
export function getTotalGraphicDurationMs(timingEntry) {
  if (!timingEntry) return 5000;
  return (
    Math.max(0, Number(timingEntry.entryDurationMs) || 0) +
    Math.max(1000, (Number(timingEntry.visibleDurationSec) || 5) * 1000) +
    Math.max(0, Number(timingEntry.exitDurationMs) || 0)
  );
}

/**
 * Normalizes an extra graphic's scene-targeting & per-scene layout placements.
 * Backward compatible with legacy elements that only have top-level x/y/width/anchor.
 */
export function resolveExtraGraphicForScene(el, activeScene = 'gameplay') {
  if (!el) return null;
  const scenes = Array.isArray(el.scenes) && el.scenes.length > 0 ? el.scenes : ['gameplay'];
  const matchesScene = scenes.includes('all') || scenes.includes(activeScene);
  if (!matchesScene) return null;

  const override = el.sceneOverrides?.[activeScene] || null;
  const visible = override?.visible !== undefined ? Boolean(override.visible) : true;
  if (!visible) return null;

  const x = override?.x !== undefined ? Number(override.x) : Number(el.x ?? 40);
  const y = override?.y !== undefined ? Number(override.y) : Number(el.y ?? 900);
  const width = override?.width !== undefined ? Number(override.width) : Number(el.width ?? 180);
  const height = override?.height !== undefined ? Number(override.height) : el.height ? Number(el.height) : null;
  const scale = override?.scale !== undefined ? Number(override.scale) : Number(el.scale ?? 1);
  const anchor = override?.anchor || el.anchor || 'top-left';
  const opacity = override?.opacity !== undefined ? Number(override.opacity) : Number(el.opacity ?? 1);
  const zIndex = override?.zIndex !== undefined ? Number(override.zIndex) : Number(el.zIndex ?? 60);
  const entryAnim = override?.entryAnim || el.entryAnim || 'fade';
  const exitAnim = override?.exitAnim || el.exitAnim || 'fade';
  const staticMode = Boolean(override?.staticMode ?? el.staticMode ?? false);
  const durationSec = override?.durationSec !== undefined ? Number(override.durationSec) : (el.durationSec ? Number(el.durationSec) : 0);

  return {
    ...el,
    x: Number.isFinite(x) ? x : 40,
    y: Number.isFinite(y) ? y : 900,
    width: Number.isFinite(width) ? Math.max(24, width) : 180,
    height: height && Number.isFinite(height) ? Math.max(24, height) : null,
    scale: Number.isFinite(scale) ? Math.max(0.2, Math.min(3, scale)) : 1,
    anchor,
    opacity: Number.isFinite(opacity) ? Math.max(0, Math.min(1, opacity)) : 1,
    zIndex: Number.isFinite(zIndex) ? Math.round(zIndex) : 60,
    entryAnim,
    exitAnim,
    staticMode,
    durationSec: Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0,
  };
}
