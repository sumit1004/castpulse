import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { templatesApi, tournamentsApi, orgApi } from '../api/client';
import OverlayRenderer, {
  DEFAULT_LAYOUT_GEOMETRY,
  resolveKillLeaderGeometry,
  resolveMapIntroGeometry,
  resolveWinnerStatsGeometry,
  resolveAssetUrl,
  isElementOutOfBounds,
  computeLeaderboardBoundsInfo,
} from '../components/OverlayRenderer';
import { getAllCatalogMaps, getMapsForGame, resolveMapEntry } from '../utils/mapCatalog';
import { normalizeGameName } from '../utils/gameConfig';
import {
  PRO_BROADCAST_THEMES,
  resolveBroadcastTheme,
} from '../utils/broadcastTheme';
import {
  BACKGROUND_STYLES,
  EXTRA_GRAPHIC_SCENES,
  EXTRA_ANCHOR_PRESETS,
  GRAPHIC_KEYS,
  resolveGraphicsTiming,
  resolveBackgroundConfig,
} from '../utils/graphicsConfig';
import OverallStandingsBoard from '../components/OverallStandingsBoard';
import {
  BUILTIN_PREVIEW_BACKGROUNDS,
  SAMPLE_ELIMINATION_PRESETS,
} from '../utils/templatePreviewAssets';
import { computePreviewWinPrediction } from '../utils/winPredictionMath';
import {
  buildSyncedPlayerPatch,
  buildStatusesFromSampleCounts,
} from '../utils/playerStatus';
import './TemplateBuilder.css';

const DEFAULT_WP_SAMPLES = [
  {
    id: 1, team_name: 'Indian Elite', team_tag: 'IE', alive_players: 4, knocked_players: 1, kills: 11, histForm: 0.64,
    p1_status: 'ALIVE', p2_status: 'KNOCKED', p3_status: 'ALIVE', p4_status: 'ALIVE',
  },
  {
    id: 2, team_name: 'Demonsphere', team_tag: 'DS', alive_players: 3, knocked_players: 1, kills: 8, histForm: 0.58,
    p1_status: 'ALIVE', p2_status: 'KNOCKED', p3_status: 'ELIMINATED', p4_status: 'ALIVE',
  },
  {
    id: 3, team_name: 'Godlike Esports', team_tag: 'GE', alive_players: 2, knocked_players: 0, kills: 7, histForm: 0.52,
    p1_status: 'ALIVE', p2_status: 'ELIMINATED', p3_status: 'ELIMINATED', p4_status: 'ALIVE',
  },
  {
    id: 4, team_name: 'Team Soul', team_tag: 'TS', alive_players: 2, knocked_players: 1, kills: 5, histForm: 0.48,
    p1_status: 'KNOCKED', p2_status: 'ELIMINATED', p3_status: 'ALIVE', p4_status: 'ELIMINATED',
  },
];

const MOCK_TEAMS_16 = [
  { id: 1, slot_number: 1, team_name: 'Indian Elite', team_tag: 'IE', kills: 12, total_points: 118, champion_rush_qualified: true, p1_status: 'ALIVE', p2_status: 'KNOCKED', p3_status: 'ALIVE', p4_status: 'ALIVE', p1_alive: true, p2_alive: true, p2_knocked: true, p3_alive: true, p4_alive: true, is_eliminated: false },
  { id: 2, slot_number: 2, team_name: 'Demonsphere', team_tag: 'DS', kills: 10, total_points: 106, champion_rush_qualified: true, p1_status: 'ALIVE', p2_status: 'KNOCKED', p3_status: 'ELIMINATED', p4_status: 'ALIVE', p1_alive: true, p2_alive: true, p2_knocked: true, p3_alive: false, p4_alive: true, is_eliminated: false },
  { id: 3, slot_number: 3, team_name: 'Godlike Esports', team_tag: 'GE', kills: 8, total_points: 92, champion_rush_qualified: false, p1_status: 'ALIVE', p2_status: 'ELIMINATED', p3_status: 'ELIMINATED', p4_status: 'ALIVE', p1_alive: true, p2_alive: false, p3_alive: false, p4_alive: true, is_eliminated: false },
  { id: 4, slot_number: 4, team_name: 'Team Soul', team_tag: 'TS', kills: 7, total_points: 84, champion_rush_qualified: false, p1_status: 'KNOCKED', p2_status: 'ELIMINATED', p3_status: 'ALIVE', p4_status: 'ALIVE', p1_alive: true, p1_knocked: true, p2_alive: false, p3_alive: true, p4_alive: true, is_eliminated: false },
  { id: 5, slot_number: 5, team_name: 'Eternal Zone', team_tag: 'EZ', kills: 6, total_points: 75, champion_rush_qualified: false, p1_status: 'ELIMINATED', p2_status: 'KNOCKED', p3_status: 'ALIVE', p4_status: 'ELIMINATED', p1_alive: false, p2_alive: true, p2_knocked: true, p3_alive: true, p4_alive: false, is_eliminated: false },
  { id: 6, slot_number: 6, team_name: 'Night Warriors', team_tag: 'NW', kills: 5, total_points: 68, champion_rush_qualified: false, p1_alive: true, p2_alive: true, p3_alive: false, p4_alive: false, is_eliminated: false },
  { id: 7, slot_number: 7, team_name: 'Reckless Gaming', team_tag: 'RG', kills: 4, total_points: 59, champion_rush_qualified: false, p1_alive: true, p2_alive: false, p3_alive: false, p4_alive: false, is_eliminated: false },
  { id: 8, slot_number: 8, team_name: 'Apex Unit', team_tag: 'APEX', kills: 4, total_points: 53, champion_rush_qualified: false, p1_alive: true, p2_alive: true, p3_alive: true, p4_alive: true, is_eliminated: false },
  { id: 9, slot_number: 9, team_name: 'Phantom Squad', team_tag: 'PS', kills: 3, total_points: 46, champion_rush_qualified: false, p1_alive: true, p2_alive: true, p3_alive: false, p4_alive: false, is_eliminated: false },
  { id: 10, slot_number: 10, team_name: 'Solaris Crew', team_tag: 'SC', kills: 3, total_points: 41, champion_rush_qualified: false, p1_alive: true, p2_alive: false, p3_alive: false, p4_alive: false, is_eliminated: false },
  { id: 11, slot_number: 11, team_name: 'Vortex Gaming', team_tag: 'VX', kills: 2, total_points: 35, champion_rush_qualified: false, p1_alive: false, p2_alive: false, p3_alive: false, p4_alive: false, is_eliminated: true },
  { id: 12, slot_number: 12, team_name: 'Titan Force', team_tag: 'TF', kills: 2, total_points: 29, champion_rush_qualified: false, p1_alive: false, p2_alive: false, p3_alive: false, p4_alive: false, is_eliminated: true },
  { id: 13, slot_number: 13, team_name: 'Crimson Syndicate', team_tag: 'CS', kills: 1, total_points: 24, champion_rush_qualified: false, p1_alive: false, p2_alive: false, p3_alive: false, p4_alive: false, is_eliminated: true },
  { id: 14, slot_number: 14, team_name: 'Valiant Raiders', team_tag: 'VR', kills: 1, total_points: 18, champion_rush_qualified: false, p1_alive: false, p2_alive: false, p3_alive: false, p4_alive: false, is_eliminated: true },
  { id: 15, slot_number: 15, team_name: 'Omega Roster', team_tag: 'OM', kills: 0, total_points: 12, champion_rush_qualified: false, p1_alive: false, p2_alive: false, p3_alive: false, p4_alive: false, is_eliminated: true },
  { id: 16, slot_number: 16, team_name: 'Frost Legion', team_tag: 'FL', kills: 0, total_points: 6, champion_rush_qualified: false, p1_alive: false, p2_alive: false, p3_alive: false, p4_alive: false, is_eliminated: true },
];

const PRO_THEMES = PRO_BROADCAST_THEMES;

const NINE_POINTS = [
  { id: 'top-left', label: 'Top-Left', x: 28, y: 24 },
  { id: 'top-center', label: 'Top-Center', x: 960, y: 24 },
  { id: 'top-right', label: 'Top-Right', x: 1892, y: 24 },
  { id: 'middle-left', label: 'Mid-Left', x: 28, y: 540 },
  { id: 'center', label: 'Center', x: 960, y: 540 },
  { id: 'middle-right', label: 'Mid-Right', x: 1892, y: 540 },
  { id: 'bottom-left', label: 'Bot-Left', x: 28, y: 1052 },
  { id: 'bottom-center', label: 'Bot-Center', x: 960, y: 1052 },
  { id: 'bottom-right', label: 'Bot-Right', x: 1892, y: 1052 },
];

const WIDGET_META = [
  { key: 'leaderboard', label: 'Leaderboard' },
  { key: 'eliminationBanner', label: 'Elimination Graphic' },
  { key: 'newKillLeader', label: 'New Kill Leader' },
  { key: 'mapIntro', label: 'Map Introduction' },
  { key: 'teamLogoIntro', label: 'Team Logo Introduction' },
  { key: 'teamImageIntro', label: 'Team Image Introduction' },
  { key: 'winnerStats', label: 'Winner Statistics (Top 3)' },
  { key: 'telemetryBar', label: 'Telemetry Bar' },
  { key: 'top4Box', label: 'Top-4 Squads' },
  { key: 'matchRibbon', label: 'Match Ribbon' },
  { key: 'tournamentPill', label: 'Header Pill' },
];

function createDefaultGeometry() {
  return JSON.parse(JSON.stringify(DEFAULT_LAYOUT_GEOMETRY));
}

const INITIAL_FORM_STATE = {
  template_name: 'Championship Broadcast HUD',
  game_preset: 'Universal',
  leaderboard_position: 'top-right',
  top4_position: 'top-center',
  sponsor_position: 'top-left',
  org_watermark_position: 'top-left',
  show_rank: true,
  show_logo: true,
  show_alive_dots: true,
  show_kills: true,
  show_total_pts: true,
  max_leaderboard_teams: 16,
  accent_color: '#ffd000',
  bg_opacity: 0.92,
  existing_sponsor_logos: [],
  layout_geometry: createDefaultGeometry(),
  extra_elements: [],
};

