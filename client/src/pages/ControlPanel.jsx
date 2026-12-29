import React, { useState, useEffect, useMemo } from 'react';
import { useParams, Link } from 'react-router-dom';
import { tournamentsApi, overlayApi } from '../api/client';
import { useSocket } from '../context/SocketContext';
import { useAuth } from '../context/AuthContext';
import { resolveAssetUrl } from '../utils/mediaUrl';
import { resolveTeamTag } from '../utils/teamTag';
import {
  PLAYER_STATUS,
  getPlayerStatus,
  getTeamPlayerStatuses,
  buildSyncedPlayerPatch,
} from '../utils/playerStatus';
import {
  useBroadcastAnimationQueue,
  PRESENTATION_STATES,
  isCinematicPresentationState,
} from '../hooks/useBroadcastAnimationQueue';
import { getMapsForGame, resolveMapEntry } from '../utils/mapCatalog';
import OverlayRenderer, {
  resolveMapIntroGeometry,
  resolveWinnerStatsGeometry,
} from '../components/OverlayRenderer';
import OverallStandingsBoard from '../components/OverallStandingsBoard';
import TournamentFormModal from '../components/TournamentFormModal';
import CrownIcon from '../components/CrownIcon';
import './ControlPanel.css';

function getPresentationStatusBadge(presentationState, hideAll) {
  switch (presentationState) {
    case PRESENTATION_STATES.MAP_INTRO_PLAYING:
      return { label: 'Playing Map Intro', cls: 'is-cinematic' };
    case PRESENTATION_STATES.WAITING_FOR_HUD:
      return { label: 'Waiting for HUD', cls: 'is-hidden' };
    case PRESENTATION_STATES.FINAL_ELIMINATION:
    case PRESENTATION_STATES.BLACK_TRANSITION:
    case PRESENTATION_STATES.VICTORY_PLAYING:
    case PRESENTATION_STATES.CHAMPIONSHIP_PLAYING:
      return { label: 'Playing Victory', cls: 'is-cinematic' };
    case PRESENTATION_STATES.WINNER_STATS_PLAYING:
      return { label: 'Playing Winner Stats', cls: 'is-cinematic' };
    case PRESENTATION_STATES.CLEAN_SCREEN:
    case PRESENTATION_STATES.MATCH_ENDED_HIDDEN:
      return { label: 'Clean Screen', cls: 'is-hidden' };
    case PRESENTATION_STATES.LIVE_HUD:
      return hideAll ? { label: 'Clean Screen', cls: 'is-hidden' } : { label: 'Showing Live HUD', cls: 'is-live' };
    case PRESENTATION_STATES.READY:
    default:
      return hideAll ? { label: 'Clean Screen', cls: 'is-hidden' } : { label: 'Ready', cls: 'is-live' };
  }
}

