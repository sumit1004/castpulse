import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { io } from 'socket.io-client';
import { overlayApi } from '../api/client';
import { SOCKET_URL } from '../utils/config';
import {
  useBroadcastAnimationQueue,
  PRESENTATION_STATES,
} from '../hooks/useBroadcastAnimationQueue';
import OverlayRenderer, {
  resolveMapIntroGeometry,
  resolveWinnerStatsGeometry,
} from '../components/OverlayRenderer';
import OverallStandingsBoard from '../components/OverallStandingsBoard';
import './ObsOverlay.css';

const ObsOverlay = () => {
  const { streamKey } = useParams();
  const [searchParams] = useSearchParams();
  const isObsMode =
    searchParams.get('obs') === 'true' ||
    (typeof window !== 'undefined' && Boolean(window.obsstudio));

  const [bgMode, setBgMode] = useState(isObsMode ? 'transparent' : 'dark');
  const [showBgToggle, setShowBgToggle] = useState(!isObsMode);

  const [tournament, setTournament] = useState(null);
  const [template, setTemplate] = useState(null);
  const [organization, setOrganization] = useState(null);
  const [teams, setTeams] = useState([]);
  const [matchLabel, setMatchLabel] = useState('GAME 1');
  const [stageLabel, setStageLabel] = useState('GRAND FINALS');
  const [showOverallBoard, setShowOverallBoard] = useState(false);
  const [overallStandings, setOverallStandings] = useState([]);
  const [matchesBreakdown, setMatchesBreakdown] = useState([]);
  const [prediction, setPrediction] = useState(null);
  const [victoryAnimationEnabled, setVictoryAnimationEnabled] = useState(true);
  const [killLeaderEnabled, setKillLeaderEnabled] = useState(true);
  const [mapIntroEnabled, setMapIntroEnabled] = useState(false);
  const [winnerStatsEnabled, setWinnerStatsEnabled] = useState(false);
  const [teamElimAnimEnabled, setTeamElimAnimEnabled] = useState(true);
  const [widgetVisibility, setWidgetVisibility] = useState({
    hideAll: false,
    autoTop4Mode: true,
    showLeaderboard: true,
    showMatchRibbon: true,
    showTop4: true,
    showTournamentPill: true,
    showTelemetryBar: true,
    showExtraGraphics: true,
    showWinPrediction: true,
  });
  const [timerState, setTimerState] = useState({
    running: false,
    seconds: 0,
    updatedAt: Date.now(),
  });

  const resolvedMapIntroGeom = resolveMapIntroGeometry(template?.layout_geometry);
  const resolvedWinnerStatsGeom = resolveWinnerStatsGeometry(template?.layout_geometry);

  const {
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
    template?.layout_geometry?.eliminationBanner?.durationMs,
    killLeaderEnabled,
    template?.layout_geometry?.newKillLeader?.durationMs,
    tournament?.current_match_number,
    {
      mapIntroEnabled,
      mapIntroDurationMs: resolvedMapIntroGeom.durationMs,
      winnerStatsEnabled,
      winnerStatsDurationMs: resolvedWinnerStatsGeom.durationMs,
      teamElimAnimEnabled,
      graphicsTiming: template?.layout_geometry?.graphicsTiming || null,
    }
  );

  const refreshOverlaySnapshot = useCallback(() => {
    if (!streamKey) return;
    overlayApi
      .get(streamKey)
      .then((res) => {
        const data = res.data || {};
        if (data.tournament) {
          setTournament(data.tournament);
          setMatchLabel(data.tournament.match_label || 'GAME 1');
          setStageLabel(data.tournament.stage_label || 'GRAND FINALS');
          if (data.tournament.victory_animation_enabled !== undefined) {
            setVictoryAnimationEnabled(Boolean(data.tournament.victory_animation_enabled));
          }
          if (data.tournament.kill_leader_enabled !== undefined) {
            setKillLeaderEnabled(Boolean(data.tournament.kill_leader_enabled));
          }
          if (data.tournament.map_intro_enabled !== undefined) {
            setMapIntroEnabled(Boolean(data.tournament.map_intro_enabled));
          }
          if (data.tournament.winner_stats_enabled !== undefined) {
            setWinnerStatsEnabled(Boolean(data.tournament.winner_stats_enabled));
          }
          if (data.tournament.team_elim_anim_enabled !== undefined) {
            setTeamElimAnimEnabled(Boolean(data.tournament.team_elim_anim_enabled));
          }
        }
        if (data.template) {
          setTemplate(data.template);
        }
        if (data.organization) {
          setOrganization(data.organization);
        }
        const extractedTeams = data.teams || data.match_teams || data.tournament?.teams || [];
        setTeams(extractedTeams);
        if (data.overallStandings) {
          setOverallStandings(data.overallStandings);
        }
        if (data.matchesBreakdown) {
          setMatchesBreakdown(data.matchesBreakdown);
        }
        if (data.prediction) {
          setPrediction(data.prediction);
        }
      })
      .catch((err) => console.error('Failed to load initial overlay state:', err));
  }, [streamKey]);

  useEffect(() => {
    const activeTransparent = isObsMode || bgMode === 'transparent';
    if (activeTransparent) {
      document.documentElement.classList.add('obs-transparent-mode');
      document.body.classList.add('obs-transparent-mode');
    } else {
      document.documentElement.classList.remove('obs-transparent-mode');
      document.body.classList.remove('obs-transparent-mode');
    }

    return () => {
      document.documentElement.classList.remove('obs-transparent-mode');
      document.body.classList.remove('obs-transparent-mode');
    };
  }, [isObsMode, bgMode]);

  useEffect(() => {
    if (isObsMode) return;
    const timer = setTimeout(() => {
      setShowBgToggle(false);
    }, 4000);
    return () => clearTimeout(timer);
  }, [isObsMode]);

  const queueHandlersRef = useRef({});
  queueHandlersRef.current = {
    refreshOverlaySnapshot,
    enqueueMapIntro,
    enqueueElimination,
    enqueueKillLeader,
    cancelKillLeader,
    enqueueVictory,
    syncPresentationFromServer,
    applyServerPresentationState,
    clearAllAnimations,
    triggerManualGraphic,
    replayCurrentGraphic,
    stopCurrentGraphic,
    cancelPendingGraphic,
  };

  useEffect(() => {
    if (!streamKey) return;

    queueHandlersRef.current.refreshOverlaySnapshot();

    const socket = io(SOCKET_URL, {
      transports: ['polling', 'websocket'],
      reconnection: true,
      reconnectionAttempts: 15,
      reconnectionDelay: 1000,
    });

    socket.on('connect', () => {
      socket.emit('join_match', { streamKey });
    });

    socket.on('match_state', (data) => {
      const nextTeams = data?.teams || data?.match_teams;
      if (nextTeams) setTeams(nextTeams);
      if (data?.tournament) {
        setTournament((prev) => ({ ...(prev || {}), ...data.tournament }));
      }
    });

    socket.on('match_state_updated', (data) => {
      const nextTeams = data?.teams || data?.match_teams;
      if (nextTeams) setTeams(nextTeams);
      if (data?.tournament) {
        setTournament((prev) => ({ ...(prev || {}), ...data.tournament }));
      }
    });

    socket.on('match_updated', (data) => {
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
      const nextTeams = data?.teams || data?.match_teams;
      if (nextTeams) setTeams(nextTeams);
      if (data?.overallStandings) setOverallStandings(data.overallStandings);
    });

    socket.on('tournament_updated', (data) => {
      queueHandlersRef.current.refreshOverlaySnapshot();
      if (data?.teams) setTeams(data.teams);
      if (data?.overallStandings) setOverallStandings(data.overallStandings);
    });

    socket.on('tournament_completed', (data) => {
      if (data?.tournament) {
        setTournament((prev) => ({ ...(prev || {}), ...data.tournament }));
      }
      if (data?.overallStandings) setOverallStandings(data.overallStandings);
    });

    socket.on('tournament_points_reset', (data) => {
      queueHandlersRef.current.clearAllAnimations('points_reset');
      if (data?.tournament) {
        setTournament((prev) => ({ ...(prev || {}), ...data.tournament }));
      }
      if (data?.teams) setTeams(data.teams);
      if (data?.overallStandings) setOverallStandings(data.overallStandings);
    });

    socket.on('animations_cleared', (payload) => {
      queueHandlersRef.current.clearAllAnimations(payload?.reason || null);
    });

    socket.on('director_graphic_triggered', (data) => {
      if (!data?.action) return;
      if (data.action === 'stop_current') {
        queueHandlersRef.current.stopCurrentGraphic();
      } else if (data.action === 'cancel_pending') {
        queueHandlersRef.current.cancelPendingGraphic();
      } else if (data.action === 'replay_current') {
        queueHandlersRef.current.replayCurrentGraphic(data.fallbackGraphic || null);
      } else if (data.action === 'return_gameplay') {
        queueHandlersRef.current.clearAllAnimations('return_gameplay');
        setShowOverallBoard(false);
        setWidgetVisibility((prev) => ({ ...prev, hideAll: false }));
      } else if (data.graphicKey && data.payload) {
        queueHandlersRef.current.triggerManualGraphic(data.graphicKey, data.payload);
      }
    });

    socket.on('map_intro_started', (payload) => {
      queueHandlersRef.current.enqueueMapIntro(payload);
    });

    socket.on('presentation_state_updated', (pState) => {
      queueHandlersRef.current.applyServerPresentationState(pState);
    });

    socket.on('overall_board_toggled', (data) => {
      if (data?.overallStandings?.length) {
        setOverallStandings(data.overallStandings);
      }
      setShowOverallBoard(Boolean(data?.showOverallBoard));
    });

    socket.on('match_meta_updated', (data) => {
      if (data?.matchLabel !== undefined) setMatchLabel(data.matchLabel);
      if (data?.stageLabel !== undefined) setStageLabel(data.stageLabel);
    });

    socket.on('team_eliminated_animation', (data) => {
      queueHandlersRef.current.enqueueElimination(data);
    });

    socket.on('kill_leader_animation', (data) => {
      queueHandlersRef.current.enqueueKillLeader(data);
    });

    socket.on('kill_leader_cancelled', (data) => {
      queueHandlersRef.current.cancelKillLeader(data);
    });

    socket.on('kill_leader_toggled', (data) => {
      if (data?.killLeaderEnabled !== undefined) {
        setKillLeaderEnabled(Boolean(data.killLeaderEnabled));
      }
    });

    socket.on('map_intro_toggled', (data) => {
      if (data?.mapIntroEnabled !== undefined) {
        setMapIntroEnabled(Boolean(data.mapIntroEnabled));
      }
    });

    socket.on('winner_stats_toggled', (data) => {
      if (data?.winnerStatsEnabled !== undefined) {
        setWinnerStatsEnabled(Boolean(data.winnerStatsEnabled));
      }
    });

    socket.on('team_elim_anim_toggled', (data) => {
      if (data?.teamElimAnimEnabled !== undefined) {
        setTeamElimAnimEnabled(Boolean(data.teamElimAnimEnabled));
      }
    });

    socket.on('match_champion_reveal', (champTeam) => {
      queueHandlersRef.current.enqueueVictory(champTeam);
    });

    socket.on('winner_triggered', (data) => {
      if (data?.team) {
        queueHandlersRef.current.enqueueVictory(data.team);
      }
    });

    socket.on('victory_animation_toggled', (data) => {
      if (data?.victoryAnimationEnabled !== undefined) {
        setVictoryAnimationEnabled(Boolean(data.victoryAnimationEnabled));
      }
    });

    socket.on('prediction_updated', (pred) => {
      if (pred) setPrediction(pred);
    });

    socket.on('prediction_toggled', (data) => {
      if (data?.predictionEnabled !== undefined) {
        setTournament((prev) =>
          prev ? { ...prev, prediction_enabled: Boolean(data.predictionEnabled) } : prev
        );
      }
    });

    socket.on('sync_room_state', ({ controls, timer, tournament: tMeta, prediction: syncPred, matchEnding, mapIntro, teamIntro, presentation } = {}) => {
      if (tMeta) {
        setTournament((prev) => ({ ...(prev || {}), ...tMeta }));
      }
      if (syncPred) {
        setPrediction(syncPred);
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
        if (controls.hideAll === false && !mapIntro && !teamIntro && !matchEnding) {
          queueHandlersRef.current.clearAllAnimations();
        }
      }
      queueHandlersRef.current.syncPresentationFromServer(presentation, matchEnding, mapIntro, controls, teamIntro);
      if (timer) {
        setTimerState(timer);
      }
    });

    socket.on('overlay_controls_updated', (controls) => {
      if (controls) {
        setWidgetVisibility((prev) => {
          if (prev.hideAll && controls.hideAll === false) {
            queueHandlersRef.current.applyServerPresentationState({ state: PRESENTATION_STATES.LIVE_HUD });
          }
          return { ...prev, ...controls };
        });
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
      }
    });

    socket.on('timer_synced', (nextTimer) => {
      if (nextTimer) {
        setTimerState(nextTimer);
      }
    });

    socket.on('widget_toggle', (data) => {
      if (data?.widget === 'leaderboard') {
        setWidgetVisibility((prev) => ({ ...prev, showLeaderboard: data.visible }));
      } else if (data?.widget === 'matchRibbon') {
        setWidgetVisibility((prev) => ({ ...prev, showMatchRibbon: data.visible }));
      } else if (data?.widget === 'top4') {
        setWidgetVisibility((prev) => ({ ...prev, showTop4: data.visible }));
      } else if (data?.widget === 'sponsors') {
        setWidgetVisibility((prev) => ({ ...prev, showTournamentPill: data.visible }));
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [streamKey]);

  const effectiveTransparent = isObsMode || bgMode === 'transparent';

  return (
    <div className={`obs-overlay-root ${effectiveTransparent ? 'is-transparent' : 'is-dark-test'}`}>
      {!isObsMode && showBgToggle && (
        <div className="obs-bg-toggle-pill">
          <span className="obs-bg-toggle-label">Background:</span>
          <button
            type="button"
            className={`obs-bg-toggle-btn ${bgMode === 'dark' ? 'active' : ''}`}
            onClick={() => setBgMode('dark')}
          >
            Dark Test
          </button>
          <button
            type="button"
            className={`obs-bg-toggle-btn ${bgMode === 'transparent' ? 'active' : ''}`}
            onClick={() => setBgMode('transparent')}
          >
            Transparent OBS
          </button>
        </div>
      )}

      <OverlayRenderer
        tournament={tournament}
        template={template}
        organization={organization}
        teams={teams}
        matchLabel={matchLabel}
        stageLabel={stageLabel}
        eliminationBanner={activeElimination}
        newKillLeaderBanner={activeKillLeader}
        mapIntroBanner={activeMapIntro}
        teamLogoIntroBanner={activeTeamLogoIntro}
        teamImageIntroBanner={activeTeamImageIntro}
        teamImageIntroPageIndex={teamImageIntroPageIndex}
        winnerBanner={activeVictory}
        winnerStatsBanner={activeWinnerStats}
        top3Banner={activeTop3}
        prediction={prediction}
        showBlackBackdrop={showBlackBackdrop}
        widgetVisibility={{
          ...widgetVisibility,
          hideAll: widgetVisibility.hideAll || hideOrdinaryHud || showOverallBoard,
        }}
        timerState={timerState}
        isLiveObs={effectiveTransparent}
      />

      <OverallStandingsBoard
        tournament={tournament}
        template={template}
        organization={organization}
        standings={overallStandings}
        matchesBreakdown={matchesBreakdown}
        teams={teams}
        visible={showOverallBoard}
        isLiveObs={effectiveTransparent}
      />
    </div>
  );
};

export default ObsOverlay;