const TemplateBuilder = () => {
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [editingId, setEditingId] = useState(null);

  const [rightTab, setRightTab] = useState('element'); // 'element' | 'theme'
  const [activeWidget, setActiveWidget] = useState('leaderboard');
  const [selectedCanvasId, setSelectedCanvasId] = useState('leaderboard');
  const [showSavedModal, setShowSavedModal] = useState(false);

  // Preview-Only Editor State (strictly isolated from saved template & OBS output)
  const [showGrid, setShowGrid] = useState(false);
  const [snapToGrid, setSnapToGrid] = useState(false);
  const [zoomMode, setZoomMode] = useState('fit'); // 'fit' | '50' | '75' | '100'
  const [previewChampionRush, setPreviewChampionRush] = useState(true);

  // Background Library (Persisted in DB per organizer, preview-only)
  const [customBackgrounds, setCustomBackgrounds] = useState([]);
  const [selectedBgKey, setSelectedBgKey] = useState('builtin-ff');
  const [bgLibraryOpen, setBgLibraryOpen] = useState(true);
  const [bgCategoryFilter, setBgCategoryFilter] = useState('Free Fire');
  const [uploadCategory, setUploadCategory] = useState('Free Fire');
  const [uploadingBgs, setUploadingBgs] = useState(false);
  const [bgDragOver, setBgDragOver] = useState(false);

  // Elimination, Leaderboard & New Kill Leader Preview State (local simulation only, never hits backend/Socket.IO)
  const [elimPreviewPresetId, setElimPreviewPresetId] = useState('sample-landscape');
  const [realTournamentTeams, setRealTournamentTeams] = useState([]);
  const [activeTournament, setActiveTournament] = useState(null);
  const [organization, setOrganization] = useState(null);
  const [lbPreviewMode, setLbPreviewMode] = useState('bgmi16'); // 'ff12' | 'bgmi16' | 'tournament'
  const [previewLbHidden, setPreviewLbHidden] = useState(false);
  const [simEliminatedIds, setSimEliminatedIds] = useState([]);
  const [wpPreviewCount, setWpPreviewCount] = useState(4);
  const [wpSampleTeams, setWpSampleTeams] = useState(DEFAULT_WP_SAMPLES);
  const [isPreviewAnimating, setIsPreviewAnimating] = useState(false);
  const previewAnimTimerRef = useRef(null);
  const [klPreviewPresetId, setKlPreviewPresetId] = useState('sample-landscape');
  const [isKlPreviewAnimating, setIsKlPreviewAnimating] = useState(false);
  const klAnimTimerRef = useRef(null);
  const [miPreviewMapId, setMiPreviewMapId] = useState('erangel');
  const [isMiPreviewAnimating, setIsMiPreviewAnimating] = useState(false);
  const miAnimTimerRef = useRef(null);
  const [isTliPreviewAnimating, setIsTliPreviewAnimating] = useState(false);
  const tliAnimTimerRef = useRef(null);
  const [isTiiPreviewAnimating, setIsTiiPreviewAnimating] = useState(false);
  const [tiiPreviewPageIdx, setTiiPreviewPageIdx] = useState(0);
  const tiiAnimTimerRef = useRef(null);
  const [wsPreviewPresetId, setWsPreviewPresetId] = useState('sample-landscape');
  const [isWsPreviewAnimating, setIsWsPreviewAnimating] = useState(false);
  const wsAnimTimerRef = useRef(null);
  const [fullScreenPreviewMode, setFullScreenPreviewMode] = useState('none'); // 'none' | 'mapIntro' | 'victory' | 'top3' | 'gameStandings' | 'overallStandings'

  const [formData, setFormData] = useState(INITIAL_FORM_STATE);
  const resolvedTiming = useMemo(
    () => resolveGraphicsTiming(formData.layout_geometry),
    [formData.layout_geometry]
  );
  const updateTimingField = useCallback((graphicKey, patch) => {
    setFormData((prev) => {
      const cur = resolveGraphicsTiming(prev.layout_geometry);
      const nextEntry = { ...cur[graphicKey], ...patch };
      const nextGeometry = {
        ...prev.layout_geometry,
        graphicsTiming: {
          ...cur,
          [graphicKey]: nextEntry,
        },
      };
      if (graphicKey === 'teamLogoIntro') {
        nextGeometry.teamLogoIntro = {
          ...(prev.layout_geometry?.teamLogoIntro || {}),
          enabled: nextEntry.enabled,
          durationMs: Math.round(Number(nextEntry.visibleDurationSec || 5) * 1000),
        };
      } else if (graphicKey === 'teamImageIntro') {
        nextGeometry.teamImageIntro = {
          ...(prev.layout_geometry?.teamImageIntro || {}),
          enabled: nextEntry.enabled,
          pageDurationMs: Math.round(Number(nextEntry.visibleDurationSec || 5) * 1000),
        };
      }
      return {
        ...prev,
        layout_geometry: nextGeometry,
      };
    });
  }, []);
  const [extraImageFiles, setExtraImageFiles] = useState({});
  const extraInputRef = useRef(null);

  // Undo / Redo Layout History Stack
  const [historyPast, setHistoryPast] = useState([]);
  const [historyFuture, setHistoryFuture] = useState([]);

  const pushHistorySnapshot = useCallback((currFormData) => {
    const snap = {
      layout_geometry: JSON.parse(JSON.stringify(currFormData.layout_geometry)),
      extra_elements: JSON.parse(JSON.stringify(currFormData.extra_elements)),
    };
    setHistoryPast((prev) => [...prev.slice(-39), snap]);
    setHistoryFuture([]);
  }, []);

  const handleUndo = () => {
    if (historyPast.length === 0) return;
    const prevSnap = historyPast[historyPast.length - 1];
    const currSnap = {
      layout_geometry: JSON.parse(JSON.stringify(formData.layout_geometry)),
      extra_elements: JSON.parse(JSON.stringify(formData.extra_elements)),
    };
    setHistoryPast((p) => p.slice(0, -1));
    setHistoryFuture((f) => [currSnap, ...f]);
    setFormData((prev) => ({
      ...prev,
      layout_geometry: prevSnap.layout_geometry,
      extra_elements: prevSnap.extra_elements,
    }));
  };

  const handleRedo = () => {
    if (historyFuture.length === 0) return;
    const nextSnap = historyFuture[0];
    const currSnap = {
      layout_geometry: JSON.parse(JSON.stringify(formData.layout_geometry)),
      extra_elements: JSON.parse(JSON.stringify(formData.extra_elements)),
    };
    setHistoryFuture((f) => f.slice(1));
    setHistoryPast((p) => [...p, currSnap]);
    setFormData((prev) => ({
      ...prev,
      layout_geometry: nextSnap.layout_geometry,
      extra_elements: nextSnap.extra_elements,
    }));
  };

  useEffect(() => {
    loadInitialData();
    return () => {
      if (previewAnimTimerRef.current) clearTimeout(previewAnimTimerRef.current);
      if (klAnimTimerRef.current) clearTimeout(klAnimTimerRef.current);
      if (miAnimTimerRef.current) clearTimeout(miAnimTimerRef.current);
      if (tliAnimTimerRef.current) clearTimeout(tliAnimTimerRef.current);
      if (tiiAnimTimerRef.current) clearTimeout(tiiAnimTimerRef.current);
      if (wsAnimTimerRef.current) clearTimeout(wsAnimTimerRef.current);
    };
  }, []);

  const showToast = (type, text) => {
    setMessage({ type, text });
    setTimeout(() => {
      setMessage((curr) => (curr?.text === text ? null : curr));
    }, 3200);
  };

  const loadInitialData = async () => {
    try {
      setLoading(true);
      const [tmplRes, bgRes, tourneyRes, orgRes] = await Promise.all([
        templatesApi.list(),
        templatesApi.listPreviewBackgrounds().catch(() => ({ data: { backgrounds: [], selectedKey: 'builtin-ff' } })),
        tournamentsApi.list().catch(() => ({ data: { tournaments: [] } })),
        orgApi.get().catch(() => ({ data: { organization: null } })),
      ]);

      setTemplates(tmplRes.data?.templates || []);
      setCustomBackgrounds(bgRes.data?.backgrounds || []);
      setOrganization(orgRes.data?.org || orgRes.data?.organization || null);
      if (bgRes.data?.selectedKey) {
        setSelectedBgKey(bgRes.data.selectedKey);
      }

      // Optionally load first tournament's real teams & metadata for realistic preview
      const firstTourney = (tourneyRes.data?.tournaments || [])[0];
      if (firstTourney?.id) {
        tournamentsApi
          .get(firstTourney.id)
          .then((tDetail) => {
            const fullTourney = tDetail.data?.tournament || null;
            const list = fullTourney?.teams || [];
            setActiveTournament(fullTourney);
            setRealTournamentTeams(list.filter((t) => t.team_image_url || t.team_logo_url));
          })
          .catch(() => {});
      }
    } catch (err) {
      console.error('Failed to load template studio data:', err);
      showToast('error', 'Failed to load saved templates');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectBackground = async (key) => {
    setSelectedBgKey(key);
    try {
      await templatesApi.selectPreviewBackground(key);
    } catch (err) {
      console.warn('Preview background selection sync warning:', err?.message);
    }
  };

  const handleUploadPreviewBackgrounds = async (fileList) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    setUploadingBgs(true);
    try {
      const fd = new FormData();
      fd.append('game_category', uploadCategory);
      fd.append('auto_select', 'true');
      files.forEach((f) => fd.append('backgrounds', f));

      const res = await templatesApi.uploadPreviewBackgrounds(fd);
      setCustomBackgrounds(res.data?.backgrounds || []);
      if (res.data?.selectedKey) {
        setSelectedBgKey(res.data.selectedKey);
      }
      const uploadedCount = res.data?.uploaded?.length || 0;
      const skipped = res.data?.skippedDuplicates?.length || 0;
      if (uploadedCount > 0) {
        showToast(
          'success',
          `Uploaded ${uploadedCount} ${uploadCategory} background(s)${skipped ? ` (${skipped} duplicate skipped)` : ''}`
        );
      } else if (skipped > 0) {
        showToast('error', `Skipped ${skipped} duplicate background(s) already in library.`);
      }
    } catch (err) {
      showToast('error', err.response?.data?.error || 'Failed to upload preview backgrounds');
    } finally {
      setUploadingBgs(false);
    }
  };

  const handleDeletePreviewBackground = async (e, bgId) => {
    e.stopPropagation();
    try {
      const res = await templatesApi.deletePreviewBackground(bgId);
      setCustomBackgrounds(res.data?.backgrounds || []);
      if (res.data?.selectedKey) {
        setSelectedBgKey(res.data.selectedKey);
      }
      showToast('success', 'Preview background deleted.');
    } catch (err) {
      showToast('error', err.response?.data?.error || 'Failed to delete background');
    }
  };

  const activePreviewBackground = useMemo(() => {
    if (selectedBgKey?.startsWith('custom_')) {
      const bgId = parseInt(selectedBgKey.replace('custom_', ''), 10);
      const found = customBackgrounds.find((b) => b.id === bgId);
      if (found) {
        return {
          key: selectedBgKey,
          type: 'custom',
          label: found.label,
          imageUrl: found.image_url,
        };
      }
    }
    return (
      BUILTIN_PREVIEW_BACKGROUNDS.find((b) => b.key === selectedBgKey) ||
      BUILTIN_PREVIEW_BACKGROUNDS[0]
    );
  }, [selectedBgKey, customBackgrounds]);

  const activeElimPreviewData = useMemo(() => {
    if (elimPreviewPresetId.startsWith('real_')) {
      const tid = parseInt(elimPreviewPresetId.replace('real_', ''), 10);
      const real = realTournamentTeams.find((t) => t.id === tid);
      if (real) {
        return {
          eventId: `preview-real-${real.id}`,
          teamId: real.id,
          teamName: real.team_name,
          teamTag: real.team_tag,
          teamLogoUrl: real.team_logo_url,
          teamImageUrl: real.team_image_url,
          kills: 9,
          rank: 3,
        };
      }
    }
    const preset =
      SAMPLE_ELIMINATION_PRESETS.find((p) => p.id === elimPreviewPresetId) ||
      SAMPLE_ELIMINATION_PRESETS[0];
    return {
      eventId: `preview-${preset.id}`,
      teamId: 999,
      teamName: preset.teamName,
      teamTag: preset.teamTag,
      teamLogoUrl: preset.teamLogoUrl,
      teamImageUrl: preset.teamImageUrl,
      kills: preset.kills,
      rank: preset.rank,
    };
  }, [elimPreviewPresetId, realTournamentTeams]);

  const handlePlayEliminationPreview = () => {
    if (previewAnimTimerRef.current) clearTimeout(previewAnimTimerRef.current);
    setActiveWidget('eliminationBanner');
    setSelectedCanvasId('eliminationBanner');
    updateWidgetGeometry('eliminationBanner', { visible: true }, false);
    setIsPreviewAnimating(false);
    requestAnimationFrame(() => {
      setIsPreviewAnimating(true);
    });
    const dur = Number(formData.layout_geometry.eliminationBanner?.durationMs) || 4000;
    previewAnimTimerRef.current = setTimeout(() => {
      setIsPreviewAnimating(false);
    }, dur + 150);
  };

  const activeKlPreviewData = useMemo(() => {
    if (klPreviewPresetId.startsWith('real_')) {
      const tid = parseInt(klPreviewPresetId.replace('real_', ''), 10);
      const real = realTournamentTeams.find((t) => t.id === tid);
      if (real) {
        return {
          eventId: `kl-preview-real-${real.id}`,
          teamId: real.id,
          teamLogoUrl: real.team_logo_url,
        };
      }
    }
    const preset =
      SAMPLE_ELIMINATION_PRESETS.find((p) => p.id === klPreviewPresetId) ||
      SAMPLE_ELIMINATION_PRESETS[0];
    return {
      eventId: `kl-preview-${preset.id}`,
      teamId: 998,
      teamLogoUrl: preset.teamLogoUrl,
    };
  }, [klPreviewPresetId, realTournamentTeams]);

  const handlePlayKillLeaderPreview = () => {
    if (klAnimTimerRef.current) clearTimeout(klAnimTimerRef.current);
    setActiveWidget('newKillLeader');
    setSelectedCanvasId('newKillLeader');
    updateWidgetGeometry('newKillLeader', { visible: true }, false);
    setIsKlPreviewAnimating(false);
    requestAnimationFrame(() => {
      setIsKlPreviewAnimating(true);
    });
    const dur = Number(formData.layout_geometry.newKillLeader?.durationMs) || 2500;
    klAnimTimerRef.current = setTimeout(() => {
      setIsKlPreviewAnimating(false);
    }, dur + 150);
  };

  const activeMiPreviewData = useMemo(() => {
    const allMaps = getAllCatalogMaps();
    const mapEntry = allMaps.find((m) => m.id === miPreviewMapId) || resolveMapEntry('BGMI', miPreviewMapId);
    return {
      eventId: `mi-preview-${mapEntry.id}`,
      matchNumber: 1,
      mapId: mapEntry.id,
      mapName: mapEntry.name,
      mapImageUrl: mapEntry.imageUrl,
      hasAsset: Boolean(mapEntry.hasAsset),
      gameName: mapEntry.game,
      orgLogoUrl: organization?.logo_url || null,
      durationMs: Number(formData.layout_geometry.mapIntro?.durationMs) || 4500,
    };
  }, [miPreviewMapId, organization?.logo_url, formData.layout_geometry.mapIntro?.durationMs]);

  const handlePlayMapIntroPreview = () => {
    if (miAnimTimerRef.current) clearTimeout(miAnimTimerRef.current);
    setFullScreenPreviewMode('mapIntro');
    setActiveWidget('mapIntro');
    setSelectedCanvasId('mapIntro');
    setIsMiPreviewAnimating(false);
    requestAnimationFrame(() => {
      setIsMiPreviewAnimating(true);
    });
    const dur = Number(formData.layout_geometry.mapIntro?.durationMs) || 4500;
    miAnimTimerRef.current = setTimeout(() => {
      setIsMiPreviewAnimating(false);
    }, dur + 150);
  };

  const handlePlayTeamLogoIntroPreview = () => {
    if (tliAnimTimerRef.current) clearTimeout(tliAnimTimerRef.current);
    setFullScreenPreviewMode('teamLogoIntro');
    setActiveWidget('teamLogoIntro');
    setSelectedCanvasId('teamLogoIntro');
    setIsTliPreviewAnimating(false);
    requestAnimationFrame(() => setIsTliPreviewAnimating(true));
    const dur = Math.max(2000, Math.round((Number(resolvedTiming.teamLogoIntro?.visibleDurationSec) || 5) * 1000));
    tliAnimTimerRef.current = setTimeout(() => setIsTliPreviewAnimating(false), dur + 150);
  };

  const handlePlayTeamImageIntroPreview = () => {
    if (tiiAnimTimerRef.current) clearTimeout(tiiAnimTimerRef.current);
    setFullScreenPreviewMode('teamImageIntro');
    setActiveWidget('teamImageIntro');
    setSelectedCanvasId('teamImageIntro');
    setIsTiiPreviewAnimating(false);
    requestAnimationFrame(() => setIsTiiPreviewAnimating(true));
    const dur = Math.max(2000, Math.round((Number(resolvedTiming.teamImageIntro?.visibleDurationSec) || 5) * 1000));
    tiiAnimTimerRef.current = setTimeout(() => setIsTiiPreviewAnimating(false), dur + 150);
  };

  const activeWsPreviewData = useMemo(() => {
    const placeArr = formData.game_preset === 'Free Fire' ? [12, 9, 8] : [10, 6, 5];
    const presetList = SAMPLE_ELIMINATION_PRESETS.filter((p) => p.teamImageUrl || p.teamLogoUrl);
    const chosenPreset =
      SAMPLE_ELIMINATION_PRESETS.find((p) => p.id === wsPreviewPresetId) ||
      SAMPLE_ELIMINATION_PRESETS[0];

    let rank1Team = {
      team_id: 1,
      team_name: chosenPreset.teamName,
      team_tag: chosenPreset.teamTag,
      team_logo_url: chosenPreset.teamLogoUrl,
      team_image_url: chosenPreset.teamImageUrl,
      kills: Number(chosenPreset.kills) || 12,
    };

    if (wsPreviewPresetId.startsWith('real_')) {
      const tid = parseInt(wsPreviewPresetId.replace('real_', ''), 10);
      const real = realTournamentTeams.find((t) => t.id === tid);
      if (real) {
        rank1Team = {
          team_id: real.id,
          team_name: real.team_name,
          team_tag: real.team_tag,
          team_logo_url: real.team_logo_url,
          team_image_url: real.team_image_url,
          kills: Number(real.kills) || 12,
        };
      }
    }

    const otherSamples = presetList.filter((p) => p.id !== chosenPreset.id);
    const rank2Source = otherSamples[0] || SAMPLE_ELIMINATION_PRESETS[1] || SAMPLE_ELIMINATION_PRESETS[0];
    const rank3Source = otherSamples[1] || SAMPLE_ELIMINATION_PRESETS[2] || SAMPLE_ELIMINATION_PRESETS[0];

    const top3Teams = [
      {
        team_id: rank1Team.team_id,
        team_name: rank1Team.team_name,
        team_tag: rank1Team.team_tag,
        team_logo_url: rank1Team.team_logo_url,
        team_image_url: rank1Team.team_image_url,
        placement_rank: 1,
        matchKills: rank1Team.kills,
        matchPlacementPoints: placeArr[0],
        matchTotalPoints: rank1Team.kills + placeArr[0],
      },
      {
        team_id: 202,
        team_name: rank2Source.teamName,
        team_tag: rank2Source.teamTag,
        team_logo_url: rank2Source.teamLogoUrl,
        team_image_url: rank2Source.teamImageUrl,
        placement_rank: 2,
        matchKills: Math.max(4, Number(rank2Source.kills) || 8),
        matchPlacementPoints: placeArr[1],
        matchTotalPoints: Math.max(4, Number(rank2Source.kills) || 8) + placeArr[1],
      },
      {
        team_id: 303,
        team_name: rank3Source.teamName,
        team_tag: rank3Source.teamTag,
        team_logo_url: rank3Source.teamLogoUrl,
        team_image_url: rank3Source.teamImageUrl,
        placement_rank: 3,
        matchKills: Math.max(3, Number(rank3Source.kills) || 6),
        matchPlacementPoints: placeArr[2],
        matchTotalPoints: Math.max(3, Number(rank3Source.kills) || 6) + placeArr[2],
      },
    ];

    return {
      eventId: `ws-preview-${chosenPreset.id}`,
      winnerStatsEventId: `ws-preview-${chosenPreset.id}`,
      team_name: rank1Team.team_name,
      team_tag: rank1Team.team_tag,
      team_logo_url: rank1Team.team_logo_url,
      team_image_url: rank1Team.team_image_url,
      matchKills: top3Teams[0].matchKills,
      placement_rank: 1,
      matchPlacementPoints: placeArr[0],
      matchTotalPoints: top3Teams[0].matchTotalPoints,
      matchNumber: 1,
      gameName: normalizeGameName(formData.game_preset) || 'BGMI',
      top3Teams,
      durationMs: Math.max(5500, Number(formData.layout_geometry.winnerStats?.durationMs) || 6000),
    };
  }, [wsPreviewPresetId, realTournamentTeams, formData.game_preset, formData.layout_geometry.winnerStats?.durationMs]);

  const handlePlayWinnerStatsPreview = () => {
    if (wsAnimTimerRef.current) clearTimeout(wsAnimTimerRef.current);
    setFullScreenPreviewMode('top3');
    setActiveWidget('winnerStats');
    setSelectedCanvasId('winnerStats');
    setIsWsPreviewAnimating(false);
    requestAnimationFrame(() => {
      setIsWsPreviewAnimating(true);
    });
    const dur = Math.max(5500, Number(formData.layout_geometry.winnerStats?.durationMs) || 6000);
    wsAnimTimerRef.current = setTimeout(() => {
      setIsWsPreviewAnimating(false);
    }, dur + 150);
  };

  const handleSimulateLbRowElimination = () => {
    const simSet = new Set(simEliminatedIds);
    const activeCandidates = previewTeams.filter((t) => !t.is_eliminated && !simSet.has(Number(t.id)));
    if (activeCandidates.length <= 1) {
      setSimEliminatedIds([]);
      return;
    }
    // Prefer simulating a Champion Rush qualified or upper-mid team so crown & row FLIP movement are clearly visible
    const target = activeCandidates.find((t) => t.champion_rush_qualified) || activeCandidates[Math.min(2, activeCandidates.length - 1)];
    if (target) {
      setSimEliminatedIds((prev) => [...prev, Number(target.id)]);
    }
  };

  const applyThemePreset = (theme) => {
    pushHistorySnapshot(formData);
    setFormData((prev) => ({
      ...prev,
      accent_color: theme.accentColor,
      bg_opacity: 1,
      layout_geometry: {
        ...prev.layout_geometry,
        themeColors: {
          themeId: theme.id,
          primaryColor: theme.primaryColor,
          secondaryColor: theme.secondaryColor,
          accentColor: theme.accentColor,
          bgColor: theme.bgColor,
          panelColor: theme.panelColor,
          panelAltColor: theme.panelAltColor,
          rowBgColor: theme.primaryColor,
          textColor: theme.textColor,
          aliveBarColor: theme.aliveBarColor,
        },
        matchRibbon: {
          ...(prev.layout_geometry.matchRibbon || {}),
          bgColor: null,
          textColor: null,
          accentColor: null,
          borderColor: null,
        },
        newKillLeader: {
          ...(prev.layout_geometry.newKillLeader || {}),
          bgColor: null,
          textColor: null,
          accentColor: null,
        },
        mapIntro: {
          ...(prev.layout_geometry.mapIntro || {}),
          bgColor: null,
          accentColor: null,
          mapNameColor: null,
          matchNumberColor: null,
        },
        winnerStats: {
          ...(prev.layout_geometry.winnerStats || {}),
          bgColor: null,
          accentColor: null,
          teamNameColor: null,
        },
        top4Box: {
          ...(prev.layout_geometry.top4Box || {}),
          pctColor: null,
        },
      },
    }));
  };

  const updateThemeColor = (key, value) => {
    setFormData((prev) => {
      const nextTc = {
        ...prev.layout_geometry.themeColors,
        themeId: 'custom',
        [key]: value,
      };
      if (key === 'primaryColor' || key === 'rowBgColor') {
        nextTc.primaryColor = value;
        nextTc.rowBgColor = value;
        delete nextTc.secondaryColor;
        delete nextTc.panelColor;
        delete nextTc.panelAltColor;
        delete nextTc.borderColor;
      }
      if (key === 'accentColor') {
        nextTc.aliveBarColor = value;
        delete nextTc.borderColor;
      }
      return {
        ...prev,
        accent_color: key === 'accentColor' ? value : prev.accent_color,
        layout_geometry: {
          ...prev.layout_geometry,
          themeColors: nextTc,
          matchRibbon: { ...(prev.layout_geometry.matchRibbon || {}), bgColor: null, textColor: null, accentColor: null, borderColor: null },
          newKillLeader: { ...(prev.layout_geometry.newKillLeader || {}), bgColor: null, textColor: null, accentColor: null },
          mapIntro: { ...(prev.layout_geometry.mapIntro || {}), bgColor: null, accentColor: null, mapNameColor: null, matchNumberColor: null },
          winnerStats: { ...(prev.layout_geometry.winnerStats || {}), bgColor: null, accentColor: null, teamNameColor: null },
        },
      };
    });
  };

  const updateWidgetGeometry = (widgetKey, patch, recordHistory = true) => {
    if (recordHistory) pushHistorySnapshot(formData);
    setFormData((prev) => ({
      ...prev,
      layout_geometry: {
        ...prev.layout_geometry,
        [widgetKey]: {
          ...prev.layout_geometry[widgetKey],
          ...patch,
        },
      },
    }));
  };

  const resetWidgetToDefault = (widgetKey) => {
    const def = DEFAULT_LAYOUT_GEOMETRY[widgetKey];
    if (!def) return;
    updateWidgetGeometry(widgetKey, { ...def });
    showToast('success', `Reset ${WIDGET_META.find((w) => w.key === widgetKey)?.label || widgetKey} to default.`);
  };

  const snapWidget9Point = (widgetKey, point) => {
    updateWidgetGeometry(widgetKey, {
      x: point.x,
      y: point.y,
      anchor: point.id,
    });
  };

  const handleCanvasDrag = (elementType, elementId, rawX, rawY) => {
    const gridStep = 30;
    const nextX = snapToGrid ? Math.round(rawX / gridStep) * gridStep : rawX;
    const nextY = snapToGrid ? Math.round(rawY / gridStep) * gridStep : rawY;

    if (elementType === 'widget') {
      updateWidgetGeometry(elementId, { x: nextX, y: nextY }, false);
    } else if (elementType === 'extra') {
      setFormData((prev) => ({
        ...prev,
        extra_elements: prev.extra_elements.map((el) =>
          el.id === elementId ? { ...el, x: nextX, y: nextY } : el
        ),
      }));
    }
  };

  const handleCanvasResize = (elementType, elementId, sizePatch) => {
    if (elementType === 'widget') {
      updateWidgetGeometry(elementId, sizePatch, false);
    } else if (elementType === 'extra') {
      setFormData((prev) => ({
        ...prev,
        extra_elements: prev.extra_elements.map((el) =>
          el.id === elementId ? { ...el, ...sizePatch } : el
        ),
      }));
    }
  };

  const handleExtraImageUpload = (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    const remaining = 5 - formData.extra_elements.length;
    if (remaining <= 0) {
      showToast('error', 'Maximum 5 extra graphics allowed.');
      return;
    }

    pushHistorySnapshot(formData);
    const toAdd = files.slice(0, remaining);
    const newItems = [];
    const newFileMap = { ...extraImageFiles };

    toAdd.forEach((file, idx) => {
      const id = `img_${Date.now()}_${idx}`;
      newFileMap[id] = file;
      newItems.push({
        id,
        label: file.name.replace(/\.[^/.]+$/, '').slice(0, 28) || `Graphic ${formData.extra_elements.length + idx + 1}`,
        url: URL.createObjectURL(file),
        x: 28,
        y: 1052,
        anchor: 'bottom-left',
        width: 180,
        opacity: 1.0,
        pendingUpload: true,
      });
    });

    setExtraImageFiles(newFileMap);
    setFormData((prev) => ({
      ...prev,
      extra_elements: [...prev.extra_elements, ...newItems],
    }));
    e.target.value = '';
  };

  const updateExtraElement = (id, patch) => {
    setFormData((prev) => ({
      ...prev,
      extra_elements: prev.extra_elements.map((el) => (el.id === id ? { ...el, ...patch } : el)),
    }));
  };

  const removeExtraElement = (id) => {
    pushHistorySnapshot(formData);
    const target = formData.extra_elements.find((el) => el.id === id);
    if (target?.url && String(target.url).startsWith('blob:')) {
      URL.revokeObjectURL(target.url);
    }
    setFormData((prev) => ({
      ...prev,
      extra_elements: prev.extra_elements.filter((el) => el.id !== id),
    }));
    setExtraImageFiles((prev) => {
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
    if (selectedCanvasId === id) {
      setSelectedCanvasId('leaderboard');
      setActiveWidget('leaderboard');
    }
  };

  const handleLoadTemplate = (template) => {
    setEditingId(template.id);
    const geom = template.layout_geometry || {};
    setFormData({
      template_name: template.template_name,
      game_preset: template.game_preset || 'Universal',
      leaderboard_position: template.leaderboard_position || 'top-right',
      top4_position: template.top4_position || 'top-center',
      sponsor_position: template.sponsor_position || 'top-left',
      org_watermark_position: template.org_watermark_position || 'top-left',
      show_rank: Boolean(template.show_rank),
      show_logo: Boolean(template.show_logo),
      show_alive_dots: Boolean(template.show_alive_dots),
      show_kills: Boolean(template.show_kills),
      show_total_pts: Boolean(template.show_total_pts),
      max_leaderboard_teams: Number(template.max_leaderboard_teams) || 16,
      accent_color: template.accent_color || '#ffd000',
      bg_opacity: Number(template.bg_opacity) || 0.92,
      existing_sponsor_logos: template.sponsor_logos || [],
      layout_geometry: {
        autoTop4Mode: geom.autoTop4Mode ?? true,
        themeColors: {
          ...DEFAULT_LAYOUT_GEOMETRY.themeColors,
          ...(geom.themeColors || {}),
          accentColor: geom.themeColors?.accentColor || template.accent_color || '#ffd000',
        },
        leaderboard: { ...DEFAULT_LAYOUT_GEOMETRY.leaderboard, ...(geom.leaderboard || {}) },
        telemetryBar: { ...DEFAULT_LAYOUT_GEOMETRY.telemetryBar, ...(geom.telemetryBar || {}) },
        top4Box: { ...DEFAULT_LAYOUT_GEOMETRY.top4Box, ...(geom.top4Box || {}) },
        matchRibbon: { ...DEFAULT_LAYOUT_GEOMETRY.matchRibbon, ...(geom.matchRibbon || {}) },
        tournamentPill: { ...DEFAULT_LAYOUT_GEOMETRY.tournamentPill, ...(geom.tournamentPill || {}) },
        eliminationBanner: {
          ...DEFAULT_LAYOUT_GEOMETRY.eliminationBanner,
          ...(geom.eliminationBanner || {}),
        },
        newKillLeader: resolveKillLeaderGeometry(geom),
        mapIntro: resolveMapIntroGeometry(geom, false),
        winnerStats: resolveWinnerStatsGeometry(geom, false),
        teamLogoIntro: { ...DEFAULT_LAYOUT_GEOMETRY.teamLogoIntro, ...(geom.teamLogoIntro || {}) },
        teamImageIntro: { ...DEFAULT_LAYOUT_GEOMETRY.teamImageIntro, ...(geom.teamImageIntro || {}) },
        graphicsTiming: resolveGraphicsTiming(geom),
        ...(geom.background ? { background: geom.background } : {}),
      },
      extra_elements: Array.isArray(template.extra_elements) ? template.extra_elements : [],
    });
    setExtraImageFiles({});
    setHistoryPast([]);
    setHistoryFuture([]);
    setShowSavedModal(false);
    showToast('success', `Loaded "${template.template_name}"`);
  };

  const handleResetForm = () => {
    setEditingId(null);
    setFormData(INITIAL_FORM_STATE);
    setExtraImageFiles({});
    setHistoryPast([]);
    setHistoryFuture([]);
    setMessage(null);
  };

  const handleSave = async (e) => {
    e?.preventDefault();
    setSaving(true);
    setMessage(null);

    try {
      const payload = new FormData();
      payload.append('template_name', formData.template_name);
      payload.append('game_preset', formData.game_preset);
      payload.append('leaderboard_position', formData.leaderboard_position);
      payload.append('top4_position', formData.top4_position);
      payload.append('sponsor_position', formData.sponsor_position);
      payload.append('org_watermark_position', formData.org_watermark_position);
      payload.append('show_rank', formData.show_rank);
      payload.append('show_logo', formData.show_logo);
      payload.append('show_alive_dots', formData.show_alive_dots);
      payload.append('show_kills', formData.show_kills);
      payload.append('show_total_pts', formData.show_total_pts);
      payload.append('max_leaderboard_teams', formData.max_leaderboard_teams);
      payload.append('accent_color', formData.layout_geometry.themeColors?.accentColor || formData.accent_color);
      payload.append('bg_opacity', formData.bg_opacity);
      payload.append('existing_sponsor_logos', JSON.stringify(formData.existing_sponsor_logos));
      // Strictly save overlay layout geometry ONLY — never embed previewBackground or showGrid
      payload.append('layout_geometry_json', JSON.stringify(formData.layout_geometry));
      payload.append('extra_elements_json', JSON.stringify(formData.extra_elements));

      formData.extra_elements.forEach((el) => {
        if (el.pendingUpload && extraImageFiles[el.id]) {
          payload.append('extra_images', extraImageFiles[el.id]);
        }
      });

      if (editingId) {
        const res = await templatesApi.update(editingId, payload);
        if (res.data?.template) handleLoadTemplate(res.data.template);
        showToast('success', 'Template updated!');
      } else {
        const res = await templatesApi.create(payload);
        if (res.data?.template) setEditingId(res.data.template.id);
        showToast('success', 'Template saved!');
      }

      setExtraImageFiles({});
      const listRes = await templatesApi.list();
      setTemplates(listRes.data?.templates || []);
    } catch (err) {
      console.error('Save template error:', err);
      showToast('error', err.response?.data?.error || 'Failed to save template');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTemplate = async (id, name) => {
    if (!window.confirm(`Delete template "${name}"?`)) return;
    try {
      await templatesApi.delete(id);
      if (editingId === id) handleResetForm();
      setTemplates((prev) => prev.filter((t) => t.id !== id));
    } catch (err) {
      showToast('error', err.response?.data?.error || 'Failed to delete template');
    }
  };

  const activeThemeResolved = resolveBroadcastTheme(formData);
  const themeColors = formData.layout_geometry.themeColors || DEFAULT_LAYOUT_GEOMETRY.themeColors;
  const selectedExtra = formData.extra_elements.find((el) => el.id === selectedCanvasId) || null;
  const currentWidgetGeom = formData.layout_geometry[activeWidget] || {};

  const basePreviewTeams = useMemo(() => {
    if (lbPreviewMode === 'tournament' && Array.isArray(activeTournament?.teams) && activeTournament.teams.length > 0) {
      return activeTournament.teams;
    }
    if (lbPreviewMode === 'ff12') {
      return MOCK_TEAMS_16.slice(0, 12);
    }
    return MOCK_TEAMS_16;
  }, [lbPreviewMode, activeTournament]);

  const previewTeams = useMemo(() => {
    if (simEliminatedIds.length === 0) return basePreviewTeams;
    const simSet = new Set(simEliminatedIds);
    return basePreviewTeams.map((t) =>
      simSet.has(Number(t.id))
        ? {
            ...t,
            is_eliminated: true,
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
          }
        : t
    );
  }, [basePreviewTeams, simEliminatedIds]);

  const lbBoundsInfo = useMemo(
    () =>
      computeLeaderboardBoundsInfo(
        formData.layout_geometry.leaderboard,
        previewTeams.length,
        previewChampionRush
      ),
    [formData.layout_geometry.leaderboard, previewTeams.length, previewChampionRush]
  );

  const computedPreviewPrediction = useMemo(
    () => computePreviewWinPrediction(wpSampleTeams.slice(0, wpPreviewCount)),
    [wpSampleTeams, wpPreviewCount]
  );

  const updateWpSampleTeam = (teamId, patch) => {
    setWpSampleTeams((prev) =>
      prev.map((t) => {
        if (t.id !== teamId) return t;
        const nextAlive = patch.alive_players !== undefined ? Math.max(1, Math.min(4, patch.alive_players)) : t.alive_players;
        const nextKnocked =
          patch.knocked_players !== undefined
            ? Math.max(0, Math.min(nextAlive, patch.knocked_players))
            : Math.min(nextAlive, t.knocked_players);
        const nextKills = patch.kills !== undefined ? Math.max(0, Math.min(50, patch.kills)) : t.kills;
        const playerPatch = buildSyncedPlayerPatch(buildStatusesFromSampleCounts(nextAlive, nextKnocked));
        return {
          ...t,
          alive_players: nextAlive,
          knocked_players: nextKnocked,
          kills: nextKills,
          ...playerPatch,
        };
      })
    );
  };

  const isOutOfBounds =
    !selectedExtra &&
    isElementOutOfBounds(activeWidget, currentWidgetGeom, previewChampionRush, previewTeams.length);

  const visibleBackgroundsInFilter = useMemo(() => {
    const builtins = BUILTIN_PREVIEW_BACKGROUNDS.filter(
      (b) => bgCategoryFilter === 'All' || b.game_category === bgCategoryFilter || b.key === 'blank'
    );
    const customs = customBackgrounds.filter(
      (b) => bgCategoryFilter === 'All' || b.game_category === bgCategoryFilter
    );
    return { builtins, customs };
  }, [bgCategoryFilter, customBackgrounds]);

  const previewMonitorStyle = useMemo(() => {
    if (zoomMode === 'fit') return {};
    const pct = Number(zoomMode) || 100;
    const targetWidth = Math.round((1920 * pct) / 100);
    return { width: `${targetWidth}px`, maxWidth: 'none' };
  }, [zoomMode]);

  return (
    <div className="template-studio-workspace">
      {/* Top Toolbar */}
      <header className="studio-topbar">
        <div className="studio-topbar-left">
          <input
            type="text"
            value={formData.template_name}
            onChange={(e) => setFormData((p) => ({ ...p, template_name: e.target.value }))}
            className="studio-name-input"
            placeholder="Template Name"
            aria-label="Template Name"
          />
          <select
            value={formData.game_preset}
            onChange={(e) => {
              const preset = e.target.value;
              setFormData((p) => ({ ...p, game_preset: preset }));
              if (preset === 'Free Fire') setLbPreviewMode('ff12');
              else if (preset === 'BGMI' || preset === 'ScarFall') setLbPreviewMode('bgmi16');
            }}
            className="studio-preset-select"
            aria-label="Game Preset"
          >
            <option value="Universal">Universal</option>
            <option value="BGMI">BGMI</option>
            <option value="Free Fire">Free Fire</option>
            <option value="ScarFall">ScarFall</option>
          </select>

          <select
            value={selectedBgKey}
            onChange={(e) => handleSelectBackground(e.target.value)}
            className="studio-bg-select"
            aria-label="Preview Background"
            title="Preview Background (Editor-only)"
          >
            <optgroup label="Built-In Preview Guides">
              {BUILTIN_PREVIEW_BACKGROUNDS.map((b) => (
                <option key={b.key} value={b.key}>
                  {b.label}
                </option>
              ))}
            </optgroup>
            {customBackgrounds.length > 0 && (
              <optgroup label="Uploaded Gameplay Screenshots">
                {customBackgrounds.map((bg) => (
                  <option key={bg.id} value={`custom_${bg.id}`}>
                    [{bg.game_category}] {bg.label}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>

        <div className="studio-topbar-center">
          <button
            type="button"
            onClick={() => setShowGrid((g) => !g)}
            className={`studio-tool-btn ${showGrid ? 'is-on' : ''}`}
            title="Toggle 1920x1080 Alignment Grid (Preview only)"
          >
            Grid: {showGrid ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            onClick={() => setSnapToGrid((s) => !s)}
            className={`studio-tool-btn ${snapToGrid ? 'is-on' : ''}`}
            title="Toggle Snap-to-Grid (30px)"
          >
            Snap: {snapToGrid ? 'ON' : 'OFF'}
          </button>

          <select
            value={zoomMode}
            onChange={(e) => setZoomMode(e.target.value)}
            className="studio-zoom-select"
            aria-label="Preview Zoom"
          >
            <option value="fit">Zoom: Fit</option>
            <option value="50">Zoom: 50%</option>
            <option value="75">Zoom: 75%</option>
            <option value="100">Zoom: 100% (1920px)</option>
          </select>

          <button
            type="button"
            onClick={handleUndo}
            disabled={historyPast.length === 0}
            className="studio-tool-btn"
            title="Undo layout change"
          >
            Undo
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={historyFuture.length === 0}
            className="studio-tool-btn"
            title="Redo layout change"
          >
            Redo
          </button>

          <button
            type="button"
            onClick={handlePlayEliminationPreview}
            className="studio-tool-btn is-accent"
            title="Simulate Elimination Animation locally (does not trigger live events)"
          >
            Preview Elimination
          </button>

          {message && (
            <span className={`studio-toast-pill ${message.type === 'error' ? 'is-error' : 'is-success'}`}>
              {message.text}
            </span>
          )}
        </div>

        <div className="studio-topbar-right">
          {editingId && (
            <button type="button" onClick={handleResetForm} className="studio-btn-secondary">
              + New
            </button>
          )}
          <button type="button" onClick={() => setShowSavedModal(true)} className="studio-btn-secondary">
            Saved ({templates.length})
          </button>
          <button type="button" onClick={handleSave} disabled={saving} className="btn-esports studio-save-btn">
            {saving ? 'Saving...' : editingId ? 'Update Template' : 'Save Template'}
          </button>
        </div>
      </header>

      {/* 3-Column Studio Workspace */}
      <div className="studio-workspace-grid">
        {/* LEFT SIDEBAR: Overlay Elements, Extra Graphics, Preview Background Library */}
        <aside className="studio-sidebar studio-sidebar-left">
          <div className="studio-sidebar-scroll">
            <div className="studio-section-head">
              <span className="inspector-section-title">Overlay Elements</span>
            </div>

            <div className="studio-elements-list">
              {WIDGET_META.map((w) => {
                const isSelected = selectedCanvasId === w.key;
                const isTeamIntro = w.key === 'teamLogoIntro' || w.key === 'teamImageIntro';
                const isFullPresentation = w.key === 'mapIntro' || w.key === 'winnerStats' || isTeamIntro;
                const isVis = isTeamIntro
                  ? resolvedTiming[w.key]?.enabled !== false
                  : isFullPresentation
                    ? formData.layout_geometry[w.key]?.enabled !== false
                    : formData.layout_geometry[w.key]?.visible !== false;
                return (
                  <div
                    key={w.key}
                    className={`studio-elem-row ${isSelected ? 'is-active' : ''}`}
                    onClick={() => {
                      setActiveWidget(w.key);
                      setSelectedCanvasId(w.key);
                      setRightTab('element');
                      if (w.key === 'mapIntro') setFullScreenPreviewMode('mapIntro');
                      else if (w.key === 'teamLogoIntro') setFullScreenPreviewMode('teamLogoIntro');
                      else if (w.key === 'teamImageIntro') setFullScreenPreviewMode('teamImageIntro');
                      else if (w.key === 'winnerStats') setFullScreenPreviewMode('top3');
                      else setFullScreenPreviewMode('none');
                    }}
                  >
                    <span>{w.label}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isTeamIntro) {
                          updateTimingField(w.key, { enabled: !isVis });
                        } else if (isFullPresentation) {
                          updateWidgetGeometry(w.key, { enabled: !isVis });
                        } else {
                          updateWidgetGeometry(w.key, { visible: !isVis });
                        }
                      }}
                      className={`studio-elem-vis-btn ${isVis ? 'is-on' : ''}`}
                    >
                      {isVis ? 'ON' : 'OFF'}
                    </button>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setPreviewChampionRush((p) => !p)}
              className="studio-cr-preview-toggle"
            >
              <span>Preview Champion Rush Crowns</span>
              <span>{previewChampionRush ? 'ON' : 'OFF'}</span>
            </button>

            {/* Extra Graphics */}
            <div className="studio-section-head">
              <span className="inspector-section-title">Extra Graphics ({formData.extra_elements.length}/5)</span>
            </div>
            <button
              type="button"
              onClick={() => extraInputRef.current?.click()}
              className="upload-graphic-btn"
            >
              <input
                ref={extraInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                onChange={handleExtraImageUpload}
                style={{ display: 'none' }}
              />
              + Upload PNG / Sponsor Graphic
            </button>
            {formData.extra_elements.map((el) => (
              <div
                key={el.id}
                className={`extra-item-card ${selectedCanvasId === el.id ? 'is-selected' : ''}`}
                onClick={() => {
                  setSelectedCanvasId(el.id);
                  setRightTab('element');
                }}
              >
                <img src={resolveAssetUrl(el.url)} alt={el.label} className="extra-item-thumb" />
                <input
                  type="text"
                  value={el.label || ''}
                  onChange={(e) => updateExtraElement(el.id, { label: e.target.value })}
                  className="extra-item-label"
                  onClick={(e) => e.stopPropagation()}
                />
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    removeExtraElement(el.id);
                  }}
                  className="extra-item-del"
                  title="Delete graphic"
                >
                  ×
                </button>
              </div>
            ))}

            {/* Collapsible Preview Backgrounds Library */}
            <div className="studio-section-head">
              <span className="inspector-section-title">Preview Backgrounds</span>
              <button
                type="button"
                onClick={() => setBgLibraryOpen((o) => !o)}
                className="studio-btn-secondary"
                style={{ padding: '2px 8px', fontSize: '0.68rem' }}
              >
                {bgLibraryOpen ? 'Hide' : 'Show'}
              </button>
            </div>

            {bgLibraryOpen && (
              <div className="bg-library-box">
                <div className="bg-cat-tabs">
                  {['Free Fire', 'BGMI', 'ScarFall', 'Other', 'All'].map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setBgCategoryFilter(cat);
                        if (cat !== 'All') setUploadCategory(cat);
                      }}
                      className={`bg-cat-tab ${bgCategoryFilter === cat ? 'is-active' : ''}`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                <label
                  className={`bg-upload-dropzone ${bgDragOver ? 'is-dragover' : ''}`}
                  onDragOver={(e) => { e.preventDefault(); setBgDragOver(true); }}
                  onDragLeave={() => setBgDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setBgDragOver(false);
                    handleUploadPreviewBackgrounds(e.dataTransfer.files);
                  }}
                >
                  <span>{uploadingBgs ? 'Uploading...' : `Upload ${uploadCategory} Screenshots`}</span>
                  <span className="bg-upload-sub">Multi-select or drag &amp; drop (PNG, JPG, WEBP)</span>
                  <input
                    type="file"
                    multiple
                    accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                    disabled={uploadingBgs}
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      handleUploadPreviewBackgrounds(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>

                <div className="bg-thumbs-grid">
                  {visibleBackgroundsInFilter.builtins.map((b) => (
                    <div
                      key={b.key}
                      onClick={() => handleSelectBackground(b.key)}
                      className={`bg-thumb-card ${selectedBgKey === b.key ? 'is-selected' : ''}`}
                      title={b.label}
                    >
                      <div className="bg-thumb-preview">
                        {b.renderGuide ? (
                          b.renderGuide()
                        ) : (
                          <span style={{ fontSize: '0.65rem', color: '#64748b' }}>DARK CANVAS</span>
                        )}
                      </div>
                      <span className="bg-thumb-label">{b.label}</span>
                    </div>
                  ))}

                  {visibleBackgroundsInFilter.customs.map((bg) => {
                    const key = `custom_${bg.id}`;
                    return (
                      <div
                        key={key}
                        onClick={() => handleSelectBackground(key)}
                        className={`bg-thumb-card ${selectedBgKey === key ? 'is-selected' : ''}`}
                        title={`${bg.game_category}: ${bg.label}`}
                      >
                        <div className="bg-thumb-preview">
                          <img src={resolveAssetUrl(bg.image_url)} alt={bg.label} />
                        </div>
                        <span className="bg-thumb-label">{bg.label}</span>
                        <button
                          type="button"
                          onClick={(e) => handleDeletePreviewBackground(e, bg.id)}
                          className="bg-thumb-del"
                          title="Delete uploaded preview background"
                        >
                          ×
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* CENTER WORKSPACE: 1920x1080 Preview Canvas */}
        <section className="studio-center-stage">
          <div className="preview-stage-bar">
            <div className="preview-stage-status">
              <span className="monitor-rec-dot" />
              <span>1920×1080 BROADCAST CANVAS</span>
              <span style={{ color: '#64748b' }}>•</span>
              <span style={{ color: '#94a3b8' }}>BG: {activePreviewBackground.label} (Preview Only)</span>
            </div>
            <div className="tb-fullscreen-preview-bar" role="group" aria-label="Full Screen Presentation Preview">
              {[
                { id: 'none', label: 'Live HUD' },
                { id: 'mapIntro', label: 'Map Intro' },
                { id: 'victory', label: 'Booyah / WWCD' },
                { id: 'top3', label: 'Top 3 Teams' },
                { id: 'gameStandings', label: 'Game Standings' },
                { id: 'overallStandings', label: 'Overall Standings' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setFullScreenPreviewMode(m.id);
                    if (m.id === 'mapIntro') setSelectedCanvasId('mapIntro');
                    else if (m.id === 'top3') setSelectedCanvasId('winnerStats');
                    else if (m.id === 'none' && (selectedCanvasId === 'mapIntro' || selectedCanvasId === 'winnerStats')) {
                      setSelectedCanvasId('leaderboard');
                    }
                  }}
                  className={`tb-fs-preview-btn ${fullScreenPreviewMode === m.id ? 'is-active' : ''}`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="preview-canvas-scroller">
            <div className="preview-monitor-frame" style={previewMonitorStyle}>
              <div className="studio-16x9-viewport">
                <OverlayRenderer
                  tournament={{
                    tournament_name: formData.template_name || 'CHAMPIONSHIP SERIES',
                    game_name: formData.game_preset === 'Universal' ? 'Free Fire' : formData.game_preset,
                    current_match_number:
                      lbPreviewMode === 'tournament' && activeTournament?.current_match_number
                        ? activeTournament.current_match_number
                        : 1,
                    current_map_name:
                      lbPreviewMode === 'tournament' && activeTournament?.current_map_name
                        ? activeTournament.current_map_name
                        : formData.game_preset === 'Free Fire' || lbPreviewMode === 'ff12'
                        ? 'Bermuda'
                        : 'Erangel',
                    champion_rush_enabled: previewChampionRush,
                    champion_rush_target: 100,
                  }}
                  template={formData}
                  organization={organization}
                  teams={previewTeams}
                  matchLabel="GAME 01"
                  stageLabel="GRAND FINALS"
                  widgetVisibility={{
                    hideAll: false,
                    autoTop4Mode: false,
                    showLeaderboard: formData.layout_geometry.leaderboard.visible,
                    showTelemetryBar: formData.layout_geometry.telemetryBar.visible,
                    showTop4: formData.layout_geometry.top4Box.visible,
                    showMatchRibbon: formData.layout_geometry.matchRibbon.visible,
                    showTournamentPill: formData.layout_geometry.tournamentPill.visible,
                    showEliminationBanner: formData.layout_geometry.eliminationBanner.visible,
                    showNewKillLeader: formData.layout_geometry.newKillLeader.visible,
                    showExtraGraphics: true,
                    showTotalPts: formData.show_total_pts,
                  }}
                  editable={true}
                  selectedId={selectedCanvasId}
                  onSelectElement={(id) => {
                    setSelectedCanvasId(id);
                    if (WIDGET_META.some((w) => w.key === id)) {
                      setActiveWidget(id);
                    }
                    setRightTab('element');
                  }}
                  onDragElement={handleCanvasDrag}
                  onResizeElement={handleCanvasResize}
                  previewBackground={activePreviewBackground}
                  showGrid={showGrid}
                  previewElimination={
                    fullScreenPreviewMode !== 'none' ||
                    selectedCanvasId === 'newKillLeader' ||
                    activeWidget === 'newKillLeader' ||
                    isKlPreviewAnimating
                      ? null
                      : activeElimPreviewData
                  }
                  isPreviewAnimating={isPreviewAnimating}
                  previewNewKillLeader={
                    fullScreenPreviewMode !== 'none'
                      ? null
                      : selectedCanvasId === 'newKillLeader' ||
                          activeWidget === 'newKillLeader' ||
                          isKlPreviewAnimating
                        ? activeKlPreviewData
                        : null
                  }
                  isNewKillLeaderPreviewAnimating={isKlPreviewAnimating}
                  previewMapIntro={
                    fullScreenPreviewMode === 'mapIntro' ||
                    (fullScreenPreviewMode === 'none' &&
                      (selectedCanvasId === 'mapIntro' || activeWidget === 'mapIntro' || isMiPreviewAnimating))
                      ? activeMiPreviewData
                      : null
                  }
                  isMapIntroPreviewAnimating={isMiPreviewAnimating}
                  previewTeamLogoIntro={
                    fullScreenPreviewMode === 'teamLogoIntro' ||
                    (fullScreenPreviewMode === 'none' && activeWidget === 'teamLogoIntro')
                      ? {
                          eventId: 'preview-tli',
                          tournamentName: formData.template_name || 'CHAMPIONSHIP SERIES',
                          gameName: formData.game_preset === 'Universal' ? 'BGMI' : formData.game_preset,
                          orgLogoUrl: organization?.logo_url || null,
                          teams: previewTeams,
                        }
                      : null
                  }
                  isTeamLogoIntroPreviewAnimating={isTliPreviewAnimating}
                  previewTeamImageIntro={
                    fullScreenPreviewMode === 'teamImageIntro' ||
                    (fullScreenPreviewMode === 'none' && activeWidget === 'teamImageIntro')
                      ? {
                          eventId: 'preview-tii',
                          tournamentName: formData.template_name || 'CHAMPIONSHIP SERIES',
                          gameName: formData.game_preset === 'Universal' ? 'BGMI' : formData.game_preset,
                          orgLogoUrl: organization?.logo_url || null,
                          teams: previewTeams,
                        }
                      : null
                  }
                  isTeamImageIntroPreviewAnimating={isTiiPreviewAnimating}
                  previewTeamImagePageIndex={Math.min(tiiPreviewPageIdx, Math.max(0, Math.ceil(previewTeams.length / 6) - 1))}
                  previewVictory={
                    fullScreenPreviewMode === 'victory'
                      ? {
                          ...activeWsPreviewData,
                          eventId: `victory-preview-${activeWsPreviewData.eventId}`,
                        }
                      : null
                  }
                  previewWinnerStats={
                    fullScreenPreviewMode === 'top3' ||
                    (fullScreenPreviewMode === 'none' &&
                      (selectedCanvasId === 'winnerStats' || activeWidget === 'winnerStats' || isWsPreviewAnimating))
                      ? activeWsPreviewData
                      : null
                  }
                  isWinnerStatsPreviewAnimating={isWsPreviewAnimating}
                  previewPrediction={computedPreviewPrediction}
                  previewLbHidden={previewLbHidden}
                />
                {(fullScreenPreviewMode === 'gameStandings' || fullScreenPreviewMode === 'overallStandings') && (
                  <OverallStandingsBoard
                    mode={fullScreenPreviewMode === 'gameStandings' ? 'game' : 'overall'}
                    tournament={{
                      tournament_name: formData.template_name || 'CHAMPIONSHIP SERIES',
                      game_name: formData.game_preset === 'Universal' ? 'Free Fire' : formData.game_preset,
                      current_match_number: 1,
                      current_map_name: getMapsForGame(formData.game_preset === 'Universal' ? 'Free Fire' : formData.game_preset)[0]?.name || 'Erangel',
                      stage_label: 'GRAND FINALS',
                      total_teams: previewTeams.length,
                      kill_point_value: 1,
                      champion_rush_enabled: previewChampionRush,
                      champion_rush_target: 100,
                    }}
                    template={formData}
                    organization={organization}
                    teams={previewTeams.map((t, i) => ({
                      ...t,
                      placement_rank: i + 1,
                      placement_points: [12, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0][i] || 0,
                      team_image_url:
                        i < 3 ? activeWsPreviewData?.top3Teams?.[i]?.team_image_url || t.team_image_url : t.team_image_url,
                      team_logo_url:
                        i < 3 ? activeWsPreviewData?.top3Teams?.[i]?.team_logo_url || t.team_logo_url : t.team_logo_url,
                    }))}
                    visible={true}
                  />
                )}
              </div>
            </div>
          </div>
        </section>

        {/* RIGHT SIDEBAR: Selected Element Properties & Theme */}
        <aside className="studio-sidebar studio-sidebar-right">
          <div className="inspector-tabs">
            <button
              type="button"
              className={`inspector-tab-btn ${rightTab === 'element' ? 'active' : ''}`}
              onClick={() => setRightTab('element')}
            >
              Element Properties
            </button>
            <button
              type="button"
              className={`inspector-tab-btn ${rightTab === 'theme' ? 'active' : ''}`}
              onClick={() => setRightTab('theme')}
            >
              Theme &amp; Columns
            </button>
          </div>

          <div className="studio-sidebar-scroll">
            {rightTab === 'element' && selectedExtra && (
              <div className="widget-config-panel">
                <div className="config-head-row">
                  <span className="config-widget-name">Extra Graphic: {selectedExtra.label}</span>
                  <button
                    type="button"
                    onClick={() => removeExtraElement(selectedExtra.id)}
                    className="studio-btn-danger"
                  >
                    Remove
                  </button>
                </div>

                <div className="coord-grid-2">
                  <label className="coord-field">
                    <span>X (0–1920)</span>
                    <input
                      type="number"
                      min="0"
                      max="1920"
                      value={selectedExtra.x ?? 0}
                      onChange={(e) => updateExtraElement(selectedExtra.id, { x: Number(e.target.value) })}
                      className="coord-input"
                    />
                  </label>
                  <label className="coord-field">
                    <span>Y (0–1080)</span>
                    <input
                      type="number"
                      min="0"
                      max="1080"
                      value={selectedExtra.y ?? 0}
                      onChange={(e) => updateExtraElement(selectedExtra.id, { y: Number(e.target.value) })}
                      className="coord-input"
                    />
                  </label>
                </div>

                <div className="slider-card">
                  <div className="slider-card-head">
                    <span>Width</span>
                    <span className="mono-val">{selectedExtra.width ?? 180}px</span>
                  </div>
                  <input
                    type="range"
                    min="40"
                    max="720"
                    value={selectedExtra.width ?? 180}
                    onChange={(e) => updateExtraElement(selectedExtra.id, { width: Number(e.target.value) })}
                    className="studio-range"
                  />
                </div>

                <div className="slider-card">
                  <div className="slider-card-head">
                    <span>Opacity</span>
                    <span className="mono-val">{Math.round((selectedExtra.opacity ?? 1) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0.1"
                    max="1"
                    step="0.05"
                    value={selectedExtra.opacity ?? 1}
                    onChange={(e) => updateExtraElement(selectedExtra.id, { opacity: Number(e.target.value) })}
                    className="studio-range"
                  />
                </div>

                <div className="inspector-section-title" style={{ marginTop: 10 }}>Anchor Preset</div>
                <div className="lb-preview-mode-row" style={{ flexWrap: 'wrap', gap: 4 }}>
                  {EXTRA_ANCHOR_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className={`crown-pos-btn ${(selectedExtra.anchor || 'top-left') === preset.id ? 'is-active' : ''}`}
                      style={{ fontSize: '0.68rem', padding: '4px 7px' }}
                      onClick={() =>
                        updateExtraElement(selectedExtra.id, {
                          anchor: preset.id,
                          x: preset.x,
                          y: preset.y,
                        })
                      }
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <div className="inspector-section-title" style={{ marginTop: 10 }}>Visible In Scenes</div>
                <div className="column-pills-grid">
                  {EXTRA_GRAPHIC_SCENES.map((sc) => {
                    const currentScenes = Array.isArray(selectedExtra.scenes) && selectedExtra.scenes.length > 0
                      ? selectedExtra.scenes
                      : ['gameplay'];
                    const isChecked = currentScenes.includes(sc.id);
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        className={`column-pill-btn ${isChecked ? 'is-on' : ''}`}
                        style={{ fontSize: '0.68rem' }}
                        onClick={() => {
                          let next;
                          if (sc.id === 'all') {
                            next = isChecked ? ['gameplay'] : ['all'];
                          } else {
                            const filtered = currentScenes.filter((x) => x !== 'all');
                            next = isChecked
                              ? filtered.filter((x) => x !== sc.id)
                              : [...filtered, sc.id];
                            if (next.length === 0) next = ['gameplay'];
                          }
                          updateExtraElement(selectedExtra.id, { scenes: next });
                        }}
                      >
                        {sc.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {rightTab === 'element' && !selectedExtra && (
              <div className="widget-config-panel">
                <div className="config-head-row">
                  <span className="config-widget-name">
                    {WIDGET_META.find((w) => w.key === activeWidget)?.label}
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      onClick={() => resetWidgetToDefault(activeWidget)}
                      className="studio-btn-secondary"
                      style={{ padding: '3px 8px', fontSize: '0.68rem' }}
                    >
                      Reset
                    </button>
                    {activeWidget === 'mapIntro' || activeWidget === 'winnerStats' ? (
                      <button
                        type="button"
                        onClick={() => updateWidgetGeometry(activeWidget, { enabled: currentWidgetGeom.enabled === false })}
                        className={`studio-elem-vis-btn ${currentWidgetGeom.enabled !== false ? 'is-on' : ''}`}
                      >
                        {currentWidgetGeom.enabled !== false ? 'Enabled' : 'Disabled'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => updateWidgetGeometry(activeWidget, { visible: !currentWidgetGeom.visible })}
                        className={`studio-elem-vis-btn ${currentWidgetGeom.visible !== false ? 'is-on' : ''}`}
                      >
                        {currentWidgetGeom.visible !== false ? 'Visible' : 'Hidden'}
                      </button>
                    )}
                  </div>
                </div>

                {isOutOfBounds && (
                  <div className="oob-warn-pill">
                    {activeWidget === 'leaderboard'
                      ? lbBoundsInfo.overflowsBottom
                        ? `Complete leaderboard (${previewTeams.length} teams, ~${Math.round(lbBoundsInfo.bottom)}px bottom) exceeds 1080px canvas height. Reduce row height, spacing, scale, or raise Y.`
                        : 'Leaderboard or external Champion Rush crown extends horizontally past the 1920px canvas.'
                      : 'Element extends outside the 1920×1080 canvas.'}
                  </div>
                )}

                {activeWidget !== 'mapIntro' && (
                  <>
                    <div className="coord-grid-2">
                      <label className="coord-field">
                        <span>X Position</span>
                        <input
                          type="number"
                          min="0"
                          max="1920"
                          value={currentWidgetGeom.x ?? 0}
                          onChange={(e) => updateWidgetGeometry(activeWidget, { x: Number(e.target.value) })}
                          className="coord-input"
                        />
                      </label>
                      <label className="coord-field">
                        <span>Y Position</span>
                        <input
                          type="number"
                          min="0"
                          max="1080"
                          value={currentWidgetGeom.y ?? 0}
                          onChange={(e) => updateWidgetGeometry(activeWidget, { y: Number(e.target.value) })}
                          className="coord-input"
                        />
                      </label>
                    </div>

                    <div className="inspector-section-title">9-Point Anchor Position</div>
                    <div className="nine-point-pad">
                      {NINE_POINTS.map((pt) => (
                        <button
                          key={pt.id}
                          type="button"
                          onClick={() => snapWidget9Point(activeWidget, pt)}
                          className={`nine-point-btn ${currentWidgetGeom.anchor === pt.id ? 'is-active' : ''}`}
                        >
                          {pt.label}
                        </button>
                      ))}
                    </div>

                    <div className="slider-card">
                      <div className="slider-card-head">
                        <span>Scale</span>
                        <span className="mono-val">{Math.round((currentWidgetGeom.scale ?? 1) * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min="0.5"
                        max="1.6"
                        step="0.05"
                        value={currentWidgetGeom.scale ?? 1}
                        onChange={(e) => updateWidgetGeometry(activeWidget, { scale: Number(e.target.value) })}
                        className="studio-range"
                      />
                    </div>
                  </>
                )}

                {activeWidget === 'leaderboard' && (
                  <>
                    <div className="slider-card">
                      <div className="slider-card-head">
                        <span>Preview Roster ({previewTeams.length} Teams)</span>
                      </div>
                      <div className="lb-preview-mode-row">
                        <button
                          type="button"
                          className={`crown-pos-btn ${lbPreviewMode === 'ff12' ? 'is-active' : ''}`}
                          onClick={() => setLbPreviewMode('ff12')}
                        >
                          Free Fire (12)
                        </button>
                        <button
                          type="button"
                          className={`crown-pos-btn ${lbPreviewMode === 'bgmi16' ? 'is-active' : ''}`}
                          onClick={() => setLbPreviewMode('bgmi16')}
                        >
                          BGMI (16)
                        </button>
                        {Array.isArray(activeTournament?.teams) && activeTournament.teams.length > 0 && (
                          <button
                            type="button"
                            className={`crown-pos-btn ${lbPreviewMode === 'tournament' ? 'is-active' : ''}`}
                            onClick={() => setLbPreviewMode('tournament')}
                          >
                            Roster ({activeTournament.teams.length})
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="slider-card">
                      <div className="slider-card-head">
                        <span>Leaderboard Width</span>
                        <span className="mono-val">{currentWidgetGeom.width ?? 350}px</span>
                      </div>
                      <input
                        type="range"
                        min="260"
                        max="580"
                        step="5"
                        value={currentWidgetGeom.width ?? 350}
                        onChange={(e) => updateWidgetGeometry('leaderboard', { width: Number(e.target.value) })}
                        className="studio-range"
                      />
                    </div>

                    <div className="coord-grid-2">
                      <label className="coord-field">
                        <span>Row Height (px)</span>
                        <input
                          type="number"
                          min="20"
                          max="48"
                          value={currentWidgetGeom.rowHeight ?? 32}
                          onChange={(e) =>
                            updateWidgetGeometry('leaderboard', {
                              rowHeight: Math.max(20, Math.min(48, Number(e.target.value) || 32)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                      <label className="coord-field">
                        <span>Row Spacing (px)</span>
                        <input
                          type="number"
                          min="0"
                          max="14"
                          value={currentWidgetGeom.rowSpacing ?? 4}
                          onChange={(e) =>
                            updateWidgetGeometry('leaderboard', {
                              rowSpacing: Math.max(0, Math.min(14, Number(e.target.value) || 0)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                    </div>

                    <div className="coord-grid-2">
                      <label className="coord-field">
                        <span>Font Size (px)</span>
                        <input
                          type="number"
                          min="10"
                          max="24"
                          value={currentWidgetGeom.fontSize ?? 15}
                          onChange={(e) =>
                            updateWidgetGeometry('leaderboard', {
                              fontSize: Math.max(10, Math.min(24, Number(e.target.value) || 15)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                      <label className="coord-field">
                        <span>Logo Size (px)</span>
                        <input
                          type="number"
                          min="12"
                          max="36"
                          value={currentWidgetGeom.logoSize ?? 22}
                          onChange={(e) =>
                            updateWidgetGeometry('leaderboard', {
                              logoSize: Math.max(12, Math.min(36, Number(e.target.value) || 22)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                    </div>

                    <div className="slider-card">
                      <div className="slider-card-head">
                        <span>Player Indicator Size</span>
                        <span className="mono-val">{currentWidgetGeom.playerIndicatorSize ?? 16}px</span>
                      </div>
                      <input
                        type="range"
                        min="10"
                        max="26"
                        step="1"
                        value={currentWidgetGeom.playerIndicatorSize ?? 16}
                        onChange={(e) =>
                          updateWidgetGeometry('leaderboard', { playerIndicatorSize: Number(e.target.value) })
                        }
                        className="studio-range"
                      />
                    </div>

                    <div className="inspector-section-title" style={{ marginTop: 4 }}>
                      Champion Rush Crown &amp; Highlight
                    </div>

                    <div className="slider-card">
                      <div className="slider-card-head">
                        <span>Crown Position (External)</span>
                      </div>
                      <div className="crown-pos-seg">
                        <button
                          type="button"
                          className={`crown-pos-btn ${(currentWidgetGeom.crownPosition || 'left') === 'left' ? 'is-active' : ''}`}
                          onClick={() => updateWidgetGeometry('leaderboard', { crownPosition: 'left' })}
                        >
                          Left
                        </button>
                        <button
                          type="button"
                          className={`crown-pos-btn ${currentWidgetGeom.crownPosition === 'right' ? 'is-active' : ''}`}
                          onClick={() => updateWidgetGeometry('leaderboard', { crownPosition: 'right' })}
                        >
                          Right
                        </button>
                      </div>
                    </div>

                    <div className="coord-grid-2">
                      <label className="coord-field">
                        <span>Crown Size (px)</span>
                        <input
                          type="number"
                          min="12"
                          max="36"
                          value={currentWidgetGeom.crownSize ?? 20}
                          onChange={(e) =>
                            updateWidgetGeometry('leaderboard', {
                              crownSize: Math.max(12, Math.min(36, Number(e.target.value) || 20)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                      <label className="coord-field">
                        <span>Edge Distance (px)</span>
                        <input
                          type="number"
                          min="2"
                          max="32"
                          value={currentWidgetGeom.crownDistance ?? 8}
                          onChange={(e) =>
                            updateWidgetGeometry('leaderboard', {
                              crownDistance: Math.max(2, Math.min(32, Number(e.target.value) || 8)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                    </div>

                    <div className="color-pickers-list">
                      <label className="color-picker-row">
                        <span>Crown Color</span>
                        <div className="color-picker-right">
                          <span className="color-hex-code">{currentWidgetGeom.crownColor || '#facc15'}</span>
                          <input
                            type="color"
                            value={currentWidgetGeom.crownColor || '#facc15'}
                            onChange={(e) => updateWidgetGeometry('leaderboard', { crownColor: e.target.value })}
                            className="color-native-input"
                          />
                        </div>
                      </label>
                      <label className="color-picker-row">
                        <span>Qualified Row Color</span>
                        <div className="color-picker-right">
                          <span className="color-hex-code">
                            {currentWidgetGeom.qualifiedHighlightColor || '#facc15'}
                          </span>
                          <input
                            type="color"
                            value={currentWidgetGeom.qualifiedHighlightColor || '#facc15'}
                            onChange={(e) =>
                              updateWidgetGeometry('leaderboard', { qualifiedHighlightColor: e.target.value })
                            }
                            className="color-native-input"
                          />
                        </div>
                      </label>
                    </div>

                    <div className="slider-card">
                      <div className="slider-card-head">
                        <span>Highlight Intensity</span>
                        <span className="mono-val">
                          {Math.round((currentWidgetGeom.qualifiedHighlightIntensity ?? 0.78) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0.15"
                        max="1.0"
                        step="0.05"
                        value={currentWidgetGeom.qualifiedHighlightIntensity ?? 0.78}
                        onChange={(e) =>
                          updateWidgetGeometry('leaderboard', {
                            qualifiedHighlightIntensity: Number(e.target.value),
                          })
                        }
                        className="studio-range"
                      />
                    </div>

                    <div className="slider-card">
                      <div className="slider-card-head">
                        <span>Slide Animation Direction</span>
                        <span className="mono-val">
                          {(currentWidgetGeom.animationDirection || 'auto').toUpperCase()}
                        </span>
                      </div>
                      <div className="crown-pos-seg">
                        {[
                          { id: 'auto', label: 'Auto' },
                          { id: 'left', label: 'Left' },
                          { id: 'right', label: 'Right' },
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            className={`crown-pos-btn ${(currentWidgetGeom.animationDirection || 'auto') === opt.id ? 'is-active' : ''}`}
                            onClick={() => updateWidgetGeometry('leaderboard', { animationDirection: opt.id })}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        onClick={() => setPreviewLbHidden((h) => !h)}
                        className="studio-btn-secondary"
                        style={{ flex: 1, padding: '6px 8px', fontSize: '0.7rem' }}
                      >
                        {previewLbHidden ? 'Slide In' : 'Slide Out'}
                      </button>
                      <button
                        type="button"
                        onClick={handleSimulateLbRowElimination}
                        className="btn-esports"
                        style={{ flex: 1, padding: '6px 8px', fontSize: '0.7rem' }}
                        title="Simulate a team elimination highlight & smooth FLIP row reorder using sample data"
                      >
                        Simulate Row Elim
                      </button>
                    </div>

                    {simEliminatedIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSimEliminatedIds([])}
                        className="studio-btn-secondary"
                        style={{ width: '100%', padding: '5px 10px', fontSize: '0.7rem' }}
                      >
                        Reset Simulated Eliminations ({simEliminatedIds.length})
                      </button>
                    )}

                    <label className="auto-top4-row">
                      <input
                        type="checkbox"
                        checked={formData.layout_geometry.autoTop4Mode !== false}
                        onChange={(e) =>
                          setFormData((p) => ({
                            ...p,
                            layout_geometry: { ...p.layout_geometry, autoTop4Mode: e.target.checked },
                          }))
                        }
                      />
                      <span>Auto-Switch to Top-4 Strip (&lt;= 4 Squads)</span>
                    </label>
                  </>
                )}

                {activeWidget === 'top4Box' && (
                  <>
                    <div className="slider-card">
                      <div className="slider-card-head">
                        <span>Show Win Percentage</span>
                        <button
                          type="button"
                          className={`crown-pos-btn ${currentWidgetGeom.showWinPercentage !== false ? 'is-active' : ''}`}
                          onClick={() =>
                            updateWidgetGeometry('top4Box', {
                              showWinPercentage: !(currentWidgetGeom.showWinPercentage !== false),
                            })
                          }
                        >
                          {currentWidgetGeom.showWinPercentage !== false ? 'ON' : 'OFF'}
                        </button>
                      </div>
                    </div>

                    <div className="coord-grid-2">
                      <label className="coord-field">
                        <span>Pct Size (px)</span>
                        <input
                          type="number"
                          min="10"
                          max="28"
                          value={currentWidgetGeom.pctFontSize ?? 16}
                          onChange={(e) =>
                            updateWidgetGeometry('top4Box', {
                              pctFontSize: Math.max(10, Math.min(28, Number(e.target.value) || 16)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                      <label className="coord-field">
                        <span>Pct Spacing (px)</span>
                        <input
                          type="number"
                          min="4"
                          max="24"
                          value={currentWidgetGeom.pctSpacing ?? 10}
                          onChange={(e) =>
                            updateWidgetGeometry('top4Box', {
                              pctSpacing: Math.max(4, Math.min(24, Number(e.target.value) || 10)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                    </div>

                    <div className="color-pickers-list">
                      <label className="color-picker-row">
                        <span>Percentage Text Color</span>
                        <div className="color-picker-right">
                          <span className="color-hex-code">{currentWidgetGeom.pctColor || '#38bdf8'}</span>
                          <input
                            type="color"
                            value={currentWidgetGeom.pctColor || '#38bdf8'}
                            onChange={(e) => updateWidgetGeometry('top4Box', { pctColor: e.target.value })}
                            className="color-native-input"
                          />
                        </div>
                      </label>
                    </div>

                    <div className="slider-card">
                      <div className="slider-card-head">
                        <span>Preview Remaining Teams</span>
                        <span className="mono-val">SAMPLE DATA</span>
                      </div>
                      <div className="crown-pos-seg">
                        {[4, 3, 2].map((cnt) => (
                          <button
                            key={cnt}
                            type="button"
                            className={`crown-pos-btn ${wpPreviewCount === cnt ? 'is-active' : ''}`}
                            onClick={() => setWpPreviewCount(cnt)}
                          >
                            {cnt} Teams
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="wp-sim-box">
                      <div className="wp-sim-head">Simulate Squad Stats (Sample Only)</div>
                      {wpSampleTeams.slice(0, wpPreviewCount).map((st) => (
                        <div key={st.id} className="wp-sim-row">
                          <span className="wp-sim-tag">{st.team_tag}</span>
                          <label className="wp-sim-ctrl">
                            <span>Alive</span>
                            <input
                              type="number"
                              min="1"
                              max="4"
                              value={st.alive_players}
                              onChange={(e) =>
                                updateWpSampleTeam(st.id, { alive_players: parseInt(e.target.value, 10) || 1 })
                              }
                            />
                          </label>
                          <label className="wp-sim-ctrl">
                            <span>Knock</span>
                            <input
                              type="number"
                              min="0"
                              max={st.alive_players}
                              value={st.knocked_players}
                              onChange={(e) =>
                                updateWpSampleTeam(st.id, { knocked_players: parseInt(e.target.value, 10) || 0 })
                              }
                            />
                          </label>
                          <label className="wp-sim-ctrl">
                            <span>Kills</span>
                            <input
                              type="number"
                              min="0"
                              max="50"
                              value={st.kills}
                              onChange={(e) =>
                                updateWpSampleTeam(st.id, { kills: parseInt(e.target.value, 10) || 0 })
                              }
                            />
                          </label>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {activeWidget === 'matchRibbon' && (
                  <>
                    <div className="coord-grid-2">
                      <label className="coord-field">
                        <span>Width (px)</span>
                        <input
                          type="number"
                          min="140"
                          max="540"
                          value={currentWidgetGeom.width ?? 260}
                          onChange={(e) =>
                            updateWidgetGeometry('matchRibbon', {
                              width: Math.max(140, Math.min(540, Number(e.target.value) || 260)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                      <label className="coord-field">
                        <span>Height (px)</span>
                        <input
                          type="number"
                          min="44"
                          max="180"
                          value={currentWidgetGeom.height ?? 76}
                          onChange={(e) =>
                            updateWidgetGeometry('matchRibbon', {
                              height: Math.max(44, Math.min(180, Number(e.target.value) || 76)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                    </div>

                    <div className="coord-grid-2">
                      <label className="coord-field">
                        <span>Logo Size (px)</span>
                        <input
                          type="number"
                          min="20"
                          max="120"
                          value={currentWidgetGeom.logoSize ?? 48}
                          onChange={(e) =>
                            updateWidgetGeometry('matchRibbon', {
                              logoSize: Math.max(20, Math.min(120, Number(e.target.value) || 48)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                      <label className="coord-field">
                        <span>Padding (px)</span>
                        <input
                          type="number"
                          min="4"
                          max="32"
                          value={currentWidgetGeom.padding ?? 12}
                          onChange={(e) =>
                            updateWidgetGeometry('matchRibbon', {
                              padding: Math.max(4, Math.min(32, Number(e.target.value) || 12)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                    </div>

                    <div className="coord-grid-2">
                      <label className="coord-field">
                        <span>Game Font (px)</span>
                        <input
                          type="number"
                          min="11"
                          max="44"
                          value={currentWidgetGeom.gameFontSize ?? 22}
                          onChange={(e) =>
                            updateWidgetGeometry('matchRibbon', {
                              gameFontSize: Math.max(11, Math.min(44, Number(e.target.value) || 22)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                      <label className="coord-field">
                        <span>Map Font (px)</span>
                        <input
                          type="number"
                          min="9"
                          max="30"
                          value={currentWidgetGeom.mapFontSize ?? 13}
                          onChange={(e) =>
                            updateWidgetGeometry('matchRibbon', {
                              mapFontSize: Math.max(9, Math.min(30, Number(e.target.value) || 13)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                    </div>

                    <div className="slider-card">
                      <div className="slider-card-head">
                        <span>Logo–Text Spacing</span>
                        <span className="mono-val">{currentWidgetGeom.gap ?? 12}px</span>
                      </div>
                      <input
                        type="range"
                        min="4"
                        max="32"
                        step="1"
                        value={currentWidgetGeom.gap ?? 12}
                        onChange={(e) => updateWidgetGeometry('matchRibbon', { gap: Number(e.target.value) })}
                        className="studio-range"
                      />
                    </div>

                    <div className="slider-card">
                      <div className="slider-card-head">
                        <span>Ribbon Opacity</span>
                        <span className="mono-val">{Math.round((currentWidgetGeom.bgOpacity ?? 0.94) * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min="0.2"
                        max="1"
                        step="0.02"
                        value={currentWidgetGeom.bgOpacity ?? 0.94}
                        onChange={(e) => updateWidgetGeometry('matchRibbon', { bgOpacity: Number(e.target.value) })}
                        className="studio-range"
                      />
                    </div>

                    <div className="color-pickers-list">
                      <label className="color-picker-row">
                        <span>Background Color</span>
                        <div className="color-picker-right">
                          <span className="color-hex-code">
                            {currentWidgetGeom.bgColor || themeColors.rowBgColor}
                          </span>
                          <input
                            type="color"
                            value={currentWidgetGeom.bgColor || themeColors.rowBgColor}
                            onChange={(e) => updateWidgetGeometry('matchRibbon', { bgColor: e.target.value })}
                            className="color-native-input"
                          />
                        </div>
                      </label>
                      <label className="color-picker-row">
                        <span>Text Color</span>
                        <div className="color-picker-right">
                          <span className="color-hex-code">
                            {currentWidgetGeom.textColor || themeColors.textColor}
                          </span>
                          <input
                            type="color"
                            value={currentWidgetGeom.textColor || themeColors.textColor}
                            onChange={(e) => updateWidgetGeometry('matchRibbon', { textColor: e.target.value })}
                            className="color-native-input"
                          />
                        </div>
                      </label>
                      <label className="color-picker-row">
                        <span>Accent / Game Color</span>
                        <div className="color-picker-right">
                          <span className="color-hex-code">
                            {currentWidgetGeom.accentColor || themeColors.accentColor}
                          </span>
                          <input
                            type="color"
                            value={currentWidgetGeom.accentColor || themeColors.accentColor}
                            onChange={(e) => updateWidgetGeometry('matchRibbon', { accentColor: e.target.value })}
                            className="color-native-input"
                          />
                        </div>
                      </label>
                      <label className="color-picker-row">
                        <span>Border Color</span>
                        <div className="color-picker-right">
                          <span className="color-hex-code">
                            {currentWidgetGeom.borderColor || themeColors.accentColor}
                          </span>
                          <input
                            type="color"
                            value={currentWidgetGeom.borderColor || themeColors.accentColor}
                            onChange={(e) => updateWidgetGeometry('matchRibbon', { borderColor: e.target.value })}
                            className="color-native-input"
                          />
                        </div>
                      </label>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        updateWidgetGeometry('matchRibbon', {
                          bgColor: null,
                          textColor: null,
                          accentColor: null,
                          borderColor: null,
                        })
                      }
                      className="studio-btn-secondary"
                      style={{ width: '100%', padding: '6px 10px', fontSize: '0.72rem' }}
                    >
                      Sync Ribbon Colors with Theme
                    </button>
                  </>
                )}

                {activeWidget === 'eliminationBanner' && (
                  <>
                    <div className="slider-card">
                      <div className="slider-card-head">
                        <span>Graphic Width</span>
                        <span className="mono-val">{currentWidgetGeom.width ?? 680}px</span>
                      </div>
                      <input
                        type="range"
                        min="420"
                        max="1200"
                        step="10"
                        value={currentWidgetGeom.width ?? 680}
                        onChange={(e) =>
                          updateWidgetGeometry('eliminationBanner', {
                            width: Number(e.target.value),
                            photoWidth: Math.min(Number(e.target.value), currentWidgetGeom.photoWidth ?? 640),
                          })
                        }
                        className="studio-range"
                      />
                    </div>

                    <div className="coord-grid-2">
                      <label className="coord-field">
                        <span>Photo Width</span>
                        <input
                          type="number"
                          min="240"
                          max="1200"
                          value={currentWidgetGeom.photoWidth ?? 640}
                          onChange={(e) =>
                            updateWidgetGeometry('eliminationBanner', {
                              photoWidth: Math.max(200, Math.min(1200, Number(e.target.value) || 640)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                      <label className="coord-field">
                        <span>Photo Height</span>
                        <input
                          type="number"
                          min="120"
                          max="560"
                          value={currentWidgetGeom.photoHeight ?? 280}
                          onChange={(e) =>
                            updateWidgetGeometry('eliminationBanner', {
                              photoHeight: Math.max(100, Math.min(600, Number(e.target.value) || 280)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                    </div>

                    <div className="coord-grid-2">
                      <label className="coord-field">
                        <span>Strip Height</span>
                        <input
                          type="number"
                          min="50"
                          max="140"
                          value={currentWidgetGeom.stripHeight ?? 74}
                          onChange={(e) =>
                            updateWidgetGeometry('eliminationBanner', {
                              stripHeight: Math.max(48, Math.min(140, Number(e.target.value) || 74)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                      <label className="coord-field">
                        <span>Logo Size</span>
                        <input
                          type="number"
                          min="28"
                          max="96"
                          value={currentWidgetGeom.logoSize ?? 48}
                          onChange={(e) =>
                            updateWidgetGeometry('eliminationBanner', {
                              logoSize: Math.max(24, Math.min(96, Number(e.target.value) || 48)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                    </div>

                    <div className="coord-grid-2">
                      <label className="coord-field">
                        <span>Text Size (px)</span>
                        <input
                          type="number"
                          min="14"
                          max="40"
                          value={currentWidgetGeom.textSize ?? 22}
                          onChange={(e) =>
                            updateWidgetGeometry('eliminationBanner', {
                              textSize: Math.max(12, Math.min(42, Number(e.target.value) || 22)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                      <label className="coord-field">
                        <span>Duration (ms)</span>
                        <input
                          type="number"
                          min="2000"
                          max="10000"
                          step="250"
                          value={currentWidgetGeom.durationMs ?? 4000}
                          onChange={(e) =>
                            updateWidgetGeometry('eliminationBanner', {
                              durationMs: Math.max(2000, Math.min(10000, Number(e.target.value) || 4000)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                    </div>

                    <div className="slider-card">
                      <div className="slider-card-head">
                        <span>Preview Team / Aspect Test</span>
                      </div>
                      <select
                        value={elimPreviewPresetId}
                        onChange={(e) => setElimPreviewPresetId(e.target.value)}
                        className="studio-preset-select"
                        style={{ width: '100%' }}
                      >
                        <optgroup label="Built-In Aspect Ratio & Fallback Samples">
                          {SAMPLE_ELIMINATION_PRESETS.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label}
                            </option>
                          ))}
                        </optgroup>
                        {realTournamentTeams.length > 0 && (
                          <optgroup label="Your Tournament Teams">
                            {realTournamentTeams.map((rt) => (
                              <option key={rt.id} value={`real_${rt.id}`}>
                                {rt.team_name} [{rt.team_tag}]
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    </div>

                    <button
                      type="button"
                      onClick={handlePlayEliminationPreview}
                      className="btn-esports"
                      style={{ width: '100%', padding: '8px 12px', fontSize: '0.78rem' }}
                    >
                      {isPreviewAnimating ? 'Playing Elimination Animation...' : 'Preview Elimination Animation'}
                    </button>
                  </>
                )}

                {activeWidget === 'newKillLeader' && (
                  <>
                    <div className="slider-card">
                      <div className="slider-card-head">
                        <span>Graphic Width</span>
                        <span className="mono-val">{currentWidgetGeom.width ?? 440}px</span>
                      </div>
                      <input
                        type="range"
                        min="280"
                        max="820"
                        step="10"
                        value={currentWidgetGeom.width ?? 440}
                        onChange={(e) => updateWidgetGeometry('newKillLeader', { width: Number(e.target.value) })}
                        className="studio-range"
                      />
                    </div>

                    <div className="coord-grid-2">
                      <label className="coord-field">
                        <span>Height (px)</span>
                        <input
                          type="number"
                          min="56"
                          max="160"
                          value={currentWidgetGeom.height ?? 84}
                          onChange={(e) =>
                            updateWidgetGeometry('newKillLeader', {
                              height: Math.max(56, Math.min(160, Number(e.target.value) || 84)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                      <label className="coord-field">
                        <span>Logo Size (px)</span>
                        <input
                          type="number"
                          min="28"
                          max="96"
                          value={currentWidgetGeom.logoSize ?? 52}
                          onChange={(e) =>
                            updateWidgetGeometry('newKillLeader', {
                              logoSize: Math.max(28, Math.min(96, Number(e.target.value) || 52)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                    </div>

                    <div className="coord-grid-2">
                      <label className="coord-field">
                        <span>Text Font Size</span>
                        <input
                          type="number"
                          min="14"
                          max="44"
                          value={currentWidgetGeom.fontSize ?? 24}
                          onChange={(e) =>
                            updateWidgetGeometry('newKillLeader', {
                              fontSize: Math.max(14, Math.min(44, Number(e.target.value) || 24)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                      <label className="coord-field">
                        <span>Duration (ms)</span>
                        <input
                          type="number"
                          min="1500"
                          max="6000"
                          step="100"
                          value={currentWidgetGeom.durationMs ?? 2500}
                          onChange={(e) =>
                            updateWidgetGeometry('newKillLeader', {
                              durationMs: Math.max(1500, Math.min(6000, Number(e.target.value) || 2500)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                    </div>

                    <div className="slider-card">
                      <div className="slider-card-head">
                        <span>Background Opacity</span>
                        <span className="mono-val">
                          {Math.round((currentWidgetGeom.bgOpacity ?? 0.94) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0.3"
                        max="1"
                        step="0.02"
                        value={currentWidgetGeom.bgOpacity ?? 0.94}
                        onChange={(e) =>
                          updateWidgetGeometry('newKillLeader', { bgOpacity: Number(e.target.value) })
                        }
                        className="studio-range"
                      />
                    </div>

                    <details className="tb-advanced-details">
                      <summary>Advanced Colors (Optional Override)</summary>
                      <div className="color-pickers-list">
                        <label className="color-picker-row">
                          <span>Background Color</span>
                          <div className="color-picker-right">
                            <span className="color-hex-code">{currentWidgetGeom.bgColor || activeThemeResolved.panelColor}</span>
                            <input
                              type="color"
                              value={currentWidgetGeom.bgColor || activeThemeResolved.panelColor}
                              onChange={(e) => updateWidgetGeometry('newKillLeader', { bgColor: e.target.value })}
                              className="color-native-input"
                            />
                          </div>
                        </label>
                        <label className="color-picker-row">
                          <span>Text Color</span>
                          <div className="color-picker-right">
                            <span className="color-hex-code">{currentWidgetGeom.textColor || activeThemeResolved.textColor}</span>
                            <input
                              type="color"
                              value={currentWidgetGeom.textColor || activeThemeResolved.textColor}
                              onChange={(e) => updateWidgetGeometry('newKillLeader', { textColor: e.target.value })}
                              className="color-native-input"
                            />
                          </div>
                        </label>
                        <label className="color-picker-row">
                          <span>Accent Color</span>
                          <div className="color-picker-right">
                            <span className="color-hex-code">{currentWidgetGeom.accentColor || activeThemeResolved.accentColor}</span>
                            <input
                              type="color"
                              value={currentWidgetGeom.accentColor || activeThemeResolved.accentColor}
                              onChange={(e) => updateWidgetGeometry('newKillLeader', { accentColor: e.target.value })}
                              className="color-native-input"
                            />
                          </div>
                        </label>
                      </div>
                    </details>

                    <label className="coord-field" style={{ marginBottom: '10px' }}>
                      <span>Example Team Logo</span>
                      <select
                        value={klPreviewPresetId}
                        onChange={(e) => setKlPreviewPresetId(e.target.value)}
                        className="coord-input"
                      >
                        {SAMPLE_ELIMINATION_PRESETS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                        {realTournamentTeams.map((rt) => (
                          <option key={rt.id} value={`real_${rt.id}`}>
                            {rt.team_name} [{rt.team_tag}]
                          </option>
                        ))}
                      </select>
                    </label>

                    <button
                      type="button"
                      onClick={handlePlayKillLeaderPreview}
                      className="btn-esports"
                      style={{ width: '100%', padding: '8px 12px', fontSize: '0.78rem' }}
                    >
                      {isKlPreviewAnimating ? 'Playing Animation...' : 'Preview Animation'}
                    </button>
                  </>
                )}

                {activeWidget === 'mapIntro' && (
                  <>
                    <div className="inspector-toggle-list">
                      <button
                        type="button"
                        onClick={() => updateWidgetGeometry('mapIntro', { enabled: currentWidgetGeom.enabled === false })}
                        className={`inspector-switch-row ${currentWidgetGeom.enabled !== false ? 'is-on' : ''}`}
                      >
                        <span>Enable Map Introduction</span>
                        <span>{currentWidgetGeom.enabled !== false ? 'ON' : 'OFF'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => updateWidgetGeometry('mapIntro', { showMatchNumber: currentWidgetGeom.showMatchNumber === false })}
                        className={`inspector-switch-row ${currentWidgetGeom.showMatchNumber !== false ? 'is-on' : ''}`}
                      >
                        <span>Show Match Number</span>
                        <span>{currentWidgetGeom.showMatchNumber !== false ? 'ON' : 'OFF'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => updateWidgetGeometry('mapIntro', { showGameName: currentWidgetGeom.showGameName === false })}
                        className={`inspector-switch-row ${currentWidgetGeom.showGameName !== false ? 'is-on' : ''}`}
                      >
                        <span>Show Game Name</span>
                        <span>{currentWidgetGeom.showGameName !== false ? 'ON' : 'OFF'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => updateWidgetGeometry('mapIntro', { showLogo: currentWidgetGeom.showLogo === false })}
                        className={`inspector-switch-row ${currentWidgetGeom.showLogo !== false ? 'is-on' : ''}`}
                      >
                        <span>Show Tournament Logo</span>
                        <span>{currentWidgetGeom.showLogo !== false ? 'ON' : 'OFF'}</span>
                      </button>
                    </div>

                    <div className="coord-grid-2">
                      <label className="coord-field">
                        <span>Map Center X</span>
                        <input
                          type="number"
                          min="160"
                          max="1760"
                          value={currentWidgetGeom.mapImageX ?? 960}
                          onChange={(e) => updateWidgetGeometry('mapIntro', { mapImageX: Number(e.target.value) })}
                          className="coord-input"
                        />
                      </label>
                      <label className="coord-field">
                        <span>Map Center Y</span>
                        <input
                          type="number"
                          min="120"
                          max="960"
                          value={currentWidgetGeom.mapImageY ?? 455}
                          onChange={(e) => updateWidgetGeometry('mapIntro', { mapImageY: Number(e.target.value) })}
                          className="coord-input"
                        />
                      </label>
                    </div>

                    <div className="coord-grid-2">
                      <label className="coord-field">
                        <span>Map Width (px)</span>
                        <input
                          type="number"
                          min="320"
                          max="1680"
                          value={currentWidgetGeom.mapImageWidth ?? 880}
                          onChange={(e) =>
                            updateWidgetGeometry('mapIntro', {
                              mapImageWidth: Math.max(320, Math.min(1680, Number(e.target.value) || 880)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                      <label className="coord-field">
                        <span>Map Height (px)</span>
                        <input
                          type="number"
                          min="220"
                          max="880"
                          value={currentWidgetGeom.mapImageHeight ?? 560}
                          onChange={(e) =>
                            updateWidgetGeometry('mapIntro', {
                              mapImageHeight: Math.max(220, Math.min(880, Number(e.target.value) || 560)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                    </div>

                    <div className="coord-grid-2">
                      <label className="coord-field">
                        <span>Title X</span>
                        <input
                          type="number"
                          min="160"
                          max="1760"
                          value={currentWidgetGeom.mapNameX ?? 960}
                          onChange={(e) => updateWidgetGeometry('mapIntro', { mapNameX: Number(e.target.value) })}
                          className="coord-input"
                        />
                      </label>
                      <label className="coord-field">
                        <span>Title Y</span>
                        <input
                          type="number"
                          min="120"
                          max="1000"
                          value={currentWidgetGeom.mapNameY ?? 830}
                          onChange={(e) => updateWidgetGeometry('mapIntro', { mapNameY: Number(e.target.value) })}
                          className="coord-input"
                        />
                      </label>
                    </div>

                    <div className="coord-grid-2">
                      <label className="coord-field">
                        <span>Map Name Size</span>
                        <input
                          type="number"
                          min="28"
                          max="140"
                          value={currentWidgetGeom.mapNameFontSize ?? 74}
                          onChange={(e) =>
                            updateWidgetGeometry('mapIntro', {
                              mapNameFontSize: Math.max(28, Math.min(140, Number(e.target.value) || 74)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                      <label className="coord-field">
                        <span>Match Font Size</span>
                        <input
                          type="number"
                          min="14"
                          max="54"
                          value={currentWidgetGeom.matchNumberFontSize ?? 26}
                          onChange={(e) =>
                            updateWidgetGeometry('mapIntro', {
                              matchNumberFontSize: Math.max(14, Math.min(54, Number(e.target.value) || 26)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                    </div>

                    <div className="coord-grid-2">
                      <label className="coord-field">
                        <span>Entrance Style</span>
                        <select
                          value={currentWidgetGeom.entranceStyle || 'cinematic-zoom'}
                          onChange={(e) => updateWidgetGeometry('mapIntro', { entranceStyle: e.target.value })}
                          className="coord-input"
                        >
                          <option value="cinematic-zoom">Cinematic Zoom</option>
                          <option value="fade-slide">Fade &amp; Slide</option>
                          <option value="tactical-reveal">Tactical Reveal</option>
                        </select>
                      </label>
                      <label className="coord-field">
                        <span>Duration (ms)</span>
                        <input
                          type="number"
                          min="2000"
                          max="10000"
                          step="250"
                          value={currentWidgetGeom.durationMs ?? 4500}
                          onChange={(e) =>
                            updateWidgetGeometry('mapIntro', {
                              durationMs: Math.max(2000, Math.min(10000, Number(e.target.value) || 4500)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                    </div>

                    <details className="tb-advanced-details">
                      <summary>Advanced Colors (Optional Override)</summary>
                      <div className="color-pickers-list">
                        <label className="color-picker-row">
                          <span>Background Color</span>
                          <div className="color-picker-right">
                            <span className="color-hex-code">{currentWidgetGeom.bgColor || activeThemeResolved.bgColor}</span>
                            <input
                              type="color"
                              value={currentWidgetGeom.bgColor || activeThemeResolved.bgColor}
                              onChange={(e) => updateWidgetGeometry('mapIntro', { bgColor: e.target.value })}
                              className="color-native-input"
                            />
                          </div>
                        </label>
                        <label className="color-picker-row">
                          <span>Accent Color</span>
                          <div className="color-picker-right">
                            <span className="color-hex-code">{currentWidgetGeom.accentColor || activeThemeResolved.accentColor}</span>
                            <input
                              type="color"
                              value={currentWidgetGeom.accentColor || activeThemeResolved.accentColor}
                              onChange={(e) => updateWidgetGeometry('mapIntro', { accentColor: e.target.value })}
                              className="color-native-input"
                            />
                          </div>
                        </label>
                        <label className="color-picker-row">
                          <span>Map Name Color</span>
                          <div className="color-picker-right">
                            <span className="color-hex-code">{currentWidgetGeom.mapNameColor || activeThemeResolved.textColor}</span>
                            <input
                              type="color"
                              value={currentWidgetGeom.mapNameColor || activeThemeResolved.textColor}
                              onChange={(e) => updateWidgetGeometry('mapIntro', { mapNameColor: e.target.value })}
                              className="color-native-input"
                            />
                          </div>
                        </label>
                        <label className="color-picker-row">
                          <span>Match Label Color</span>
                          <div className="color-picker-right">
                            <span className="color-hex-code">{currentWidgetGeom.matchNumberColor || activeThemeResolved.accentColor}</span>
                            <input
                              type="color"
                              value={currentWidgetGeom.matchNumberColor || activeThemeResolved.accentColor}
                              onChange={(e) => updateWidgetGeometry('mapIntro', { matchNumberColor: e.target.value })}
                              className="color-native-input"
                            />
                          </div>
                        </label>
                      </div>
                    </details>

                    <label className="coord-field" style={{ marginBottom: '10px' }}>
                      <span>Preview Map (Centralized Catalog)</span>
                      <select
                        value={miPreviewMapId}
                        onChange={(e) => setMiPreviewMapId(e.target.value)}
                        className="coord-input"
                      >
                        {getAllCatalogMaps().map((m) => (
                          <option key={m.id} value={m.id}>
                            [{m.game}] {m.name}{m.isTdm ? ` (${m.mode})` : ''} {m.hasAsset ? '' : '(Text Fallback)'}
                          </option>
                        ))}
                      </select>
                    </label>

                    <button
                      type="button"
                      onClick={handlePlayMapIntroPreview}
                      className="btn-esports"
                      style={{ width: '100%', padding: '8px 12px', fontSize: '0.78rem' }}
                    >
                      {isMiPreviewAnimating ? 'Playing Map Intro...' : 'Preview Map Intro'}
                    </button>
                  </>
                )}

                {activeWidget === 'teamLogoIntro' && (
                  <>
                    <div className="inspector-toggle-list">
                      <button
                        type="button"
                        onClick={() => updateTimingField('teamLogoIntro', { enabled: resolvedTiming.teamLogoIntro?.enabled === false })}
                        className={`inspector-switch-row ${resolvedTiming.teamLogoIntro?.enabled !== false ? 'is-on' : ''}`}
                      >
                        <span>Enable Team Logo Introduction</span>
                        <span>{resolvedTiming.teamLogoIntro?.enabled !== false ? 'ON' : 'OFF'}</span>
                      </button>
                    </div>
                    <label className="coord-field" style={{ marginBottom: '10px' }}>
                      <span>Display Duration (sec)</span>
                      <input
                        type="number"
                        min={2}
                        max={30}
                        step={0.5}
                        value={resolvedTiming.teamLogoIntro?.visibleDurationSec ?? 5}
                        onChange={(e) => updateTimingField('teamLogoIntro', { visibleDurationSec: Number(e.target.value) })}
                        className="coord-input"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handlePlayTeamLogoIntroPreview}
                      className="btn-esports"
                      style={{ width: '100%', padding: '8px 12px', fontSize: '0.78rem' }}
                    >
                      {isTliPreviewAnimating ? 'Playing Logo Intro...' : 'Preview Animation'}
                    </button>
                  </>
                )}

                {activeWidget === 'teamImageIntro' && (
                  <>
                    <div className="inspector-toggle-list">
                      <button
                        type="button"
                        onClick={() => updateTimingField('teamImageIntro', { enabled: resolvedTiming.teamImageIntro?.enabled === false })}
                        className={`inspector-switch-row ${resolvedTiming.teamImageIntro?.enabled !== false ? 'is-on' : ''}`}
                      >
                        <span>Enable Team Image Introduction</span>
                        <span>{resolvedTiming.teamImageIntro?.enabled !== false ? 'ON' : 'OFF'}</span>
                      </button>
                    </div>
                    <div className="coord-grid-2" style={{ marginBottom: '10px' }}>
                      <label className="coord-field">
                        <span>Page Hold Duration (sec)</span>
                        <input
                          type="number"
                          min={2}
                          max={30}
                          step={0.5}
                          value={resolvedTiming.teamImageIntro?.visibleDurationSec ?? 5}
                          onChange={(e) => updateTimingField('teamImageIntro', { visibleDurationSec: Number(e.target.value) })}
                          className="coord-input"
                        />
                      </label>
                      <label className="coord-field">
                        <span>Preview Page</span>
                        <select
                          value={Math.min(tiiPreviewPageIdx, Math.max(0, Math.ceil(previewTeams.length / 6) - 1))}
                          onChange={(e) => setTiiPreviewPageIdx(Number(e.target.value) || 0)}
                          className="coord-input"
                        >
                          {Array.from({ length: Math.max(1, Math.ceil(previewTeams.length / 6)) }).map((_, i) => (
                            <option key={i} value={i}>
                              Page {i + 1}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <button
                      type="button"
                      onClick={handlePlayTeamImageIntroPreview}
                      className="btn-esports"
                      style={{ width: '100%', padding: '8px 12px', fontSize: '0.78rem' }}
                    >
                      {isTiiPreviewAnimating ? 'Playing Image Intro...' : 'Preview Animation'}
                    </button>
                  </>
                )}

                {activeWidget === 'winnerStats' && (
                  <>
                    <div className="inspector-toggle-list">
                      <button
                        type="button"
                        onClick={() => updateWidgetGeometry('winnerStats', { enabled: currentWidgetGeom.enabled === false })}
                        className={`inspector-switch-row ${currentWidgetGeom.enabled !== false ? 'is-on' : ''}`}
                      >
                        <span>Enable Winner Statistics</span>
                        <span>{currentWidgetGeom.enabled !== false ? 'ON' : 'OFF'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => updateWidgetGeometry('winnerStats', { showPhoto: currentWidgetGeom.showPhoto === false })}
                        className={`inspector-switch-row ${currentWidgetGeom.showPhoto !== false ? 'is-on' : ''}`}
                      >
                        <span>Show Team Photograph</span>
                        <span>{currentWidgetGeom.showPhoto !== false ? 'ON' : 'OFF'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => updateWidgetGeometry('winnerStats', { showLogo: currentWidgetGeom.showLogo === false })}
                        className={`inspector-switch-row ${currentWidgetGeom.showLogo !== false ? 'is-on' : ''}`}
                      >
                        <span>Show Team Logo</span>
                        <span>{currentWidgetGeom.showLogo !== false ? 'ON' : 'OFF'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => updateWidgetGeometry('winnerStats', { showPlacement: currentWidgetGeom.showPlacement === false })}
                        className={`inspector-switch-row ${currentWidgetGeom.showPlacement !== false ? 'is-on' : ''}`}
                      >
                        <span>Show Final Placement</span>
                        <span>{currentWidgetGeom.showPlacement !== false ? 'ON' : 'OFF'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => updateWidgetGeometry('winnerStats', { showPlacementPoints: currentWidgetGeom.showPlacementPoints === false })}
                        className={`inspector-switch-row ${currentWidgetGeom.showPlacementPoints !== false ? 'is-on' : ''}`}
                      >
                        <span>Show Placement Points</span>
                        <span>{currentWidgetGeom.showPlacementPoints !== false ? 'ON' : 'OFF'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => updateWidgetGeometry('winnerStats', { showMatchPoints: currentWidgetGeom.showMatchPoints === false })}
                        className={`inspector-switch-row ${currentWidgetGeom.showMatchPoints !== false ? 'is-on' : ''}`}
                      >
                        <span>Show Match Total Points</span>
                        <span>{currentWidgetGeom.showMatchPoints !== false ? 'ON' : 'OFF'}</span>
                      </button>
                    </div>

                    <div className="slider-card">
                      <div className="slider-card-head">
                        <span>Podium Width</span>
                        <span className="mono-val">{currentWidgetGeom.width ?? 1440}px</span>
                      </div>
                      <input
                        type="range"
                        min="820"
                        max="1760"
                        step="20"
                        value={currentWidgetGeom.width ?? 1440}
                        onChange={(e) => updateWidgetGeometry('winnerStats', { width: Number(e.target.value) })}
                        className="studio-range"
                      />
                    </div>

                    <div className="coord-grid-2">
                      <label className="coord-field">
                        <span>Photo Width (px)</span>
                        <input
                          type="number"
                          min="200"
                          max="620"
                          value={currentWidgetGeom.photoWidth ?? 360}
                          onChange={(e) =>
                            updateWidgetGeometry('winnerStats', {
                              photoWidth: Math.max(200, Math.min(620, Number(e.target.value) || 360)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                      <label className="coord-field">
                        <span>Photo Height (px)</span>
                        <input
                          type="number"
                          min="120"
                          max="360"
                          value={currentWidgetGeom.photoHeight ?? 220}
                          onChange={(e) =>
                            updateWidgetGeometry('winnerStats', {
                              photoHeight: Math.max(120, Math.min(360, Number(e.target.value) || 220)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                    </div>

                    <div className="coord-grid-2">
                      <label className="coord-field">
                        <span>Logo Size (px)</span>
                        <input
                          type="number"
                          min="36"
                          max="120"
                          value={currentWidgetGeom.logoSize ?? 64}
                          onChange={(e) =>
                            updateWidgetGeometry('winnerStats', {
                              logoSize: Math.max(36, Math.min(120, Number(e.target.value) || 64)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                      <label className="coord-field">
                        <span>Team Name Size</span>
                        <input
                          type="number"
                          min="18"
                          max="54"
                          value={currentWidgetGeom.teamNameFontSize ?? 32}
                          onChange={(e) =>
                            updateWidgetGeometry('winnerStats', {
                              teamNameFontSize: Math.max(18, Math.min(54, Number(e.target.value) || 32)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                    </div>

                    <div className="coord-grid-2">
                      <label className="coord-field">
                        <span>Kill Font Size</span>
                        <input
                          type="number"
                          min="24"
                          max="72"
                          value={currentWidgetGeom.killFontSize ?? 44}
                          onChange={(e) =>
                            updateWidgetGeometry('winnerStats', {
                              killFontSize: Math.max(24, Math.min(72, Number(e.target.value) || 44)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                      <label className="coord-field">
                        <span>Duration (ms)</span>
                        <input
                          type="number"
                          min="5500"
                          max="12000"
                          step="250"
                          value={currentWidgetGeom.durationMs ?? 6000}
                          onChange={(e) =>
                            updateWidgetGeometry('winnerStats', {
                              durationMs: Math.max(5500, Math.min(12000, Number(e.target.value) || 6000)),
                            })
                          }
                          className="coord-input"
                        />
                      </label>
                    </div>

                    <details className="tb-advanced-details">
                      <summary>Advanced Colors (Optional Override)</summary>
                      <div className="color-pickers-list">
                        <label className="color-picker-row">
                          <span>Background Color</span>
                          <div className="color-picker-right">
                            <span className="color-hex-code">{currentWidgetGeom.bgColor || activeThemeResolved.bgColor}</span>
                            <input
                              type="color"
                              value={currentWidgetGeom.bgColor || activeThemeResolved.bgColor}
                              onChange={(e) => updateWidgetGeometry('winnerStats', { bgColor: e.target.value })}
                              className="color-native-input"
                            />
                          </div>
                        </label>
                        <label className="color-picker-row">
                          <span>Accent Color</span>
                          <div className="color-picker-right">
                            <span className="color-hex-code">{currentWidgetGeom.accentColor || activeThemeResolved.accentColor}</span>
                            <input
                              type="color"
                              value={currentWidgetGeom.accentColor || activeThemeResolved.accentColor}
                              onChange={(e) => updateWidgetGeometry('winnerStats', { accentColor: e.target.value })}
                              className="color-native-input"
                            />
                          </div>
                        </label>
                        <label className="color-picker-row">
                          <span>Team Name Color</span>
                          <div className="color-picker-right">
                            <span className="color-hex-code">{currentWidgetGeom.teamNameColor || activeThemeResolved.textColor}</span>
                            <input
                              type="color"
                              value={currentWidgetGeom.teamNameColor || activeThemeResolved.textColor}
                              onChange={(e) => updateWidgetGeometry('winnerStats', { teamNameColor: e.target.value })}
                              className="color-native-input"
                            />
                          </div>
                        </label>
                      </div>
                    </details>

                    <label className="coord-field" style={{ marginBottom: '10px' }}>
                      <span>Preview Winner Squad</span>
                      <select
                        value={wsPreviewPresetId}
                        onChange={(e) => setWsPreviewPresetId(e.target.value)}
                        className="coord-input"
                      >
                        {SAMPLE_ELIMINATION_PRESETS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                        {realTournamentTeams.map((rt) => (
                          <option key={rt.id} value={`real_${rt.id}`}>
                            {rt.team_name} [{rt.team_tag}]
                          </option>
                        ))}
                      </select>
                    </label>

                    <button
                      type="button"
                      onClick={handlePlayWinnerStatsPreview}
                      className="btn-esports"
                      style={{ width: '100%', padding: '8px 12px', fontSize: '0.78rem' }}
                    >
                      {isWsPreviewAnimating ? 'Playing Winner Stats...' : 'Preview Winner Stats'}
                    </button>
                  </>
                )}
              </div>
            )}

            {rightTab === 'theme' && (
              <>
                <div className="inspector-section-title">Unified Broadcast Themes</div>
                <div className="pro-themes-grid">
                  {PRO_THEMES.map((theme) => {
                    const isSelected = activeThemeResolved.themeId === theme.id;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => applyThemePreset(theme)}
                        className={`pro-theme-card ${isSelected ? 'is-active' : ''}`}
                      >
                        <div className="theme-swatches-preview">
                          <span style={{ background: theme.primaryColor }} />
                          <span style={{ background: theme.accentColor }} />
                          <span style={{ background: theme.panelColor }} />
                        </div>
                        <span className="pro-theme-name">{theme.name}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="inspector-section-title">Global Custom Theme Palette</div>
                <div className="color-pickers-list">
                  {[
                    { key: 'primaryColor', label: 'Primary Color', val: activeThemeResolved.primaryColor },
                    { key: 'accentColor', label: 'Accent Color', val: activeThemeResolved.accentColor },
                    { key: 'bgColor', label: 'Background Color', val: activeThemeResolved.bgColor },
                    { key: 'textColor', label: 'Text Color', val: activeThemeResolved.textColor },
                  ].map((item) => (
                    <label key={item.key} className="color-picker-row">
                      <span>{item.label}</span>
                      <div className="color-picker-right">
                        <span className="color-hex-code">{item.val}</span>
                        <input
                          type="color"
                          value={item.val}
                          onChange={(e) => updateThemeColor(item.key, e.target.value)}
                          className="color-native-input"
                        />
                      </div>
                    </label>
                  ))}
                </div>

                <details className="tb-advanced-details" style={{ marginTop: 10 }}>
                  <summary>Advanced Theme Styling</summary>
                  <div className="color-pickers-list" style={{ marginTop: 8 }}>
                    <label className="color-picker-row">
                      <span>Alive Status Bars</span>
                      <div className="color-picker-right">
                        <span className="color-hex-code">{activeThemeResolved.aliveBarColor}</span>
                        <input
                          type="color"
                          value={activeThemeResolved.aliveBarColor}
                          onChange={(e) => updateThemeColor('aliveBarColor', e.target.value)}
                          className="color-native-input"
                        />
                      </div>
                    </label>
                  </div>
                </details>

                <div className="inspector-section-title">Leaderboard Columns</div>
                <div className="column-pills-grid">
                  {[
                    { key: 'show_rank', label: 'Rank' },
                    { key: 'show_logo', label: 'Logo' },
                    { key: 'show_alive_dots', label: 'Alive Bars' },
                    { key: 'show_kills', label: 'Kills' },
                    { key: 'show_total_pts', label: 'Total Points' },
                  ].map((col) => (
                    <button
                      key={col.key}
                      type="button"
                      onClick={() => setFormData((p) => ({ ...p, [col.key]: !p[col.key] }))}
                      className={`column-pill-btn ${formData[col.key] ? 'is-on' : ''}`}
                    >
                      {col.label}
                    </button>
                  ))}
                </div>

                {/* Dynamic 3D / GPU-Accelerated Background Environment */}
                {(() => {
                  const bgCfg = resolveBackgroundConfig(formData.layout_geometry);
                  const updateBg = (patch) =>
                    setFormData((prev) => ({
                      ...prev,
                      layout_geometry: {
                        ...prev.layout_geometry,
                        backgroundConfig: { ...resolveBackgroundConfig(prev.layout_geometry), ...patch },
                      },
                    }));
                  return (
                    <>
                      <div className="inspector-section-title" style={{ marginTop: 14 }}>
                        Broadcast Background Environment
                      </div>
                      <div className="pro-themes-grid">
                        {BACKGROUND_STYLES.map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => updateBg({ style: st.id })}
                            className={`pro-theme-card ${bgCfg.style === st.id ? 'is-active' : ''}`}
                            title={st.desc}
                          >
                            <span className="pro-theme-name">{st.name}</span>
                          </button>
                        ))}
                      </div>
                      <div className="slider-card" style={{ marginTop: 8 }}>
                        <div className="slider-card-head">
                          <span>Background Motion Intensity</span>
                          <span className="mono-val">{Math.round(bgCfg.intensity * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="1"
                          step="0.05"
                          value={bgCfg.intensity}
                          onChange={(e) => updateBg({ intensity: Number(e.target.value) })}
                          className="studio-range"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => updateBg({ lowMotion: !bgCfg.lowMotion })}
                        className={`inspector-switch-row ${bgCfg.lowMotion ? 'is-on' : ''}`}
                        style={{ marginTop: 6 }}
                      >
                        <span>Low Motion / Static Fallback</span>
                        <span>{bgCfg.lowMotion ? 'ON' : 'OFF'}</span>
                      </button>
                    </>
                  );
                })()}

                {/* Universal Graphics & Timing Configuration */}
                <details className="tb-advanced-details" style={{ marginTop: 14 }}>
                  <summary>Graphics &amp; Timing ({GRAPHIC_KEYS.length} Graphics)</summary>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
                    {GRAPHIC_KEYS.map((gKey) => {
                      const entry = resolvedTiming[gKey];
                      return (
                        <div
                          key={gKey}
                          style={{
                            padding: 8,
                            borderRadius: 6,
                            background: 'rgba(0,0,0,0.28)',
                            border: '1px solid rgba(255,255,255,0.08)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 6,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                            <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#f8fafc' }}>
                              {entry.label}
                            </span>
                            <button
                              type="button"
                              className={`studio-elem-vis-btn ${entry.enabled ? 'is-on' : ''}`}
                              style={{ fontSize: '0.62rem', padding: '2px 7px' }}
                              onClick={() => updateTimingField(gKey, { enabled: !entry.enabled })}
                            >
                              {entry.enabled ? 'ON' : 'OFF'}
                            </button>
                          </div>
                          <div className="coord-grid-2">
                            <label className="coord-field">
                              <span>Trigger</span>
                              <select
                                className="coord-input"
                                value={entry.triggerMode}
                                onChange={(e) => updateTimingField(gKey, { triggerMode: e.target.value })}
                              >
                                <option value="auto">Automatic</option>
                                <option value="manual">Manual</option>
                                <option value="manual_auto">Manual + Auto</option>
                              </select>
                            </label>
                            <label className="coord-field">
                              <span>Visible (sec)</span>
                              <input
                                type="number"
                                min="1"
                                max="120"
                                step="0.5"
                                className="coord-input"
                                value={entry.visibleDurationSec}
                                onChange={(e) =>
                                  updateTimingField(gKey, { visibleDurationSec: Math.max(1, Number(e.target.value) || 5) })
                                }
                              />
                            </label>
                          </div>
                          <div className="coord-grid-2">
                            <label className="coord-field">
                              <span>Entry / Exit (ms)</span>
                              <input
                                type="number"
                                min="0"
                                max="3000"
                                step="50"
                                className="coord-input"
                                value={entry.entryDurationMs}
                                onChange={(e) =>
                                  updateTimingField(gKey, { entryDurationMs: Math.max(0, Number(e.target.value) || 0) })
                                }
                              />
                            </label>
                            <label className="coord-field">
                              <span>Delay (sec)</span>
                              <input
                                type="number"
                                min="0"
                                max="30"
                                step="0.2"
                                className="coord-input"
                                value={entry.triggerDelaySec}
                                onChange={(e) =>
                                  updateTimingField(gKey, { triggerDelaySec: Math.max(0, Number(e.target.value) || 0) })
                                }
                              />
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </details>
              </>
            )}
          </div>
        </aside>
      </div>

      {/* Saved Templates Modal */}
      {showSavedModal && (
        <div className="studio-modal-backdrop" onClick={() => setShowSavedModal(false)}>
          <div className="studio-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="studio-modal-head">
              <h3>Saved Templates ({templates.length})</h3>
              <button type="button" onClick={() => setShowSavedModal(false)} className="studio-modal-close">
                ×
              </button>
            </div>
            <div className="studio-modal-body">
              {loading ? (
                <div style={{ padding: 24, textAlign: 'center' }}>Loading templates...</div>
              ) : templates.length === 0 ? (
                <p className="empty-graphics-note">No saved templates yet.</p>
              ) : (
                <div className="saved-templates-list">
                  {templates.map((tmpl) => (
                    <div key={tmpl.id} className={`saved-template-row ${editingId === tmpl.id ? 'is-active' : ''}`}>
                      <div>
                        <div className="saved-tmpl-name">{tmpl.template_name}</div>
                        <div className="saved-tmpl-meta">
                          {tmpl.game_preset || 'Universal'} • {tmpl.extra_elements?.length || 0} graphics
                        </div>
                      </div>
                      <div className="saved-tmpl-actions">
                        <button type="button" onClick={() => handleLoadTemplate(tmpl)} className="studio-btn-secondary">
                          Load
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteTemplate(tmpl.id, tmpl.template_name)}
                          className="studio-btn-danger"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TemplateBuilder;
