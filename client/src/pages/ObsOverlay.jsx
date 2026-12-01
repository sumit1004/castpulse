import React, { useState, useEffect } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { io } from 'socket.io-client';
import { overlayApi } from '../api/client';
import { SOCKET_URL } from '../utils/config';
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
  const [eliminationBanner, setEliminationBanner] = useState(null);
  const [winnerBanner, setWinnerBanner] = useState(null);
  const [forceHideAllHud, setForceHideAllHud] = useState(false);
  const [showOverallBoard, setShowOverallBoard] = useState(false);
  const [overallStandings, setOverallStandings] = useState([]);
  const [widgetVisibility, setWidgetVisibility] = useState({
    hideAll: false,
    autoTop4Mode: true,
    showLeaderboard: true,
    showMatchRibbon: true,
    showTop4: true,
    showTournamentPill: true,
    showTelemetryBar: true,
    showExtraGraphics: true,
  });
  const [timerState, setTimerState] = useState({
    running: false,
    seconds: 0,
    updatedAt: Date.now(),
  });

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

    overlayApi
      .get(streamKey)
      .then((res) => {
        const data = res.data || {};
        if (data.tournament) {
          setTournament(data.tournament);
          setMatchLabel(data.tournament.match_label || 'GAME 1');
          setStageLabel(data.tournament.stage_label || 'GRAND FINALS');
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
      })
      .catch((err) => console.error('Failed to load initial overlay state:', err));

    const socket = io(SOCKET_URL, {
      transports: ['polling', 'websocket'],
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
    });

    socket.on('connect', () => {
      socket.emit('join_match', { streamKey });
    });

    socket.on('match_state', (data) => {
      const nextTeams = data?.teams || data?.match_teams;
      if (nextTeams) setTeams(nextTeams);
    });

    socket.on('match_state_updated', (data) => {
      const nextTeams = data?.teams || data?.match_teams;
      if (nextTeams) setTeams(nextTeams);
    });

    socket.on('match_updated', (data) => {
      if (data?.tournament) {
        setTournament(data.tournament);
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
      if (data?.team) {
        setEliminationBanner({
          teamName: data.team.team_name,
          teamTag: data.team.team_tag,
          teamLogoUrl: data.team.team_logo_url,
          kills: data.team.kills || 0,
          rank: data.placementRank,
        });
        setTimeout(() => {
          setEliminationBanner(null);
        }, 3500);
      }
    });

    let champShowTimer;
    let champHideTimer;

    const triggerChampionSequence = (champTeam) => {
      if (!champTeam) return;
      clearTimeout(champShowTimer);
      clearTimeout(champHideTimer);
      setForceHideAllHud(true);
      setWinnerBanner(null);

      champShowTimer = setTimeout(() => {
        setWinnerBanner(champTeam);
      }, 150);

      champHideTimer = setTimeout(() => {
        setWinnerBanner(null);
      }, 3950);
    };

    socket.on('match_champion_reveal', (champTeam) => {
      triggerChampionSequence(champTeam);
    });

    socket.on('winner_triggered', (data) => {
      if (data?.team) {
        triggerChampionSequence(data.team);
      }
    });

    socket.on('sync_room_state', ({ controls, timer } = {}) => {
      if (controls) {
        if (controls.hideAll === false) {
          setForceHideAllHud(false);
        }
        setWidgetVisibility((prev) => ({ ...prev, ...controls }));
        if (controls.showOverallBoard !== undefined) {
          setShowOverallBoard(Boolean(controls.showOverallBoard));
        }
      }
      if (timer) {
        setTimerState(timer);
      }
    });

    socket.on('overlay_controls_updated', (controls) => {
      if (controls) {
        if (controls.hideAll === false) {
          setForceHideAllHud(false);
        }
        setWidgetVisibility((prev) => ({ ...prev, ...controls }));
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
      clearTimeout(champShowTimer);
      clearTimeout(champHideTimer);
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
        eliminationBanner={eliminationBanner}
        winnerBanner={winnerBanner}
        widgetVisibility={{
          ...widgetVisibility,
          hideAll: widgetVisibility.hideAll || forceHideAllHud || showOverallBoard,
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
