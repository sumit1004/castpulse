import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { io } from 'socket.io-client';
import { overlayApi } from '../api/client';
import { SOCKET_URL } from '../utils/config';
import { useBroadcastAnimationQueue } from '../hooks/useBroadcastAnimationQueue';
import OverlayRenderer from '../components/OverlayRenderer';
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
  const [prediction, setPrediction] = useState(null);
  const [victoryAnimationEnabled, setVictoryAnimationEnabled] = useState(true);
  const [killLeaderEnabled, setKillLeaderEnabled] = useState(true);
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

  const {
    activeElimination,
    activeKillLeader,
    activeVictory,
    showBlackBackdrop,
    hideOrdinaryHud,
    enqueueElimination,
    enqueueKillLeader,
    cancelKillLeader,
    enqueueVictory,
    syncMatchEndingFromServer,
    clearAllAnimations,
  } = useBroadcastAnimationQueue(
    victoryAnimationEnabled,
    template?.layout_geometry?.eliminationBanner?.durationMs,
    killLeaderEnabled,
    template?.layout_geometry?.newKillLeader?.durationMs,
    tournament?.current_match_number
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

  useEffect(() => {
    if (!streamKey) return;

    refreshOverlaySnapshot();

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
      refreshOverlaySnapshot();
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
      clearAllAnimations();
      if (data?.tournament) {
        setTournament((prev) => ({ ...(prev || {}), ...data.tournament }));
      }
      if (data?.teams) setTeams(data.teams);
      if (data?.overallStandings) setOverallStandings(data.overallStandings);
    });

    socket.on('animations_cleared', () => {
      clearAllAnimations();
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
      enqueueElimination(data);
    });

    socket.on('kill_leader_animation', (data) => {
      enqueueKillLeader(data);
    });

    socket.on('kill_leader_cancelled', (data) => {
      cancelKillLeader(data);
    });

    socket.on('kill_leader_toggled', (data) => {
      if (data?.killLeaderEnabled !== undefined) {
        setKillLeaderEnabled(Boolean(data.killLeaderEnabled));
      }
    });

    socket.on('match_champion_reveal', (champTeam) => {
      enqueueVictory(champTeam);
    });

    socket.on('winner_triggered', (data) => {
      if (data?.team) {
        enqueueVictory(data.team);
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

    socket.on('sync_room_state', ({ controls, timer, tournament: tMeta, prediction: syncPred, matchEnding } = {}) => {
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
        if (controls.hideAll === false) {
          clearAllAnimations();
        }
      }
      if (matchEnding) {
        syncMatchEndingFromServer(matchEnding, controls);
      }
      if (timer) {
        setTimerState(timer);
      }
    });

    socket.on('overlay_controls_updated', (controls) => {
      if (controls) {
        setWidgetVisibility((prev) => {
          if (prev.hideAll && controls.hideAll === false) {
            clearAllAnimations();
          }
          return { ...prev, ...controls };
        });
        if (controls.victoryAnimationEnabled !== undefined) {
          setVictoryAnimationEnabled(Boolean(controls.victoryAnimationEnabled));
        }
        if (controls.killLeaderEnabled !== undefined) {
          setKillLeaderEnabled(Boolean(controls.killLeaderEnabled));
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
  }, [streamKey, refreshOverlaySnapshot, enqueueElimination, enqueueKillLeader, cancelKillLeader, enqueueVictory, syncMatchEndingFromServer, clearAllAnimations]);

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
        winnerBanner={activeVictory}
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
        teams={teams}
        visible={showOverallBoard}
        isLiveObs={effectiveTransparent}
      />
    </div>
  );
};

export default ObsOverlay;
