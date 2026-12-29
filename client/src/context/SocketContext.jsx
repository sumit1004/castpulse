import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { io } from 'socket.io-client';
import { useAuth } from './AuthContext';
import { SOCKET_URL } from '../utils/config';

const SocketContext = createContext(null);

export const SocketProvider = ({ children }) => {
  const { user, isAuthenticated } = useAuth();
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [matchData, setMatchData] = useState(null);
  const listenersRef = useRef(new Map());

  useEffect(() => {
    if (!isAuthenticated) {
      if (socket) {
        socket.disconnect();
        setSocket(null);
        setConnected(false);
      }
      return;
    }

    const newSocket = io(SOCKET_URL, {
      auth: { token: localStorage.getItem('token') },
      transports: ['polling', 'websocket'],
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
    });

    newSocket.on('connect', () => {
      setConnected(true);
      console.log('Socket connected:', newSocket.id);
    });

    newSocket.on('disconnect', (reason) => {
      setConnected(false);
      console.log('Socket disconnected:', reason);
    });

    newSocket.on('connect_error', (err) => {
      console.error('Socket connection error:', err.message);
    });

    newSocket.on('auth_error', (data) => {
      console.warn('Socket authorization error:', data);
      if (data?.code === 'ACCESS_REVOKED' || data?.code === 'ACCESS_EXPIRED' || data?.code === 'TOKEN_REVOKED') {
        localStorage.removeItem('token');
        alert(data.message || 'Your broadcast studio session has ended. Please log in again.');
        window.location.href = '/login';
      }
    });

    // Match data updates
    newSocket.on('match_state', (data) => {
      setMatchData(data);
      notifyListeners('match_state', data);
    });

    newSocket.on('match_state_updated', (data) => {
      setMatchData(data);
      notifyListeners('match_state_updated', data);
    });

    newSocket.on('match_updated', (data) => {
      setMatchData(data);
      notifyListeners('match_updated', data);
    });

    newSocket.on('kill_update', (data) => {
      setMatchData(prev => prev ? { ...prev, ...data } : data);
      notifyListeners('kill_update', data);
    });

    newSocket.on('player_toggle', (data) => {
      notifyListeners('player_toggle', data);
    });

    newSocket.on('team_eliminated', (data) => {
      notifyListeners('team_eliminated', data);
    });

    newSocket.on('team_eliminated_animation', (data) => {
      notifyListeners('team_eliminated_animation', data);
    });

    newSocket.on('widget_toggle', (data) => {
      notifyListeners('widget_toggle', data);
    });

    newSocket.on('overlay_controls_updated', (data) => {
      notifyListeners('overlay_controls_updated', data);
    });

    newSocket.on('sync_room_state', (data) => {
      notifyListeners('sync_room_state', data);
    });

    newSocket.on('timer_synced', (data) => {
      notifyListeners('timer_synced', data);
    });

    newSocket.on('overall_board_toggled', (data) => {
      notifyListeners('overall_board_toggled', data);
    });

    newSocket.on('winner_triggered', (data) => {
      notifyListeners('winner_triggered', data);
    });

    newSocket.on('match_champion_reveal', (data) => {
      notifyListeners('match_champion_reveal', data);
    });

    newSocket.on('match_meta_updated', (data) => {
      notifyListeners('match_meta_updated', data);
    });

    newSocket.on('tournament_updated', (data) => {
      notifyListeners('tournament_updated', data);
    });

    newSocket.on('tournament_completed', (data) => {
      notifyListeners('tournament_completed', data);
    });

    newSocket.on('tournament_points_reset', (data) => {
      notifyListeners('tournament_points_reset', data);
    });

    newSocket.on('victory_animation_toggled', (data) => {
      notifyListeners('victory_animation_toggled', data);
    });

    newSocket.on('kill_leader_animation', (data) => {
      notifyListeners('kill_leader_animation', data);
    });

    newSocket.on('kill_leader_cancelled', (data) => {
      notifyListeners('kill_leader_cancelled', data);
    });

    newSocket.on('kill_leader_state_updated', (data) => {
      notifyListeners('kill_leader_state_updated', data);
    });

    newSocket.on('kill_leader_toggled', (data) => {
      notifyListeners('kill_leader_toggled', data);
    });

    newSocket.on('map_intro_started', (data) => {
      notifyListeners('map_intro_started', data);
    });

    newSocket.on('presentation_state_updated', (data) => {
      notifyListeners('presentation_state_updated', data);
    });

    newSocket.on('director_graphic_triggered', (data) => {
      notifyListeners('director_graphic_triggered', data);
    });

    newSocket.on('map_intro_toggled', (data) => {
      notifyListeners('map_intro_toggled', data);
    });

    newSocket.on('winner_stats_toggled', (data) => {
      notifyListeners('winner_stats_toggled', data);
    });

    newSocket.on('team_elim_anim_toggled', (data) => {
      notifyListeners('team_elim_anim_toggled', data);
    });

    newSocket.on('prediction_updated', (data) => {
      notifyListeners('prediction_updated', data);
    });

    newSocket.on('prediction_toggled', (data) => {
      notifyListeners('prediction_toggled', data);
    });

    newSocket.on('respawn_enabled_toggled', (data) => {
      notifyListeners('respawn_enabled_toggled', data);
    });

    newSocket.on('player_lifecycle_rejected', (data) => {
      notifyListeners('player_lifecycle_rejected', data);
    });

    newSocket.on('animations_cleared', (data) => {
      notifyListeners('animations_cleared', data);
    });

    newSocket.on('tournament_locked', (data) => {
      notifyListeners('tournament_locked', data);
    });

    newSocket.on('overlay_update', (data) => {
      notifyListeners('overlay_update', data);
    });

    newSocket.on('error', (error) => {
      console.error('Socket error:', error);
      notifyListeners('error', error);
    });

    setSocket(newSocket);

    return () => {
      newSocket.disconnect();
      setSocket(null);
      setConnected(false);
    };
  }, [isAuthenticated]);

  const notifyListeners = (event, data) => {
    const listeners = listenersRef.current.get(event);
    if (listeners) {
      listeners.forEach(callback => callback(data));
    }
  };

  const joinMatch = useCallback((streamKey) => {
    if (socket?.connected) {
      socket.emit('join_match', { streamKey });
    }
  }, [socket]);

  const leaveMatch = useCallback((streamKey) => {
    if (socket?.connected) {
      socket.emit('leave_match', { streamKey });
    }
  }, [socket]);

  const updateKills = useCallback((streamKey, teamId, playerId, delta, clientEventId = null) => {
    if (socket?.connected) {
      socket.emit('update_kills', { streamKey, teamId, playerId, delta, clientEventId });
    }
  }, [socket]);

  const togglePlayer = useCallback((streamKey, teamId, playerIndex, isAlive) => {
    if (socket?.connected) {
      socket.emit('toggle_player', { streamKey, teamId, playerIndex, isAlive });
    }
  }, [socket]);

  const toggleTeamEliminated = useCallback((streamKey, teamId, isEliminated) => {
    if (socket?.connected) {
      socket.emit('toggle_team_eliminated', { streamKey, teamId, isEliminated });
    }
  }, [socket]);

  const toggleOverlayWidget = useCallback((streamKey, widget, visible) => {
    if (socket?.connected) {
      socket.emit('toggle_overlay_widget', { streamKey, widget, visible });
    }
  }, [socket]);

  const updateOverlayControls = useCallback((streamKey, controls) => {
    if (socket?.connected) {
      socket.emit('update_overlay_controls', { streamKey, controls });
    }
  }, [socket]);

  const syncTimer = useCallback((streamKey, timerState) => {
    if (socket?.connected) {
      socket.emit('sync_timer', { streamKey, timerState });
    }
  }, [socket]);

  const toggleOverallBoard = useCallback((streamKey, showOverallBoard) => {
    if (socket?.connected) {
      socket.emit('toggle_overall_board', { streamKey, showOverallBoard });
    }
  }, [socket]);

  const triggerWinner = useCallback((streamKey, teamId) => {
    if (socket?.connected) {
      socket.emit('declare_match_winner', { streamKey, teamId });
    }
  }, [socket]);

  const declareMatchWinner = useCallback((streamKey, teamId) => {
    if (socket?.connected) {
      socket.emit('declare_match_winner', { streamKey, teamId });
    }
  }, [socket]);

  const updateMatchMeta = useCallback((streamKey, matchLabel, stageLabel) => {
    if (socket?.connected) {
      socket.emit('update_match_meta', { streamKey, matchLabel, stageLabel });
    }
  }, [socket]);

  const toggleVictoryAnimation = useCallback((streamKey, enabled) => {
    if (socket?.connected) {
      socket.emit('toggle_victory_animation', { streamKey, enabled });
    }
  }, [socket]);

  const toggleKillLeader = useCallback((streamKey, enabled) => {
    if (socket?.connected) {
      socket.emit('toggle_kill_leader', { streamKey, enabled });
    }
  }, [socket]);

  const toggleMapIntro = useCallback((streamKey, enabled) => {
    if (socket?.connected) {
      socket.emit('toggle_map_intro', { streamKey, enabled });
    }
  }, [socket]);

  const toggleWinnerStats = useCallback((streamKey, enabled) => {
    if (socket?.connected) {
      socket.emit('toggle_winner_stats', { streamKey, enabled });
    }
  }, [socket]);

  const toggleTeamElimAnim = useCallback((streamKey, enabled) => {
    if (socket?.connected) {
      socket.emit('toggle_team_elim_anim', { streamKey, enabled });
    }
  }, [socket]);

  const startMatch = useCallback((streamKey, clientEventId = null) => {
    if (socket?.connected) {
      socket.emit('start_match', { streamKey, clientEventId });
    }
  }, [socket]);

  const showAllHud = useCallback((streamKey) => {
    if (socket?.connected) {
      socket.emit('show_all_hud', { streamKey });
    }
  }, [socket]);

  const togglePlayerKnocked = useCallback((streamKey, teamId, playerIndex, isKnocked) => {
    if (socket?.connected) {
      socket.emit('toggle_player_knocked', { streamKey, teamId, playerIndex, isKnocked });
    }
  }, [socket]);

  const toggleWinPrediction = useCallback((streamKey, enabled) => {
    if (socket?.connected) {
      socket.emit('toggle_win_prediction', { streamKey, enabled });
    }
  }, [socket]);

  const sendPlayerLifecycleAction = useCallback((payload) => {
    if (socket?.connected) {
      socket.emit('player_lifecycle_action', payload);
    }
  }, [socket]);

  const toggleRespawnEnabled = useCallback((streamKey, enabled) => {
    if (socket?.connected) {
      socket.emit('toggle_respawn_enabled', { streamKey, enabled });
    }
  }, [socket]);

  const requestMatchState = useCallback((streamKey) => {
    if (socket?.connected) {
      socket.emit('request_match_state', { streamKey });
    }
  }, [socket]);

  const on = useCallback((event, callback) => {
    if (!listenersRef.current.has(event)) {
      listenersRef.current.set(event, new Set());
    }
    listenersRef.current.get(event).add(callback);

    return () => {
      const listeners = listenersRef.current.get(event);
      if (listeners) {
        listeners.delete(callback);
      }
    };
  }, []);

  const off = useCallback((event, callback) => {
    const listeners = listenersRef.current.get(event);
    if (listeners) {
      listeners.delete(callback);
    }
  }, []);

  const value = {
    socket,
    connected,
    matchData,
    joinMatch,
    leaveMatch,
    updateKills,
    togglePlayer,
    toggleTeamEliminated,
    toggleOverlayWidget,
    updateOverlayControls,
    syncTimer,
    toggleOverallBoard,
    triggerWinner,
    declareMatchWinner,
    updateMatchMeta,
    toggleVictoryAnimation,
    toggleKillLeader,
    toggleMapIntro,
    toggleWinnerStats,
    toggleTeamElimAnim,
    startMatch,
    showAllHud,
    togglePlayerKnocked,
    toggleWinPrediction,
    sendPlayerLifecycleAction,
    toggleRespawnEnabled,
    requestMatchState,
    on,
    off,
  };

  return (
    <SocketContext.Provider value={value}>
      {children}
    </SocketContext.Provider>
  );
};

export const useSocket = () => {
  const context = useContext(SocketContext);
  if (!context) {
    throw new Error('useSocket must be used within a SocketProvider');
  }
  return context;
};