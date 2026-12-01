import jwt from 'jsonwebtoken';
import { queryOne, query, execute } from './db.js';
import { computeTournamentStandings, computeOverallStandings } from './utils/scoring.js';
import { getJwtSecret, JWT_ISSUER, JWT_AUDIENCE, toPositiveInt, parseBool } from './utils/security.js';
import { logger } from './utils/logger.js';

let ioInstance = null;

// In-memory live room state map (keyed by streamKey) for instant bi-directional sync
const MAX_ROOM_STATES = 500;
const DEFAULT_ROOM_CONTROLS = {
  hideAll: false,
  autoTop4Mode: true,
  showLeaderboard: true,
  showMatchRibbon: true,
  showTop4: true,
  showTournamentPill: true,
  showTelemetryBar: true,
  showExtraGraphics: true,
  showTotalPts: false,
  showOverallBoard: false,
};

const activeRoomStates = new Map();

function getOrCreateRoomState(streamKey) {
  if (!activeRoomStates.has(streamKey)) {
    if (activeRoomStates.size >= MAX_ROOM_STATES) {
      const oldestKey = activeRoomStates.keys().next().value;
      activeRoomStates.delete(oldestKey);
    }
    activeRoomStates.set(streamKey, {
      controls: { ...DEFAULT_ROOM_CONTROLS },
      timer: { running: false, seconds: 0, updatedAt: null },
    });
  }
  return activeRoomStates.get(streamKey);
}

function getLiveTimerState(timer) {
  const baseSeconds = Number(timer?.seconds) || 0;
  if (timer?.running && timer?.updatedAt) {
    const elapsed = Math.max(0, Math.floor((Date.now() - timer.updatedAt) / 1000));
    return {
      running: true,
      seconds: baseSeconds + elapsed,
      updatedAt: Date.now(),
    };
  }
  return {
    running: Boolean(timer?.running),
    seconds: baseSeconds,
    updatedAt: timer?.updatedAt || Date.now(),
  };
}

/**
 * Disconnect all active sockets belonging to a specific user (or their crew members on revocation)
 */
export function disconnectUserSockets(userId) {
  if (!ioInstance) return;
  const sockets = ioInstance.sockets?.sockets;
  if (!sockets) return;

  for (const [id, s] of sockets) {
    if (s.data?.userId === Number(userId) || s.data?.ownerUserId === Number(userId)) {
      s.emit('auth_error', {
        code: 'ACCESS_REVOKED',
        message: 'Your broadcast studio access has been revoked or expired.',
      });
      s.disconnect(true);
    }
  }
}

/**
 * Validates operator JWT (organizer, super_admin, or crew_member) and checks active tournament ownership
 */