const ControlPanel = () => {
  const { id } = useParams();
  const { user } = useAuth();
  const isCrew = user?.role === 'crew_member';
  const isOrganizer = !isCrew;

  const permissions = useMemo(() => {
    if (!user || user.role === 'organizer' || user.role === 'super_admin') {
      return {
        can_update_kills: true,
        can_manage_players: true,
        can_manage_overlay: true,
      };
    }
    return {
      can_update_kills: Boolean(user.permissions?.can_update_kills),
      can_manage_players: Boolean(user.permissions?.can_manage_players),
      can_manage_overlay: Boolean(user.permissions?.can_manage_overlay),
    };
  }, [user]);

  const [tournament, setTournament] = useState(null);
  const [overlayTemplate, setOverlayTemplate] = useState(null);
  const [overlayOrg, setOverlayOrg] = useState(null);
  const [teams, setTeams] = useState([]);
  const [matchLabel, setMatchLabel] = useState('GAME 1');
  const [stageLabel, setStageLabel] = useState('GRAND FINALS');
  const userScopeKey = user?.id || user?.role || 'org';
  const [broadcastTab, setBroadcastTab] = useState(() => {
    try {
      const saved = localStorage.getItem(`cp_broadcast_tab_${userScopeKey}_${id}`);
      return saved === 'presentations' || saved === 'settings' ? saved : 'live_hud';
    } catch {
      return 'live_hud';
    }
  });
  const [selectedPresentation, setSelectedPresentation] = useState(() => {
    try {
      return localStorage.getItem(`cp_selected_pres_${userScopeKey}_${id}`) || 'show_map_intro';
    } catch {
      return 'show_map_intro';
    }
  });
  const defaultWorkspaceMode = useMemo(() => {
    try {
      const saved = localStorage.getItem(`castpulse_cp_workspace_${userScopeKey}`);
      if (saved === 'combined' || saved === 'scoring' || saved === 'broadcast') return saved;
    } catch {}
    if (isCrew) {
      if (!permissions.can_manage_overlay && (permissions.can_update_kills || permissions.can_manage_players)) {
        return 'scoring';
      }
      if (permissions.can_manage_overlay && !permissions.can_update_kills && !permissions.can_manage_players) {
        return 'broadcast';
      }
    }
    return 'combined';
  }, [userScopeKey, isCrew, permissions]);

  const [workspaceMode, setWorkspaceMode] = useState(defaultWorkspaceMode);
  const [slotScope, setSlotScope] = useState(() => {
    try {
      const saved = localStorage.getItem(`castpulse_cp_slot_scope_${userScopeKey}`);
      return saved === 'assigned' ? 'assigned' : 'all';
    } catch {
      return 'all';
    }
  });
  const [crewPresence, setCrewPresence] = useState({ count: 0, operators: [] });

  const handleWorkspaceChange = (nextMode) => {
    setWorkspaceMode(nextMode);
    try {
      localStorage.setItem(`castpulse_cp_workspace_${userScopeKey}`, nextMode);
    } catch {}
  };

  const handleSlotScopeChange = (nextScope) => {
    setSlotScope(nextScope);
    try {
      localStorage.setItem(`castpulse_cp_slot_scope_${userScopeKey}`, nextScope);
    } catch {}
  };

  const [victoryAnimationEnabled, setVictoryAnimationEnabled] = useState(true);
  const [killLeaderEnabled, setKillLeaderEnabled] = useState(true);
  const [mapIntroEnabled, setMapIntroEnabled] = useState(false);
  const [winnerStatsEnabled, setWinnerStatsEnabled] = useState(false);
  const [teamElimAnimEnabled, setTeamElimAnimEnabled] = useState(true);
  const [predictionEnabled, setPredictionEnabled] = useState(true);
  const [livePrediction, setLivePrediction] = useState(null);
  const [widgetVisibility, setWidgetVisibility] = useState({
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
  });

  // + Next Match modal state
  const [showNextMatchModal, setShowNextMatchModal] = useState(false);
  const [nextMatchForm, setNextMatchForm] = useState({ nextMatchNumber: 2, mapName: 'Miramar' });
  const [advancingMatch, setAdvancingMatch] = useState(false);

  // Update Points Table modal state
  const [showPointsModal, setShowPointsModal] = useState(false);
  const [activeModalMatch, setActiveModalMatch] = useState(1);
  const [modalRows, setModalRows] = useState([]);
  const [savingResults, setSavingResults] = useState(false);

  // Edit Tournament modal state
  const [showEditModal, setShowEditModal] = useState(false);

  // Complete Points Reset confirmation modal state
  const [showResetConfirmModal, setShowResetConfirmModal] = useState(false);
  const [resettingPoints, setResettingPoints] = useState(false);
  const [reopeningTournament, setReopeningTournament] = useState(false);
  const [feedbackToast, setFeedbackToast] = useState(null);

  // Full-Screen Overall Leaderboard toggle
  const [showOverallBoard, setShowOverallBoard] = useState(false);
  const [overallStandings, setOverallStandings] = useState([]);
  const [timerState, setTimerState] = useState({
    running: false,
    seconds: 0,
    updatedAt: Date.now(),
  });
  const [timerDisplay, setTimerDisplay] = useState('00:00');
  const [manualTimerInput, setManualTimerInput] = useState('00:00');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [mobileTab, setMobileTab] = useState('teams'); // 'teams' | 'monitor'

  const resolvedMapIntroGeom = resolveMapIntroGeometry(overlayTemplate?.layout_geometry);
  const resolvedWinnerStatsGeom = resolveWinnerStatsGeometry(overlayTemplate?.layout_geometry);

  const {
    presentationState,
    activeMapIntro,
    activeTeamLogoIntro,
    activeTeamImageIntro,
    teamImageIntroPageIndex,
    activeElimination,
    activeKillLeader,
    activeVictory,
    activeWinnerStats,
    activeTop3,
    showBlackBackdrop,
    hideOrdinaryHud,
    playbackMeta,
    nextScheduledKey,
    pendingCount,
    lastCompletedGraphic,
    lastMatchSnapshot,
    enqueueMapIntro,
    enqueueElimination,
    enqueueKillLeader,
    cancelKillLeader,
    enqueueVictory,
    syncPresentationFromServer,
    applyServerPresentationState,
    triggerManualGraphic,
    replayCurrentGraphic,
    stopCurrentGraphic,
    cancelPendingGraphic,
    clearAllAnimations,
  } = useBroadcastAnimationQueue(
    victoryAnimationEnabled,
    overlayTemplate?.layout_geometry?.eliminationBanner?.durationMs,
    killLeaderEnabled,
    overlayTemplate?.layout_geometry?.newKillLeader?.durationMs,
    tournament?.current_match_number,
    {
      mapIntroEnabled,
      mapIntroDurationMs: resolvedMapIntroGeom.durationMs,
      winnerStatsEnabled,
      winnerStatsDurationMs: resolvedWinnerStatsGeom.durationMs,
      teamElimAnimEnabled,
      graphicsTiming: overlayTemplate?.layout_geometry?.graphicsTiming || null,
    }
  );

  const handleSelectBroadcastTab = (nextTab) => {
    setBroadcastTab(nextTab);
    try {
      localStorage.setItem(`cp_broadcast_tab_${userScopeKey}_${id}`, nextTab);
    } catch {}
  };

  const handleSelectPresentationOption = (nextPres) => {
    setSelectedPresentation(nextPres);
    try {
      localStorage.setItem(`cp_selected_pres_${userScopeKey}_${id}`, nextPres);
    } catch {}
  };

  const handlePlaySelectedPresentation = () => {
    if (!permissions.can_manage_overlay) return;
    if (selectedPresentation === 'overall_standings') {
      handleToggleOverallBoard();
      return;
    }
    sendDirectorAction(selectedPresentation);
  };

  const sendDirectorAction = (action) => {
    if (!socket || !tournament?.stream_key) return;
    socket.emit('director_action', { streamKey: tournament.stream_key, action });
  };

  const {
    socket,
    connected,
    joinMatch,
    leaveMatch,
    updateKills,
    toggleTeamEliminated,
    updateOverlayControls,
    toggleVictoryAnimation,
    toggleKillLeader,
    toggleMapIntro,
    toggleWinnerStats,
    toggleTeamElimAnim,
    startMatch,
    showAllHud,
    toggleWinPrediction,
    sendPlayerLifecycleAction,
    syncTimer,
    toggleOverallBoard,
    declareMatchWinner,
    on,
  } = useSocket();

  const showToast = (type, text) => {
    setFeedbackToast({ type, text });
    setTimeout(() => {
      setFeedbackToast((curr) => (curr?.text === text ? null : curr));
    }, 3600);
  };

  useEffect(() => {
    loadTournament();
  }, [id]);

  const loadTournament = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const res = await tournamentsApi.get(id);
      if (res.data?.tournament) {
        const t = res.data.tournament;
        setTournament(t);
        setTeams(t.teams || []);
        setMatchLabel(t.match_label || 'GAME 1');
        setStageLabel(t.stage_label || 'GRAND FINALS');
        if (t.victory_animation_enabled !== undefined) {
          setVictoryAnimationEnabled(Boolean(t.victory_animation_enabled));
        }
        if (t.kill_leader_enabled !== undefined) {
          setKillLeaderEnabled(Boolean(t.kill_leader_enabled));
        }
        if (t.map_intro_enabled !== undefined) {
          setMapIntroEnabled(Boolean(t.map_intro_enabled));
        }
        if (t.winner_stats_enabled !== undefined) {
          setWinnerStatsEnabled(Boolean(t.winner_stats_enabled));
        }
        if (t.team_elim_anim_enabled !== undefined) {
          setTeamElimAnimEnabled(Boolean(t.team_elim_anim_enabled));
        }
        if (t.prediction_enabled !== undefined) {
          setPredictionEnabled(Boolean(t.prediction_enabled));
        }
        if (t.stream_key) {
          overlayApi
            .get(t.stream_key)
            .then((ovRes) => {
              if (ovRes.data?.template) setOverlayTemplate(ovRes.data.template);
              if (ovRes.data?.organization) setOverlayOrg(ovRes.data.organization);
              if (ovRes.data?.overallStandings) setOverallStandings(ovRes.data.overallStandings);
              if (ovRes.data?.prediction) setLivePrediction(ovRes.data.prediction);
            })
            .catch(() => {});
        }
      }
    } catch (err) {
      console.error('Failed to load tournament:', err);
      setError('Failed to load tournament data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!tournament?.stream_key || !connected) return;

    joinMatch(tournament.stream_key);

    const handleMatchState = (data) => {
      if (data?.teams) {
        setTeams(data.teams);
      }
      if (data?.tournament) {
        setTournament((prev) => ({ ...(prev || {}), ...data.tournament }));
      }
    };

    const handleTeamEliminatedAnim = (data) => {
      enqueueElimination(data);
    };

    const handleKillLeaderAnim = (data) => {
      enqueueKillLeader(data);
    };

    const handleKillLeaderCancelled = (data) => {
      cancelKillLeader(data);
    };

    const handleKillLeaderToggled = (data) => {
      if (data?.killLeaderEnabled !== undefined) {
        setKillLeaderEnabled(Boolean(data.killLeaderEnabled));
      }
    };

    const handleChampionReveal = (champTeam) => {
      enqueueVictory(champTeam);
    };

    const handleMatchUpdated = (data) => {
      if (data?.teams) {
        setTeams(data.teams);
      }
      if (data?.overallStandings) {
        setOverallStandings(data.overallStandings);
      }
      if (data?.tournament) {
        setTournament((prev) => ({ ...(prev || {}), ...data.tournament }));
      } else if (data?.current_match_number || data?.current_map_name) {
        setTournament((prev) => ({
          ...prev,
          current_match_number: data.current_match_number ?? prev?.current_match_number,
          current_map_name: data.current_map_name ?? prev?.current_map_name,
          match_label: data.match_label ?? prev?.match_label,
        }));
      }
    };

    const handleTournamentUpdated = (data) => {
      if (data?.tournament) {
        setTournament((prev) => ({ ...(prev || {}), ...data.tournament }));
      }
      if (data?.teams) setTeams(data.teams);
      if (data?.overallStandings) setOverallStandings(data.overallStandings);
      if (tournament?.stream_key) {
        overlayApi
          .get(tournament.stream_key)
          .then((ovRes) => {
            if (ovRes.data?.template) setOverlayTemplate(ovRes.data.template);
            if (ovRes.data?.organization) setOverlayOrg(ovRes.data.organization);
          })
          .catch(() => {});
      }
    };

    const handleTournamentCompleted = (data) => {
      if (data?.tournament) {
        setTournament((prev) => ({
          ...(prev || {}),
          ...data.tournament,
          champion_team: data.champion || prev?.champion_team,
        }));
      }
      if (data?.overallStandings) setOverallStandings(data.overallStandings);
    };

    const handlePointsReset = (data) => {
      clearAllAnimations();
      if (data?.tournament) {
        setTournament((prev) => ({
          ...(prev || {}),
          ...data.tournament,
          champion_team: null,
        }));
      }
      if (data?.teams) setTeams(data.teams);
      if (data?.overallStandings) setOverallStandings(data.overallStandings);
    };

    const handleAnimationsCleared = () => {
      clearAllAnimations();
    };

    const handleVictoryAnimToggled = (data) => {
      if (data?.victoryAnimationEnabled !== undefined) {
        setVictoryAnimationEnabled(Boolean(data.victoryAnimationEnabled));
      }
    };

    const handleMapIntroStarted = (payload) => {
      enqueueMapIntro(payload);
    };

    const handlePresentationStateUpdated = (pState) => {
      applyServerPresentationState(pState);
    };

    const handleMapIntroToggled = (data) => {
      if (data?.mapIntroEnabled !== undefined) {
        setMapIntroEnabled(Boolean(data.mapIntroEnabled));
      }
    };

    const handleWinnerStatsToggled = (data) => {
      if (data?.winnerStatsEnabled !== undefined) {
        setWinnerStatsEnabled(Boolean(data.winnerStatsEnabled));
      }
    };

    const handleTeamElimAnimToggled = (data) => {
      if (data?.teamElimAnimEnabled !== undefined) {
        setTeamElimAnimEnabled(Boolean(data.teamElimAnimEnabled));
      }
    };

    const handlePredictionUpdated = (pred) => {
      if (pred) setLivePrediction(pred);
    };

    const handlePredictionToggled = (data) => {
      if (data?.predictionEnabled !== undefined) {
        const nextEn = Boolean(data.predictionEnabled);
        setPredictionEnabled(nextEn);
        setTournament((prev) => (prev ? { ...prev, prediction_enabled: nextEn } : prev));
      }
    };

    const handleLifecycleRejected = (data) => {
      showToast('error', data?.message || 'Player transition rejected by match rules.');
      loadTournament(true);
    };

    const handleCrewPresence = (data) => {
      if (data && typeof data.count === 'number') {
        setCrewPresence({
          count: data.count,
          operators: Array.isArray(data.operators) ? data.operators : [],
        });
      }
    };

    const handleSyncRoomState = ({ controls, timer, tournament: tMeta, prediction: syncPred, matchEnding, mapIntro, teamIntro, presentation, crewPresence: syncPresence } = {}) => {
      if (tMeta) {
        setTournament((prev) => ({ ...(prev || {}), ...tMeta }));
      }
      if (syncPred) {
        setLivePrediction(syncPred);
      }
      if (syncPresence) {
        setCrewPresence(syncPresence);
      }
      if (controls) {
        setWidgetVisibility((prev) => ({ ...prev, ...controls }));
        if (controls.showOverallBoard !== undefined) {
          setShowOverallBoard(Boolean(controls.showOverallBoard));
        }
        if (controls.victoryAnimationEnabled !== undefined) {
          setVictoryAnimationEnabled(Boolean(controls.victoryAnimationEnabled));
        }
        if (controls.killLeaderEnabled !== undefined) {
          setKillLeaderEnabled(Boolean(controls.killLeaderEnabled));
        }
        if (controls.mapIntroEnabled !== undefined) {
          setMapIntroEnabled(Boolean(controls.mapIntroEnabled));
        }
        if (controls.winnerStatsEnabled !== undefined) {
          setWinnerStatsEnabled(Boolean(controls.winnerStatsEnabled));
        }
        if (controls.teamElimAnimEnabled !== undefined) {
          setTeamElimAnimEnabled(Boolean(controls.teamElimAnimEnabled));
        }
        if (controls.predictionEnabled !== undefined) {
          setPredictionEnabled(Boolean(controls.predictionEnabled));
        }
        if (controls.hideAll === false && !mapIntro && !teamIntro && !matchEnding) {
          clearAllAnimations();
        }
      }
      syncPresentationFromServer(presentation, matchEnding, mapIntro, controls, teamIntro);
      if (timer) {
        setTimerState({
          running: Boolean(timer.running),
          seconds: Number(timer.seconds) || 0,
          updatedAt: timer.updatedAt || Date.now(),
        });
      }
    };

    const handleOverlayControlsUpdated = (updatedControls) => {
      if (!updatedControls) return;
      setWidgetVisibility((prev) => {
        if (prev.hideAll && updatedControls.hideAll === false) {
          applyServerPresentationState({ state: PRESENTATION_STATES.LIVE_HUD });
        }
        return { ...prev, ...updatedControls };
      });
      if (updatedControls.showOverallBoard !== undefined) {
        setShowOverallBoard(Boolean(updatedControls.showOverallBoard));
      }
      if (updatedControls.victoryAnimationEnabled !== undefined) {
        setVictoryAnimationEnabled(Boolean(updatedControls.victoryAnimationEnabled));
      }
      if (updatedControls.killLeaderEnabled !== undefined) {
        setKillLeaderEnabled(Boolean(updatedControls.killLeaderEnabled));
      }
      if (updatedControls.mapIntroEnabled !== undefined) {
        setMapIntroEnabled(Boolean(updatedControls.mapIntroEnabled));
      }
      if (updatedControls.winnerStatsEnabled !== undefined) {
        setWinnerStatsEnabled(Boolean(updatedControls.winnerStatsEnabled));
      }
      if (updatedControls.teamElimAnimEnabled !== undefined) {
        setTeamElimAnimEnabled(Boolean(updatedControls.teamElimAnimEnabled));
      }
      if (updatedControls.predictionEnabled !== undefined) {
        setPredictionEnabled(Boolean(updatedControls.predictionEnabled));
      }
    };

    const handleOverallBoardToggled = (data) => {
      if (data?.overallStandings?.length) {
        setOverallStandings(data.overallStandings);
      }
      if (data?.showOverallBoard !== undefined) {
        setShowOverallBoard(Boolean(data.showOverallBoard));
      }
    };

    const handleTimerSynced = (nextTimer) => {
      if (!nextTimer) return;
      setTimerState({
        running: Boolean(nextTimer.running),
        seconds: Number(nextTimer.seconds) || 0,
        updatedAt: nextTimer.updatedAt || Date.now(),
      });
    };

    const handlePermissionDenied = (data) => {
      showToast('error', `Access Restricted: ${data?.message || 'Permission denied.'}`);
    };

    const handleTournamentLocked = (data) => {
      showToast('error', data?.message || 'Tournament is completed. Reset or reopen to continue.');
      loadTournament();
    };

    const unsubscribe = on('match_state', handleMatchState);
    const unsubscribeUpdated = on('match_state_updated', handleMatchState);
    const unsubscribeMatchUpdated = on('match_updated', handleMatchUpdated);
    const unsubscribeChamp = on('match_champion_reveal', handleChampionReveal);
    const unsubscribeElim = on('team_eliminated_animation', handleTeamEliminatedAnim);
    const unsubscribeKillLeader = on('kill_leader_animation', handleKillLeaderAnim);
    const unsubscribeKillLeaderCancel = on('kill_leader_cancelled', handleKillLeaderCancelled);
    const unsubscribeKillLeaderToggle = on('kill_leader_toggled', handleKillLeaderToggled);
    const unsubscribeTourneyUpdated = on('tournament_updated', handleTournamentUpdated);
    const unsubscribeCompleted = on('tournament_completed', handleTournamentCompleted);
    const unsubscribeReset = on('tournament_points_reset', handlePointsReset);
    const unsubscribeVictoryToggle = on('victory_animation_toggled', handleVictoryAnimToggled);
    const unsubscribePrediction = on('prediction_updated', handlePredictionUpdated);
    const unsubscribePredToggle = on('prediction_toggled', handlePredictionToggled);
    const unsubscribeLifecycleRejected = on('player_lifecycle_rejected', handleLifecycleRejected);
    const unsubscribeCleared = on('animations_cleared', (payload) => clearAllAnimations(payload?.reason || null));
    const unsubscribeMapIntroStarted = on('map_intro_started', handleMapIntroStarted);
    const unsubscribePresentationState = on('presentation_state_updated', handlePresentationStateUpdated);
    const unsubscribeMapIntroToggled = on('map_intro_toggled', handleMapIntroToggled);
    const unsubscribeWinnerStatsToggled = on('winner_stats_toggled', handleWinnerStatsToggled);
    const unsubscribeTeamElimToggled = on('team_elim_anim_toggled', handleTeamElimAnimToggled);
    const handleDirectorGraphicTriggered = (data) => {
      if (!data?.action) return;
      if (data.action === 'stop_current') stopCurrentGraphic();
      else if (data.action === 'cancel_pending') cancelPendingGraphic();
      else if (data.action === 'replay_current') replayCurrentGraphic(data.fallbackGraphic || null);
      else if (data.action === 'return_gameplay') {
        clearAllAnimations('return_gameplay');
        setShowOverallBoard(false);
      } else if (data.graphicKey && data.payload) {
        triggerManualGraphic(data.graphicKey, data.payload);
      }
    };

    const unsubscribeLocked = on('tournament_locked', handleTournamentLocked);
    const unsubscribeDirector = on('director_graphic_triggered', handleDirectorGraphicTriggered);

    if (socket) {
      socket.on('sync_room_state', handleSyncRoomState);
      socket.on('overlay_controls_updated', handleOverlayControlsUpdated);
      socket.on('overall_board_toggled', handleOverallBoardToggled);
      socket.on('timer_synced', handleTimerSynced);
      socket.on('permission_denied', handlePermissionDenied);
      socket.on('crew_presence_updated', handleCrewPresence);
    }

    return () => {
      unsubscribe();
      unsubscribeUpdated();
      unsubscribeMatchUpdated();
      unsubscribeChamp();
      unsubscribeElim();
      unsubscribeKillLeader();
      unsubscribeKillLeaderCancel();
      unsubscribeKillLeaderToggle();
      unsubscribeTourneyUpdated();
      unsubscribeCompleted();
      unsubscribeReset();
      unsubscribeVictoryToggle();
      unsubscribePrediction();
      unsubscribePredToggle();
      unsubscribeLifecycleRejected();
      unsubscribeCleared();
      unsubscribeMapIntroStarted();
      unsubscribePresentationState();
      unsubscribeMapIntroToggled();
      unsubscribeWinnerStatsToggled();
      unsubscribeTeamElimToggled();
      unsubscribeLocked();
      unsubscribeDirector();
      if (socket) {
        socket.off('permission_denied', handlePermissionDenied);
        socket.off('sync_room_state', handleSyncRoomState);
        socket.off('overlay_controls_updated', handleOverlayControlsUpdated);
        socket.off('overall_board_toggled', handleOverallBoardToggled);
        socket.off('timer_synced', handleTimerSynced);
        socket.off('crew_presence_updated', handleCrewPresence);
      }
      leaveMatch(tournament.stream_key);
    };
  }, [tournament?.stream_key, socket, connected, enqueueMapIntro, enqueueElimination, enqueueKillLeader, cancelKillLeader, enqueueVictory, syncPresentationFromServer, applyServerPresentationState, clearAllAnimations]);

  // STRICTLY LOCKED SLOT ORDER: Never re-sort operator rows by kills/points
  const lockedTeams = useMemo(() => {
    return [...teams].sort((a, b) => {
      const slotDiff = (a.slot_number || 0) - (b.slot_number || 0);
      if (slotDiff !== 0) return slotDiff;
      return (a.id || 0) - (b.id || 0);
    });
  }, [teams]);

  // Live rank lookup map using Two-Tier Alive-First comparator
  const { liveRankMap, topTeam } = useMemo(() => {
    const sorted = [...teams].sort((a, b) => {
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
    const map = {};
    sorted.forEach((t, idx) => {
      map[t.id] = idx + 1;
    });
    return { liveRankMap: map, topTeam: sorted[0] || null };
  }, [teams]);

  const isCompleted = tournament?.status === 'completed' || Boolean(tournament?.champion_team_id);

  const confirmedChampionTeam = useMemo(() => {
    if (!tournament?.champion_team_id) return null;
    return (
      teams.find((t) => Number(t.id) === Number(tournament.champion_team_id)) ||
      tournament.champion_team ||
      null
    );
  }, [tournament, teams]);

  useEffect(() => {
    const compute = () => {
      const base = Number(timerState.seconds) || 0;
      const secs =
        timerState.running && timerState.updatedAt
          ? Math.max(0, base + Math.floor((Date.now() - timerState.updatedAt) / 1000))
          : base;
      const mins = Math.floor(secs / 60);
      const rem = secs % 60;
      setTimerDisplay(`${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`);
    };

    compute();
    if (!timerState.running) return;
    const interval = setInterval(compute, 500);
    return () => clearInterval(interval);
  }, [timerState]);

  const getCurrentSeconds = () => {
    const base = Number(timerState.seconds) || 0;
    if (!timerState.running || !timerState.updatedAt) return base;
    return Math.max(0, base + Math.floor((Date.now() - timerState.updatedAt) / 1000));
  };

  const handleToggleTimer = () => {
    if (!permissions.can_manage_overlay) {
      alert('Permission Denied: You do not have permission to control the match timer.');
      return;
    }
    const next = timerState.running
      ? { running: false, seconds: getCurrentSeconds(), updatedAt: Date.now() }
      : { running: true, seconds: timerState.seconds, updatedAt: Date.now() };
    setTimerState(next);
    if (tournament?.stream_key) syncTimer(tournament.stream_key, next);
  };

  const handleResetTimer = () => {
    if (!permissions.can_manage_overlay) {
      alert('Permission Denied: You do not have permission to control the match timer.');
      return;
    }
    const next = { running: false, seconds: 0, updatedAt: Date.now() };
    setTimerState(next);
    setManualTimerInput('00:00');
    if (tournament?.stream_key) syncTimer(tournament.stream_key, next);
  };

  const handleSetManualTimer = (e) => {
    e.preventDefault();
    if (!permissions.can_manage_overlay) {
      alert('Permission Denied: You do not have permission to control the match timer.');
      return;
    }
    const parts = manualTimerInput.split(':').map((n) => parseInt(n, 10) || 0);
    const totalSecs = parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0];
    const next = { running: timerState.running, seconds: Math.max(0, totalSecs), updatedAt: Date.now() };
    setTimerState(next);
    if (tournament?.stream_key) syncTimer(tournament.stream_key, next);
  };

  const slotAssignment = useMemo(() => {
    if (!isCrew || !user?.slotAssignment) return null;
    const start = Number(user.slotAssignment.start) || null;
    const end = Number(user.slotAssignment.end) || null;
    if (!start || !end) return null;
    return {
      start,
      end,
      enforceLock: Boolean(user.slotAssignment.enforceLock),
    };
  }, [isCrew, user]);

  const isTeamInAssignedRange = (team) => {
    if (!slotAssignment) return false;
    const s = Number(team.slot_number);
    return s >= slotAssignment.start && s <= slotAssignment.end;
  };

  const isSlotLockedOut = (team) => {
    return Boolean(slotAssignment?.enforceLock && !isTeamInAssignedRange(team));
  };

  const visibleTeams = useMemo(() => {
    if (slotAssignment && slotScope === 'assigned') {
      return lockedTeams.filter(isTeamInAssignedRange);
    }
    return lockedTeams;
  }, [lockedTeams, slotAssignment, slotScope]);

  const handleKillDelta = (team, delta) => {
    if (isCompleted) {
      showToast('error', 'Tournament is completed. Reset points or reopen tournament to edit scores.');
      return;
    }
    if (!permissions.can_update_kills) {
      alert('Permission Denied: You do not have permission to update kills.');
      return;
    }
    if (isSlotLockedOut(team)) {
      showToast('error', `Slot #${team.slot_number} is outside your locked assignment (#${slotAssignment.start}-#${slotAssignment.end}).`);
      return;
    }
    if (!tournament?.stream_key) return;
    const clientEventId = `kill-${team.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    updateKills(tournament.stream_key, team.id, null, delta, clientEventId);
    const killVal = Number.isFinite(Number(tournament.kill_point_value))
      ? Number(tournament.kill_point_value)
      : 1;
    setTeams((prev) =>
      prev.map((t) => {
        if (t.id !== team.id) return t;
        const nextKills = Math.max(0, (t.kills || 0) + delta);
        const prevPts = Number(t.previous_points) || 0;
        return {
          ...t,
          kills: nextKills,
          total_points: prevPts + nextKills * killVal,
        };
      })
    );
  };

  // + Next Match Handlers
  const openNextMatchModal = () => {
    if (isCompleted) {
      showToast('error', 'Tournament is completed. Reset points or reopen to start a new match.');
      return;
    }
    if (!permissions.can_manage_overlay) {
      alert('Permission Denied: You do not have permission to advance matches.');
      return;
    }
    const curNum = Number(tournament?.current_match_number) || 1;
    const maps = getMapsForGame(tournament?.game_name).map((m) => m.name);
    const curEntry = resolveMapEntry(tournament?.game_name, tournament?.current_map_name);
    const curIdx = maps.indexOf(curEntry.name);
    const suggestedMap = curIdx >= 0 ? maps[(curIdx + 1) % maps.length] : maps[0];
    setNextMatchForm({ nextMatchNumber: curNum + 1, mapName: suggestedMap });
    setShowNextMatchModal(true);
  };

  const handleConfirmNextMatch = async (e) => {
    e.preventDefault();
    if (!tournament) return;
    try {
      setAdvancingMatch(true);
      const res = await tournamentsApi.nextMatch(tournament.id, {
        next_match_number: nextMatchForm.nextMatchNumber,
        map_name: nextMatchForm.mapName,
      });
      if (res.data?.tournament) {
        const updated = res.data.tournament;
        setTournament(updated);
        setTeams(updated.teams || []);
        setMatchLabel(updated.match_label || `GAME ${updated.current_match_number}`);
        clearAllAnimations();
      }
      setShowNextMatchModal(false);
    } catch (err) {
      console.error('Failed to advance match:', err);
      alert(err.response?.data?.error || 'Failed to advance to next match');
    } finally {
      setAdvancingMatch(false);
    }
  };

  // Update Points Table Modal Handlers
  const loadModalMatchRows = async (matchNum) => {
    setActiveModalMatch(matchNum);
    try {
      const res = await tournamentsApi.getMatchResults(tournament.id, matchNum);
      const saved = res.data?.results || [];
      const savedByTeam = {};
      saved.forEach((r) => {
        savedByTeam[r.team_id] = r;
      });

      const rows = lockedTeams.map((t) => {
        const matchRow = savedByTeam[t.id];
        if (matchRow) {
          return {
            team_id: t.id,
            slot_number: t.slot_number,
            team_name: t.team_name,
            team_tag: resolveTeamTag(t.team_name, t.team_tag, t.slot_number),
            team_logo_url: t.team_logo_url,
            kills: Number(matchRow.kills) || 0,
            placement_rank: Number(matchRow.placement_rank) || 0,
            saved_placement_points:
              matchRow.placement_points !== undefined && matchRow.placement_points !== null
                ? Number(matchRow.placement_points)
                : null,
            saved_placement_rank: Number(matchRow.placement_rank) || 0,
          };
        }
        const isCurrent = matchNum === (Number(tournament.current_match_number) || 1);
        return {
          team_id: t.id,
          slot_number: t.slot_number,
          team_name: t.team_name,
          team_tag: resolveTeamTag(t.team_name, t.team_tag, t.slot_number),
          team_logo_url: t.team_logo_url,
          kills: isCurrent ? Number(t.kills) || 0 : 0,
          placement_rank: isCurrent ? Number(t.placement_rank) || 0 : 0,
          saved_placement_points: null,
          saved_placement_rank: 0,
        };
      });
      setModalRows(rows);
    } catch (err) {
      console.error('Failed to load match results:', err);
    }
  };

  const openPointsTableModal = () => {
    const curMatch = Number(tournament?.current_match_number) || 1;
    setShowPointsModal(true);
    loadModalMatchRows(curMatch);
  };

  const handleSyncFromLiveMatch = () => {
    setModalRows(
      lockedTeams.map((t) => ({
        team_id: t.id,
        slot_number: t.slot_number,
        team_name: t.team_name,
        team_tag: resolveTeamTag(t.team_name, t.team_tag, t.slot_number),
        team_logo_url: t.team_logo_url,
        kills: Number(t.kills) || 0,
        placement_rank: Number(t.placement_rank) || 0,
      }))
    );
  };

  const updateModalRow = (teamId, field, value) => {
    setModalRows((prev) =>
      prev.map((r) => (r.team_id === teamId ? { ...r, [field]: Math.max(0, Number(value) || 0) } : r))
    );
  };

  const handleSavePointsTable = async () => {
    if (isCompleted) {
      showToast('error', 'Tournament is completed. Reset points or reopen tournament first.');
      return;
    }
    try {
      setSavingResults(true);
      const res = await tournamentsApi.updateMatchResults(tournament.id, activeModalMatch, {
        results: modalRows.map((r) => ({
          team_id: r.team_id,
          kills: r.kills,
          placement_rank: r.placement_rank,
        })),
        map_name: tournament.current_map_name,
      });
      if (res.data?.teams) {
        setTeams(res.data.teams);
      }
      if (res.data?.tournament) {
        setTournament((prev) => ({ ...(prev || {}), ...res.data.tournament }));
      }
      setShowPointsModal(false);
      showToast('success', 'Match points saved & leaderboard updated.');
    } catch (err) {
      console.error('Failed to save points table:', err);
      alert(err.response?.data?.error || 'Failed to save points table');
    } finally {
      setSavingResults(false);
    }
  };

  // Complete Tournament Points Reset (invoked from both Locked Slot Control & Update Points Table)
  const openResetConfirm = () => {
    if (!isOrganizer) {
      alert('Permission Denied: Only organizers or admins can reset all tournament points.');
      return;
    }
    setShowResetConfirmModal(true);
  };

  const handleConfirmPointsReset = async () => {
    if (!tournament || resettingPoints) return;
    try {
      setResettingPoints(true);
      const res = await tournamentsApi.resetPoints(tournament.id);
      clearAllAnimations();
      if (res.data?.tournament) {
        setTournament(res.data.tournament);
        setTeams(res.data.tournament.teams || []);
      }
      if (res.data?.overallStandings) {
        setOverallStandings(res.data.overallStandings);
      }
      setShowResetConfirmModal(false);
      setShowPointsModal(false);
      showToast('success', 'All tournament points and Champion Rush progress have been reset.');
    } catch (err) {
      showToast('error', err.response?.data?.error || 'Failed to reset tournament points');
    } finally {
      setResettingPoints(false);
    }
  };

  const handleReopenTournament = async () => {
    if (!tournament || !isOrganizer || reopeningTournament) return;
    try {
      setReopeningTournament(true);
      const res = await tournamentsApi.reopen(tournament.id);
      if (res.data?.tournament) {
        setTournament(res.data.tournament);
        setTeams(res.data.tournament.teams || []);
      }
      showToast('success', 'Tournament reopened for scoring.');
    } catch (err) {
      showToast('error', err.response?.data?.error || 'Failed to reopen tournament');
    } finally {
      setReopeningTournament(false);
    }
  };

  const handlePlayerLifecycleAction = (team, playerIndex, action, targetStatus = null, expectedStatus = null) => {
    if (isCompleted) {
      showToast('error', 'Tournament is completed. Reset points or reopen to modify players.');
      return;
    }
    if (!permissions.can_manage_players) {
      alert('Permission Denied: You do not have permission to manage player lifecycle states.');
      return;
    }
    if (isSlotLockedOut(team)) {
      showToast('error', `Slot #${team.slot_number} is outside your locked assignment (#${slotAssignment.start}-#${slotAssignment.end}).`);
      return;
    }
    if (!tournament?.stream_key) return;

    const currentStatus = getPlayerStatus(team, playerIndex);
    let nextStatus = null;
    if (action === 'KNOCK') nextStatus = PLAYER_STATUS.KNOCKED;
    else if (action === 'REVIVE' || action === 'RESPAWN') nextStatus = PLAYER_STATUS.ALIVE;
    else if (action === 'ELIMINATE') nextStatus = PLAYER_STATUS.ELIMINATED;
    else if (action === 'CORRECTION') nextStatus = targetStatus;

    if (!nextStatus || nextStatus === currentStatus) return;

    const clientEventId = `${team.id}-${playerIndex}-${action}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    sendPlayerLifecycleAction({
      streamKey: tournament.stream_key,
      teamId: team.id,
      playerIndex,
      action,
      targetStatus,
      expectedStatus: expectedStatus || currentStatus,
      matchNumber: Number(tournament.current_match_number) || 1,
      clientEventId,
    });

    // Authoritative optimistic preview while awaiting match_state_updated confirmation
    setTeams((prev) =>
      prev.map((t) => {
        if (t.id !== team.id) return t;
        const statuses = getTeamPlayerStatuses(t);
        statuses[playerIndex - 1] = nextStatus;
        const patch = buildSyncedPlayerPatch(statuses);
        const allDead = statuses.every((s) => s === PLAYER_STATUS.ELIMINATED);
        return {
          ...t,
          ...patch,
          is_eliminated: action === 'CORRECTION' && nextStatus !== PLAYER_STATUS.ELIMINATED ? false : allDead ? true : t.is_eliminated,
        };
      })
    );
  };

  const handleDirectPlayerSecondary = (e, team, playerIndex) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const status = getPlayerStatus(team, playerIndex);
    if (status === PLAYER_STATUS.ALIVE) {
      handlePlayerLifecycleAction(team, playerIndex, 'KNOCK', null, PLAYER_STATUS.ALIVE);
    } else if (status === PLAYER_STATUS.KNOCKED) {
      handlePlayerLifecycleAction(team, playerIndex, 'REVIVE', null, PLAYER_STATUS.KNOCKED);
    }
    // ELIMINATED + Right Click -> no gameplay action
  };

  const handleDirectPlayerPrimary = (team, playerIndex) => {
    const status = getPlayerStatus(team, playerIndex);
    if (status === PLAYER_STATUS.ALIVE || status === PLAYER_STATUS.KNOCKED) {
      handlePlayerLifecycleAction(team, playerIndex, 'ELIMINATE', null, status);
    } else if (status === PLAYER_STATUS.ELIMINATED) {
      if (Boolean(team.is_eliminated)) {
        showToast('error', `Slot #${team.slot_number} is eliminated. Click REVIVE to restore squad.`);
        return;
      }
      handlePlayerLifecycleAction(team, playerIndex, 'RESPAWN', null, PLAYER_STATUS.ELIMINATED);
    }
  };

  const handleDirectPlayerKeyDown = (e, team, playerIndex) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleDirectPlayerPrimary(team, playerIndex);
    } else if (e.key === 'k' || e.key === 'K' || e.key === 'r' || e.key === 'R') {
      handleDirectPlayerSecondary(e, team, playerIndex);
    }
  };

  const handleToggleEliminated = (team) => {
    if (isCompleted) {
      showToast('error', 'Tournament is completed. Reset points or reopen to modify teams.');
      return;
    }
    if (!permissions.can_manage_players) {
      alert('Permission Denied: You do not have permission to eliminate or revive teams.');
      return;
    }
    if (isSlotLockedOut(team)) {
      showToast('error', `Slot locked: Assigned to #${slotAssignment?.start}–#${slotAssignment?.end}.`);
      return;
    }
    if (!tournament?.stream_key) return;
    const newEliminated = !team.is_eliminated;
    toggleTeamEliminated(tournament.stream_key, team.id, newEliminated);
    if (newEliminated) {
      const patch = buildSyncedPlayerPatch([
        PLAYER_STATUS.ELIMINATED,
        PLAYER_STATUS.ELIMINATED,
        PLAYER_STATUS.ELIMINATED,
        PLAYER_STATUS.ELIMINATED,
      ]);
      setTeams((prev) =>
        prev.map((t) =>
          t.id === team.id
            ? {
                ...t,
                is_eliminated: true,
                ...patch,
              }
            : t
        )
      );
    }
  };

  const applyOverlayControls = (updater) => {
    if (!permissions.can_manage_overlay) {
      alert('Permission Denied: You do not have permission to control overlay graphics.');
      return;
    }
    setWidgetVisibility((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : { ...prev, ...updater };
      if (tournament?.stream_key) {
        updateOverlayControls(tournament.stream_key, next);
      }
      return next;
    });
  };

  const handleToggleHideAll = () => {
    if (!permissions.can_manage_overlay) {
      alert('Permission Denied: You do not have permission to control overlay graphics.');
      return;
    }
    if (showOverallBoard && tournament?.stream_key) {
      setShowOverallBoard(false);
      toggleOverallBoard(tournament.stream_key, false);
    }
    // Emergency Clean Screen: always force hideAll:true and clear cinematics when pressed during a cinematic presentation
    if (isCinematicPresentationState(presentationState) || !widgetVisibility.hideAll) {
      clearAllAnimations('clean_screen');
      applyOverlayControls((prev) => ({ ...prev, hideAll: true }));
      return;
    }
    applyOverlayControls((prev) => ({ ...prev, hideAll: false }));
  };

  const handleStartMatch = () => {
    if (isCompleted) {
      showToast('error', 'Tournament is completed. Reset points or reopen before starting a match.');
      return;
    }
    if (!permissions.can_manage_overlay) {
      alert('Permission Denied: You do not have permission to start matches.');
      return;
    }
    if (isCinematicPresentationState(presentationState)) {
      return;
    }
    if (!tournament?.stream_key) return;
    const clientEventId = `start-${tournament.current_match_number || 1}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setWidgetVisibility((prev) => ({ ...prev, hideAll: true }));
    startMatch(tournament.stream_key, clientEventId);
  };

  const handleShowAllHud = () => {
    if (!permissions.can_manage_overlay) {
      alert('Permission Denied: You do not have permission to activate overlay HUD.');
      return;
    }
    if (isCinematicPresentationState(presentationState)) {
      return;
    }
    if (showOverallBoard && tournament?.stream_key) {
      setShowOverallBoard(false);
      toggleOverallBoard(tournament.stream_key, false);
    }
    if (tournament?.stream_key) {
      setWidgetVisibility((prev) => ({ ...prev, hideAll: false }));
      applyServerPresentationState({ state: PRESENTATION_STATES.LIVE_HUD });
      showAllHud(tournament.stream_key);
    }
  };

  const handleTogglePrediction = async () => {
    if (!permissions.can_manage_overlay) {
      alert('Permission Denied: You do not have permission to toggle Live Win Prediction.');
      return;
    }
    if (!tournament) return;
    const nextEnabled = !predictionEnabled;
    setPredictionEnabled(nextEnabled);
    setTournament((prev) => (prev ? { ...prev, prediction_enabled: nextEnabled } : prev));
    if (tournament.stream_key) {
      toggleWinPrediction(tournament.stream_key, nextEnabled);
    }
    try {
      const res = await tournamentsApi.togglePrediction(tournament.id, nextEnabled);
      if (res.data?.prediction) setLivePrediction(res.data.prediction);
    } catch (err) {
      showToast('error', err.response?.data?.error || 'Failed to update win prediction toggle');
    }
  };

  const handleToggleVictoryAnimation = async () => {
    if (!permissions.can_manage_overlay) {
      alert('Permission Denied: You do not have permission to control victory animations.');
      return;
    }
    const next = !victoryAnimationEnabled;
    setVictoryAnimationEnabled(next);
    if (connected && tournament?.stream_key) {
      toggleVictoryAnimation(tournament.stream_key, next);
    } else if (tournament?.id) {
      try {
        await tournamentsApi.toggleVictoryAnimation(tournament.id, next);
      } catch (err) {
        showToast('error', err.response?.data?.error || 'Failed to persist victory animation setting');
      }
    }
  };

  const handleToggleKillLeader = async () => {
    if (!permissions.can_manage_overlay) {
      alert('Permission Denied: You do not have permission to control New Kill Leader animations.');
      return;
    }
    const next = !killLeaderEnabled;
    setKillLeaderEnabled(next);
    if (connected && tournament?.stream_key) {
      toggleKillLeader(tournament.stream_key, next);
    } else if (tournament?.id) {
      try {
        await tournamentsApi.toggleKillLeader(tournament.id, next);
      } catch (err) {
        showToast('error', err.response?.data?.error || 'Failed to persist New Kill Leader setting');
      }
    }
  };

  const handleToggleMapIntro = async () => {
    if (!permissions.can_manage_overlay) {
      alert('Permission Denied: You do not have permission to control Map Introduction.');
      return;
    }
    const next = !mapIntroEnabled;
    setMapIntroEnabled(next);
    if (connected && tournament?.stream_key) {
      toggleMapIntro(tournament.stream_key, next);
    } else if (tournament?.id) {
      try {
        await tournamentsApi.toggleMapIntro(tournament.id, next);
      } catch (err) {
        showToast('error', err.response?.data?.error || 'Failed to persist Map Introduction setting');
      }
    }
  };

  const handleToggleWinnerStats = async () => {
    if (!permissions.can_manage_overlay) {
      alert('Permission Denied: You do not have permission to control Winner Statistics.');
      return;
    }
    const next = !winnerStatsEnabled;
    setWinnerStatsEnabled(next);
    if (connected && tournament?.stream_key) {
      toggleWinnerStats(tournament.stream_key, next);
    } else if (tournament?.id) {
      try {
        await tournamentsApi.toggleWinnerStats(tournament.id, next);
      } catch (err) {
        showToast('error', err.response?.data?.error || 'Failed to persist Winner Statistics setting');
      }
    }
  };

  const handleToggleTeamElimAnim = async () => {
    if (!permissions.can_manage_overlay) {
      alert('Permission Denied: You do not have permission to control Team Elimination Animation.');
      return;
    }
    const next = !teamElimAnimEnabled;
    setTeamElimAnimEnabled(next);
    if (connected && tournament?.stream_key) {
      toggleTeamElimAnim(tournament.stream_key, next);
    } else if (tournament?.id) {
      try {
        await tournamentsApi.toggleTeamElimAnim(tournament.id, next);
      } catch (err) {
        showToast('error', err.response?.data?.error || 'Failed to persist Team Elimination Animation setting');
      }
    }
  };

  const handleToggleOverallBoard = async () => {
    if (!permissions.can_manage_overlay) {
      alert('Permission Denied: You do not have permission to control overlay graphics.');
      return;
    }
    if (!tournament?.stream_key) return;
    const next = !showOverallBoard;
    setShowOverallBoard(next);
    if (next) {
      try {
        const res = await tournamentsApi.getHub(tournament.id);
        if (res.data?.overallStandings) setOverallStandings(res.data.overallStandings);
      } catch {
        // fallback to existing overallStandings
      }
    }
    toggleOverallBoard(tournament.stream_key, next);
  };

  const handleToggleWidget = (controlKey) => {
    if (!permissions.can_manage_overlay) {
      alert('Permission Denied: You do not have permission to control overlay graphics.');
      return;
    }
    applyOverlayControls((prev) => ({
      ...prev,
      [controlKey]: !prev[controlKey],
    }));
  };

  // Keyboard shortcut: 'H' toggles Master Clean Screen (when not typing in an input)
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        if (!permissions.can_manage_overlay) {
          return;
        }
        handleToggleHideAll();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleWinner = (team) => {
    if (isCompleted) {
      showToast('error', 'Tournament champion is already confirmed. Reset points or reopen first.');
      return;
    }
    if (!permissions.can_manage_players) {
      alert('Permission Denied: You do not have permission to declare match winners.');
      return;
    }
    const target = team || topTeam;
    if (!tournament?.stream_key || !target) return;
    declareMatchWinner(tournament.stream_key, target.id);
  };

  const copyObsUrl = () => {
    if (!tournament?.stream_key) return;
    const url = `${window.location.origin}/overlay/live/${tournament.stream_key}?obs=true`;
    navigator.clipboard.writeText(url);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2500);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center" style={{ minHeight: '60vh' }}>
        <div className="spinner-lg" aria-label="Loading" />
      </div>
    );
  }

  if (error || !tournament) {
    return (
      <div className="alert alert-error" style={{ margin: 24 }}>
        <span>{error || 'Tournament not found'}</span>
      </div>
    );
  }

  const previewUrl = `${window.location.origin}/overlay/live/${tournament.stream_key}`;
  const aliveTeamsCount = teams.filter((t) => !t.is_eliminated).length;
  const championRushEnabled = Boolean(tournament.champion_rush_enabled);
  const placementPointsArr = Array.isArray(tournament.placement_points)
    ? tournament.placement_points.map((p) => Number(p) || 0)
    : (() => {
        try {
          const parsed = JSON.parse(tournament.placement_points_json || '[]');
          return Array.isArray(parsed) ? parsed.map((p) => Number(p) || 0) : [];
        } catch {
          return [];
        }
      })();

  return (
    <div className="control-room-container">
      {feedbackToast && (
        <div className={`cp-toast-banner ${feedbackToast.type === 'error' ? 'is-error' : 'is-success'}`}>
          {feedbackToast.text}
        </div>
      )}

      {/* Compact 48px Command Top Bar */}
      <header className="control-topbar">
        <div className="topbar-left">
          <Link to="/dashboard/tournaments" className="topbar-back-btn">
            ← Back
          </Link>
          <h1 className="topbar-title">{tournament.tournament_name}</h1>
          <span className="topbar-game-badge">
            MATCH {tournament.current_match_number || 1} • {(tournament.current_map_name || 'ERANGEL').toUpperCase()}
          </span>
          {championRushEnabled && (
            <span className="topbar-cr-pill" title="Champion Rush Format Active">
              <CrownIcon size={12} />
              <span>RUSH {tournament.champion_rush_target} PTS</span>
            </span>
          )}
          <span className={`topbar-live-pill ${connected ? 'is-live' : 'is-sync'}`}>
            <span className="topbar-live-dot" />
            {connected ? 'LIVE' : 'SYNCING'}
          </span>
          <span className="topbar-alive-count">
            {aliveTeamsCount}/{teams.length} ALIVE
          </span>
          {crewPresence.count > 0 && (
            <span
              className="topbar-crew-presence"
              title={crewPresence.operators
                .map((op) =>
                  `${op.name} (${op.slotStart && op.slotEnd ? `Slots ${op.slotStart}-${op.slotEnd}` : op.role === 'organizer' ? 'Organizer' : 'All Slots'})`
                )
                .join(' • ')}
            >
              <span className="topbar-presence-dot" />
              Crew: {crewPresence.count}
            </span>
          )}
          {isCrew && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '2px 8px',
                borderRadius: '4px',
                background: 'rgba(56, 189, 248, 0.15)',
                border: '1px solid #38bdf8',
                color: '#38bdf8',
                fontWeight: 700,
                fontSize: '0.72rem',
                marginLeft: 4,
              }}
              title={`Crew Permissions: ${permissions.can_update_kills ? 'Kills ' : ''}${permissions.can_manage_players ? 'Players ' : ''}${permissions.can_manage_overlay ? 'Overlay' : ''}`}
            >
              <span>CREW:</span>
              <span style={{ color: '#fff' }}>{user?.name || user?.email}</span>
            </span>
          )}
        </div>

        <div className="topbar-actions-right">
          <div className="cp-workspace-switcher" role="group" aria-label="Workspace Mode">
            {[
              { id: 'combined', label: 'Combined' },
              { id: 'scoring', label: 'Scoring' },
              { id: 'broadcast', label: 'Broadcast' },
            ].map((wm) => (
              <button
                key={wm.id}
                type="button"
                onClick={() => handleWorkspaceChange(wm.id)}
                className={`cp-ws-btn ${workspaceMode === wm.id ? 'is-active' : ''}`}
                title={`Switch local workspace to ${wm.label} (only affects your screen)`}
              >
                {wm.label}
              </button>
            ))}
          </div>

          {isOrganizer && (
            <button
              type="button"
              onClick={() => setShowEditModal(true)}
              className="topbar-points-btn"
              title="Edit Tournament Details & Roster"
            >
              Edit
            </button>
          )}

          <button
            type="button"
            onClick={handleToggleOverallBoard}
            className={`topbar-overall-btn ${showOverallBoard ? 'is-active' : ''}`}
            disabled={!permissions.can_manage_overlay}
            title={permissions.can_manage_overlay ? (showOverallBoard ? 'Exit Overall Board' : 'View Overall Leaderboard') : 'Disabled: Requires Overlay permission'}
          >
            {showOverallBoard ? 'Exit LB' : 'Overall LB'}
          </button>

          <button
            type="button"
            onClick={openPointsTableModal}
            className="topbar-points-btn"
            disabled={!permissions.can_update_kills && !permissions.can_manage_players}
            title={permissions.can_update_kills || permissions.can_manage_players ? 'Update Points Table' : 'Disabled: Requires Kills/Players permission'}
          >
            Points Table
          </button>

          <button
            type="button"
            onClick={openNextMatchModal}
            className="topbar-next-match-btn"
            disabled={!permissions.can_manage_overlay || isCompleted}
            title={
              isCompleted
                ? 'Tournament is completed'
                : permissions.can_manage_overlay
                  ? '+ Next Match'
                  : 'Disabled: Requires Overlay permission'
            }
          >
            + Next Match
          </button>

          <button
            type="button"
            onClick={handleToggleHideAll}
            className={`master-clean-btn ${widgetVisibility.hideAll ? 'is-hidden-active' : ''}`}
            disabled={!permissions.can_manage_overlay}
            title={permissions.can_manage_overlay ? 'Toggle Clean Screen (Shortcut: H)' : 'Disabled: Requires Overlay permission'}
          >
            {widgetVisibility.hideAll ? (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14">
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14">
                <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                <line x1="1" y1="1" x2="23" y2="23" />
              </svg>
            )}
            <span>{widgetVisibility.hideAll ? 'SHOW ALL HUD' : 'CLEAN SCREEN'}</span>
            <kbd className="shortcut-kbd">H</kbd>
          </button>

          <button type="button" onClick={copyObsUrl} className="btn-esports topbar-copy-btn" title="Copy OBS Browser Source URL">
            {copiedUrl ? 'Copied!' : 'Copy OBS'}
          </button>
        </div>
      </header>

      {/* Mobile Segmented Switcher Tabs (<= 768px) */}
      <div className="cp-mobile-tabs" role="tablist" aria-label="Control Panel Mobile Views">
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === 'teams'}
          onClick={() => setMobileTab('teams')}
          className={`cp-mobile-tab-btn ${mobileTab === 'teams' ? 'is-active' : ''}`}
        >
          Team Controls ({lockedTeams.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === 'monitor'}
          onClick={() => setMobileTab('monitor')}
          className={`cp-mobile-tab-btn ${mobileTab === 'monitor' ? 'is-active' : ''}`}
        >
          Live Monitor &amp; OBS
        </button>
      </div>

      {/* Workspace Layout (Combined | Scoring Only | Broadcast Only — strictly local per operator) */}
      <div className={`control-split-layout mode-${workspaceMode} mobile-tab-${mobileTab}`}>
        {/* Left / Primary Panel: Adaptive Single-Column Horizontal Squad List */}
        {workspaceMode !== 'broadcast' && (
        <section className="control-teams-panel">
          <div className="teams-panel-bar">
            <div className="teams-bar-left">
              <span>LOCKED SLOT CONTROL ({visibleTeams.length}/{lockedTeams.length} SQUADS)</span>
              {slotAssignment && (
                <div className="cp-slot-scope-grp" role="group" aria-label="Assigned Slots Filter">
                  <button
                    type="button"
                    onClick={() => handleSlotScopeChange('all')}
                    className={`cp-mini-tab ${slotScope === 'all' ? 'is-active' : ''}`}
                  >
                    All Slots
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSlotScopeChange('assigned')}
                    className={`cp-mini-tab ${slotScope === 'assigned' ? 'is-active' : ''}`}
                  >
                    My #{slotAssignment.start}–#{slotAssignment.end}
                  </button>
                </div>
              )}
            </div>

            <div className="teams-panel-bar-actions">
              <span style={{ color: 'var(--text-muted)', fontSize: '0.62rem' }}>FIXED SLOT ORDER</span>
              {isOrganizer && (
                <button
                  type="button"
                  onClick={openResetConfirm}
                  className="cp-reset-all-btn is-header"
                  title="Reset all tournament points, match history, and Champion Rush progress"
                >
                  Reset All Points
                </button>
              )}
            </div>
          </div>

          <div className="cp-mouse-legend" aria-label="Player Mouse Controls">
            <span>
              <strong>L-Click:</strong> ALV/KNK→Eliminate • ELM→Revive/Respawn
            </span>
            <span className="cp-legend-sep">|</span>
            <span>
              <strong>R-Click</strong> / <kbd>Shift</kbd> / <kbd>K</kbd><kbd>R</kbd>: ALV→Knock • KNK→Revive
            </span>
            <span className="cp-legend-sep">|</span>
            <span className="cp-legend-dots">
              <i className="is-alive" /> Alive
              <i className="is-knocked" /> Knocked
              <i className="is-eliminated" /> Elim
            </span>
          </div>

          {isCompleted && (
            <div className="cp-champion-banner">
              <div className="cp-champion-banner-left">
                <CrownIcon size={22} />
                {confirmedChampionTeam?.team_logo_url && (
                  <img
                    src={resolveAssetUrl(confirmedChampionTeam.team_logo_url)}
                    alt={confirmedChampionTeam.team_tag}
                    className="cp-champion-logo"
                  />
                )}
                <div>
                  <div className="cp-champion-kicker">
                    CHAMPION RUSH • TOURNAMENT CHAMPION (MATCH {tournament.champion_match_number || tournament.current_match_number})
                  </div>
                  <div className="cp-champion-name">
                    {confirmedChampionTeam?.team_name || 'Confirmed Champion'}
                  </div>
                </div>
              </div>
              {isOrganizer && (
                <div className="cp-champion-actions">
                  <button
                    type="button"
                    onClick={handleReopenTournament}
                    disabled={reopeningTournament}
                    className="cp-reopen-btn"
                  >
                    {reopeningTournament ? 'Reopening...' : 'Reopen Tournament'}
                  </button>
                  <button
                    type="button"
                    onClick={openResetConfirm}
                    className="cp-reset-all-btn"
                  >
                    Reset All Points
                  </button>
                </div>
              )}
            </div>
          )}

          <div
            className="teams-table-wrapper"
            data-team-count={visibleTeams.length}
            data-dense={visibleTeams.length > 12 ? 'true' : 'false'}
          >
            {visibleTeams.map((team) => {
              const isEliminated = Boolean(team.is_eliminated);
              const liveRank = liveRankMap[team.id] || team.slot_number;
              const logoSrc = resolveAssetUrl(team.team_logo_url);
              const resolvedTag = resolveTeamTag(team.team_name, team.team_tag, team.slot_number);
              const isCrQualified = championRushEnabled && Boolean(team.champion_rush_qualified);
              const slotLocked = isSlotLockedOut(team);
              const inAssigned = isTeamInAssignedRange(team);
              const canEditKills = permissions.can_update_kills && !isCompleted && !slotLocked;
              const canEditPlayers = permissions.can_manage_players && !isCompleted && !slotLocked;

              return (
                <div
                  key={team.id}
                  className={`control-team-row ${isEliminated ? 'is-eliminated' : ''} ${isCrQualified ? 'is-cr-qualified' : ''} ${inAssigned ? 'is-assigned-slot' : ''} ${slotLocked ? 'is-slot-locked' : ''}`}
                  data-slot={team.slot_number}
                >
                  {/* 1. Fixed Slot # */}
                  <span className="ctrl-slot-num">#{String(team.slot_number).padStart(2, '0')}</span>

                  {/* 2. Team Logo + Name (Truncated with Tooltip) */}
                  <div className="ctrl-team-identity">
                    {logoSrc ? (
                      <img src={logoSrc} alt={resolvedTag} className="ctrl-team-logo" />
                    ) : (
                      <span className="ctrl-team-tag-badge">{resolvedTag}</span>
                    )}
                    <span className="ctrl-team-name" title={team.team_name}>{team.team_name}</span>
                  </div>

                  {/* 3. Kill Stepper */}
                  <div className="ctrl-kills-stepper">
                    <button
                      type="button"
                      onClick={() => handleKillDelta(team, -1)}
                      className="ctrl-step-btn"
                      disabled={!canEditKills}
                      aria-label={`Decrease kills for ${team.team_name}`}
                      title={canEditKills ? 'Decrease Kills' : 'Locked'}
                    >
                      -
                    </button>
                    <span className="ctrl-step-val">{String(team.kills || 0).padStart(2, '0')}</span>
                    <button
                      type="button"
                      onClick={() => handleKillDelta(team, 1)}
                      className="ctrl-step-btn is-plus"
                      disabled={!canEditKills}
                      aria-label={`Increase kills for ${team.team_name}`}
                      title={canEditKills ? 'Increase Kills' : 'Locked'}
                    >
                      +
                    </button>
                  </div>

                  {/* 4. Direct Mouse Player Indicators (P1..P4) */}
                  <div className="cp-player-tiles">
                    {[1, 2, 3, 4].map((pIdx) => {
                      const pStatus = getPlayerStatus(team, pIdx);
                      const statusCls =
                        pStatus === PLAYER_STATUS.KNOCKED
                          ? 'is-knocked'
                          : pStatus === PLAYER_STATUS.ELIMINATED
                            ? 'is-eliminated'
                            : 'is-alive';
                      const leftHint =
                        pStatus === PLAYER_STATUS.ELIMINATED
                          ? (!isEliminated ? 'Revive / Respawn' : 'Locked (Squad Eliminated)')
                          : 'Eliminate';
                      const rightHint =
                        pStatus === PLAYER_STATUS.ALIVE
                          ? 'Knock'
                          : pStatus === PLAYER_STATUS.KNOCKED
                            ? 'Revive'
                            : 'No Action';

                      return (
                        <button
                          key={pIdx}
                          type="button"
                          disabled={!canEditPlayers}
                          data-player={pIdx}
                          data-status={pStatus}
                          onClick={(e) =>
                            e.shiftKey
                              ? handleDirectPlayerSecondary(e, team, pIdx)
                              : handleDirectPlayerPrimary(team, pIdx)
                          }
                          onContextMenu={(e) => handleDirectPlayerSecondary(e, team, pIdx)}
                          onKeyDown={(e) => handleDirectPlayerKeyDown(e, team, pIdx)}
                          className={`cp-player-tile ${statusCls}`}
                          aria-label={`Slot ${team.slot_number} P${pIdx} ${pStatus}`}
                          title={`P${pIdx}: ${pStatus} • L-Click: ${leftHint} | R-Click: ${rightHint}`}
                        >
                          P{pIdx}
                        </button>
                      );
                    })}
                  </div>

                  {/* 5. Live Rank (+ Champion Rush Crown) & Total Points */}
                  <div className="ctrl-rank-pts">
                    {isCrQualified && <CrownIcon size={13} />}
                    <span className={`ctrl-live-rank ${liveRank === 1 ? 'is-first' : ''}`}>#{liveRank}</span>
                    <span className="ctrl-live-pts">{team.total_points || 0} PTS</span>
                  </div>

                  {/* 6. Single Dynamic Team ELIM / REVIVE Button */}
                  <button
                    type="button"
                    onClick={() => handleToggleEliminated(team)}
                    disabled={!canEditPlayers}
                    className={`ctrl-elim-btn ${isEliminated ? 'is-revive' : 'is-elim'}`}
                    title={
                      !canEditPlayers
                        ? isCompleted
                          ? 'Locked: Tournament completed'
                          : slotLocked
                            ? `Slot locked to slots #${slotAssignment?.start}-#${slotAssignment?.end}`
                            : 'Disabled: Requires Players permission'
                        : isEliminated
                          ? 'Restore eliminated squad'
                          : 'Eliminate full squad'
                    }
                  >
                    {isEliminated ? 'REVIVE' : 'ELIM'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
        )}

        {/* Right Panel: Program Live Monitor + Broadcast Controls */}
        {workspaceMode !== 'scoring' && (
        <aside className="control-right-panel">
          <div className="monitor-card">
            <div className="monitor-card-head">
              <div className="monitor-live-badge">
                <span className="topbar-live-dot" />
                <span>PROGRAM LIVE</span>
              </div>
              <a
                href={previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="monitor-open-link"
              >
                OPEN FULLSCREEN ↗
              </a>
            </div>

            <div className="monitor-16x9-box">
              <OverlayRenderer
                tournament={tournament}
                template={overlayTemplate}
                organization={overlayOrg}
                teams={teams}
                matchLabel={`GAME ${String(tournament.current_match_number || 1).padStart(2, '0')}`}
                stageLabel={(tournament.current_map_name || tournament.tournament_name || 'ERANGEL').toUpperCase()}
                eliminationBanner={activeElimination}
                newKillLeaderBanner={activeKillLeader}
                mapIntroBanner={activeMapIntro}
                teamLogoIntroBanner={activeTeamLogoIntro}
                teamImageIntroBanner={activeTeamImageIntro}
                teamImageIntroPageIndex={teamImageIntroPageIndex}
                winnerBanner={activeVictory}
                winnerStatsBanner={activeWinnerStats}
                top3Banner={activeTop3}
                prediction={livePrediction}
                showBlackBackdrop={showBlackBackdrop}
                widgetVisibility={{
                  ...widgetVisibility,
                  hideAll: widgetVisibility.hideAll || hideOrdinaryHud || showOverallBoard,
                }}
                timerState={timerState}
              />
              <OverallStandingsBoard
                tournament={tournament}
                template={overlayTemplate}
                organization={overlayOrg}
                standings={overallStandings}
                teams={teams}
                visible={showOverallBoard}
              />
            </div>
          </div>

          <div className="quick-triggers-card" aria-label="Broadcast Controls">
            <div className="quick-triggers-head">
              <span className="quick-triggers-title">BROADCAST CONTROLS</span>
              {(() => {
                const st = getPresentationStatusBadge(presentationState, widgetVisibility.hideAll);
                return <span className={`cp-presentation-status-pill ${st.cls}`}>{st.label}</span>;
              })()}
            </div>

            {/* Permanently Visible Essential Controls */}
            <form onSubmit={handleSetManualTimer} className="timer-control-bar">
              <span className="timer-readout">{timerDisplay}</span>
              <button
                type="button"
                onClick={handleToggleTimer}
                className={`timer-btn ${timerState.running ? 'is-pause' : 'is-start'}`}
                disabled={!permissions.can_manage_overlay}
                title={permissions.can_manage_overlay ? (timerState.running ? 'Pause' : 'Start') : 'Disabled: Requires Overlay permission'}
              >
                {timerState.running ? 'Pause' : 'Start'}
              </button>
              <button
                type="button"
                onClick={handleResetTimer}
                className="timer-btn"
                disabled={!permissions.can_manage_overlay}
                title={permissions.can_manage_overlay ? 'Reset Timer' : 'Disabled: Requires Overlay permission'}
              >
                Reset
              </button>
              <input
                type="text"
                value={manualTimerInput}
                onChange={(e) => setManualTimerInput(e.target.value)}
                placeholder="MM:SS"
                className="timer-set-input"
                aria-label="Set Match Time"
                disabled={!permissions.can_manage_overlay}
              />
              <button
                type="submit"
                className="timer-btn"
                disabled={!permissions.can_manage_overlay}
                title={permissions.can_manage_overlay ? 'Set Timer' : 'Disabled: Requires Overlay permission'}
              >
                Set
              </button>
            </form>

            <div className="cp-essential-action-row">
              <button
                type="button"
                onClick={handleStartMatch}
                className="cp-start-match-btn"
                disabled={
                  !permissions.can_manage_overlay ||
                  isCompleted ||
                  isCinematicPresentationState(presentationState) ||
                  presentationState === PRESENTATION_STATES.LIVE_HUD ||
                  presentationState === PRESENTATION_STATES.WAITING_FOR_HUD
                }
                title={
                  isCompleted
                    ? 'Locked: Tournament completed'
                    : isCinematicPresentationState(presentationState)
                      ? 'Presentation currently playing'
                      : presentationState === PRESENTATION_STATES.LIVE_HUD || presentationState === PRESENTATION_STATES.WAITING_FOR_HUD
                        ? 'Match already started (use + Next Match for the next match)'
                        : 'Start Match & Trigger Cinematic Map Introduction'
                }
              >
                START MATCH
              </button>
              <button
                type="button"
                onClick={handleToggleHideAll}
                className={`master-clean-btn ${widgetVisibility.hideAll ? 'is-hidden-active' : ''}`}
                disabled={!permissions.can_manage_overlay}
                title={permissions.can_manage_overlay ? 'Toggle Clean Screen / Show All HUD (Press H)' : 'Disabled: Requires Overlay permission'}
              >
                <span>
                  {isCinematicPresentationState(presentationState)
                    ? 'CANCEL'
                    : widgetVisibility.hideAll
                      ? 'SHOW ALL HUD'
                      : 'CLEAN SCREEN'}
                </span>
              </button>
            </div>

            {/* Segmented Tab Bar */}
            <div className="cp-bc-tabs" role="tablist" aria-label="Broadcast Control Sections">
              {[
                { id: 'live_hud', label: 'Live HUD' },
                { id: 'presentations', label: 'Presentations' },
                { id: 'settings', label: 'Settings' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={broadcastTab === tab.id}
                  className={`cp-bc-tab ${broadcastTab === tab.id ? 'is-active' : ''}`}
                  onClick={() => handleSelectBroadcastTab(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Stable Tab Content Area */}
            <div className="cp-bc-tab-panel" role="tabpanel">
              {broadcastTab === 'live_hud' && (() => {
                const aliveSquads = teams.filter((t) => !t.is_eliminated).length;
                const top4Eligible = Boolean(widgetVisibility.showTop4);
                const top4ActuallyVisible = top4Eligible && !widgetVisibility.hideAll && aliveSquads <= 4 && aliveSquads > 0;
                return (
                  <div className="cp-bc-tab-body">
                    <div className="cp-bc-toggle-grid">
                      <button
                        type="button"
                        onClick={() => handleToggleWidget('showLeaderboard')}
                        className={`trigger-switch-btn ${widgetVisibility.showLeaderboard && !widgetVisibility.hideAll ? 'is-on' : ''}`}
                        disabled={!permissions.can_manage_overlay}
                      >
                        <span>Leaderboard</span>
                        <span>{widgetVisibility.showLeaderboard ? (widgetVisibility.hideAll ? 'READY' : 'ON') : 'OFF'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleWidget('showTelemetryBar')}
                        className={`trigger-switch-btn ${widgetVisibility.showTelemetryBar && !widgetVisibility.hideAll ? 'is-on' : ''}`}
                        disabled={!permissions.can_manage_overlay}
                      >
                        <span>Telemetry Bar</span>
                        <span>{widgetVisibility.showTelemetryBar ? (widgetVisibility.hideAll ? 'READY' : 'ON') : 'OFF'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleWidget('showMatchRibbon')}
                        className={`trigger-switch-btn ${widgetVisibility.showMatchRibbon && !widgetVisibility.hideAll ? 'is-on' : ''}`}
                        disabled={!permissions.can_manage_overlay}
                      >
                        <span>Match Ribbon</span>
                        <span>{widgetVisibility.showMatchRibbon ? (widgetVisibility.hideAll ? 'READY' : 'ON') : 'OFF'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleWidget('showTop4')}
                        className={`trigger-switch-btn ${top4ActuallyVisible ? 'is-on' : ''}`}
                        disabled={!permissions.can_manage_overlay}
                        title={top4Eligible && !top4ActuallyVisible ? `Enabled — auto-appears at <=4 alive squads (currently ${aliveSquads})` : 'Toggle Top 4 Box'}
                      >
                        <span>Top 4 Box</span>
                        <span>{!top4Eligible ? 'OFF' : top4ActuallyVisible ? 'ON' : 'ARMED'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleWidget('showTournamentPill')}
                        className={`trigger-switch-btn ${widgetVisibility.showTournamentPill && !widgetVisibility.hideAll ? 'is-on' : ''}`}
                        disabled={!permissions.can_manage_overlay}
                      >
                        <span>Header Pill</span>
                        <span>{widgetVisibility.showTournamentPill ? (widgetVisibility.hideAll ? 'READY' : 'ON') : 'OFF'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleWidget('showTotalPts')}
                        className={`trigger-switch-btn ${widgetVisibility.showTotalPts ? 'is-on' : ''}`}
                        disabled={!permissions.can_manage_overlay}
                      >
                        <span>Total Points</span>
                        <span>{widgetVisibility.showTotalPts ? 'SHOW' : 'HIDDEN'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleWidget('showExtraGraphics')}
                        className={`trigger-switch-btn ${widgetVisibility.showExtraGraphics && !widgetVisibility.hideAll ? 'is-on' : ''}`}
                        disabled={!permissions.can_manage_overlay}
                      >
                        <span>Extra Graphics</span>
                        <span>{widgetVisibility.showExtraGraphics ? (widgetVisibility.hideAll ? 'READY' : 'ON') : 'OFF'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleWinner(topTeam)}
                        className="trigger-winner-btn"
                        disabled={!permissions.can_manage_players || isCompleted}
                        title={isCompleted ? 'Locked: Tournament completed' : 'Declare actual match winner (updates official match results)'}
                      >
                        Declare Winner
                      </button>
                    </div>
                  </div>
                );
              })()}

              {broadcastTab === 'presentations' && (() => {
                const canStop =
                  isCinematicPresentationState(presentationState) ||
                  Boolean(activeElimination) ||
                  Boolean(activeKillLeader) ||
                  Boolean(showOverallBoard);
                const canReplay = Boolean(
                  activeMapIntro ||
                  activeTeamLogoIntro ||
                  activeTeamImageIntro ||
                  activeVictory ||
                  activeWinnerStats ||
                  activeTop3 ||
                  activeElimination ||
                  activeKillLeader ||
                  lastCompletedGraphic?.key ||
                  lastMatchSnapshot
                );
                const canCancelQ = pendingCount > 0 || Boolean(nextScheduledKey);
                const isLogoActive = presentationState === PRESENTATION_STATES.TEAM_LOGO_INTRO_PLAYING;
                const isImageActive = presentationState === PRESENTATION_STATES.TEAM_IMAGE_INTRO_PLAYING;
                const isMapActive = presentationState === PRESENTATION_STATES.MAP_INTRO_PLAYING;
                const isVictoryActive =
                  presentationState === PRESENTATION_STATES.VICTORY_PLAYING ||
                  presentationState === PRESENTATION_STATES.CHAMPIONSHIP_PLAYING;
                const isStatsActive = presentationState === PRESENTATION_STATES.WINNER_STATS_PLAYING;
                const isTop3Active = presentationState === PRESENTATION_STATES.TOP3_PLAYING;
                const otherCinematicPlaying = isCinematicPresentationState(presentationState);

                return (
                  <div className="cp-bc-tab-body">
                    <div className="cp-director-meta">
                      <span>
                        Status:{' '}
                        <strong>
                          {playbackMeta?.activeKey
                            ? `${playbackMeta.activeKey.toUpperCase()} (${Math.ceil((playbackMeta.remainingMs || 0) / 1000)}s)`
                            : presentationState}
                        </strong>
                      </span>
                      <span>
                        Next: <strong>{nextScheduledKey || 'None'}</strong>
                        {pendingCount > 0 ? ` • Q:${pendingCount}` : ''}
                      </span>
                    </div>

                    <div className="cp-bc-pres-grid" role="group" aria-label="Broadcast Presentations">
                      <button
                        type="button"
                        onClick={() => sendDirectorAction('show_team_logo_intro')}
                        className={`cp-bc-pres-btn ${isLogoActive ? 'is-playing' : ''}`}
                        disabled={!permissions.can_manage_overlay || (otherCinematicPlaying && !isLogoActive)}
                        title={isLogoActive ? 'Stop Team Logo Introduction' : 'Play Team Logo Introduction'}
                      >
                        {isLogoActive ? 'Stop Logo Intro' : 'Team Logo Intro'}
                      </button>

                      <button
                        type="button"
                        onClick={() => sendDirectorAction('show_team_image_intro')}
                        className={`cp-bc-pres-btn ${isImageActive ? 'is-playing' : ''}`}
                        disabled={!permissions.can_manage_overlay || (otherCinematicPlaying && !isImageActive)}
                        title={isImageActive ? 'Stop Team Image Introduction' : 'Play Team Image Introduction (6/page)'}
                      >
                        {isImageActive ? 'Stop Teams Img' : 'Teams Image'}
                      </button>

                      <button
                        type="button"
                        onClick={() => sendDirectorAction('show_map_intro')}
                        className={`cp-bc-pres-btn ${isMapActive ? 'is-playing' : ''}`}
                        disabled={!permissions.can_manage_overlay || (otherCinematicPlaying && !isMapActive)}
                        title="Play Map Introduction"
                      >
                        Map Intro
                      </button>

                      <button
                        type="button"
                        onClick={() => sendDirectorAction('show_victory')}
                        className={`cp-bc-pres-btn ${isVictoryActive ? 'is-playing' : ''}`}
                        disabled={!permissions.can_manage_overlay || (otherCinematicPlaying && !isVictoryActive)}
                        title="Play Victory Presentation"
                      >
                        {tournament.game_name === 'Free Fire' ? 'BOOYAH!' : tournament.game_name === 'ScarFall' ? 'VICTORY' : 'WWCD'}
                      </button>

                      <button
                        type="button"
                        onClick={() => sendDirectorAction('show_winner_stats')}
                        className={`cp-bc-pres-btn ${isStatsActive ? 'is-playing' : ''}`}
                        disabled={!permissions.can_manage_overlay || (otherCinematicPlaying && !isStatsActive)}
                        title="Play Winner Statistics"
                      >
                        Winner Stats
                      </button>

                      <button
                        type="button"
                        onClick={() => sendDirectorAction('show_top3')}
                        className={`cp-bc-pres-btn ${isTop3Active ? 'is-playing' : ''}`}
                        disabled={!permissions.can_manage_overlay || (otherCinematicPlaying && !isTop3Active)}
                        title="Play Top 3 Teams Podium"
                      >
                        Top 3 Podium
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleOverallBoard()}
                        className={`cp-bc-pres-btn is-wide ${showOverallBoard ? 'is-active' : ''}`}
                        disabled={!permissions.can_manage_overlay}
                        title={showOverallBoard ? 'Exit Overall Standings' : 'Show Overall Standings'}
                      >
                        {showOverallBoard ? 'Exit Overall LB' : 'Overall Standings'}
                      </button>
                    </div>

                    <div className="cp-bc-playback-row">
                      <button
                        type="button"
                        className="cp-dir-btn"
                        disabled={!permissions.can_manage_overlay || !canReplay}
                        onClick={() => sendDirectorAction('replay_current')}
                        title="Replay current or last presentation"
                      >
                        Replay
                      </button>
                      <button
                        type="button"
                        className="cp-dir-btn is-warn"
                        disabled={!permissions.can_manage_overlay || !canStop}
                        onClick={() => {
                          if (showOverallBoard && !isCinematicPresentationState(presentationState)) {
                            handleToggleOverallBoard();
                          } else {
                            sendDirectorAction('stop_current');
                          }
                        }}
                        title="Stop active presentation"
                      >
                        Stop
                      </button>
                      <button
                        type="button"
                        className="cp-dir-btn is-warn"
                        disabled={!permissions.can_manage_overlay || !canCancelQ}
                        onClick={() => sendDirectorAction('cancel_pending')}
                        title="Cancel pending queued graphics"
                      >
                        Cancel Q
                      </button>
                    </div>

                    <button
                      type="button"
                      className="cp-dir-return-btn"
                      disabled={!permissions.can_manage_overlay}
                      onClick={() => sendDirectorAction('return_gameplay')}
                    >
                      RETURN TO MAIN GAMEPLAY SCENE
                    </button>
                  </div>
                );
              })()}

              {broadcastTab === 'settings' && (
                <div className="cp-bc-tab-body">
                  <div className="cp-bc-toggle-grid" role="group" aria-label="Automatic Animation Preferences">
                    <button
                      type="button"
                      onClick={handleToggleMapIntro}
                      className={`cp-anim-toggle-chip ${mapIntroEnabled ? 'is-on' : 'is-off'}`}
                      disabled={!permissions.can_manage_overlay}
                      title="Auto-play Map Introduction on START MATCH"
                    >
                      <span>Map Intro</span>
                      <span className={`cp-toggle-pill ${mapIntroEnabled ? 'is-on' : 'is-off'}`}>
                        {mapIntroEnabled ? 'ON' : 'OFF'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleTeamElimAnim}
                      className={`cp-anim-toggle-chip ${teamElimAnimEnabled ? 'is-on' : 'is-off'}`}
                      disabled={!permissions.can_manage_overlay}
                      title="Auto-play Team Elimination Feed Banner"
                    >
                      <span>Team Elim</span>
                      <span className={`cp-toggle-pill ${teamElimAnimEnabled ? 'is-on' : 'is-off'}`}>
                        {teamElimAnimEnabled ? 'ON' : 'OFF'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleVictoryAnimation}
                      className={`cp-anim-toggle-chip ${victoryAnimationEnabled ? 'is-on' : 'is-off'}`}
                      disabled={!permissions.can_manage_overlay}
                      title="Auto-play Victory Animation on match completion"
                    >
                      <span>Victory Anim</span>
                      <span className={`cp-toggle-pill ${victoryAnimationEnabled ? 'is-on' : 'is-off'}`}>
                        {victoryAnimationEnabled ? 'ON' : 'OFF'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleWinnerStats}
                      className={`cp-anim-toggle-chip ${winnerStatsEnabled ? 'is-on' : 'is-off'}`}
                      disabled={!permissions.can_manage_overlay}
                      title="Auto-play Winner Statistics after Victory"
                    >
                      <span>Winner Stats</span>
                      <span className={`cp-toggle-pill ${winnerStatsEnabled ? 'is-on' : 'is-off'}`}>
                        {winnerStatsEnabled ? 'ON' : 'OFF'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleKillLeader}
                      className={`cp-anim-toggle-chip ${killLeaderEnabled ? 'is-on' : 'is-off'}`}
                      disabled={!permissions.can_manage_overlay}
                      title="Auto-play New Kill Leader Banner"
                    >
                      <span>Kill Leader</span>
                      <span className={`cp-toggle-pill ${killLeaderEnabled ? 'is-on' : 'is-off'}`}>
                        {killLeaderEnabled ? 'ON' : 'OFF'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleTogglePrediction}
                      className={`cp-anim-toggle-chip ${predictionEnabled ? 'is-on' : 'is-off'}`}
                      disabled={!permissions.can_manage_overlay}
                      title="Enable Live Win Prediction in Top 4 Box"
                    >
                      <span>Win Prediction</span>
                      <span className={`cp-toggle-pill ${predictionEnabled ? 'is-on' : 'is-off'}`}>
                        {predictionEnabled ? 'ON' : 'OFF'}
                      </span>
                    </button>
                  </div>
                  <div className="cp-bc-settings-note">
                    Automatic trigger preferences only — changing these does not play graphics immediately.
                  </div>
                </div>
              )}
            </div>
          </div>
        </aside>
        )}
      </div>

      {/* + Next Match Modal */}
      {showNextMatchModal && (
        <div className="cp-modal-backdrop" onClick={() => setShowNextMatchModal(false)}>
          <div className="cp-modal-card" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
            <div className="cp-modal-head">
              <h3>Start Next Match</h3>
              <button type="button" className="cp-modal-close" onClick={() => setShowNextMatchModal(false)}>
                ×
              </button>
            </div>
            <form onSubmit={handleConfirmNextMatch} className="cp-modal-body">
              <p className="cp-modal-desc">
                Archives Match {tournament.current_match_number || 1} results and resets live kills &amp; squad status for the next game.
              </p>
              <div className="cp-form-grid">
                <label className="cp-field">
                  <span>Next Match Number</span>
                  <input
                    type="number"
                    min="1"
                    value={nextMatchForm.nextMatchNumber}
                    onChange={(e) =>
                      setNextMatchForm((p) => ({ ...p, nextMatchNumber: Math.max(1, parseInt(e.target.value, 10) || 1) }))
                    }
                    className="cp-input"
                  />
                </label>
                <label className="cp-field">
                  <span>Map Name</span>
                  <select
                    value={nextMatchForm.mapName}
                    onChange={(e) => setNextMatchForm((p) => ({ ...p, mapName: e.target.value }))}
                    className="cp-input"
                  >
                    {getMapsForGame(tournament.game_name).map((m) => (
                      <option key={m.id} value={m.name}>{m.name}</option>
                    ))}
                  </select>
                </label>
              </div>
              {(() => {
                const previewMap = resolveMapEntry(tournament.game_name, nextMatchForm.mapName);
                return (
                  <div className="cp-next-map-preview">
                    <div className="cp-next-map-thumb">
                      {previewMap.imageUrl ? (
                        <img src={previewMap.imageUrl} alt={previewMap.name} />
                      ) : (
                        <span className="tfm-map-fallback-badge">{previewMap.name.slice(0, 3).toUpperCase()}</span>
                      )}
                    </div>
                    <div className="cp-next-map-meta">
                      <strong>{previewMap.name}</strong>
                      <span>{previewMap.hasAsset ? `${previewMap.game} • Asset Ready` : `${previewMap.game} • Map-Name Intro Fallback`}</span>
                    </div>
                  </div>
                );
              })()}
              <div className="cp-modal-foot">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowNextMatchModal(false)}>
                  Cancel
                </button>
                <button type="submit" disabled={advancingMatch} className="btn-esports">
                  {advancingMatch ? 'Starting...' : `Start Match ${nextMatchForm.nextMatchNumber}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Update Points Table Modal */}
      {showPointsModal && (
        <div className="cp-modal-backdrop" onClick={() => setShowPointsModal(false)}>
          <div className="cp-modal-card cp-points-modal" onClick={(e) => e.stopPropagation()}>
            <div className="cp-modal-head">
              <div>
                <h3>Update Points Table</h3>
                <span className="cp-modal-sub">
                  Audit &amp; verify per-match ranks and kills across matches
                </span>
              </div>
              <button type="button" className="cp-modal-close" onClick={() => setShowPointsModal(false)}>
                ×
              </button>
            </div>

            <div className="cp-match-tabs-bar">
              <div className="cp-match-tabs">
                {Array.from({ length: Number(tournament.current_match_number) || 1 }, (_, i) => i + 1).map((mNum) => (
                  <button
                    key={mNum}
                    type="button"
                    className={`cp-match-tab ${activeModalMatch === mNum ? 'active' : ''}`}
                    onClick={() => loadModalMatchRows(mNum)}
                  >
                    Match {mNum}
                  </button>
                ))}
              </div>
              {activeModalMatch === (Number(tournament.current_match_number) || 1) && (
                <button type="button" onClick={handleSyncFromLiveMatch} className="cp-sync-live-btn">
                  Sync From Live Match
                </button>
              )}
            </div>

            <div className="cp-points-table-scroll">
              <table className="cp-points-table">
                <thead>
                  <tr>
                    <th>Slot</th>
                    <th>Team</th>
                    <th>Position / Rank</th>
                    <th>Place Pts</th>
                    <th>Kills</th>
                    <th>Kill Pts</th>
                    <th>Match Total</th>
                  </tr>
                </thead>
                <tbody>
                  {modalRows.map((row) => {
                    const pArr = placementPointsArr;
                    const kVal = Number.isFinite(Number(tournament.kill_point_value))
                      ? Number(tournament.kill_point_value)
                      : 1;
                    const rankIdx = Number(row.placement_rank) || 0;
                    const placePts =
                      rankIdx >= 1 && rankIdx <= pArr.length
                        ? Number(pArr[rankIdx - 1]) || 0
                        : rankIdx >= 1 &&
                            rankIdx === row.saved_placement_rank &&
                            row.saved_placement_points !== null
                          ? row.saved_placement_points
                          : 0;
                    const killPts = (Number(row.kills) || 0) * kVal;
                    const total = placePts + killPts;

                    return (
                      <tr key={row.team_id}>
                        <td className="cp-td-slot">#{String(row.slot_number).padStart(2, '0')}</td>
                        <td>
                          <div className="cp-td-team">
                            {row.team_logo_url ? (
                              <img src={resolveAssetUrl(row.team_logo_url)} alt={row.team_tag} className="cp-td-logo" />
                            ) : (
                              <span className="cp-td-tag">{row.team_tag}</span>
                            )}
                            <span>{row.team_name}</span>
                          </div>
                        </td>
                        <td>
                          <select
                            value={row.placement_rank}
                            onChange={(e) => updateModalRow(row.team_id, 'placement_rank', e.target.value)}
                            className="cp-rank-select"
                            disabled={isCompleted}
                          >
                            <option value={0}>DNP (+0)</option>
                            {Array.from({ length: Number(tournament.total_teams) || 16 }, (_, i) => i + 1).map((r) => (
                              <option key={r} value={r}>
                                #{r} (+{r <= pArr.length ? Number(pArr[r - 1]) || 0 : 0})
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="cp-td-mono cp-td-place">{placePts}</td>
                        <td>
                          <div className="cp-kills-inline">
                            <button
                              type="button"
                              onClick={() => updateModalRow(row.team_id, 'kills', row.kills - 1)}
                              className="cp-mini-step"
                              disabled={isCompleted}
                            >
                              -
                            </button>
                            <input
                              type="number"
                              min="0"
                              value={row.kills}
                              onChange={(e) => updateModalRow(row.team_id, 'kills', e.target.value)}
                              className="cp-kills-input"
                              disabled={isCompleted}
                            />
                            <button
                              type="button"
                              onClick={() => updateModalRow(row.team_id, 'kills', row.kills + 1)}
                              className="cp-mini-step"
                              disabled={isCompleted}
                            >
                              +
                            </button>
                          </div>
                        </td>
                        <td className="cp-td-mono">{killPts}</td>
                        <td className="cp-td-total">{total}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="cp-modal-foot cp-points-modal-foot">
              <button
                type="button"
                onClick={openResetConfirm}
                disabled={!isOrganizer}
                className="cp-reset-all-btn"
                title={
                  isOrganizer
                    ? 'Reset all tournament points, match history, and Champion Rush progress'
                    : 'Disabled: Only organizers can reset tournament points'
                }
              >
                Reset All Points
              </button>
              <div style={{ display: 'flex', gap: 10 }}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowPointsModal(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingResults || isCompleted}
                  onClick={handleSavePointsTable}
                  className="btn-esports"
                >
                  {savingResults ? 'Saving...' : 'Save & Update Leaderboard'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Complete Tournament Points Reset Confirmation Dialog */}
      {showResetConfirmModal && (
        <div
          className="cp-modal-backdrop"
          style={{ zIndex: 1200 }}
          onClick={() => !resettingPoints && setShowResetConfirmModal(false)}
        >
          <div className="cp-modal-card" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <div className="cp-modal-head">
              <h3 style={{ color: '#f87171' }}>Reset All Tournament Points?</h3>
              <button
                type="button"
                className="cp-modal-close"
                disabled={resettingPoints}
                onClick={() => setShowResetConfirmModal(false)}
              >
                ×
              </button>
            </div>
            <div className="cp-modal-body">
              <p className="cp-modal-desc" style={{ lineHeight: 1.55 }}>
                This action will permanently clear all match results, cumulative points, kills, placements, team elimination status, and Champion Rush progress. Tournament configuration, team roster, logos, images, and broadcast links will remain unchanged.
              </p>
            </div>
            <div className="cp-modal-foot">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={resettingPoints}
                onClick={() => setShowResetConfirmModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="cp-confirm-reset-btn"
                disabled={resettingPoints}
                onClick={handleConfirmPointsReset}
              >
                {resettingPoints ? 'Resetting...' : 'Confirm Reset'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Tournament Modal */}
      <TournamentFormModal
        isOpen={showEditModal}
        mode="edit"
        tournamentId={tournament.id}
        onClose={() => setShowEditModal(false)}
        onSuccess={() => {
          setShowEditModal(false);
          loadTournament();
          showToast('success', 'Tournament updated & synced live.');
        }}
      />
    </div>
  );
};

export default ControlPanel;
