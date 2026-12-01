import React, { useState, useEffect, useMemo } from 'react';
import { useParams, Link } from 'react-router-dom';
import { tournamentsApi, overlayApi } from '../api/client';
import { useSocket } from '../context/SocketContext';
import { useAuth } from '../context/AuthContext';
import { getMediaUrl, resolveAssetUrl } from '../utils/mediaUrl';
import OverlayRenderer from '../components/OverlayRenderer';
import OverallStandingsBoard from '../components/OverallStandingsBoard';
import './ControlPanel.css';

const GAME_MAPS = {
  BGMI: ['Erangel', 'Miramar', 'Sanhok', 'Vikendi'],
  'Free Fire': ['Bermuda', 'Purgatory', 'Kalahari', 'Alpine', 'Nexterra'],
};

const ControlPanel = () => {
  const { id } = useParams();
  const { user } = useAuth();
  const isCrew = user?.role === 'crew_member';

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
  const [ribbonSynced, setRibbonSynced] = useState(false);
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
  const [winnerBanner, setWinnerBanner] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [mobileTab, setMobileTab] = useState('teams'); // 'teams' | 'monitor'

  const {
    socket,
    connected,
    joinMatch,
    leaveMatch,
    updateKills,
    togglePlayer,
    toggleTeamEliminated,
    updateOverlayControls,
    syncTimer,
    toggleOverallBoard,
    declareMatchWinner,
    updateMatchMeta,
    on,
  } = useSocket();

  useEffect(() => {
    loadTournament();
  }, [id]);

  const loadTournament = async () => {
    try {
      setLoading(true);
      const res = await tournamentsApi.get(id);
      if (res.data?.tournament) {
        const t = res.data.tournament;
        setTournament(t);
        setTeams(t.teams || []);
        setMatchLabel(t.match_label || 'GAME 1');
        setStageLabel(t.stage_label || 'GRAND FINALS');
        if (t.stream_key) {
          overlayApi
            .get(t.stream_key)
            .then((ovRes) => {
              if (ovRes.data?.template) setOverlayTemplate(ovRes.data.template);
              if (ovRes.data?.organization) setOverlayOrg(ovRes.data.organization);
              if (ovRes.data?.overallStandings) setOverallStandings(ovRes.data.overallStandings);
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
    };

    let champShowTimer;
    let champHideTimer;

    const handleChampionReveal = (champTeam) => {
      if (!champTeam) return;
      clearTimeout(champShowTimer);
      clearTimeout(champHideTimer);
      setWidgetVisibility((prev) => ({ ...prev, hideAll: true }));
      setWinnerBanner(null);

      champShowTimer = setTimeout(() => {
        setWinnerBanner(champTeam);
      }, 150);

      champHideTimer = setTimeout(() => {
        setWinnerBanner(null);
      }, 3950);
    };

    const handleMatchUpdated = (data) => {
      if (data?.teams) {
        setTeams(data.teams);
      }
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
    };

    const handleSyncRoomState = ({ controls, timer } = {}) => {
      if (controls) {
        setWidgetVisibility((prev) => ({ ...prev, ...controls }));
        if (controls.showOverallBoard !== undefined) {
          setShowOverallBoard(Boolean(controls.showOverallBoard));
        }
      }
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
      setWidgetVisibility((prev) => ({ ...prev, ...updatedControls }));
      if (updatedControls.showOverallBoard !== undefined) {
        setShowOverallBoard(Boolean(updatedControls.showOverallBoard));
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
      alert(`Access Restricted: ${data?.message || 'You do not have permission for this action.'}`);
    };

    const unsubscribe = on('match_state', handleMatchState);
    const unsubscribeUpdated = on('match_state_updated', handleMatchState);
    const unsubscribeMatchUpdated = on('match_updated', handleMatchUpdated);
    const unsubscribeChamp = on('match_champion_reveal', handleChampionReveal);

    if (socket) {
      socket.on('match_state', handleMatchState);
      socket.on('match_state_updated', handleMatchState);
      socket.on('match_updated', handleMatchUpdated);
      socket.on('match_champion_reveal', handleChampionReveal);
      socket.on('sync_room_state', handleSyncRoomState);
      socket.on('overlay_controls_updated', handleOverlayControlsUpdated);
      socket.on('overall_board_toggled', handleOverallBoardToggled);
      socket.on('timer_synced', handleTimerSynced);
      socket.on('permission_denied', handlePermissionDenied);
    }

    return () => {
      clearTimeout(champShowTimer);
      clearTimeout(champHideTimer);
      unsubscribe();
      unsubscribeUpdated();
      unsubscribeMatchUpdated();
      unsubscribeChamp();
      if (socket) {
        socket.off('permission_denied', handlePermissionDenied);
        socket.off('sync_room_state', handleSyncRoomState);
        socket.off('overlay_controls_updated', handleOverlayControlsUpdated);
        socket.off('overall_board_toggled', handleOverallBoardToggled);
        socket.off('timer_synced', handleTimerSynced);
        socket.off('match_state', handleMatchState);
        socket.off('match_state_updated', handleMatchState);
        socket.off('match_updated', handleMatchUpdated);
        socket.off('match_champion_reveal', handleChampionReveal);
      }
      leaveMatch(tournament.stream_key);
    };
  }, [tournament?.stream_key, socket, connected]);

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

  const handleKillDelta = (team, delta) => {
    if (!permissions.can_update_kills) {
      alert('Permission Denied: You do not have permission to update kills.');
      return;
    }
    if (!tournament?.stream_key) return;
    updateKills(tournament.stream_key, team.id, null, delta);
    const killVal = Number(tournament.kill_point_value) || 1;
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
    if (!permissions.can_manage_overlay) {
      alert('Permission Denied: You do not have permission to advance matches.');
      return;
    }
    const curNum = Number(tournament?.current_match_number) || 1;
    const maps = GAME_MAPS[tournament?.game_name] || GAME_MAPS.BGMI;
    const curIdx = maps.indexOf(tournament?.current_map_name);
    const suggestedMap = maps[(curIdx + 1) % maps.length];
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
        setWinnerBanner(null);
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
            team_tag: t.team_tag,
            team_logo_url: t.team_logo_url,
            kills: Number(matchRow.kills) || 0,
            placement_rank: Number(matchRow.placement_rank) || 0,
          };
        }
        const isCurrent = matchNum === (Number(tournament.current_match_number) || 1);
        return {
          team_id: t.id,
          slot_number: t.slot_number,
          team_name: t.team_name,
          team_tag: t.team_tag,
          team_logo_url: t.team_logo_url,
          kills: isCurrent ? Number(t.kills) || 0 : 0,
          placement_rank: isCurrent ? Number(t.placement_rank) || 0 : 0,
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
        team_tag: t.team_tag,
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
      setShowPointsModal(false);
    } catch (err) {
      console.error('Failed to save points table:', err);
      alert(err.response?.data?.error || 'Failed to save points table');
    } finally {
      setSavingResults(false);
    }
  };

  const handleTogglePlayer = (team, playerIndex, currentAlive) => {
    if (!permissions.can_manage_players) {
      alert('Permission Denied: You do not have permission to manage player alive states.');
      return;
    }
    if (!tournament?.stream_key) return;
    const newAlive = !currentAlive;
    togglePlayer(tournament.stream_key, team.id, playerIndex, newAlive);
    setTeams((prev) =>
      prev.map((t) =>
        t.id === team.id
          ? {
              ...t,
              [`p${playerIndex}_alive`]: newAlive,
              is_eliminated: newAlive ? false : t.is_eliminated,
            }
          : t
      )
    );
  };

  const handleToggleEliminated = (team) => {
    if (!permissions.can_manage_players) {
      alert('Permission Denied: You do not have permission to eliminate or revive teams.');
      return;
    }
    if (!tournament?.stream_key) return;
    const newEliminated = !team.is_eliminated;
    toggleTeamEliminated(tournament.stream_key, team.id, newEliminated);
    setTeams((prev) =>
      prev.map((t) =>
        t.id === team.id
          ? {
              ...t,
              is_eliminated: newEliminated,
              p1_alive: newEliminated ? false : true,
              p2_alive: newEliminated ? false : true,
              p3_alive: newEliminated ? false : true,
              p4_alive: newEliminated ? false : true,
            }
          : t
      )
    );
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
    applyOverlayControls((prev) => ({ ...prev, hideAll: !prev.hideAll }));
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
        setWidgetVisibility((prev) => {
          const next = { ...prev, hideAll: !prev.hideAll };
          if (tournament?.stream_key) {
            updateOverlayControls(tournament.stream_key, next);
          }
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tournament?.stream_key, updateOverlayControls, permissions.can_manage_overlay]);

  const handleWinner = (team) => {
    if (!permissions.can_manage_players) {
      alert('Permission Denied: You do not have permission to declare match winners.');
      return;
    }
    const target = team || topTeam;
    if (!tournament?.stream_key || !target) return;
    declareMatchWinner(tournament.stream_key, target.id);
  };

  const handleSyncRibbon = (e) => {
    e.preventDefault();
    if (!permissions.can_manage_overlay) {
      alert('Permission Denied: You do not have permission to modify match ribbons.');
      return;
    }
    if (!tournament?.stream_key) return;
    updateMatchMeta(tournament.stream_key, matchLabel, stageLabel);
    setRibbonSynced(true);
    setTimeout(() => setRibbonSynced(false), 2000);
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

  return (
    <div className="control-room-container">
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
          <span className={`topbar-live-pill ${connected ? 'is-live' : 'is-sync'}`}>
            <span className="topbar-live-dot" />
            {connected ? 'LIVE' : 'SYNCING'}
          </span>
          <span className="topbar-alive-count">
            {aliveTeamsCount}/{teams.length} ALIVE
          </span>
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
              <span>🎮 CREW:</span>
              <span style={{ color: '#fff' }}>{user?.name || user?.email}</span>
            </span>
          )}
        </div>

        <div className="topbar-actions-right">
          <button
            type="button"
            onClick={handleToggleOverallBoard}
            className={`topbar-overall-btn ${showOverallBoard ? 'is-active' : ''}`}
            disabled={!permissions.can_manage_overlay}
            title={permissions.can_manage_overlay ? (showOverallBoard ? 'Exit Overall Board' : 'View Overall Leaderboard') : 'Disabled: Requires Overlay permission'}
          >
            {showOverallBoard ? 'Exit Overall Board' : 'View Overall Leaderboard'}
          </button>

          <button
            type="button"
            onClick={openPointsTableModal}
            className="topbar-points-btn"
            disabled={!permissions.can_update_kills && !permissions.can_manage_players}
            title={permissions.can_update_kills || permissions.can_manage_players ? 'Update Points Table' : 'Disabled: Requires Kills/Players permission'}
          >
            Update Points Table
          </button>

          <button
            type="button"
            onClick={openNextMatchModal}
            className="topbar-next-match-btn"
            disabled={!permissions.can_manage_overlay}
            title={permissions.can_manage_overlay ? '+ Next Match' : 'Disabled: Requires Overlay permission'}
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

          <button type="button" onClick={copyObsUrl} className="btn-esports topbar-copy-btn">
            {copiedUrl ? 'Copied OBS Link' : 'Copy OBS Link'}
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

      {/* 64% Left Table / 36% Right Monitor Split */}
      <div className={`control-split-layout mobile-tab-${mobileTab}`}>
        {/* Left Panel: Locked Slot Order Zero-Scroll Team Table */}
        <section className="control-teams-panel">
          <div className="teams-panel-bar">
            <span>LOCKED SLOT CONTROL ({lockedTeams.length} SQUADS)</span>
            <span>FIXED SLOT ORDER</span>
          </div>

          <div className="teams-table-wrapper">
            {lockedTeams.map((team) => {
              const isEliminated = Boolean(team.is_eliminated);
              const liveRank = liveRankMap[team.id] || team.slot_number;
              const logoSrc = resolveAssetUrl(team.team_logo_url);

              return (
                <div
                  key={team.id}
                  className={`control-team-row ${isEliminated ? 'is-eliminated' : ''}`}
                >
                  {/* 1. Fixed Slot # */}
                  <span className="ctrl-slot-num">
                    #{String(team.slot_number).padStart(2, '0')}
                  </span>

                  {/* 2. Kills Stepper */}
                  <div className="ctrl-kills-stepper">
                    <button
                      type="button"
                      onClick={() => handleKillDelta(team, -1)}
                      className="ctrl-step-btn"
                      disabled={!permissions.can_update_kills}
                      style={{ opacity: permissions.can_update_kills ? 1 : 0.4, cursor: permissions.can_update_kills ? 'pointer' : 'not-allowed' }}
                      title={permissions.can_update_kills ? 'Decrease Kills' : 'Disabled: Requires Kills permission'}
                    >
                      -
                    </button>
                    <span className="ctrl-step-val">
                      {String(team.kills || 0).padStart(2, '0')}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleKillDelta(team, 1)}
                      className="ctrl-step-btn is-plus"
                      disabled={!permissions.can_update_kills}
                      style={{ opacity: permissions.can_update_kills ? 1 : 0.4, cursor: permissions.can_update_kills ? 'pointer' : 'not-allowed' }}
                      title={permissions.can_update_kills ? 'Increase Kills' : 'Disabled: Requires Kills permission'}
                    >
                      +
                    </button>
                  </div>

                  {/* 3. 4 Player Alive Tactical Pills */}
                  <div className="ctrl-player-pills">
                    {[1, 2, 3, 4].map((pIdx) => {
                      const isAlive =
                        team[`p${pIdx}_alive`] !== false && team[`p${pIdx}_alive`] !== 0;
                      return (
                        <button
                          key={pIdx}
                          type="button"
                          onClick={() => handleTogglePlayer(team, pIdx, isAlive)}
                          className={`ctrl-player-pill ${isAlive ? 'is-alive' : 'is-dead'}`}
                          disabled={!permissions.can_manage_players}
                          style={{ opacity: permissions.can_manage_players ? 1 : 0.4, cursor: permissions.can_manage_players ? 'pointer' : 'not-allowed' }}
                          title={permissions.can_manage_players ? `P${pIdx}: ${isAlive ? 'Alive' : 'Eliminated'}` : 'Disabled: Requires Players permission'}
                        >
                          P{pIdx}
                        </button>
                      );
                    })}
                  </div>

                  {/* 4. Team Eliminated Toggle */}
                  <button
                    type="button"
                    onClick={() => handleToggleEliminated(team)}
                    className={`ctrl-elim-btn ${isEliminated ? 'is-revive' : ''}`}
                    disabled={!permissions.can_manage_players}
                    style={{ opacity: permissions.can_manage_players ? 1 : 0.4, cursor: permissions.can_manage_players ? 'pointer' : 'not-allowed' }}
                    title={permissions.can_manage_players ? (isEliminated ? 'Revive Squad' : 'Eliminate Squad') : 'Disabled: Requires Players permission'}
                  >
                    {isEliminated ? 'REVIVE' : 'ELIM'}
                  </button>

                  {/* 5. Team Logo + Tag/Name */}
                  <div className="ctrl-team-identity">
                    {logoSrc ? (
                      <img src={logoSrc} alt={team.team_tag} className="ctrl-team-logo" />
                    ) : (
                      <span className="ctrl-team-tag-badge">{team.team_tag}</span>
                    )}
                    <span className="ctrl-team-name">{team.team_name}</span>
                  </div>

                  {/* 6. Live Rank & Total Points + Winner Trigger */}
                  <div className="ctrl-rank-pts">
                    <span className={`ctrl-live-rank ${liveRank === 1 ? 'is-first' : ''}`}>
                      #{liveRank}
                    </span>
                    <span className="ctrl-live-pts">{team.total_points || 0} PTS</span>
                    <button
                      type="button"
                      onClick={() => handleWinner(team)}
                      className="ctrl-winner-btn"
                      disabled={!permissions.can_manage_players}
                      style={{ opacity: permissions.can_manage_players ? 1 : 0.4, cursor: permissions.can_manage_players ? 'pointer' : 'not-allowed' }}
                      title={permissions.can_manage_players ? 'Declare Match Winner' : 'Disabled: Requires Players permission'}
                      aria-label="Declare Match Winner"
                    >
                      <svg viewBox="0 0 24 24" fill="currentColor" width="13" height="13">
                        <path d="M5 16L3 5l5.5 5L12 4l3.5 6L21 5l-2 11H5zm14 3c0 .6-.4 1-1 1H6c-.6 0-1-.4-1-1v-1h14v1z" />
                      </svg>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right Panel (36%): Live OBS Mirror + Quick Widget Triggers */}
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
                matchLabel={`MATCH ${tournament.current_match_number || 1}`}
                stageLabel={(tournament.current_map_name || tournament.tournament_name || 'ERANGEL').toUpperCase()}
                winnerBanner={winnerBanner}
                widgetVisibility={{
                  ...widgetVisibility,
                  hideAll: widgetVisibility.hideAll || showOverallBoard,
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

          <div className="quick-triggers-card">
            <div className="quick-triggers-head">
              <span className="quick-triggers-title">MATCH TIMER &amp; HUD CONTROLS</span>
              <span className="quick-triggers-kbd">Press H for Clean Screen</span>
            </div>

            {/* Compact Match Timer Controller */}
            <form onSubmit={handleSetManualTimer} className="timer-control-bar">
              <span className="timer-readout">{timerDisplay}</span>
              <button
                type="button"
                onClick={handleToggleTimer}
                className={`timer-btn ${timerState.running ? 'is-pause' : 'is-start'}`}
                disabled={!permissions.can_manage_overlay}
                style={{ opacity: permissions.can_manage_overlay ? 1 : 0.45, cursor: permissions.can_manage_overlay ? 'pointer' : 'not-allowed' }}
                title={permissions.can_manage_overlay ? (timerState.running ? 'Pause' : 'Start') : 'Disabled: Requires Overlay permission'}
              >
                {timerState.running ? 'Pause' : 'Start'}
              </button>
              <button
                type="button"
                onClick={handleResetTimer}
                className="timer-btn"
                disabled={!permissions.can_manage_overlay}
                style={{ opacity: permissions.can_manage_overlay ? 1 : 0.45, cursor: permissions.can_manage_overlay ? 'pointer' : 'not-allowed' }}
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
                style={{ opacity: permissions.can_manage_overlay ? 1 : 0.45, cursor: permissions.can_manage_overlay ? 'pointer' : 'not-allowed' }}
                title={permissions.can_manage_overlay ? 'Set Timer' : 'Disabled: Requires Overlay permission'}
              >
                Set
              </button>
            </form>

            <button
              type="button"
              onClick={handleToggleHideAll}
              className={`master-clean-btn is-full ${widgetVisibility.hideAll ? 'is-hidden-active' : ''}`}
              disabled={!permissions.can_manage_overlay}
              style={{ opacity: permissions.can_manage_overlay ? 1 : 0.45, cursor: permissions.can_manage_overlay ? 'pointer' : 'not-allowed' }}
              title={permissions.can_manage_overlay ? 'Toggle Clean Screen' : 'Disabled: Requires Overlay permission'}
            >
              {widgetVisibility.hideAll ? (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="15" height="15">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="15" height="15">
                  <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                  <line x1="1" y1="1" x2="23" y2="23" />
                </svg>
              )}
              <span>{widgetVisibility.hideAll ? 'SHOW ALL HUD' : 'HIDE ALL HUD (CLEAN SCREEN)'}</span>
            </button>

            <div className="quick-triggers-grid">
              <button
                type="button"
                onClick={() => handleToggleWidget('showTotalPts')}
                className={`trigger-switch-btn ${widgetVisibility.showTotalPts ? 'is-on' : ''}`}
                disabled={!permissions.can_manage_overlay}
                style={{ opacity: permissions.can_manage_overlay ? 1 : 0.45, cursor: permissions.can_manage_overlay ? 'pointer' : 'not-allowed' }}
                title={permissions.can_manage_overlay ? 'Toggle Total Points' : 'Disabled: Requires Overlay permission'}
              >
                <span>Total Points</span>
                <span>{widgetVisibility.showTotalPts ? 'SHOW' : 'HIDDEN'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleToggleWidget('showTelemetryBar')}
                className={`trigger-switch-btn ${widgetVisibility.showTelemetryBar && !widgetVisibility.hideAll ? 'is-on' : ''}`}
                disabled={!permissions.can_manage_overlay}
                style={{ opacity: permissions.can_manage_overlay ? 1 : 0.45, cursor: permissions.can_manage_overlay ? 'pointer' : 'not-allowed' }}
                title={permissions.can_manage_overlay ? 'Toggle Telemetry Bar' : 'Disabled: Requires Overlay permission'}
              >
                <span>Telemetry Bar</span>
                <span>{widgetVisibility.showTelemetryBar ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleToggleWidget('showLeaderboard')}
                className={`trigger-switch-btn ${widgetVisibility.showLeaderboard && !widgetVisibility.hideAll ? 'is-on' : ''}`}
                disabled={!permissions.can_manage_overlay}
                style={{ opacity: permissions.can_manage_overlay ? 1 : 0.45, cursor: permissions.can_manage_overlay ? 'pointer' : 'not-allowed' }}
                title={permissions.can_manage_overlay ? 'Toggle Leaderboard' : 'Disabled: Requires Overlay permission'}
              >
                <span>Leaderboard</span>
                <span>{widgetVisibility.showLeaderboard ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleToggleWidget('showMatchRibbon')}
                className={`trigger-switch-btn ${widgetVisibility.showMatchRibbon && !widgetVisibility.hideAll ? 'is-on' : ''}`}
                disabled={!permissions.can_manage_overlay}
                style={{ opacity: permissions.can_manage_overlay ? 1 : 0.45, cursor: permissions.can_manage_overlay ? 'pointer' : 'not-allowed' }}
                title={permissions.can_manage_overlay ? 'Toggle Match Ribbon' : 'Disabled: Requires Overlay permission'}
              >
                <span>Match Ribbon</span>
                <span>{widgetVisibility.showMatchRibbon ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleToggleWidget('showTop4')}
                className={`trigger-switch-btn ${widgetVisibility.showTop4 && !widgetVisibility.hideAll ? 'is-on' : ''}`}
                disabled={!permissions.can_manage_overlay}
                style={{ opacity: permissions.can_manage_overlay ? 1 : 0.45, cursor: permissions.can_manage_overlay ? 'pointer' : 'not-allowed' }}
                title={permissions.can_manage_overlay ? 'Toggle Top 4' : 'Disabled: Requires Overlay permission'}
              >
                <span>Top 4 Box</span>
                <span>{widgetVisibility.showTop4 ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleToggleWidget('showTournamentPill')}
                className={`trigger-switch-btn ${widgetVisibility.showTournamentPill && !widgetVisibility.hideAll ? 'is-on' : ''}`}
                disabled={!permissions.can_manage_overlay}
                style={{ opacity: permissions.can_manage_overlay ? 1 : 0.45, cursor: permissions.can_manage_overlay ? 'pointer' : 'not-allowed' }}
                title={permissions.can_manage_overlay ? 'Toggle Header Pill' : 'Disabled: Requires Overlay permission'}
              >
                <span>Header Pill</span>
                <span>{widgetVisibility.showTournamentPill ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleToggleWidget('showExtraGraphics')}
                className={`trigger-switch-btn ${widgetVisibility.showExtraGraphics && !widgetVisibility.hideAll ? 'is-on' : ''}`}
                disabled={!permissions.can_manage_overlay}
                style={{ opacity: permissions.can_manage_overlay ? 1 : 0.45, cursor: permissions.can_manage_overlay ? 'pointer' : 'not-allowed' }}
                title={permissions.can_manage_overlay ? 'Toggle Extra Graphics' : 'Disabled: Requires Overlay permission'}
              >
                <span>Extra Graphics</span>
                <span>{widgetVisibility.showExtraGraphics ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleWinner(topTeam)}
                className="trigger-winner-btn"
                disabled={!permissions.can_manage_players}
                style={{ opacity: permissions.can_manage_players ? 1 : 0.45, cursor: permissions.can_manage_players ? 'pointer' : 'not-allowed' }}
                title={permissions.can_manage_players ? 'Trigger Winner Reveal' : 'Disabled: Requires Players permission'}
              >
                Trigger Winner
              </button>
            </div>
          </div>
        </aside>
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
                    {(GAME_MAPS[tournament.game_name] || GAME_MAPS.BGMI).map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </label>
              </div>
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
                    const pArr = tournament.placement_points || [];
                    const kVal = Number(tournament.kill_point_value) || 1;
                    const placePts =
                      row.placement_rank >= 1 && row.placement_rank <= pArr.length
                        ? Number(pArr[row.placement_rank - 1]) || 0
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
                          >
                            <option value={0}>DNP</option>
                            {Array.from({ length: Number(tournament.total_teams) || 16 }, (_, i) => i + 1).map((r) => (
                              <option key={r} value={r}>#{r}</option>
                            ))}
                          </select>
                        </td>
                        <td className="cp-td-mono">{placePts}</td>
                        <td>
                          <div className="cp-kills-inline">
                            <button
                              type="button"
                              onClick={() => updateModalRow(row.team_id, 'kills', row.kills - 1)}
                              className="cp-mini-step"
                            >
                              -
                            </button>
                            <input
                              type="number"
                              min="0"
                              value={row.kills}
                              onChange={(e) => updateModalRow(row.team_id, 'kills', e.target.value)}
                              className="cp-kills-input"
                            />
                            <button
                              type="button"
                              onClick={() => updateModalRow(row.team_id, 'kills', row.kills + 1)}
                              className="cp-mini-step"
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

            <div className="cp-modal-foot">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowPointsModal(false)}>
                Cancel
              </button>
              <button type="button" disabled={savingResults} onClick={handleSavePointsTable} className="btn-esports">
                {savingResults ? 'Saving...' : 'Save & Update Leaderboard'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ControlPanel;