async function verifyOperatorAccess(socket, streamKey) {
  if (!streamKey) return null;

  const token = socket.handshake?.auth?.token;
  if (!token) {
    socket.emit('auth_error', {
      code: 'AUTH_REQUIRED',
      message: 'Authentication token required for operator controls.',
    });
    return null;
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret(), {
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });

    // Case 1: Crew Operator
    if (decoded.role === 'crew_member') {
      const member = await queryOne(
        `SELECT tm.id, tm.owner_user_id, tm.name, tm.email, tm.is_active, tm.token_version,
                tm.can_update_kills, tm.can_manage_players, tm.can_manage_overlay,
                u.is_active AS owner_active, u.access_start_date, u.access_expires_at
         FROM team_members tm
         JOIN users u ON tm.owner_user_id = u.id
         WHERE tm.id = ?`,
        [decoded.userId]
      );

      if (!member || !member.is_active) {
        socket.emit('auth_error', {
          code: 'ACCOUNT_DEACTIVATED',
          message: 'Crew operator account is inactive or disabled.',
        });
        return null;
      }

      if (decoded.tokenVersion !== undefined && decoded.tokenVersion !== member.token_version) {
        socket.emit('auth_error', {
          code: 'TOKEN_REVOKED',
          message: 'Crew operator session has expired due to account changes.',
        });
        return null;
      }

      if (!member.owner_active) {
        socket.emit('auth_error', {
          code: 'ORGANIZATION_INACTIVE',
          message: 'Parent organizer account is inactive.',
        });
        return null;
      }

      const now = new Date();
      if (member.access_expires_at && new Date(member.access_expires_at) < now) {
        socket.emit('auth_error', {
          code: 'ACCESS_EXPIRED',
          message: 'Organization studio access period has expired.',
        });
        return null;
      }
      if (member.access_start_date && new Date(member.access_start_date) > now) {
        socket.emit('auth_error', {
          code: 'ACCESS_SCHEDULED',
          message: 'Organization studio access is not active yet.',
        });
        return null;
      }

      const tournament = await queryOne('SELECT * FROM tournaments WHERE stream_key = ?', [streamKey]);
      if (!tournament) {
        socket.emit('error', { message: 'Tournament not found.' });
        return null;
      }

      if (tournament.user_id !== member.owner_user_id) {
        socket.emit('auth_error', {
          code: 'FORBIDDEN',
          message: 'You do not have permission to control this broadcast tournament.',
        });
        return null;
      }

      socket.data.userId = member.id;
      socket.data.role = 'crew_member';
      socket.data.ownerUserId = member.owner_user_id;

      const permissions = {
        can_update_kills: Boolean(member.can_update_kills),
        can_manage_players: Boolean(member.can_manage_players),
        can_manage_overlay: Boolean(member.can_manage_overlay),
      };

      return {
        user: {
          id: member.id,
          name: member.name,
          email: member.email,
          role: 'crew_member',
          ownerUserId: member.owner_user_id,
          permissions,
        },
        permissions,
        tournament,
      };
    }

    // Case 2: Organizer or Super Admin
    const user = await queryOne(
      'SELECT id, role, is_active, access_start_date, access_expires_at, token_version FROM users WHERE id = ?',
      [decoded.userId]
    );

    if (!user || !user.is_active) {
      socket.emit('auth_error', {
        code: 'ACCOUNT_DEACTIVATED',
        message: 'Operator account is inactive.',
      });
      return null;
    }

    if (decoded.tokenVersion !== undefined && decoded.tokenVersion !== user.token_version) {
      socket.emit('auth_error', {
        code: 'TOKEN_REVOKED',
        message: 'Operator session has expired due to account changes.',
      });
      return null;
    }

    if (user.role === 'organizer') {
      const now = new Date();
      if (user.access_expires_at && new Date(user.access_expires_at) < now) {
        socket.emit('auth_error', {
          code: 'ACCESS_EXPIRED',
          message: 'Your studio access period has expired.',
        });
        return null;
      }
      if (user.access_start_date && new Date(user.access_start_date) > now) {
        socket.emit('auth_error', {
          code: 'ACCESS_SCHEDULED',
          message: 'Your studio access is not active yet.',
        });
        return null;
      }
    }

    // Verify tournament exists and belongs to this user (or super_admin)
    const tournament = await queryOne('SELECT * FROM tournaments WHERE stream_key = ?', [streamKey]);
    if (!tournament) {
      socket.emit('error', { message: 'Tournament not found.' });
      return null;
    }

    if (user.role !== 'super_admin' && tournament.user_id !== user.id) {
      socket.emit('auth_error', {
        code: 'FORBIDDEN',
        message: 'You do not have permission to control this broadcast tournament.',
      });
      return null;
    }

    socket.data.userId = user.id;
    socket.data.role = user.role;

    const permissions = {
      can_update_kills: true,
      can_manage_players: true,
      can_manage_overlay: true,
    };

    return { user, permissions, tournament };
  } catch (error) {
    socket.emit('auth_error', {
      code: 'INVALID_TOKEN',
      message: 'Invalid or expired operator authentication token.',
    });
    return null;
  }
}

