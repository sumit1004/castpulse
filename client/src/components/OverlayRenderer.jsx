import React, { useEffect, useRef, useState } from 'react';
import { getMediaUrl, resolveAssetUrl } from '../utils/mediaUrl';
import { resolveTeamTag } from '../utils/teamTag';
import { getMapsForGame, resolveMapEntry } from '../utils/mapCatalog';
import { getGameConfig } from '../utils/gameConfig';
import {
  resolveBroadcastTheme,
  buildThemeCssVars,
  mixHex,
} from '../utils/broadcastTheme';
import {
  resolveBackgroundConfig,
  resolveExtraGraphicForScene,
} from '../utils/graphicsConfig';
import BroadcastBackground from './BroadcastBackground';
import {
  countTeamHealth,
  buildSyncedPlayerPatch,
  buildStatusesFromSampleCounts,
} from '../utils/playerStatus';
import { useLeaderboardTransition } from '../hooks/useLeaderboardTransition';
import PlayerStatusBars from './PlayerStatusBars';
import CrownIcon from './CrownIcon';
import './OverlayRenderer.css';

export { getMediaUrl, resolveAssetUrl };

export const DEFAULT_LAYOUT_GEOMETRY = {
  autoTop4Mode: true,
  themeColors: {
    themeId: 'champ-gold',
    primaryColor: '#24145c',
    secondaryColor: '#170c3d',
    accentColor: '#ffd000',
    bgColor: '#10082b',
    panelColor: '#1c1047',
    rowBgColor: '#24145c',
    textColor: '#ffffff',
    aliveBarColor: '#ffd000',
  },
  leaderboard: {
    visible: true,
    x: 1892,
    y: 185,
    anchor: 'top-right',
    width: 350,
    scale: 1.0,
    rowSize: 'standard',
    rowHeight: 32,
    rowSpacing: 4,
    fontSize: 15,
    logoSize: 22,
    playerIndicatorSize: 16,
    crownPosition: 'left',
    crownSize: 20,
    crownDistance: 8,
    crownColor: '#facc15',
    qualifiedHighlightColor: '#facc15',
    qualifiedHighlightIntensity: 0.78,
    animationDirection: 'auto',
  },
  matchRibbon: {
    visible: true,
    x: 1892,
    y: 1052,
    anchor: 'bottom-right',
    width: 260,
    height: 76,
    scale: 1.0,
    logoSize: 48,
    gameFontSize: 22,
    mapFontSize: 13,
    bgColor: null,
    bgOpacity: 0.94,
    textColor: null,
    accentColor: null,
    borderColor: null,
    padding: 12,
    gap: 12,
  },
  top4Box: {
    visible: false,
    x: 960,
    y: 20,
    anchor: 'top-center',
    scale: 1.0,
    showWinPercentage: true,
    pctFontSize: 16,
    pctColor: null,
    pctSpacing: 10,
  },
  tournamentPill: { visible: true, x: 28, y: 28, anchor: 'top-left', scale: 1.0 },
  telemetryBar: { visible: true, x: 1892, y: 24, anchor: 'top-right', scale: 1.0 },
  eliminationBanner: {
    visible: true,
    x: 960,
    y: 96,
    anchor: 'top-center',
    width: 680,
    scale: 1.0,
    photoWidth: 640,
    photoHeight: 260,
    stripHeight: 74,
    logoSize: 48,
    textSize: 22,
    durationMs: 4000,
  },
  newKillLeader: {
    visible: true,
    x: 960,
    y: 84,
    anchor: 'top-center',
    width: 440,
    height: 84,
    scale: 1.0,
    logoSize: 52,
    fontSize: 24,
    textColor: null,
    bgColor: null,
    bgOpacity: 1,
    accentColor: null,
    durationMs: 2500,
  },
  mapIntro: {
    enabled: true,
    bgColor: null,
    accentColor: null,
    durationMs: 8000,
    entranceStyle: 'cinematic-zoom',
    mapImageWidth: 1120,
    mapImageHeight: 720,
    mapImageX: 960,
    mapImageY: 465,
    mapNameX: 960,
    mapNameY: 915,
    mapNameFontSize: 78,
    mapNameColor: null,
    showMatchNumber: true,
    matchNumberFontSize: 26,
    matchNumberColor: null,
    showGameName: true,
    showLogo: true,
  },
  winnerStats: {
    enabled: true,
    x: 960,
    y: 540,
    anchor: 'center',
    width: 1440,
    scale: 1.0,
    showPhoto: true,
    photoWidth: 360,
    photoHeight: 220,
    showLogo: true,
    logoSize: 64,
    teamNameFontSize: 32,
    teamNameColor: null,
    killFontSize: 44,
    showPlacement: true,
    showPlacementPoints: true,
    showMatchPoints: true,
    bgColor: null,
    accentColor: null,
    durationMs: 6000,
  },
  teamLogoIntro: {
    enabled: true,
    durationMs: 5000,
  },
  teamImageIntro: {
    enabled: true,
    pageDurationMs: 5000,
  },
};

export function resolveMapIntroGeometry(layoutGeometry, defaultEnabledForLegacy = false) {
  const defaults = DEFAULT_LAYOUT_GEOMETRY.mapIntro;
  const saved = layoutGeometry?.mapIntro;
  if (saved && typeof saved === 'object') {
    return { ...defaults, ...saved };
  }
  return { ...defaults, enabled: Boolean(defaultEnabledForLegacy) };
}

export function resolveWinnerStatsGeometry(layoutGeometry, defaultEnabledForLegacy = false) {
  const defaults = DEFAULT_LAYOUT_GEOMETRY.winnerStats;
  const saved = layoutGeometry?.winnerStats;
  if (saved && typeof saved === 'object') {
    return { ...defaults, ...saved };
  }
  return { ...defaults, enabled: Boolean(defaultEnabledForLegacy) };
}

/**
 * Resolves New Kill Leader geometry with backward compatibility for legacy saved
 * templates that still contain `layout_geometry.killMilestone`.
 */
export function resolveKillLeaderGeometry(layoutGeometry) {
  const defaults = DEFAULT_LAYOUT_GEOMETRY.newKillLeader;
  const savedNew = layoutGeometry?.newKillLeader;
  const savedLegacy = layoutGeometry?.killMilestone;
  if (savedNew && typeof savedNew === 'object') {
    return { ...defaults, ...savedNew };
  }
  if (savedLegacy && typeof savedLegacy === 'object') {
    return {
      ...defaults,
      visible: savedLegacy.visible !== undefined ? Boolean(savedLegacy.visible) : defaults.visible,
      x: savedLegacy.x !== undefined ? Number(savedLegacy.x) : defaults.x,
      y: savedLegacy.y !== undefined ? Number(savedLegacy.y) : defaults.y,
      anchor: savedLegacy.anchor || defaults.anchor,
      scale: savedLegacy.scale !== undefined ? Number(savedLegacy.scale) : defaults.scale,
      logoSize: savedLegacy.logoSize !== undefined ? Math.min(96, Number(savedLegacy.logoSize) || defaults.logoSize) : defaults.logoSize,
      bgColor: savedLegacy.bgColor || defaults.bgColor,
      accentColor: savedLegacy.accentColor || defaults.accentColor,
    };
  }
  return { ...defaults };
}

function hexToRgb(hex) {
  const clean = String(hex || '').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 36, g: 20, b: 92 };
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function hexToRgba(hex, alpha = 1, darkenFactor = 1) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${Math.round(r * darkenFactor)}, ${Math.round(g * darkenFactor)}, ${Math.round(b * darkenFactor)}, ${alpha})`;
}

function getContrastText(hex) {
  const { r, g, b } = hexToRgb(hex);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? '#110c00' : '#ffffff';
}

function getAnchorTransform(anchor, scale = 1, fallbackAnchor = 'top-left') {
  const a = anchor || fallbackAnchor;
  const tx = a.endsWith('right') ? '-100%' : a.endsWith('center') || a === 'center' ? '-50%' : '0%';
  const ty = a.startsWith('bottom') ? '-100%' : a.startsWith('middle') || a === 'center' ? '-50%' : '0%';
  return `translate(${tx}, ${ty}) scale(${scale})`;
}

function formatOrdinal(n) {
  const s = ['TH', 'ST', 'ND', 'RD'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

function formatTimerMMSS(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds || 0));
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function mixHexColors(hexA, hexB, ratioA = 0.5) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const t = Math.max(0, Math.min(1, ratioA));
  const r = Math.round(a.r * t + b.r * (1 - t));
  const g = Math.round(a.g * t + b.g * (1 - t));
  const bl = Math.round(a.b * t + b.b * (1 - t));
  return { r, g, b: bl };
}

function resolveLeaderboardRowHeight(lbGeom) {
  if (Number.isFinite(Number(lbGeom?.rowHeight)) && Number(lbGeom.rowHeight) >= 18) {
    return Number(lbGeom.rowHeight);
  }
  if (lbGeom?.rowSize === 'compact') return 26;
  if (lbGeom?.rowSize === 'large') return 38;
  return 32;
}

function formatGameNumberLabel(tournament, matchLabel) {
  const num = Number(tournament?.current_match_number);
  if (Number.isFinite(num) && num > 0) {
    return `GAME ${String(num).padStart(2, '0')}`;
  }
  const parsed = String(matchLabel || '').match(/(\d+)/);
  if (parsed) {
    return `GAME ${String(Number(parsed[1])).padStart(2, '0')}`;
  }
  return String(matchLabel || 'GAME 01').trim().toUpperCase();
}

function resolveMapNameLabel(tournament) {
  if (tournament?.current_map_name && String(tournament.current_map_name).trim()) {
    return resolveMapEntry(tournament?.game_name, tournament.current_map_name).name.toUpperCase();
  }
  return getMapsForGame(tournament?.game_name)[0]?.name.toUpperCase() || 'ERANGEL';
}

export function computeLeaderboardBoundsInfo(lbGeom, teamCount = 16, hasExternalCrown = false) {
  const geom = lbGeom || DEFAULT_LAYOUT_GEOMETRY.leaderboard;
  const x = Number(geom.x) || 0;
  const y = Number(geom.y) || 0;
  const scale = Number(geom.scale) || 1;
  const anchor = geom.anchor || 'top-right';
  const count = Math.max(1, Number(teamCount) || 1);
  const rowH = resolveLeaderboardRowHeight(geom);
  const rowGap = Number.isFinite(Number(geom.rowSpacing)) ? Math.max(0, Number(geom.rowSpacing)) : 4;
  const estW = (Number(geom.width) || 350) * scale;
  const headerH = 33;
  const estH = (headerH + count * rowH + Math.max(0, count - 1) * rowGap) * scale;

  let left = x;
  if (anchor.endsWith('right')) left = x - estW;
  else if (anchor.endsWith('center') || anchor === 'center') left = x - estW / 2;

  let top = y;
  if (anchor.startsWith('bottom')) top = y - estH;
  else if (anchor.startsWith('middle') || anchor === 'center') top = y - estH / 2;

  const crownSize = Number(geom.crownSize) || 20;
  const crownDist = Number.isFinite(Number(geom.crownDistance)) ? Number(geom.crownDistance) : 8;
  const crownPos = geom.crownPosition === 'right' ? 'right' : 'left';
  const crownMargin = hasExternalCrown ? (crownSize + crownDist + 6) * scale : 0;
  const crownLeftMargin = crownPos === 'left' ? crownMargin : 0;
  const crownRightMargin = crownPos === 'right' ? crownMargin : 0;
  const visualLeft = left - crownLeftMargin;
  const visualRight = left + estW + crownRightMargin;

  return {
    left,
    top,
    width: estW,
    height: estH,
    bottom: top + estH,
    crownLeftMargin,
    crownRightMargin,
    visualLeft,
    visualRight,
    visualCenterX: (visualLeft + visualRight) / 2,
    overflowsLeft: visualLeft < 0,
    overflowsRight: visualRight > 1920,
    overflowsTop: top < 0,
    overflowsBottom: top + estH > 1080,
    outOfBounds:
      visualLeft < 0 ||
      visualRight > 1920 ||
      top < 0 ||
      top + estH > 1080,
  };
}

/**
 * Estimates whether a widget's configured position/size extends outside the 1920x1080 broadcast canvas.
 */
export function isElementOutOfBounds(widgetKey, geom, hasExternalCrown = false, teamCount = 16) {
  if (!geom) return false;
  if (widgetKey === 'leaderboard') {
    return computeLeaderboardBoundsInfo(geom, teamCount, hasExternalCrown).outOfBounds;
  }

  const x = Number(geom.x) || 0;
  const y = Number(geom.y) || 0;
  const scale = Number(geom.scale) || 1;
  const anchor = geom.anchor || 'top-left';

  let estW = 240;
  let estH = 60;
  if (widgetKey === 'eliminationBanner') {
    estW = (Number(geom.width) || 680) * scale;
    estH = ((Number(geom.photoHeight) || 260) + (Number(geom.stripHeight) || 74) + 12) * scale;
  } else if (widgetKey === 'newKillLeader' || widgetKey === 'killMilestone') {
    estW = (Number(geom.width) || 440) * scale;
    estH = (Number(geom.height) || 84) * scale;
  } else if (widgetKey === 'top4Box') {
    estW = (geom.showWinPercentage !== false ? 820 : 680) * scale;
    estH = 72 * scale;
  } else if (widgetKey === 'matchRibbon') {
    estW = (Number(geom.width) || 260) * scale;
    estH = (Number(geom.height) || 76) * scale;
  } else if (widgetKey === 'winnerStats') {
    estW = (Number(geom.width) || 920) * scale;
    estH = ((geom.showPhoto !== false ? Number(geom.photoHeight) || 340 : 0) + 280) * scale;
  } else if (widgetKey === 'mapIntro') {
    return false;
  } else if (widgetKey === 'telemetryBar') {
    estW = 240 * scale;
    estH = 44 * scale;
  } else if (widgetKey === 'tournamentPill') {
    estW = 320 * scale;
    estH = 42 * scale;
  }

  let left = x;
  if (anchor.endsWith('right')) left = x - estW;
  else if (anchor.endsWith('center') || anchor === 'center') left = x - estW / 2;

  let top = y;
  if (anchor.startsWith('bottom')) top = y - estH;
  else if (anchor.startsWith('middle') || anchor === 'center') top = y - estH / 2;

  return left < 0 || left + estW > 1920 || top < 0 || top + estH > 1080;
}

const OverlayRenderer = ({
  tournament,
  template,
  organization,
  teams = [],
  matchLabel = 'GAME 1',
  stageLabel = 'GRAND FINALS',
  eliminationBanner = null,
  newKillLeaderBanner = null,
  mapIntroBanner = null,
  teamLogoIntroBanner = null,
  teamImageIntroBanner = null,
  teamImageIntroPageIndex = 0,
  winnerBanner = null,
  winnerStatsBanner = null,
  top3Banner = null,
  prediction = null,
  showBlackBackdrop = false,
  widgetVisibility = {
    hideAll: false,
    autoTop4Mode: true,
    showLeaderboard: true,
    showMatchRibbon: true,
    showTop4: true,
    showTournamentPill: true,
    showTelemetryBar: true,
    showExtraGraphics: true,
    showTotalPts: false,
    showWinPrediction: true,
  },
  timerState = { running: false, seconds: 0, updatedAt: Date.now() },
  isLiveObs = false,
  showSafeZones = false,
  backdropClass = '',
  editable = false,
  selectedId = null,
  onSelectElement,
  onDragElement,
  onResizeElement,
  // STRICTLY EDITOR-ONLY PREVIEW PROPS (never supplied by ObsOverlay or ControlPanel)
  previewBackground = null,
  showGrid = false,
  previewElimination = null,
  isPreviewAnimating = false,
  previewNewKillLeader = null,
  isNewKillLeaderPreviewAnimating = false,
  previewMapIntro = null,
  isMapIntroPreviewAnimating = false,
  previewTeamLogoIntro = null,
  isTeamLogoIntroPreviewAnimating = false,
  previewTeamImageIntro = null,
  isTeamImageIntroPreviewAnimating = false,
  previewTeamImagePageIndex = 0,
  previewVictory = null,
  previewWinnerStats = null,
  isWinnerStatsPreviewAnimating = false,
  previewPrediction = null,
  previewLbHidden = false,
}) => {
  const viewportRef = useRef(null);
  const [scaleFactor, setScaleFactor] = useState(1);
  const [offset, setOffset] = useState({ left: 0, top: 0 });
  const [displaySeconds, setDisplaySeconds] = useState(timerState?.seconds || 0);
  const [elimImgFailed, setElimImgFailed] = useState(false);
  const [elimLogoFailed, setElimLogoFailed] = useState(false);
  const [klLogoFailed, setKlLogoFailed] = useState(false);
  const [mrLogoFailed, setMrLogoFailed] = useState(false);
  const [miImgFailed, setMiImgFailed] = useState(false);
  const [miLogoFailed, setMiLogoFailed] = useState(false);
  const [wsImgFailed, setWsImgFailed] = useState(false);
  const [wsLogoFailed, setWsLogoFailed] = useState(false);
  const [isAnimReady, setIsAnimReady] = useState(false);
  const dragStateRef = useRef(null);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setIsAnimReady(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  const activeElimData = eliminationBanner || (editable && !isLiveObs ? previewElimination : null);
  const activeKillLeaderData = newKillLeaderBanner || (editable && !isLiveObs ? previewNewKillLeader : null);
  const activeMapIntroData = mapIntroBanner || (editable && !isLiveObs ? previewMapIntro : null);
  const activeTeamLogoIntroData = teamLogoIntroBanner || (editable && !isLiveObs ? previewTeamLogoIntro : null);
  const activeTeamImageIntroData = teamImageIntroBanner || (editable && !isLiveObs ? previewTeamImageIntro : null);
  const activeVictoryBanner = winnerBanner || (editable && !isLiveObs ? previewVictory : null);
  const activeWinnerStatsData = top3Banner || winnerStatsBanner || (editable && !isLiveObs ? previewWinnerStats : null);
  const bgCfg = resolveBackgroundConfig(template?.layout_geometry);
  const activeSceneKey = activeMapIntroData
    ? 'map_intro'
    : activeTeamLogoIntroData
      ? 'team_logo_intro'
      : activeTeamImageIntroData
        ? 'team_image_intro'
        : activeVictoryBanner
          ? 'victory'
          : top3Banner
            ? 'top3'
            : activeWinnerStatsData
              ? 'winner_stats'
              : 'gameplay';

  useEffect(() => {
    setElimImgFailed(false);
    setElimLogoFailed(false);
  }, [activeElimData?.eventId, activeElimData?.teamImageUrl, activeElimData?.teamLogoUrl]);

  useEffect(() => {
    setKlLogoFailed(false);
  }, [activeKillLeaderData?.eventId, activeKillLeaderData?.teamLogoUrl]);

  useEffect(() => {
    setMiImgFailed(false);
    setMiLogoFailed(false);
  }, [activeMapIntroData?.eventId, activeMapIntroData?.mapImageUrl, activeMapIntroData?.orgLogoUrl]);

  useEffect(() => {
    setWsImgFailed(false);
    setWsLogoFailed(false);
  }, [activeWinnerStatsData?.eventId, activeWinnerStatsData?.team_image_url, activeWinnerStatsData?.team_logo_url]);

  useEffect(() => {
    setMrLogoFailed(false);
  }, [organization?.logo_url, tournament?.logo_url]);

  useEffect(() => {
    const computeSeconds = () => {
      const base = Number(timerState?.seconds) || 0;
      if (!timerState?.running || !timerState?.updatedAt) return base;
      const elapsed = Math.floor((Date.now() - timerState.updatedAt) / 1000);
      return Math.max(0, base + elapsed);
    };

    setDisplaySeconds(computeSeconds());
    if (!timerState?.running) return;

    const interval = setInterval(() => {
      setDisplaySeconds(computeSeconds());
    }, 500);
    return () => clearInterval(interval);
  }, [timerState?.running, timerState?.seconds, timerState?.updatedAt]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const updateScale = () => {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const scale = Math.min(rect.width / 1920, rect.height / 1080);
      const scaledW = 1920 * scale;
      const scaledH = 1080 * scale;
      setScaleFactor(scale);
      setOffset({
        left: Math.max(0, (rect.width - scaledW) / 2),
        top: Math.max(0, (rect.height - scaledH) / 2),
      });
    };

    updateScale();
    const observer = new ResizeObserver(updateScale);
    observer.observe(el);
    window.addEventListener('resize', updateScale);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateScale);
    };
  }, []);

  const geometry = {
    autoTop4Mode: template?.layout_geometry?.autoTop4Mode ?? DEFAULT_LAYOUT_GEOMETRY.autoTop4Mode,
    themeColors: {
      ...DEFAULT_LAYOUT_GEOMETRY.themeColors,
      ...(template?.layout_geometry?.themeColors || {}),
    },
    leaderboard: { ...DEFAULT_LAYOUT_GEOMETRY.leaderboard, ...(template?.layout_geometry?.leaderboard || {}) },
    matchRibbon: { ...DEFAULT_LAYOUT_GEOMETRY.matchRibbon, ...(template?.layout_geometry?.matchRibbon || {}) },
    top4Box: { ...DEFAULT_LAYOUT_GEOMETRY.top4Box, ...(template?.layout_geometry?.top4Box || {}) },
    tournamentPill: { ...DEFAULT_LAYOUT_GEOMETRY.tournamentPill, ...(template?.layout_geometry?.tournamentPill || {}) },
    telemetryBar: { ...DEFAULT_LAYOUT_GEOMETRY.telemetryBar, ...(template?.layout_geometry?.telemetryBar || {}) },
    eliminationBanner: {
      ...DEFAULT_LAYOUT_GEOMETRY.eliminationBanner,
      ...(template?.layout_geometry?.eliminationBanner || {}),
    },
    newKillLeader: resolveKillLeaderGeometry(template?.layout_geometry),
    mapIntro: resolveMapIntroGeometry(template?.layout_geometry),
    winnerStats: resolveWinnerStatsGeometry(template?.layout_geometry),
  };

  const extraElements = Array.isArray(template?.extra_elements) ? template.extra_elements : [];
  const theme = resolveBroadcastTheme(template, geometry.themeColors);
  const accentColor = theme.accentColor;
  const rowBgColor = theme.primaryColor;
  const textColor = theme.textColor;

  const lbGeom = geometry.leaderboard;
  const crownPosition = lbGeom.crownPosition === 'right' ? 'right' : 'left';
  const crownSize = Math.max(12, Math.min(36, Number(lbGeom.crownSize) || 20));
  const crownDistance = Number.isFinite(Number(lbGeom.crownDistance))
    ? Math.max(2, Math.min(32, Number(lbGeom.crownDistance)))
    : 8;
  const crownColor = lbGeom.crownColor || '#facc15';
  const crHighlightColor = lbGeom.qualifiedHighlightColor || '#facc15';
  const crHighlightIntensity = Number.isFinite(Number(lbGeom.qualifiedHighlightIntensity))
    ? Math.max(0.15, Math.min(1.0, Number(lbGeom.qualifiedHighlightIntensity)))
    : 0.78;

  const canvasThemeVars = buildThemeCssVars(theme, {
    crColorOverride: crHighlightColor,
    crIntensity: crHighlightIntensity,
  });

  const isFlagOn = (val) => (val === undefined || val === null ? true : val !== false && val !== 0);
  const showRank = isFlagOn(template?.show_rank);
  const showLogo = isFlagOn(template?.show_logo);
  const showAliveDots = isFlagOn(template?.show_alive_dots);
  const showKills = isFlagOn(template?.show_kills);
  const showTotalPts =
    widgetVisibility.showTotalPts !== undefined
      ? Boolean(widgetVisibility.showTotalPts)
      : template?.show_total_pts === true || template?.show_total_pts === 1;

  const killPointValue = Number.isFinite(Number(tournament?.kill_point_value))
    ? Number(tournament.kill_point_value)
    : 1;
  const championRushEnabled = Boolean(tournament?.champion_rush_enabled);

  const fullSortedTeams = [...teams]
    .map((team, idx) => {
      const previousMatchesPoints = Number(team.previous_points) || 0;
      const liveMatchKillPoints = (Number(team.kills) || 0) * killPointValue;
      const displayedTotalPoints = previousMatchesPoints + liveMatchKillPoints;
      const resolvedTag = resolveTeamTag(team.team_name, team.team_tag, team.slot_number || idx + 1);
      return { ...team, team_tag: resolvedTag, total_points: displayedTotalPoints };
    })
    .sort((a, b) => {
      const aElim = Boolean(a.is_eliminated);
      const bElim = Boolean(b.is_eliminated);
      if (aElim !== bElim) return aElim ? 1 : -1;
      if ((b.total_points || 0) !== (a.total_points || 0)) {
        return (b.total_points || 0) - (a.total_points || 0);
      }
      if ((b.kills || 0) !== (a.kills || 0)) {
        return (b.kills || 0) - (a.kills || 0);
      }
      return (a.slot_number || 0) - (b.slot_number || 0);
    });

  // Show ALL participating teams simultaneously (no Top-8 or static cap)
  const sortedTeams = fullSortedTeams;
  const aliveTeams = fullSortedTeams.filter((t) => !t.is_eliminated);
  const aliveTeamsCount = aliveTeams.length;
  const alivePlayersCount = teams.reduce((sum, t) => {
    if (t.is_eliminated) return sum;
    return sum + countTeamHealth(t).surviving;
  }, 0);

  const hasAnyCrCrown = championRushEnabled && sortedTeams.some((t) => Boolean(t.champion_rush_qualified));

  const handlePointerDown = (e, elementType, elementId, currentX, currentY) => {
    if (!editable) return;
    e.stopPropagation();
    onSelectElement?.(elementId);

    dragStateRef.current = {
      elementType,
      elementId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: currentX,
      startY: currentY,
    };

    const handlePointerMove = (moveEvent) => {
      if (!dragStateRef.current) return;
      const dx = (moveEvent.clientX - dragStateRef.current.startClientX) / scaleFactor;
      const dy = (moveEvent.clientY - dragStateRef.current.startClientY) / scaleFactor;
      const nextX = Math.max(0, Math.min(1920, Math.round(dragStateRef.current.startX + dx)));
      const nextY = Math.max(0, Math.min(1080, Math.round(dragStateRef.current.startY + dy)));
      onDragElement?.(dragStateRef.current.elementType, dragStateRef.current.elementId, nextX, nextY);
    };

    const handlePointerUp = () => {
      dragStateRef.current = null;
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
  };

  const handleResizePointerDown = (e, elementType, elementId, currentGeom) => {
    if (!editable) return;
    e.stopPropagation();
    onSelectElement?.(elementId);

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const startWidth =
      Number(currentGeom.width) ||
      (elementId === 'matchRibbon' ? 260 : elementId === 'newKillLeader' ? 440 : 350);
    const startHeight = Number(currentGeom.height) || (elementId === 'newKillLeader' ? 84 : 76);
    const startScale = Number(currentGeom.scale) || 1;
    const startPhotoH = Number(currentGeom.photoHeight) || 260;

    const handleMove = (moveEvent) => {
      const dx = (moveEvent.clientX - startClientX) / scaleFactor;
      const dy = (moveEvent.clientY - startClientY) / scaleFactor;

      if (elementId === 'leaderboard') {
        const nextWidth = Math.max(260, Math.min(600, Math.round(startWidth + dx)));
        onResizeElement?.(elementType, elementId, { width: nextWidth });
      } else if (elementId === 'matchRibbon') {
        const nextWidth = Math.max(160, Math.min(540, Math.round(startWidth + dx)));
        const nextHeight = Math.max(48, Math.min(180, Math.round(startHeight + dy)));
        onResizeElement?.(elementType, elementId, { width: nextWidth, height: nextHeight });
      } else if (elementId === 'eliminationBanner') {
        const nextWidth = Math.max(420, Math.min(1200, Math.round(startWidth + dx)));
        const nextPhotoH = Math.max(120, Math.min(540, Math.round(startPhotoH + dy)));
        onResizeElement?.(elementType, elementId, {
          width: nextWidth,
          photoWidth: Math.min(nextWidth - 32, Math.max(280, nextWidth - 40)),
          photoHeight: nextPhotoH,
        });
      } else if (elementId === 'newKillLeader') {
        const nextWidth = Math.max(280, Math.min(820, Math.round(startWidth + dx)));
        const nextHeight = Math.max(56, Math.min(160, Math.round(startHeight + dy)));
        onResizeElement?.(elementType, elementId, {
          width: nextWidth,
          height: nextHeight,
        });
      } else if (elementType === 'extra') {
        const nextWidth = Math.max(40, Math.min(720, Math.round(startWidth + dx)));
        onResizeElement?.(elementType, elementId, { width: nextWidth });
      } else {
        const nextScale = Math.max(0.5, Math.min(1.8, Math.round((startScale + dx / 220) * 20) / 20));
        onResizeElement?.(elementType, elementId, { scale: nextScale });
      }
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  const baseRowHeight = resolveLeaderboardRowHeight(lbGeom);
  const baseRowSpacing = Number.isFinite(Number(lbGeom.rowSpacing))
    ? Math.max(0, Math.min(16, Number(lbGeom.rowSpacing)))
    : 4;

  // Compute safe auto-compact row dimensions in live output if a very large roster would overflow 1080px canvas
  const lbBounds = computeLeaderboardBoundsInfo(lbGeom, sortedTeams.length, hasAnyCrCrown);
  let rowHeight = baseRowHeight;
  let rowSpacing = baseRowSpacing;
  if (!editable && lbBounds.overflowsBottom && sortedTeams.length > 0) {
    const scaleVal = Number(lbGeom.scale) || 1;
    const availUnscaledH = Math.max(200, (1080 - Math.max(0, lbBounds.top) - 12) / scaleVal - 33);
    const maxPerRow = availUnscaledH / sortedTeams.length;
    if (maxPerRow < baseRowHeight + baseRowSpacing) {
      rowSpacing = Math.max(1, Math.min(baseRowSpacing, Math.floor(maxPerRow * 0.14)));
      rowHeight = Math.max(19, Math.floor(maxPerRow - rowSpacing));
    }
  }

  const lbFontSize = Number.isFinite(Number(lbGeom.fontSize))
    ? Math.max(10, Math.min(24, Number(lbGeom.fontSize)))
    : 15;
  const lbLogoSize = Math.max(12, Math.min(36, Number(lbGeom.logoSize) || 22));
  const lbPlayerIndSize = Math.max(8, Math.min(28, Number(lbGeom.playerIndicatorSize) || 16));
  const lbAliveBarW = Math.max(3, Math.round(lbPlayerIndSize * 0.3));
  const lbCrestWidth = Math.max(66, Math.round(32 + lbLogoSize + lbFontSize * 1.45));

  const hideAll = Boolean(widgetVisibility.hideAll);
  const autoTop4Enabled =
    widgetVisibility.autoTop4Mode !== undefined
      ? Boolean(widgetVisibility.autoTop4Mode)
      : Boolean(geometry.autoTop4Mode);

  const isFinalFourActive = autoTop4Enabled && !editable && aliveTeamsCount > 0 && aliveTeamsCount <= 4;

  const isTournamentPillVisible =
    !hideAll &&
    widgetVisibility.showTournamentPill !== false &&
    widgetVisibility.sponsors !== false &&
    geometry.tournamentPill.visible !== false;

  const isTelemetryBarVisible =
    !hideAll &&
    widgetVisibility.showTelemetryBar !== false &&
    geometry.telemetryBar.visible !== false;

  const isLeaderboardVisible =
    !hideAll &&
    !isFinalFourActive &&
    !(editable && previewLbHidden) &&
    widgetVisibility.showLeaderboard !== false &&
    widgetVisibility.leaderboard !== false &&
    geometry.leaderboard.visible !== false;

  const lbScale = Math.max(0.4, Number(lbGeom.scale) || 1);
  const autoLbAnimDir = lbBounds.visualCenterX < 960 ? 'left' : 'right';
  const lbAnimDir =
    lbGeom.animationDirection === 'left' || lbGeom.animationDirection === 'right'
      ? lbGeom.animationDirection
      : autoLbAnimDir;
  const lbSlidePx =
    lbAnimDir === 'left'
      ? Math.max(420, Math.ceil((lbBounds.visualRight + 64) / lbScale))
      : Math.max(420, Math.ceil((1920 - lbBounds.visualLeft + 64) / lbScale));

  const activePredictionData = editable && !isLiveObs ? previewPrediction : prediction;
  const isPredictionEnabledForTourney =
    tournament?.prediction_enabled === undefined || tournament?.prediction_enabled === null
      ? true
      : Boolean(tournament.prediction_enabled);
  const top4Geom = geometry.top4Box;
  const showTop4WinPercentage = Boolean(
    top4Geom.showWinPercentage !== false &&
      activePredictionData?.active &&
      Array.isArray(activePredictionData?.teams) &&
      activePredictionData.teams.length >= 2 &&
      activePredictionData.teams.length <= 4 &&
      (editable || isPredictionEnabledForTourney)
  );
  const predictionByTeamId = new Map(
    (activePredictionData?.teams || []).map((pt) => [Number(pt.team_id), pt])
  );

  const isMatchRibbonVisible =
    !hideAll &&
    widgetVisibility.showMatchRibbon !== false &&
    widgetVisibility.matchRibbon !== false &&
    geometry.matchRibbon.visible !== false;

  const isTop4Visible =
    !hideAll &&
    (editable
      ? widgetVisibility.showTop4 !== false || selectedId === 'top4Box'
      : isFinalFourActive
        ? widgetVisibility.showTop4 !== false
        : !autoTop4Enabled && widgetVisibility.showTop4 !== false);

  const isExtraGraphicsVisible =
    !hideAll && widgetVisibility.showExtraGraphics !== false;

  const elimGeom = geometry.eliminationBanner;
  const isElimVisible = Boolean(
    activeElimData &&
      (eliminationBanner
        ? true
        : editable &&
          !isLiveObs &&
          (widgetVisibility.showEliminationBanner !== false && elimGeom.visible !== false))
  );

  const elimPhotoWidth = Math.min(Number(elimGeom.width) || 680, Number(elimGeom.photoWidth) || 640);
  const elimPhotoHeight = Number(elimGeom.photoHeight) || 280;
  const elimStripHeight = Number(elimGeom.stripHeight) || 74;
  const elimLogoSize = Number(elimGeom.logoSize) || 48;
  const elimTextSize = Number(elimGeom.textSize) || 22;
  const elimDurationMs = Number(elimGeom.durationMs) || 4000;
  const activeElimDurationMs = activeElimData?.isFinalElimination ? 1000 : elimDurationMs;

  const klGeom = geometry.newKillLeader;
  const isNewKillLeaderVisible = Boolean(
    activeKillLeaderData &&
      !hideAll &&
      (newKillLeaderBanner
        ? true
        : editable &&
          !isLiveObs &&
          widgetVisibility.showNewKillLeader !== false &&
          klGeom.visible !== false)
  );
  const klWidth = Math.max(280, Math.min(820, Number(klGeom.width) || 440));
  const klHeight = Math.max(56, Math.min(160, Number(klGeom.height) || 84));
  const klLogoSize = Math.min(Math.max(28, klHeight - 16), Math.max(28, Math.min(96, Number(klGeom.logoSize) || 52)));
  const klFontSize = Math.max(14, Math.min(44, Number(klGeom.fontSize) || 24));
  const klTextColor = klGeom.textColor || theme.textColor;
  const klBgColor = klGeom.bgColor || theme.panelColor;
  const klAccentColor = klGeom.accentColor || theme.accentColor;
  const klDurationMs = Math.max(1500, Math.min(6000, Number(klGeom.durationMs) || 2500));

  const isLeaderboardTransitionSuppressed =
    hideAll ||
    isFinalFourActive ||
    showBlackBackdrop ||
    Boolean(activeVictoryBanner) ||
    !isLeaderboardVisible;
  const {
    displayTeams,
    elimPhases,
    registerRowRef,
  } = useLeaderboardTransition(sortedTeams, {
    matchKey: `${tournament?.id || 'studio'}:${tournament?.current_match_number || 1}`,
    isVisible: isLeaderboardVisible,
    isSuppressed: isLeaderboardTransitionSuppressed,
    canvasScale: scaleFactor,
    widgetScale: lbScale,
  });

  return (
    <div
      ref={viewportRef}
      className={`overlay-scale-viewport ${isLiveObs ? 'is-live-obs' : ''} ${editable && !isLiveObs ? backdropClass : ''}`}
    >
      <div
        className={`overlay-canvas-1920 ${isLiveObs ? 'is-live-obs' : ''}`}
        data-theme-id={theme.themeId}
        data-theme-shape={theme.shapeStyle}
        style={{
          ...canvasThemeVars,
          transform: `scale(${scaleFactor})`,
          left: `${offset.left}px`,
          top: `${offset.top}px`,
        }}
      >
        {/* STRICTLY EDITOR-ONLY PREVIEW BACKGROUND (never rendered in OBS or Control Panel) */}
        {editable && !isLiveObs && previewBackground && previewBackground.type !== 'blank' && (
          <div className="ov-editor-preview-bg" aria-hidden="true">
            {previewBackground.imageUrl ? (
              <img
                src={resolveAssetUrl(previewBackground.imageUrl)}
                alt=""
                className="ov-editor-preview-bg-img"
                draggable={false}
              />
            ) : previewBackground.renderGuide ? (
              previewBackground.renderGuide()
            ) : null}
          </div>
        )}

        {/* STRICTLY EDITOR-ONLY ALIGNMENT GRID (never rendered in OBS or Control Panel) */}
        {editable && !isLiveObs && showGrid && (
          <div className="ov-editor-grid" aria-hidden="true">
            <div className="ov-editor-grid-center-v" />
            <div className="ov-editor-grid-center-h" />
          </div>
        )}

        {/* Safe Zone Guides in Studio */}
        {showSafeZones && editable && !isLiveObs && (
          <div className="ov-safe-zones">
            <div className="ov-safe-action" />
            <div className="ov-safe-title" />
          </div>
        )}

        {/* 1. Top-Left Tournament Header Pill */}
        <div
          className={`ov-widget ${editable ? 'is-editable' : ''} ${selectedId === 'tournamentPill' ? 'is-selected' : ''} ${editable && isElementOutOfBounds('tournamentPill', geometry.tournamentPill) ? 'is-out-of-bounds' : ''}`}
          style={{
            left: `${geometry.tournamentPill.x}px`,
            top: `${geometry.tournamentPill.y}px`,
            transform: getAnchorTransform(geometry.tournamentPill.anchor, geometry.tournamentPill.scale || 1, 'top-left'),
          }}
          onPointerDown={(e) =>
            handlePointerDown(e, 'widget', 'tournamentPill', geometry.tournamentPill.x, geometry.tournamentPill.y)
          }
        >
          <div
            className={`ov-tournament-pill top-left-widget ${isTournamentPillVisible ? 'hud-visible' : 'hud-hidden'}`}
            style={{ opacity: isTournamentPillVisible ? 1 : 0 }}
          >
            <span className="ov-pill-title">{tournament?.tournament_name || 'CHAMPIONSHIP SERIES'}</span>
            <span className="ov-pill-divider" />
            <span className="ov-pill-game">{tournament?.game_name || 'BATTLE ROYALE'}</span>
          </div>
          {editable && selectedId === 'tournamentPill' && (
            <div
              className="ov-resize-handle"
              title="Drag to scale"
              onPointerDown={(e) => handleResizePointerDown(e, 'widget', 'tournamentPill', geometry.tournamentPill)}
            />
          )}
        </div>

        {/* 2. Top-Right Live Match Telemetry Bar */}
        <div
          className={`ov-widget ${editable ? 'is-editable' : ''} ${selectedId === 'telemetryBar' ? 'is-selected' : ''} ${editable && isElementOutOfBounds('telemetryBar', geometry.telemetryBar) ? 'is-out-of-bounds' : ''}`}
          style={{
            left: `${geometry.telemetryBar.x}px`,
            top: `${geometry.telemetryBar.y}px`,
            transform: getAnchorTransform(geometry.telemetryBar.anchor, geometry.telemetryBar.scale || 1, 'top-left'),
          }}
          onPointerDown={(e) =>
            handlePointerDown(e, 'widget', 'telemetryBar', geometry.telemetryBar.x, geometry.telemetryBar.y)
          }
        >
          <div className={`ov-telemetry-bar telemetry-bar-widget ${isTelemetryBarVisible ? 'hud-visible' : 'hud-hidden'}`}>
            <div className="ov-tele-segment ov-tele-timer">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" width="14" height="14">
                <circle cx="12" cy="12" r="9" />
                <polyline points="12 7 12 12 15 14" />
              </svg>
              <span>{formatTimerMMSS(displaySeconds)}</span>
            </div>

            <div className="ov-tele-segment" title="Alive Teams">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" width="14" height="14">
                <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
                <line x1="4" y1="22" x2="4" y2="15" />
              </svg>
              <span className="ov-tele-num">{aliveTeamsCount}</span>
            </div>

            <div className="ov-tele-segment" title="Alive Players">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" width="14" height="14">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
              <span className="ov-tele-num">{alivePlayersCount}</span>
            </div>
          </div>
          {editable && selectedId === 'telemetryBar' && (
            <div
              className="ov-resize-handle"
              title="Drag to scale"
              onPointerDown={(e) => handleResizePointerDown(e, 'widget', 'telemetryBar', geometry.telemetryBar)}
            />
          )}
        </div>

        {/* 3. OVERALL STANDINGS Live Leaderboard (All Teams + Configurable External Champion Rush Crown + Directional Slide) */}
        <div
          className={`ov-widget ov-widget-overflow-visible ${editable ? 'is-editable' : ''} ${selectedId === 'leaderboard' ? 'is-selected' : ''} ${editable && isElementOutOfBounds('leaderboard', geometry.leaderboard, hasAnyCrCrown, sortedTeams.length) ? 'is-out-of-bounds' : ''}`}
          style={{
            left: `${geometry.leaderboard.x}px`,
            top: `${geometry.leaderboard.y}px`,
            width: `${geometry.leaderboard.width || 350}px`,
            transform: getAnchorTransform(geometry.leaderboard.anchor, geometry.leaderboard.scale || 1, 'top-left'),
            pointerEvents: isLeaderboardVisible || editable ? 'auto' : 'none',
          }}
          onPointerDown={(e) =>
            handlePointerDown(e, 'widget', 'leaderboard', geometry.leaderboard.x, geometry.leaderboard.y)
          }
        >
          <div
            data-anim-dir={lbAnimDir}
            style={{ '--lb-slide-px': `${lbSlidePx}px` }}
            className={`ov-leaderboard leaderboard-widget ${isLeaderboardVisible ? 'hud-visible' : 'hud-hidden'} ${isAnimReady ? 'is-anim-ready' : 'is-anim-init'}`}
          >
            <div className="ov-gs-header">
              <div className="ov-gs-title-plate">
                <span>GAME STANDINGS</span>
              </div>
              <div className="ov-gs-cols-plate">
                {showKills && <span className="ov-gs-col-lbl">ELIMS</span>}
                {showTotalPts && <span className="ov-gs-col-lbl">TOTAL</span>}
                {showAliveDots && <span className="ov-gs-col-spacer" />}
              </div>
            </div>

            <div className="ov-lb-rows leaderboard-body">
              {displayTeams.map((team, idx) => {
                const rank = idx + 1;
                const teamKey = String(team.id || team.slot_number || idx);
                const elimPhase = elimPhases[teamKey] || null;
                const isEliminated = Boolean(team.is_eliminated);
                const isCrQualified = championRushEnabled && Boolean(team.champion_rush_qualified);
                const teamTag = (team.team_tag || `T${idx + 1}`).toUpperCase();
                const logoSrc = resolveAssetUrl(team.team_logo_url);
                const crownOffsetStyle =
                  crownPosition === 'right'
                    ? {
                        left: `calc(100% + ${crownDistance}px)`,
                        right: 'auto',
                        width: `${crownSize + 4}px`,
                        height: `${crownSize + 4}px`,
                      }
                    : {
                        right: `calc(100% + ${crownDistance}px)`,
                        left: 'auto',
                        width: `${crownSize + 4}px`,
                        height: `${crownSize + 4}px`,
                      };

                return (
                  <div
                    key={teamKey}
                    ref={(node) => registerRowRef(teamKey, node)}
                    data-team-id={teamKey}
                    data-elim-phase={elimPhase || ''}
                    className={`ov-lb-row standings-row ${isEliminated ? 'is-eliminated' : ''} ${isCrQualified ? 'is-cr-qualified' : ''} ${elimPhase ? `is-elim-animating is-elim-phase-${elimPhase}` : ''}`}
                    style={{
                      height: `${rowHeight}px`,
                      marginBottom: idx === displayTeams.length - 1 ? '0px' : `${rowSpacing}px`,
                      '--row-index': idx,
                    }}
                  >
                    {/* External Champion Rush Crown positioned cleanly outside Left or Right edge */}
                    {isCrQualified && (
                      <div
                        className={`ov-cr-external-crown is-${crownPosition}`}
                        style={crownOffsetStyle}
                        title="Champion Rush Qualified"
                      >
                        <CrownIcon size={crownSize} color={crownColor} />
                      </div>
                    )}

                    {/* Uniform Left Angled Crest Zone (Rank + Logo only, identical alignment across all rows) */}
                    {(showRank || showLogo) && (
                      <div
                        className={`ov-gs-left-crest ${rank === 1 ? 'is-first' : ''} ${isCrQualified ? 'is-cr-crest' : ''}`}
                        style={{ width: `${lbCrestWidth}px` }}
                      >
                        {showRank && (
                          <span className="ov-gs-rank" style={{ fontSize: `${Math.max(11, Math.round(lbFontSize * 0.9))}px` }}>
                            {formatOrdinal(rank)}
                          </span>
                        )}
                        {showLogo && (
                          <div
                            className="ov-team-logo-wrap"
                            style={{ width: `${lbLogoSize}px`, height: `${lbLogoSize}px` }}
                          >
                            {logoSrc ? (
                              <img
                                src={logoSrc}
                                alt={teamTag}
                                className="ov-team-logo-img"
                                style={{ width: `${lbLogoSize}px`, height: `${lbLogoSize}px` }}
                              />
                            ) : (
                              <span
                                className="ov-team-logo-fallback"
                                style={{
                                  width: `${lbLogoSize}px`,
                                  height: `${lbLogoSize}px`,
                                  fontSize: `${Math.max(8, Math.round(lbLogoSize * 0.45))}px`,
                                }}
                              >
                                {teamTag.slice(0, 2)}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Right Data Zone */}
                    <div className="ov-gs-right-data">
                      <span className="ov-team-tag" style={{ fontSize: `${lbFontSize}px` }}>
                        {teamTag}
                      </span>

                      <div className="ov-stats-cell">
                        {showKills && (
                          <span className="ov-stat-num" style={{ fontSize: `${Math.max(11, lbFontSize - 1)}px` }}>
                            {team.kills || 0}
                          </span>
                        )}
                        {showKills && showTotalPts && <span className="ov-stat-sep" />}
                        {showTotalPts && (
                          <span
                            className="ov-stat-num ov-stat-pts"
                            style={{ fontSize: `${Math.max(11, lbFontSize - 1)}px` }}
                          >
                            {team.total_points || 0}
                          </span>
                        )}
                        {showAliveDots && (
                          <PlayerStatusBars
                            team={team}
                            barStyle={{ width: `${lbAliveBarW}px`, height: `${lbPlayerIndSize}px` }}
                          />
                        )}
                      </div>

                      {elimPhase && (
                        <div className={`ov-lb-elim-overlay is-${elimPhase}`} aria-hidden="true">
                          <span className="ov-lb-elim-sweep" />
                          <span className="ov-lb-elim-pill">ELIMINATED</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          {editable && selectedId === 'leaderboard' && (
            <div
              className="ov-resize-handle"
              title="Drag to resize width"
              onPointerDown={(e) => handleResizePointerDown(e, 'widget', 'leaderboard', geometry.leaderboard)}
            />
          )}
        </div>

        {/* 4. Top-Center 4-Squad Strip Widget (with Integrated Numerical Win Probability) */}
        {(() => {
          const top4PctFontSize = Math.max(10, Math.min(28, Number(top4Geom.pctFontSize) || 16));
          const top4PctColor = top4Geom.pctColor || theme.accentColor;
          const top4PctSpacing = Number.isFinite(Number(top4Geom.pctSpacing))
            ? Math.max(4, Math.min(24, Number(top4Geom.pctSpacing)))
            : 10;

          const top4TeamsToRender =
            editable && !isLiveObs && Array.isArray(previewPrediction?.teams) && previewPrediction.teams.length >= 2
              ? previewPrediction.teams.map((pt, idx) => {
                  const mockMatch = teams.find((mt) => Number(mt.id) === Number(pt.team_id)) || teams[idx] || {};
                  const hasExplicitStatuses = Boolean(pt.p1_status || pt.p2_status || pt.p3_status || pt.p4_status);
                  const playerPatch = hasExplicitStatuses
                    ? buildSyncedPlayerPatch([pt.p1_status, pt.p2_status, pt.p3_status, pt.p4_status])
                    : buildSyncedPlayerPatch(
                        buildStatusesFromSampleCounts(pt.alive_players ?? 4, pt.knocked_players ?? 0)
                      );
                  return {
                    ...mockMatch,
                    id: pt.team_id,
                    team_name: pt.team_name || mockMatch.team_name,
                    team_tag: pt.team_tag || mockMatch.team_tag,
                    team_logo_url: pt.team_logo_url ?? mockMatch.team_logo_url,
                    total_points: pt.total_points ?? mockMatch.total_points ?? 0,
                    is_eliminated: false,
                    ...playerPatch,
                  };
                })
              : (aliveTeams.length > 0 ? aliveTeams : sortedTeams).slice(0, 4);

          return (
            <div
              className={`ov-widget ${editable ? 'is-editable' : ''} ${selectedId === 'top4Box' ? 'is-selected' : ''} ${editable && isElementOutOfBounds('top4Box', geometry.top4Box) ? 'is-out-of-bounds' : ''}`}
              style={{
                left: `${geometry.top4Box.x}px`,
                top: `${geometry.top4Box.y}px`,
              }}
              onPointerDown={(e) =>
                handlePointerDown(e, 'widget', 'top4Box', geometry.top4Box.x, geometry.top4Box.y)
              }
            >
              <div
                className={`ov-top4-strip top4-widget ${isTop4Visible ? 'hud-visible' : 'hud-hidden'}`}
                style={{ '--widget-scale': geometry.top4Box.scale || 1 }}
              >
                {top4TeamsToRender.map((team, idx) => {
                  const teamTag = (team.team_tag || team.team_name || `T${idx + 1}`).toUpperCase();
                  const logoSrc = resolveAssetUrl(team.team_logo_url);
                  const aliveCount = countTeamHealth(team).surviving;
                  const predEntry = predictionByTeamId.get(Number(team.id || team.team_id));
                  const pctValue = predEntry ? Number(predEntry.win_probability) : null;

                  return (
                    <div key={team.id || idx} className="ov-top4-card">
                      <div className="ov-top4-card-inner">
                        <div className="ov-top4-logo-wrap">
                          {logoSrc ? (
                            <img src={logoSrc} alt={teamTag} className="ov-top4-logo" />
                          ) : (
                            <span className="ov-top4-logo-fallback">{teamTag.slice(0, 2)}</span>
                          )}
                        </div>
                        <div className="ov-top4-alive-wrap">
                          <PlayerStatusBars team={team} />
                          <span className="ov-top4-alive-badge">{aliveCount}/4</span>
                        </div>
                        <div className="ov-top4-pts-wrap">
                          <span className="ov-top4-pts-val">{team.total_points || 0}</span>
                          <span className="ov-top4-pts-label">PTS</span>
                        </div>
                        {showTop4WinPercentage && pctValue !== null && !Number.isNaN(pctValue) && (
                          <div
                            className="ov-top4-win-wrap"
                            style={{
                              paddingLeft: `${top4PctSpacing}px`,
                            }}
                          >
                            <span
                              className="ov-top4-win-pct"
                              style={{
                                fontSize: `${top4PctFontSize}px`,
                                color: top4PctColor,
                              }}
                            >
                              {pctValue}%
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              {editable && selectedId === 'top4Box' && (
                <div
                  className="ov-resize-handle"
                  title="Drag to scale"
                  onPointerDown={(e) => handleResizePointerDown(e, 'widget', 'top4Box', geometry.top4Box)}
                />
              )}
            </div>
          );
        })()}

        {/* 5. Redesigned Horizontal Rectangular Match Ribbon */}
        {(() => {
          const mrGeom = geometry.matchRibbon;
          const mrWidth = Math.max(140, Math.min(540, Number(mrGeom.width) || 260));
          const mrHeight = Math.max(44, Math.min(180, Number(mrGeom.height) || 76));
          const mrPadding = Number.isFinite(Number(mrGeom.padding))
            ? Math.max(4, Math.min(32, Number(mrGeom.padding)))
            : 12;
          const mrGap = Number.isFinite(Number(mrGeom.gap))
            ? Math.max(4, Math.min(32, Number(mrGeom.gap)))
            : 12;
          const maxSafeLogo = Math.max(18, mrHeight - mrPadding * 2 - 6);
          const mrLogoSize = Math.min(
            maxSafeLogo,
            Math.max(18, Math.min(120, Number(mrGeom.logoSize) || 48))
          );
          const mrGameFont = Math.max(11, Math.min(44, Number(mrGeom.gameFontSize) || 22));
          const mrMapFont = Math.max(9, Math.min(30, Number(mrGeom.mapFontSize) || 13));
          const mrBgHex = mrGeom.bgColor || theme.panelColor;
          const mrTextColor = mrGeom.textColor || theme.textColor;
          const mrAccentColor = mrGeom.accentColor || theme.accentColor;
          const mrBorderColor = mrGeom.borderColor || mrAccentColor;
          const mrLogoSrc = resolveAssetUrl(organization?.logo_url || tournament?.logo_url || tournament?.org_logo_url);
          const gameLabel = formatGameNumberLabel(tournament, matchLabel);
          const mapLabel = resolveMapNameLabel(tournament);

          return (
            <div
              className={`ov-widget ${editable ? 'is-editable' : ''} ${selectedId === 'matchRibbon' ? 'is-selected' : ''} ${editable && isElementOutOfBounds('matchRibbon', mrGeom) ? 'is-out-of-bounds' : ''}`}
              style={{
                left: `${mrGeom.x}px`,
                top: `${mrGeom.y}px`,
                transform: getAnchorTransform(mrGeom.anchor, mrGeom.scale || 1, 'bottom-right'),
              }}
              onPointerDown={(e) =>
                handlePointerDown(e, 'widget', 'matchRibbon', mrGeom.x, mrGeom.y)
              }
            >
              <div
                className={`ov-match-rect match-ribbon-widget ${isMatchRibbonVisible ? 'hud-visible' : 'hud-hidden'}`}
                style={{
                  width: `${mrWidth}px`,
                  height: `${mrHeight}px`,
                  padding: `${mrPadding}px`,
                  gap: `${mrGap}px`,
                  backgroundColor: mrBgHex,
                  borderColor: mrBorderColor,
                  '--mr-accent': mrAccentColor,
                }}
              >
                <span className="ov-mr-corner-tr" aria-hidden="true" />

                <div className="ov-mr-logo-bay">
                  <div
                    className="ov-mr-logo-zone"
                    style={{
                      width: `${mrLogoSize}px`,
                      height: `${mrLogoSize}px`,
                    }}
                  >
                    {mrLogoSrc && !mrLogoFailed ? (
                      <img
                        src={mrLogoSrc}
                        alt={organization?.org_name || 'Broadcast Logo'}
                        className="ov-mr-logo-img"
                        onError={() => setMrLogoFailed(true)}
                        draggable={false}
                      />
                    ) : (
                      <div className="ov-mr-logo-fallback" aria-hidden="true">
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke={mrAccentColor}
                          strokeWidth="1.8"
                          width={Math.round(mrLogoSize * 0.72)}
                          height={Math.round(mrLogoSize * 0.72)}
                        >
                          <path
                            d="M12 2L4 5.5v5.8c0 4.9 3.4 9.5 8 10.7 4.6-1.2 8-5.8 8-10.7V5.5L12 2z"
                            fill="rgba(255,255,255,0.08)"
                          />
                          <path d="M9 12l2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </div>
                    )}
                  </div>
                </div>

                <div className="ov-mr-divider" aria-hidden="true">
                  <span className="ov-mr-divider-pip" />
                </div>

                <div className="ov-mr-info-zone">
                  <div className="ov-mr-game-row">
                    <div
                      className="ov-mr-game-line"
                      style={{
                        fontSize: `${mrGameFont}px`,
                        color: mrAccentColor,
                      }}
                    >
                      {gameLabel}
                    </div>
                    <div className="ov-mr-telemetry-bars" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </div>
                  </div>
                  <div className="ov-mr-hrule" aria-hidden="true" />
                  <div className="ov-mr-map-pill" title={mapLabel}>
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke={mrAccentColor}
                      strokeWidth="2.3"
                      className="ov-mr-map-pin"
                      aria-hidden="true"
                    >
                      <path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z" />
                      <circle cx="12" cy="11" r="2.2" />
                    </svg>
                    <div
                      className="ov-mr-map-line"
                      style={{
                        fontSize: `${mrMapFont}px`,
                        color: mrTextColor,
                      }}
                    >
                      {mapLabel}
                    </div>
                  </div>
                </div>
              </div>
              {editable && selectedId === 'matchRibbon' && (
                <div
                  className="ov-resize-handle"
                  title="Drag to resize Match Ribbon width and height"
                  onPointerDown={(e) => handleResizePointerDown(e, 'widget', 'matchRibbon', mrGeom)}
                />
              )}
            </div>
          );
        })()}

        {/* 6. Custom Extra Images / Graphics Layer (Per-Scene Targeting & Placement) */}
        {extraElements.map((rawEl) => {
          const el = resolveExtraGraphicForScene(rawEl, activeSceneKey);
          if (!el) return null;
          return (
            <div
              key={`${el.id}-${activeSceneKey}`}
              className={`ov-widget ov-extra-image-wrap ${editable ? 'is-editable' : ''} ${selectedId === el.id ? 'is-selected' : ''}`}
              style={{
                left: `${el.x}px`,
                top: `${el.y}px`,
                width: `${el.width}px`,
                height: el.height ? `${el.height}px` : undefined,
                zIndex: el.zIndex || 60,
                transform: getAnchorTransform(el.anchor, el.scale || 1, 'top-left'),
              }}
              onPointerDown={(e) => handlePointerDown(e, 'extra', el.id, el.x, el.y)}
            >
              <div
                className={`extra-graphic-item ${isExtraGraphicsVisible || activeSceneKey !== 'gameplay' ? 'hud-visible' : 'hud-hidden'}`}
                style={{ '--item-opacity': el.opacity ?? 1 }}
              >
                <img
                  src={resolveAssetUrl(el.url)}
                  alt={el.label || 'Custom Graphic'}
                  className="ov-extra-image"
                  draggable={false}
                />
              </div>
              {editable && selectedId === el.id && (
                <div
                  className="ov-resize-handle"
                  title="Drag to resize"
                  onPointerDown={(e) => handleResizePointerDown(e, 'extra', el.id, el)}
                />
              )}
            </div>
          );
        })}

        {/* 7. Redesigned Two-Section Team Elimination Graphic (Configurable Position & Sizing) */}
        {isElimVisible && activeElimData && (
          <div
            key={`${activeElimData.eventId || 'elim'}-${isPreviewAnimating ? 'anim' : 'static'}`}
            className={`ov-widget ov-elim-v3-widget ${editable ? 'is-editable' : ''} ${selectedId === 'eliminationBanner' ? 'is-selected' : ''} ${editable && isElementOutOfBounds('eliminationBanner', elimGeom) ? 'is-out-of-bounds' : ''}`}
            style={{
              left: `${elimGeom.x}px`,
              top: `${elimGeom.y}px`,
              width: `${Number(elimGeom.width) || 680}px`,
              transform: getAnchorTransform(elimGeom.anchor, elimGeom.scale || 1, 'top-center'),
              '--elim-duration': `${activeElimDurationMs}ms`,
            }}
            onPointerDown={(e) =>
              handlePointerDown(e, 'widget', 'eliminationBanner', elimGeom.x, elimGeom.y)
            }
          >
            <div
              className={`ov-elim-v3-stage ${!editable || isPreviewAnimating ? 'is-animated' : 'is-static-preview'}`}
              role="status"
              aria-live="polite"
            >
              {/* Upper Section: Prominent Uncropped Full Team Photograph */}
              <div
                className="ov-elim-v3-photo-zone"
                style={{
                  width: `${elimPhotoWidth}px`,
                  height: `${elimPhotoHeight}px`,
                }}
              >
                {activeElimData.teamImageUrl && !elimImgFailed ? (
                  <img
                    src={resolveAssetUrl(activeElimData.teamImageUrl)}
                    alt={activeElimData.teamName}
                    className="ov-elim-v3-photo"
                    draggable={false}
                    onError={() => setElimImgFailed(true)}
                  />
                ) : (
                  <div className="ov-elim-v3-photo-fallback">
                    {activeElimData.teamLogoUrl && !elimLogoFailed ? (
                      <img
                        src={resolveAssetUrl(activeElimData.teamLogoUrl)}
                        alt={activeElimData.teamTag || activeElimData.teamName}
                        className="ov-elim-v3-fallback-logo"
                        draggable={false}
                        onError={() => setElimLogoFailed(true)}
                      />
                    ) : (
                      <span className="ov-elim-v3-fallback-monogram">
                        {(activeElimData.teamTag || activeElimData.teamName || 'TEAM').slice(0, 4).toUpperCase()}
                      </span>
                    )}
                    <span className="ov-elim-v3-fallback-sub">SQUAD ELIMINATED</span>
                  </div>
                )}
              </div>

              {/* Lower Section: Unified Horizontal Broadcast Information Strip */}
              <div
                className="ov-elim-v3-strip"
                style={{
                  minHeight: `${elimStripHeight}px`,
                  height: `${elimStripHeight}px`,
                }}
              >
                <div className="ov-elim-v3-red-bar" />

                <div
                  className="ov-elim-v3-logo-box"
                  style={{
                    width: `${elimLogoSize}px`,
                    height: `${elimLogoSize}px`,
                  }}
                >
                  {activeElimData.teamLogoUrl && !elimLogoFailed ? (
                    <img
                      src={resolveAssetUrl(activeElimData.teamLogoUrl)}
                      alt={activeElimData.teamTag || activeElimData.teamName}
                      className="ov-elim-v3-logo"
                      draggable={false}
                      onError={() => setElimLogoFailed(true)}
                    />
                  ) : (
                    <span className="ov-elim-v3-logo-fallback">
                      {(activeElimData.teamTag || activeElimData.teamName || 'TM').slice(0, 4).toUpperCase()}
                    </span>
                  )}
                </div>

                <div className="ov-elim-v3-identity">
                  <div
                    className="ov-elim-v3-team-name"
                    style={{ fontSize: `${elimTextSize}px` }}
                  >
                    {activeElimData.teamName || 'UNKNOWN SQUAD'}
                  </div>
                  <div className="ov-elim-v3-label-row">
                    <span className="ov-elim-v3-badge">TEAM ELIMINATED</span>
                  </div>
                </div>

                <div className="ov-elim-v3-stats">
                  <div className="ov-elim-v3-stat-col">
                    <span className="ov-elim-v3-stat-lbl">ELIMS</span>
                    <span
                      className="ov-elim-v3-stat-val"
                      style={{ fontSize: `${Math.max(16, Math.round(elimTextSize * 1.05))}px` }}
                    >
                      {activeElimData.kills ?? 0}
                    </span>
                  </div>
                  <div className="ov-elim-v3-stat-div" />
                  <div className="ov-elim-v3-stat-col is-rank">
                    <span className="ov-elim-v3-stat-lbl">PLACE</span>
                    <span
                      className="ov-elim-v3-rank-val"
                      style={{ fontSize: `${Math.max(18, Math.round(elimTextSize * 1.18))}px` }}
                    >
                      #{activeElimData.rank || '-'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {editable && selectedId === 'eliminationBanner' && (
              <div
                className="ov-resize-handle"
                title="Drag to resize elimination graphic"
                onPointerDown={(e) =>
                  handleResizePointerDown(e, 'widget', 'eliminationBanner', elimGeom)
                }
              />
            )}
          </div>
        )}

        {/* 7B. Dynamic New Kill Leader Rectangular Graphic (STRICTLY Team Logo + "NEW KILL LEADER" Only) */}
        {isNewKillLeaderVisible && activeKillLeaderData && (
          <div
            key={`${activeKillLeaderData.eventId || 'kl'}-${isNewKillLeaderPreviewAnimating ? 'anim' : 'static'}`}
            className={`ov-widget ov-kl-widget ${editable ? 'is-editable' : ''} ${selectedId === 'newKillLeader' ? 'is-selected' : ''} ${editable && isElementOutOfBounds('newKillLeader', klGeom) ? 'is-out-of-bounds' : ''}`}
            style={{
              left: `${klGeom.x}px`,
              top: `${klGeom.y}px`,
              width: `${klWidth}px`,
              height: `${klHeight}px`,
              transform: getAnchorTransform(klGeom.anchor, klGeom.scale || 1, 'top-center'),
              '--kl-duration': `${klDurationMs}ms`,
              '--kl-accent': klAccentColor,
            }}
            onPointerDown={(e) =>
              handlePointerDown(e, 'widget', 'newKillLeader', klGeom.x, klGeom.y)
            }
          >
            <div
              className={`ov-kl-stage ${!editable || isNewKillLeaderPreviewAnimating ? 'is-animated' : 'is-static-preview'}`}
              style={{
                backgroundColor: klBgColor,
                borderColor: klAccentColor,
              }}
              role="status"
              aria-live="polite"
            >
              <div
                className="ov-kl-accent-bar"
                style={{ backgroundColor: klAccentColor }}
              />
              <div
                className="ov-kl-gold-sweep"
                style={{ backgroundColor: klAccentColor }}
                aria-hidden="true"
              />

              <div
                className="ov-kl-logo-box"
                style={{
                  width: `${klLogoSize}px`,
                  height: `${klLogoSize}px`,
                  borderColor: klAccentColor,
                }}
              >
                {activeKillLeaderData.teamLogoUrl && !klLogoFailed ? (
                  <img
                    src={resolveAssetUrl(activeKillLeaderData.teamLogoUrl)}
                    alt="Kill Leader Logo"
                    className="ov-kl-logo"
                    draggable={false}
                    onError={() => setKlLogoFailed(true)}
                  />
                ) : (
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke={klAccentColor}
                    strokeWidth="1.9"
                    className="ov-kl-fallback-emblem"
                    aria-hidden="true"
                  >
                    <path d="M12 2L4 5.5v6c0 5.25 3.4 9.75 8 11 4.6-1.25 8-5.75 8-11v-6L12 2z" />
                  </svg>
                )}
              </div>

              <div className="ov-kl-text-box">
                <span
                  className="ov-kl-label"
                  style={{
                    fontSize: `${klFontSize}px`,
                    color: klTextColor,
                  }}
                >
                  NEW KILL LEADER
                </span>
              </div>
            </div>

            {editable && selectedId === 'newKillLeader' && (
              <div
                className="ov-resize-handle"
                title="Drag to resize New Kill Leader box"
                onPointerDown={(e) =>
                  handleResizePointerDown(e, 'widget', 'newKillLeader', klGeom)
                }
              />
            )}
          </div>
        )}

        {/* 8. Full-Screen Opaque Blackout Backdrop */}
        {showBlackBackdrop && !editable && (
          <div className="ov-match-end-blackout" aria-hidden="true" />
        )}

        {/* 9. Victory & Champion Rush Championship Reveal (Solid Theme Canvas) */}
        {activeVictoryBanner && (
          <div
            key={activeVictoryBanner.eventId || activeVictoryBanner.id || 'winner'}
            className={`ov-champion-stage ${
              activeVictoryBanner.isTournamentChampion
                ? 'is-champion-rush-win'
                : (activeVictoryBanner.gameName || tournament?.game_name) === 'Free Fire'
                  ? 'is-ff-booyah'
                  : 'is-bgmi-wwcd'
            }`}
            style={{
              backgroundColor: activeVictoryBanner.isTournamentChampion
                ? mixHex('#facc15', theme.bgColor, 0.1)
                : theme.bgColor,
            }}
            role="status"
            aria-live="polite"
          >
            <BroadcastBackground
              style={bgCfg.style === 'minimal-broadcast' ? 'minimal-broadcast' : 'championship-arena'}
              intensity={bgCfg.intensity}
              lowMotion={bgCfg.lowMotion}
              accentColor={activeVictoryBanner.isTournamentChampion ? '#facc15' : theme.accentColor}
              active
            />
            <div className="ov-champ-victory-bg" aria-hidden="true">
              {activeVictoryBanner.isTournamentChampion ? (
                <div className="ov-champ-victory-text ov-champ-vt-cr">
                  <span>CHAMPION RUSH</span>
                </div>
              ) : (activeVictoryBanner.gameName || tournament?.game_name) === 'Free Fire' ? (
                <div className="ov-champ-victory-text ov-champ-vt-ff">BOOYAH!</div>
              ) : (activeVictoryBanner.gameName || tournament?.game_name) === 'ScarFall' ? (
                <div className="ov-champ-victory-text ov-champ-vt-bgmi">
                  <span>SCARFALL</span>
                  <span>VICTORY</span>
                </div>
              ) : (
                <div className="ov-champ-victory-text ov-champ-vt-bgmi">
                  <span>WINNER WINNER</span>
                  <span>CHICKEN DINNER</span>
                </div>
              )}
            </div>

            <div className="ov-champ-v2-card">
              {activeVictoryBanner.isTournamentChampion ? (
                <>
                  <div className="ov-champ-cr-crown-row">
                    <CrownIcon size={58} />
                  </div>
                  <div className="ov-champ-cr-heading">CHAMPION RUSH</div>
                  <div className="ov-champ-ribbon is-cr-ribbon">
                    <span>&#9733; TOURNAMENT CHAMPION &#9733;</span>
                  </div>
                  <div className="ov-champ-cr-tourney">
                    {activeVictoryBanner.tournamentName || tournament?.tournament_name || 'TOURNAMENT'}
                  </div>
                </>
              ) : (
                <>
                  <div className="ov-champ-v2-heading">
                    {getGameConfig(activeVictoryBanner.gameName || tournament?.game_name).victoryTitle}
                  </div>
                  <div className="ov-champ-ribbon">
                    <span>
                      &#9733; MATCH {activeVictoryBanner.matchNumber || tournament?.current_match_number || 1} CHAMPION &#9733;
                    </span>
                  </div>
                </>
              )}

              <div className="ov-champ-v2-showcase">
                {activeVictoryBanner.team_image_url && (
                  <div className="ov-champ-v2-photo-frame">
                    <img
                      src={resolveAssetUrl(activeVictoryBanner.team_image_url)}
                      alt={activeVictoryBanner.team_name}
                      className="ov-champ-v2-photo"
                    />
                  </div>
                )}

                <div className="ov-champ-v2-identity">
                  <div className="ov-champ-v2-logo-wrap">
                    {activeVictoryBanner.team_logo_url ? (
                      <img
                        src={resolveAssetUrl(activeVictoryBanner.team_logo_url)}
                        alt={activeVictoryBanner.team_tag || activeVictoryBanner.team_name}
                        className="ov-champ-v2-logo"
                      />
                    ) : (
                      <span className="ov-champ-logo-monogram">
                        {(activeVictoryBanner.team_tag || activeVictoryBanner.team_name || 'WIN').slice(0, 4).toUpperCase()}
                      </span>
                    )}
                  </div>

                  <div className="ov-champ-team-name">
                    {activeVictoryBanner.team_name || activeVictoryBanner.team_tag}
                  </div>

                  <div className="ov-champ-v2-stats-row">
                    {activeVictoryBanner.isTournamentChampion ? (
                      <div className="ov-champ-v2-stat-pill is-gold">
                        <span className="lbl">FINAL CUMULATIVE POINTS</span>
                        <span className="val">
                          {activeVictoryBanner.finalCumulativePoints ?? activeVictoryBanner.totalPoints ?? 0} PTS
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className="ov-champ-v2-stat-pill">
                          <span className="lbl">MATCH KILLS</span>
                          <span className="val">{activeVictoryBanner.matchKills ?? activeVictoryBanner.kills ?? 0}</span>
                        </div>
                        <div className="ov-champ-v2-stat-pill is-gold">
                          <span className="lbl">MATCH POINTS</span>
                          <span className="val">
                            {activeVictoryBanner.matchTotalPoints ?? activeVictoryBanner.totalPoints ?? 0} PTS
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 10. Full-Screen Cinematic Map Introduction (Solid Theme Architecture) */}
        {activeMapIntroData && (() => {
          const miGeom = geometry.mapIntro;
          const resolvedIntroMap = resolveMapEntry(
            activeMapIntroData.gameName || tournament?.game_name,
            activeMapIntroData.mapName || activeMapIntroData.mapId || tournament?.current_map_name
          );
          const miImageUrl =
            activeMapIntroData.mapImageUrl !== undefined
              ? activeMapIntroData.mapImageUrl
              : resolvedIntroMap.imageUrl;
          const miMapName = (activeMapIntroData.mapName || resolvedIntroMap.name || 'ERANGEL').toUpperCase();
          const miMatchNum = Number(activeMapIntroData.matchNumber || tournament?.current_match_number) || 1;
          const miGameName = (activeMapIntroData.gameName || tournament?.game_name || 'BGMI').toUpperCase();
          const miLogoSrc = resolveAssetUrl(
            activeMapIntroData.orgLogoUrl || organization?.logo_url || tournament?.logo_url || tournament?.org_logo_url
          );
          const miBgColor = miGeom.bgColor || theme.bgColor;
          const miAccent = miGeom.accentColor || theme.accentColor;
          const miDurationMs = Math.max(2000, Math.min(10000, Number(activeMapIntroData.durationMs || miGeom.durationMs) || 4500));
          const miEntrance = miGeom.entranceStyle || 'cinematic-zoom';
          const miImgW = Math.max(320, Math.min(1680, Number(miGeom.mapImageWidth) || 880));
          const miImgH = Math.max(220, Math.min(880, Number(miGeom.mapImageHeight) || 560));
          const miImgX = Number.isFinite(Number(miGeom.mapImageX)) ? Number(miGeom.mapImageX) : 960;
          const miImgY = Number.isFinite(Number(miGeom.mapImageY)) ? Number(miGeom.mapImageY) : 455;
          const miNameX = Number.isFinite(Number(miGeom.mapNameX)) ? Number(miGeom.mapNameX) : 960;
          const miNameY = Number.isFinite(Number(miGeom.mapNameY)) ? Number(miGeom.mapNameY) : 830;
          const miNameSize = Math.max(28, Math.min(140, Number(miGeom.mapNameFontSize) || 74));
          const miNameColor = miGeom.mapNameColor || theme.textColor;
          const miMatchSize = Math.max(14, Math.min(54, Number(miGeom.matchNumberFontSize) || 26));
          const miMatchColor = miGeom.matchNumberColor || miAccent;
          const isAnim = !editable || isMapIntroPreviewAnimating;

          return (
            <div
              key={`${activeMapIntroData.eventId || resolvedIntroMap.id}-${isAnim ? 'anim' : 'static'}`}
              className={`ov-map-intro-stage ${isAnim ? 'is-animated' : 'is-static-preview'} style-${miEntrance}`}
              style={{
                '--mi-duration': `${miDurationMs}ms`,
                '--mi-accent': miAccent,
                backgroundColor: miBgColor,
              }}
              role="status"
              aria-live="polite"
            >
              <BroadcastBackground
                style={bgCfg.style}
                intensity={bgCfg.intensity}
                lowMotion={bgCfg.lowMotion}
                accentColor={miAccent}
                active
              />

              {(miGeom.showLogo !== false || miGeom.showGameName !== false) && (
                <div className="ov-mi-brand-bar" style={{ borderColor: miAccent }}>
                  {miGeom.showLogo !== false && miLogoSrc && !miLogoFailed && (
                    <img
                      src={miLogoSrc}
                      alt="Broadcast Logo"
                      className="ov-mi-brand-logo"
                      draggable={false}
                      onError={() => setMiLogoFailed(true)}
                    />
                  )}
                  {miGeom.showGameName !== false && (
                    <span className="ov-mi-brand-game">{miGameName}</span>
                  )}
                </div>
              )}

              {/* Map Visual Container — solid themed bezel + strict object-fit: contain (never cropped/recolored) */}
              <div
                className="ov-mi-map-frame"
                style={{
                  left: `${miImgX}px`,
                  top: `${miImgY}px`,
                  width: `${miImgW}px`,
                  height: `${miImgH}px`,
                  borderColor: miAccent,
                }}
              >
                <span className="ov-mi-frame-corner is-tl" style={{ borderColor: miAccent }} aria-hidden="true" />
                <span className="ov-mi-frame-corner is-tr" style={{ borderColor: miAccent }} aria-hidden="true" />
                <span className="ov-mi-frame-corner is-bl" style={{ borderColor: miAccent }} aria-hidden="true" />
                <span className="ov-mi-frame-corner is-br" style={{ borderColor: miAccent }} aria-hidden="true" />
                {miImageUrl && !miImgFailed ? (
                  <img
                    src={miImageUrl}
                    alt={`${resolvedIntroMap.name} Map`}
                    className="ov-mi-map-img"
                    draggable={false}
                    onError={() => setMiImgFailed(true)}
                  />
                ) : (
                  <div className="ov-mi-map-fallback" style={{ borderColor: miAccent }}>
                    <span className="ov-mi-fallback-tag">OFFICIAL ARENA MAP</span>
                    <span className="ov-mi-fallback-title">{miMapName}</span>
                    <span className="ov-mi-fallback-sub">{miGameName}</span>
                  </div>
                )}
              </div>

              {/* Map Name + Match Number Reveal Block */}
              <div
                className="ov-mi-title-block"
                style={{
                  left: `${miNameX}px`,
                  top: `${miNameY}px`,
                }}
              >
                {miGeom.showMatchNumber !== false && (
                  <div
                    className="ov-mi-match-label"
                    style={{
                      fontSize: `${miMatchSize}px`,
                      color: miMatchColor,
                    }}
                  >
                    GAME {String(miMatchNum).padStart(2, '0')}
                    {miGeom.showGameName !== false ? ` • ${miGameName}` : ''}
                  </div>
                )}
                <div
                  className="ov-mi-map-name"
                  style={{
                    fontSize: `${miNameSize}px`,
                    color: miNameColor,
                  }}
                >
                  {miMapName}
                </div>
                <div className="ov-mi-accent-rule" style={{ backgroundColor: miAccent }} />
              </div>
            </div>
          );
        })()}

        {/* 11. Post-Match Top 3 Teams Presentation (Shared Renderer: OBS + ControlPanel + TemplateBuilder) */}
        {activeWinnerStatsData && (() => {
          const wsGeom = geometry.winnerStats;
          const wsBgColor = wsGeom.bgColor || theme.bgColor;
          const wsAccent = wsGeom.accentColor || theme.accentColor;
          const wsWidth = Math.max(820, Math.min(1760, Number(wsGeom.width) || 1440));
          const wsScale = Number(wsGeom.scale) || 1;
          const wsPhotoW = Math.max(200, Math.min(620, Number(wsGeom.photoWidth) || 360));
          const wsPhotoH = Math.max(120, Math.min(360, Number(wsGeom.photoHeight) || 220));
          const wsLogoSize = Math.max(36, Math.min(120, Number(wsGeom.logoSize) || 64));
          const wsNameFont = Math.max(18, Math.min(54, Number(wsGeom.teamNameFontSize) || 32));
          const wsNameColor = wsGeom.teamNameColor || theme.textColor;
          const wsKillFont = Math.max(24, Math.min(72, Number(wsGeom.killFontSize) || 44));
          const wsDurationMs = Math.max(5500, Math.min(12000, Number(activeWinnerStatsData.durationMs || wsGeom.durationMs) || 6000));
          const wsX = Number.isFinite(Number(wsGeom.x)) ? Number(wsGeom.x) : 960;
          const wsY = Number.isFinite(Number(wsGeom.y)) ? Number(wsGeom.y) : 540;
          const wsAnchor = wsGeom.anchor || 'center';
          const isAnim = !editable || isWinnerStatsPreviewAnimating;

          const gameIsFF = (activeWinnerStatsData.gameName || tournament?.game_name) === 'Free Fire';
          const matchNum = Number(activeWinnerStatsData.matchNumber || tournament?.current_match_number) || 1;
          const winTag = getGameConfig(activeWinnerStatsData.gameName || tournament?.game_name).victoryShort;
          const killPointValue = Number.isFinite(Number(tournament?.kill_point_value))
            ? Number(tournament.kill_point_value)
            : 1;

          // Build authoritative Top 3 current-match teams (never cumulative ranking, never fabricated)
          const rawTop3 =
            Array.isArray(activeWinnerStatsData.top3Teams) && activeWinnerStatsData.top3Teams.length > 0
              ? activeWinnerStatsData.top3Teams
              : [
                  {
                    team_id: activeWinnerStatsData.id || activeWinnerStatsData.team_id || 1,
                    team_name: activeWinnerStatsData.team_name || activeWinnerStatsData.team_tag || 'WINNER',
                    team_tag: activeWinnerStatsData.team_tag || 'WIN',
                    team_logo_url: activeWinnerStatsData.team_logo_url || null,
                    team_image_url: activeWinnerStatsData.team_image_url || null,
                    placement_rank: Number(activeWinnerStatsData.placement_rank) || 1,
                    matchKills: Number(activeWinnerStatsData.matchKills ?? activeWinnerStatsData.kills ?? 0),
                    matchPlacementPoints: Number(activeWinnerStatsData.matchPlacementPoints ?? 0),
                    matchTotalPoints: Number(
                      activeWinnerStatsData.matchTotalPoints ??
                        ((Number(activeWinnerStatsData.matchPlacementPoints) || 0) +
                          (Number(activeWinnerStatsData.matchKills ?? activeWinnerStatsData.kills ?? 0) * killPointValue))
                    ),
                  },
                ];

          const sortedTop3 = [...rawTop3]
            .sort((a, b) => (Number(a.placement_rank) || 99) - (Number(b.placement_rank) || 99))
            .slice(0, 3);

          // Podium arrangement: 3 teams => [#2 left, #1 center elevated, #3 right]; 2 teams => [#1, #2]; 1 team => [#1]
          const podiumList =
            sortedTop3.length === 3
              ? [sortedTop3[1], sortedTop3[0], sortedTop3[2]]
              : sortedTop3;

          const anyPhoto = podiumList.some((pt) => wsGeom.showPhoto !== false && pt?.team_image_url);

          return (
            <div
              key={`${activeWinnerStatsData.winnerStatsEventId || activeWinnerStatsData.eventId || 'ws'}-${isAnim ? 'anim' : 'static'}`}
              className={`ov-winner-stats-stage ov-top3-stage ${isAnim ? 'is-animated' : 'is-static-preview'} ${anyPhoto ? 'has-photo' : 'is-compact'} count-${podiumList.length}`}
              style={{
                '--ws-duration': `${wsDurationMs}ms`,
                '--ws-accent': wsAccent,
                backgroundColor: wsBgColor,
              }}
              role="status"
              aria-live="polite"
            >
              <BroadcastBackground
                style={bgCfg.style}
                intensity={bgCfg.intensity}
                lowMotion={bgCfg.lowMotion}
                accentColor={wsAccent}
                active
              />

              <div
                className="ov-top3-container"
                style={{
                  left: `${wsX}px`,
                  top: `${wsY}px`,
                  width: `${wsWidth}px`,
                  transform: getAnchorTransform(wsAnchor, wsScale, 'center'),
                }}
              >
                <div className="ov-top3-header">
                  <div className="ov-top3-kicker" style={{ color: wsAccent }}>
                    {tournament?.tournament_name || 'CHAMPIONSHIP'} • MATCH {String(matchNum).padStart(2, '0')}
                    {tournament?.current_map_name ? ` • ${String(tournament.current_map_name).toUpperCase()}` : ''}
                  </div>
                  <div className="ov-top3-title" style={{ color: theme.textColor }}>
                    TOP {podiumList.length} TEAMS PERFORMANCE
                  </div>
                </div>

                <div className={`ov-top3-grid is-cols-${podiumList.length}`}>
                  {podiumList.map((pt, idx) => {
                    const rankNum = Number(pt.placement_rank) || idx + 1;
                    const isFirst = rankNum === 1;
                    const teamName = pt.team_name || pt.team_tag || `TEAM #${rankNum}`;
                    const teamTag = (pt.team_tag || teamName.slice(0, 4)).toUpperCase();
                    const logoSrc = wsGeom.showLogo !== false && pt.team_logo_url ? resolveAssetUrl(pt.team_logo_url) : null;
                    const photoSrc = wsGeom.showPhoto !== false && pt.team_image_url ? resolveAssetUrl(pt.team_image_url) : null;
                    const matchKills = Number(pt.matchKills ?? pt.kills ?? 0);
                    const matchPlacePts = Number(pt.matchPlacementPoints ?? 0);
                    const matchTotalPts = Number(pt.matchTotalPoints ?? (matchPlacePts + matchKills * killPointValue));

                    return (
                      <div
                        key={pt.team_id || `${rankNum}-${idx}`}
                        className={`ov-top3-card ${isFirst ? 'is-rank-1' : `is-rank-${rankNum}`} ${photoSrc ? 'has-team-photo' : 'is-no-photo'}`}
                        style={{
                          borderColor: isFirst ? wsAccent : theme.borderColor,
                        }}
                      >
                        <div
                          className="ov-top3-card-topbar"
                          style={{ backgroundColor: isFirst ? wsAccent : theme.borderColor }}
                        >
                          <span
                            className="ov-top3-rank-badge"
                            style={{
                              backgroundColor: isFirst ? wsAccent : theme.secondaryColor,
                              color: isFirst ? theme.accentTextColor : theme.textColor,
                            }}
                          >
                            #{rankNum} {isFirst ? `• ${winTag}` : 'PLACE'}
                          </span>
                          {isFirst && activeWinnerStatsData.isTournamentChampion && (
                            <span className="ov-top3-cr-pill">TOURNAMENT CHAMPION</span>
                          )}
                        </div>

                        {photoSrc ? (
                          <div
                            className="ov-top3-photo-zone"
                            style={{
                              height: `${isFirst ? Math.round(wsPhotoH * 1.12) : wsPhotoH}px`,
                              maxWidth: `${wsPhotoW + (isFirst ? 60 : 0)}px`,
                            }}
                          >
                            <img
                              src={photoSrc}
                              alt={teamName}
                              className="ov-top3-photo ov-ws-photo"
                              draggable={false}
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                            />
                          </div>
                        ) : null}

                        <div className="ov-top3-identity">
                          {wsGeom.showLogo !== false && (
                            <div
                              className="ov-top3-logo-box"
                              style={{
                                width: `${isFirst ? Math.round(wsLogoSize * 1.1) : wsLogoSize}px`,
                                height: `${isFirst ? Math.round(wsLogoSize * 1.1) : wsLogoSize}px`,
                                borderColor: isFirst ? wsAccent : theme.borderColor,
                              }}
                            >
                              {logoSrc ? (
                                <img
                                  src={logoSrc}
                                  alt={teamTag}
                                  className="ov-top3-logo ov-ws-logo"
                                  draggable={false}
                                  onError={(e) => {
                                    e.currentTarget.style.display = 'none';
                                  }}
                                />
                              ) : (
                                <span className="ov-ws-logo-monogram">{teamTag.slice(0, 4)}</span>
                              )}
                            </div>
                          )}
                          <div className="ov-top3-name-wrap">
                            <div className="ov-top3-tag" style={{ color: wsAccent }}>
                              {teamTag}
                            </div>
                            <div
                              className="ov-top3-team-name"
                              style={{
                                fontSize: `${isFirst ? Math.min(48, Math.round(wsNameFont * 1.08)) : wsNameFont}px`,
                                color: wsNameColor,
                              }}
                            >
                              {teamName}
                            </div>
                          </div>
                        </div>

                        <div className="ov-top3-stats-row">
                          <div className="ov-top3-stat is-primary">
                            <span className="ov-top3-stat-lbl">ELIMS</span>
                            <span
                              className="ov-top3-stat-val"
                              style={{ fontSize: `${isFirst ? Math.round(wsKillFont * 1.05) : wsKillFont}px` }}
                            >
                              {matchKills}
                            </span>
                          </div>

                          {wsGeom.showPlacementPoints !== false && (
                            <div className="ov-top3-stat">
                              <span className="ov-top3-stat-lbl">PLACE PTS</span>
                              <span
                                className="ov-top3-stat-val"
                                style={{ fontSize: `${Math.max(22, Math.round(wsKillFont * 0.85))}px` }}
                              >
                                {matchPlacePts}
                              </span>
                            </div>
                          )}

                          {wsGeom.showMatchPoints !== false && (
                            <div className="ov-top3-stat is-total" style={{ borderColor: wsAccent }}>
                              <span className="ov-top3-stat-lbl">MATCH PTS</span>
                              <span
                                className="ov-top3-stat-val"
                                style={{ fontSize: `${isFirst ? Math.round(wsKillFont * 1.08) : wsKillFont}px`, color: wsAccent }}
                              >
                                {matchTotalPts}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })()}

        {/* 11. Full-Screen Team Logo Introduction (Solid Theme Architecture) */}
        {activeTeamLogoIntroData && (() => {
          const rawRoster = Array.isArray(activeTeamLogoIntroData.teams) && activeTeamLogoIntroData.teams.length > 0
            ? activeTeamLogoIntroData.teams
            : teams;
          const roster = [...rawRoster].sort(
            (a, b) => (Number(a.slot_number) || 999) - (Number(b.slot_number) || 999)
          );
          const count = roster.length;
          const cols =
            count <= 4 ? 2 :
            count <= 6 ? 3 :
            count <= 8 ? 4 :
            count <= 9 ? 3 :
            count <= 16 ? 4 : 5;
          const rows = Math.max(1, Math.ceil(count / cols));
          const gameDisplay =
            (activeTeamLogoIntroData.gameName || tournament?.game_name) === 'Free Fire'
              ? 'FREE FIRE MAX'
              : (activeTeamLogoIntroData.gameName || tournament?.game_name || 'BGMI').toUpperCase();
          const tliLogoSrc = resolveAssetUrl(
            activeTeamLogoIntroData.orgLogoUrl || organization?.logo_url || tournament?.logo_url || tournament?.org_logo_url
          );
          const isAnim = !editable || isTeamLogoIntroPreviewAnimating;

          return (
            <div
              key={`${activeTeamLogoIntroData.eventId || 'tli'}-${isAnim ? 'anim' : 'static'}`}
              className={`ov-team-logo-intro-stage ${isAnim ? 'is-animated' : 'is-static-preview'}`}
              style={{
                backgroundColor: theme.bgColor,
                '--ti-accent': theme.accentColor,
              }}
              role="status"
              aria-live="polite"
            >
              <BroadcastBackground
                style={bgCfg.style}
                intensity={bgCfg.intensity}
                lowMotion={bgCfg.lowMotion}
                accentColor={theme.accentColor}
                active
              />

              <div className="ov-ti-shell">
                <header className="ov-ti-header" style={{ borderColor: theme.borderColor }}>
                  <div className="ov-ti-header-left">
                    {tliLogoSrc && (
                      <img
                        src={tliLogoSrc}
                        alt="Tournament Logo"
                        className="ov-ti-org-logo"
                        draggable={false}
                        onError={(e) => { e.currentTarget.style.display = 'none'; }}
                      />
                    )}
                    <div className="ov-ti-title-wrap">
                      <span className="ov-ti-kicker" style={{ color: theme.accentColor }}>
                        {activeTeamLogoIntroData.tournamentName || tournament?.tournament_name || 'CHAMPIONSHIP'} • {gameDisplay}
                      </span>
                      <h2 className="ov-ti-heading">PARTICIPATING TEAMS</h2>
                    </div>
                  </div>
                  <div className="ov-ti-count-badge" style={{ borderColor: theme.accentColor, color: theme.accentColor }}>
                    {count} TEAMS
                  </div>
                </header>

                <div
                  className={`ov-tli-grid cols-${cols} rows-${rows}`}
                  style={{
                    gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                    gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
                  }}
                >
                  {roster.map((team, idx) => {
                    const logoUrl = resolveAssetUrl(team.team_logo_url);
                    const teamName = team.team_name || team.team_tag || `Team ${idx + 1}`;
                    const initials = (team.team_tag || teamName).slice(0, 3).toUpperCase();
                    return (
                      <div
                        key={team.id || team.slot_number || idx}
                        className="ov-tli-card"
                        style={{
                          '--ti-idx': idx,
                          backgroundColor: theme.panelColor,
                          borderColor: theme.borderColor,
                        }}
                      >
                        <span className="ov-tli-accent-bar" style={{ backgroundColor: theme.accentColor }} aria-hidden="true" />
                        <div className="ov-tli-logo-box">
                          {logoUrl ? (
                            <img
                              src={logoUrl}
                              alt={teamName}
                              className="ov-tli-logo-img"
                              draggable={false}
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                                const fb = e.currentTarget.nextElementSibling;
                                if (fb) fb.style.display = 'flex';
                              }}
                            />
                          ) : null}
                          <div
                            className="ov-tli-logo-fallback"
                            style={{
                              display: logoUrl ? 'none' : 'flex',
                              borderColor: theme.accentColor,
                              color: theme.accentColor,
                            }}
                          >
                            {initials}
                          </div>
                        </div>
                        <div className="ov-tli-name" title={teamName}>
                          {teamName}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })()}

        {/* 12. Full-Screen Team Image Introduction with 6-Team Pagination (Solid Theme Architecture) */}
        {activeTeamImageIntroData && (() => {
          const rawRoster = Array.isArray(activeTeamImageIntroData.teams) && activeTeamImageIntroData.teams.length > 0
            ? activeTeamImageIntroData.teams
            : teams;
          const roster = [...rawRoster].sort(
            (a, b) => (Number(a.slot_number) || 999) - (Number(b.slot_number) || 999)
          );
          const totalPages = Math.max(1, Math.ceil(roster.length / 6));
          const rawPageIdx = editable && !isLiveObs ? previewTeamImagePageIndex : teamImageIntroPageIndex;
          const safePageIdx = Math.max(0, Math.min(totalPages - 1, Number(rawPageIdx) || 0));
          const pageTeams = roster.slice(safePageIdx * 6, safePageIdx * 6 + 6);
          const pageCount = pageTeams.length;
          const pageLayoutClass =
            pageCount === 1 ? 'count-1' :
            pageCount === 2 ? 'count-2' :
            pageCount === 3 ? 'count-3' :
            pageCount === 4 ? 'count-4' : 'count-6';
          const gameDisplay =
            (activeTeamImageIntroData.gameName || tournament?.game_name) === 'Free Fire'
              ? 'FREE FIRE MAX'
              : (activeTeamImageIntroData.gameName || tournament?.game_name || 'BGMI').toUpperCase();
          const tiiLogoSrc = resolveAssetUrl(
            activeTeamImageIntroData.orgLogoUrl || organization?.logo_url || tournament?.logo_url || tournament?.org_logo_url
          );
          const isAnim = !editable || isTeamImageIntroPreviewAnimating;

          return (
            <div
              key={`${activeTeamImageIntroData.eventId || 'tii'}-p${safePageIdx}-${isAnim ? 'anim' : 'static'}`}
              className={`ov-team-image-intro-stage ${isAnim ? 'is-animated' : 'is-static-preview'}`}
              style={{
                backgroundColor: theme.bgColor,
                '--ti-accent': theme.accentColor,
              }}
              role="status"
              aria-live="polite"
            >
              <BroadcastBackground
                style={bgCfg.style}
                intensity={bgCfg.intensity}
                lowMotion={bgCfg.lowMotion}
                accentColor={theme.accentColor}
                active
              />

              <div className="ov-ti-shell">
                <header className="ov-ti-header" style={{ borderColor: theme.borderColor }}>
                  <div className="ov-ti-header-left">
                    {tiiLogoSrc && (
                      <img
                        src={tiiLogoSrc}
                        alt="Tournament Logo"
                        className="ov-ti-org-logo"
                        draggable={false}
                        onError={(e) => { e.currentTarget.style.display = 'none'; }}
                      />
                    )}
                    <div className="ov-ti-title-wrap">
                      <span className="ov-ti-kicker" style={{ color: theme.accentColor }}>
                        {activeTeamImageIntroData.tournamentName || tournament?.tournament_name || 'CHAMPIONSHIP'} • {gameDisplay}
                      </span>
                      <h2 className="ov-ti-heading">MEET THE TEAMS</h2>
                    </div>
                  </div>
                  <div className="ov-ti-count-badge" style={{ borderColor: theme.accentColor, color: theme.accentColor }}>
                    PAGE {String(safePageIdx + 1).padStart(2, '0')} / {String(totalPages).padStart(2, '0')}
                  </div>
                </header>

                <div className={`ov-tii-grid ${pageLayoutClass}`}>
                  {pageTeams.map((team, idx) => {
                    const photoUrl = resolveAssetUrl(team.team_image_url);
                    const logoUrl = resolveAssetUrl(team.team_logo_url);
                    const teamName = team.team_name || team.team_tag || `Team ${idx + 1}`;
                    const initials = (team.team_tag || teamName).slice(0, 3).toUpperCase();

                    return (
                      <div
                        key={team.id || team.slot_number || idx}
                        className={`ov-tii-card ${photoUrl ? 'has-photo' : 'no-photo'}`}
                        style={{
                          '--ti-idx': idx,
                          backgroundColor: theme.panelColor,
                          borderColor: theme.borderColor,
                        }}
                      >
                        <span className="ov-tii-top-bar" style={{ backgroundColor: theme.accentColor }} aria-hidden="true" />
                        {photoUrl ? (
                          <div className="ov-tii-photo-area" style={{ backgroundColor: theme.bgColor }}>
                            <img
                              src={photoUrl}
                              alt={teamName}
                              className="ov-tii-photo-img"
                              draggable={false}
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                                const fb = e.currentTarget.nextElementSibling;
                                if (fb) fb.style.display = 'flex';
                              }}
                            />
                            <div className="ov-tii-photo-fallback" style={{ display: 'none' }}>
                              {logoUrl ? (
                                <img src={logoUrl} alt={teamName} className="ov-tii-fallback-logo" draggable={false} />
                              ) : (
                                <span className="ov-tii-fallback-initials" style={{ color: theme.accentColor }}>{initials}</span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="ov-tii-photo-fallback is-emphasis" style={{ backgroundColor: theme.bgColor }}>
                            {logoUrl ? (
                              <img
                                src={logoUrl}
                                alt={teamName}
                                className="ov-tii-fallback-logo"
                                draggable={false}
                                onError={(e) => {
                                  e.currentTarget.style.display = 'none';
                                  const fb = e.currentTarget.nextElementSibling;
                                  if (fb) fb.style.display = 'flex';
                                }}
                              />
                            ) : null}
                            <span
                              className="ov-tii-fallback-initials"
                              style={{ display: logoUrl ? 'none' : 'flex', color: theme.accentColor }}
                            >
                              {initials}
                            </span>
                          </div>
                        )}

                        <div className="ov-tii-identity" style={{ borderTopColor: theme.borderColor }}>
                          <div className="ov-tii-logo-wrap">
                            {logoUrl ? (
                              <img
                                src={logoUrl}
                                alt={teamName}
                                className="ov-tii-logo-img"
                                draggable={false}
                                onError={(e) => {
                                  e.currentTarget.style.display = 'none';
                                  const fb = e.currentTarget.nextElementSibling;
                                  if (fb) fb.style.display = 'flex';
                                }}
                              />
                            ) : null}
                            <span
                              className="ov-tii-logo-initials"
                              style={{ display: logoUrl ? 'none' : 'flex', color: theme.accentColor }}
                            >
                              {initials}
                            </span>
                          </div>
                          <div className="ov-tii-name" title={teamName}>
                            {teamName}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
};

export default OverlayRenderer;