export function setupSocketHandlers(io) {
  ioInstance = io;

  io.on('connection', (socket) => {
    // Attempt non-blocking identification if token present
    const rawToken = socket.handshake?.auth?.token;
    if (rawToken) {
      try {
        const decoded = jwt.verify(rawToken, getJwtSecret(), {
          algorithms: ['HS256'],
          issuer: JWT_ISSUER,
          audience: JWT_AUDIENCE,
        });
        socket.data.userId = decoded.userId;
        if (decoded.ownerUserId) socket.data.ownerUserId = decoded.ownerUserId;
      } catch {
        // Ignored for spectator/OBS sources
      }
    }

    // 1. Join match room (Open & Read-Only for OBS Browser Sources & Overlays)
    const handleJoinRoom = async ({ streamKey }) => {
      try {
        if (!streamKey) return;
        const tournament = await queryOne(
          'SELECT * FROM tournaments WHERE stream_key = ?',
          [streamKey]
        );

        if (!tournament) {
          socket.emit('error', { message: 'Invalid stream key' });
          return;
        }

        const roomName = `stream_${streamKey}`;
        socket.join(roomName);
        socket.data.streamKey = streamKey;
        socket.data.tournamentId = tournament.id;

        const teamsWithPoints = await computeTournamentStandings(tournament);
        socket.emit('match_state', { teams: teamsWithPoints });

        // Hydrate joining client (Control Panel or OBS Overlay) with current live room controls & timer
        const roomState = getOrCreateRoomState(streamKey);
        socket.emit('sync_room_state', {
          controls: roomState.controls,
          timer: getLiveTimerState(roomState.timer),
        });

        if (roomState.controls.showOverallBoard) {
          try {
            const overallStandings = await computeOverallStandings(tournament);
            socket.emit('overall_board_toggled', {
              showOverallBoard: true,
              overallStandings,
            });
          } catch (err) {
            console.error('Join room overall standings error:', err);
          }
        }
      } catch (error) {
        console.error('Join match error:', error);
        socket.emit('error', { message: 'Failed to join match' });
      }
    };

    socket.on('join_match', handleJoinRoom);
    socket.on('join_stream', handleJoinRoom);

    // 2. Update kills (Operator Authenticated)
    socket.on('update_kills', async ({ teamId, delta, streamKey }) => {
      try {
        const cleanTeamId = toPositiveInt(teamId);
        const cleanDelta = parseInt(delta, 10);
        if (!cleanTeamId || !Number.isInteger(cleanDelta) || cleanDelta < -20 || cleanDelta > 20) return;

        const auth = await verifyOperatorAccess(socket, streamKey);
        if (!auth) return;

        if (auth.permissions && !auth.permissions.can_update_kills) {
          socket.emit('permission_denied', {
            code: 'PERMISSION_DENIED',
            action: 'update_kills',
            message: 'You do not have permission to update kills.',
          });
          return;
        }

        const { tournament } = auth;
        await execute(
          'UPDATE match_teams SET kills = GREATEST(0, LEAST(999, kills + ?)) WHERE id = ? AND tournament_id = ?',
          [cleanDelta, cleanTeamId, tournament.id]
        );

        const teamsWithPoints = await computeTournamentStandings(tournament);
        io.to(`stream_${streamKey}`).emit('match_state_updated', { teams: teamsWithPoints });
      } catch (error) {
        logger.error('SOCKET_UPDATE_KILLS_ERROR', { message: error.message });
      }
    });

    // 3. Toggle player alive status (Operator Authenticated)
    socket.on('toggle_player', async ({ teamId, playerIndex, isAlive, streamKey }) => {
      try {
        const cleanTeamId = toPositiveInt(teamId);
        const cleanPlayerIdx = parseInt(playerIndex, 10);
        if (!cleanTeamId || !Number.isInteger(cleanPlayerIdx) || cleanPlayerIdx < 1 || cleanPlayerIdx > 4) return;

        const auth = await verifyOperatorAccess(socket, streamKey);
        if (!auth) return;

        if (auth.permissions && !auth.permissions.can_manage_players) {
          socket.emit('permission_denied', {
            code: 'PERMISSION_DENIED',
            action: 'toggle_player',
            message: 'You do not have permission to manage player alive states.',
          });
          return;
        }

        const { tournament } = auth;
        const aliveBool = parseBool(isAlive, false);
        const column = `p${cleanPlayerIdx}_alive`;
        await execute(
          `UPDATE match_teams SET ${column} = ? WHERE id = ? AND tournament_id = ?`,
          [aliveBool, cleanTeamId, tournament.id]
        );

        if (aliveBool) {
          await execute(
            'UPDATE match_teams SET is_eliminated = FALSE, placement_rank = NULL WHERE id = ? AND tournament_id = ?',
            [cleanTeamId, tournament.id]
          );
        }

        const teamsWithPoints = await computeTournamentStandings(tournament);
        io.to(`stream_${streamKey}`).emit('match_state_updated', { teams: teamsWithPoints });
      } catch (error) {
        logger.error('SOCKET_TOGGLE_PLAYER_ERROR', { message: error.message });
      }
    });

    // 4. Toggle team eliminated (Operator Authenticated)
    socket.on('toggle_team_eliminated', async ({ teamId, isEliminated, streamKey }) => {
      try {
        const auth = await verifyOperatorAccess(socket, streamKey);
        if (!auth) return;

        if (auth.permissions && !auth.permissions.can_manage_players) {
          socket.emit('permission_denied', {
            code: 'PERMISSION_DENIED',
            action: 'toggle_team_eliminated',
            message: 'You do not have permission to eliminate or revive teams.',
          });
          return;
        }

        const { tournament } = auth;

        if (isEliminated) {
          await execute(
            'UPDATE match_teams SET is_eliminated = TRUE, p1_alive = FALSE, p2_alive = FALSE, p3_alive = FALSE, p4_alive = FALSE WHERE id = ? AND tournament_id = ?',
            [teamId, tournament.id]
          );

          const eliminatedCountResult = await queryOne(
            'SELECT COUNT(*) as count FROM match_teams WHERE tournament_id = ? AND is_eliminated = TRUE',
            [tournament.id]
          );
          const eliminatedCount = eliminatedCountResult?.count || 0;
          const placementRank = tournament.total_teams - eliminatedCount + 1;

          await execute(
            'UPDATE match_teams SET placement_rank = ? WHERE id = ? AND tournament_id = ?',
            [placementRank, teamId, tournament.id]
          );

          const eliminatedTeam = await queryOne('SELECT * FROM match_teams WHERE id = ?', [teamId]);

          io.to(`stream_${streamKey}`).emit('team_eliminated_animation', {
            team: {
              ...eliminatedTeam,
              rank: placementRank,
            },
            placementRank,
          });

          const currentTeams = await query('SELECT * FROM match_teams WHERE tournament_id = ?', [tournament.id]);
          const surviving = currentTeams.filter((t) => !t.is_eliminated);

          if (surviving.length === 1) {
            await execute(
              'UPDATE match_teams SET placement_rank = 1 WHERE id = ? AND tournament_id = ?',
              [surviving[0].id, tournament.id]
            );
          }
        } else {
          await execute(
            'UPDATE match_teams SET is_eliminated = FALSE, placement_rank = NULL, p1_alive = TRUE, p2_alive = TRUE, p3_alive = TRUE, p4_alive = TRUE WHERE id = ? AND tournament_id = ?',
            [teamId, tournament.id]
          );
        }

        const teamsWithPoints = await computeTournamentStandings(tournament);
        io.to(`stream_${streamKey}`).emit('match_state_updated', { teams: teamsWithPoints });

        if (isEliminated) {
          const survivingAfter = teamsWithPoints.filter((t) => !t.is_eliminated);
          if (survivingAfter.length === 1) {
            const champ = survivingAfter[0];
            const pointsArray = JSON.parse(tournament.placement_points_json || '[]');
            const firstPts = Number(pointsArray[0]) || 0;
            io.to(`stream_${streamKey}`).emit('match_champion_reveal', {
              ...champ,
              totalPoints: (champ.total_points || 0) + firstPts,
            });
          }
        }
      } catch (error) {
        console.error('Toggle team eliminated error:', error);
      }
    });

    // 5. Toggle overlay widgets & controls (Operator Authenticated)
    socket.on('toggle_overlay_widget', async ({ streamKey, widget, visible, widgetState }) => {
      const auth = await verifyOperatorAccess(socket, streamKey);
      if (!auth) return;

      if (auth.permissions && !auth.permissions.can_manage_overlay) {
        socket.emit('permission_denied', {
          code: 'PERMISSION_DENIED',
          action: 'toggle_overlay_widget',
          message: 'You do not have permission to control overlay widgets.',
        });
        return;
      }

      io.to(`stream_${streamKey}`).emit('widget_toggle', { widget, visible, widgetState });
    });

    socket.on('update_overlay_controls', async ({ streamKey, controls }) => {
      const auth = await verifyOperatorAccess(socket, streamKey);
      if (!auth || !controls) return;

      if (auth.permissions && !auth.permissions.can_manage_overlay) {
        socket.emit('permission_denied', {
          code: 'PERMISSION_DENIED',
          action: 'update_overlay_controls',
          message: 'You do not have permission to modify overlay controls.',
        });
        return;
      }

      const roomState = getOrCreateRoomState(streamKey);
      roomState.controls = { ...roomState.controls, ...controls };
      io.to(`stream_${streamKey}`).emit('overlay_controls_updated', roomState.controls);
    });

    socket.on('sync_timer', async ({ streamKey, timerState, action, seconds }) => {
      const auth = await verifyOperatorAccess(socket, streamKey);
      if (!auth || (!timerState && !action)) return;

      if (auth.permissions && !auth.permissions.can_manage_overlay) {
        socket.emit('permission_denied', {
          code: 'PERMISSION_DENIED',
          action: 'sync_timer',
          message: 'You do not have permission to sync broadcast timer.',
        });
        return;
      }

      const roomState = getOrCreateRoomState(streamKey);
      let nextTimer;
      if (action) {
        const live = getLiveTimerState(roomState.timer);
        if (action === 'start') {
          nextTimer = { running: true, seconds: live.seconds, updatedAt: Date.now() };
        } else if (action === 'pause') {
          nextTimer = { running: false, seconds: live.seconds, updatedAt: Date.now() };
        } else if (action === 'reset') {
          nextTimer = { running: false, seconds: 0, updatedAt: Date.now() };
        } else if (action === 'set') {
          nextTimer = {
            running: live.running,
            seconds: Math.max(0, Number(seconds) || 0),
            updatedAt: Date.now(),
          };
        } else {
          nextTimer = live;
        }
      } else if (timerState) {
        nextTimer = {
          running: Boolean(timerState.running),
          seconds: Math.max(0, Number(timerState.seconds) || 0),
          updatedAt: timerState.updatedAt || Date.now(),
        };
      }

      if (nextTimer) {
        roomState.timer = nextTimer;
        io.to(`stream_${streamKey}`).emit('timer_synced', nextTimer);
      }
    });

    // 6. Toggle Overall Leaderboard (Operator Authenticated)
    socket.on('toggle_overall_board', async ({ streamKey, showOverallBoard }) => {
      const auth = await verifyOperatorAccess(socket, streamKey);
      if (!auth) return;

      if (auth.permissions && !auth.permissions.can_manage_overlay) {
        socket.emit('permission_denied', {
          code: 'PERMISSION_DENIED',
          action: 'toggle_overall_board',
          message: 'You do not have permission to display overall leaderboard.',
        });
        return;
      }

      const { tournament } = auth;
      const roomState = getOrCreateRoomState(streamKey);
      const nextShow = Boolean(showOverallBoard);
      roomState.controls.showOverallBoard = nextShow;

      let overallStandings = [];
      if (nextShow) {
        try {
          overallStandings = await computeOverallStandings(tournament);
        } catch (error) {
          console.error('Toggle overall board standings fetch error:', error);
        }
      }
      io.to(`stream_${streamKey}`).emit('overall_board_toggled', {
        showOverallBoard: nextShow,
        overallStandings,
      });
      io.to(`stream_${streamKey}`).emit('overlay_controls_updated', roomState.controls);
    });

    // 7. Update match/stage ribbon metadata (Operator Authenticated)
    socket.on('update_match_meta', async ({ streamKey, matchLabel, stageLabel }) => {
      try {
        const auth = await verifyOperatorAccess(socket, streamKey);
        if (!auth) return;

        if (auth.permissions && !auth.permissions.can_manage_overlay) {
          socket.emit('permission_denied', {
            code: 'PERMISSION_DENIED',
            action: 'update_match_meta',
            message: 'You do not have permission to edit match or stage labels.',
          });
          return;
        }

        const cleanMatch = (matchLabel || 'GAME 1').trim().slice(0, 80);
        const cleanStage = (stageLabel || 'GRAND FINALS').trim().slice(0, 80);

        await execute(
          'UPDATE tournaments SET match_label = ?, stage_label = ? WHERE stream_key = ?',
          [cleanMatch, cleanStage, streamKey]
        );

        io.to(`stream_${streamKey}`).emit('match_meta_updated', {
          matchLabel: cleanMatch,
          stageLabel: cleanStage,
        });
      } catch (error) {
        console.error('Update match meta error:', error);
      }
    });

    // 8. Declare Match Winner (Operator Authenticated)
    const handleDeclareWinner = async ({ streamKey, teamId }) => {
      try {
        const auth = await verifyOperatorAccess(socket, streamKey);
        if (!auth || !teamId) return;

        if (auth.permissions && !auth.permissions.can_manage_players) {
          socket.emit('permission_denied', {
            code: 'PERMISSION_DENIED',
            action: 'declare_match_winner',
            message: 'You do not have permission to declare match winners.',
          });
          return;
        }

        const { tournament } = auth;

        // Winner gets rank 1 and is alive
        await execute(
          'UPDATE match_teams SET is_eliminated = FALSE, placement_rank = 1 WHERE id = ? AND tournament_id = ?',
          [teamId, tournament.id]
        );

        // Mark all other non-eliminated teams as eliminated with sequential ranks
        const otherTeams = await query(
          'SELECT * FROM match_teams WHERE tournament_id = ? AND id != ? ORDER BY kills DESC, slot_number ASC',
          [tournament.id, teamId]
        );

        const usedRanks = new Set(
          otherTeams.filter((t) => t.placement_rank && t.placement_rank > 1).map((t) => t.placement_rank)
        );
        let nextRank = 2;
        for (const t of otherTeams) {
          if (!t.is_eliminated || !t.placement_rank) {
            while (usedRanks.has(nextRank)) nextRank++;
            const assignedRank = t.placement_rank || nextRank;
            usedRanks.add(assignedRank);
            await execute(
              'UPDATE match_teams SET is_eliminated = TRUE, placement_rank = ?, p1_alive = FALSE, p2_alive = FALSE, p3_alive = FALSE, p4_alive = FALSE WHERE id = ? AND tournament_id = ?',
              [assignedRank, t.id, tournament.id]
            );
          }
        }

        const teamsWithPoints = await computeTournamentStandings(tournament);
        const winnerTeam = teamsWithPoints.find((t) => t.id === Number(teamId)) || teamsWithPoints[0];
        const pointsArray = JSON.parse(tournament.placement_points_json || '[]');
        const firstPts = Number(pointsArray[0]) || 0;

        io.to(`stream_${streamKey}`).emit('match_state_updated', { teams: teamsWithPoints });
        io.to(`stream_${streamKey}`).emit('match_state', { teams: teamsWithPoints });
        if (winnerTeam) {
          io.to(`stream_${streamKey}`).emit('match_champion_reveal', {
            ...winnerTeam,
            totalPoints: (winnerTeam.total_points || 0) + firstPts,
          });
        }
      } catch (error) {
        console.error('Declare match winner error:', error);
      }
    };

    socket.on('declare_match_winner', handleDeclareWinner);
    socket.on('trigger_winner', handleDeclareWinner);

    socket.on('disconnect', () => {
      // Clean disconnect
    });
  });
}
