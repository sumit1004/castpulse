import jwt from 'jsonwebtoken';
import { queryOne, query, execute, withTransaction } from './db.js';
import {
  computeTournamentStandings,
  computeOverallStandings,
  evaluateChampionRushQualifications,
  serializeTournamentMeta,
  resolveTournamentAnimationSettings,
} from './utils/scoring.js';
import { resolveMapEntry } from './utils/mapCatalog.js';
import {
  eliminateTeamTx,
  reviveTeamTx,
  concludeMatchWithWinnerTx,
  applyPlayerLifecycleTransitionTx,
  evaluateKillLeaderTx,
} from './utils/matchEngine.js';
import { getTeamPlayerStatuses, PLAYER_STATUS } from './utils/playerState.js';
import {
  computeWinPrediction,
  bumpMatchStateVersion,
  recordTeamMomentumEvent,
  recordPredictionSnapshot,
} from './utils/winPredictor.js';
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
  victoryAnimationEnabled: true,
  killLeaderEnabled: true,
  mapIntroEnabled: false,
  winnerStatsEnabled: false,
  teamElimAnimEnabled: true,
  predictionEnabled: true,
  respawnEnabled: true,
};

const activeRoomStates = new Map();

async function attachPresentationMeta(tourneyRow, db = null) {
  if (!tourneyRow) return null;
  const runOne = db ? db.queryOne : queryOne;
  let layoutGeomJson = tourneyRow.layout_geometry_json || null;
  if (!layoutGeomJson && tourneyRow.template_id) {
    const tpl = await runOne('SELECT layout_geometry_json FROM templates WHERE id = ?', [tourneyRow.template_id]);
    layoutGeomJson = tpl?.layout_geometry_json || null;
  }
  let orgName = tourneyRow.org_name || null;
  let orgLogoUrl = tourneyRow.org_logo_url || null;
  if (!orgName && tourneyRow.user_id) {
    const org = await runOne('SELECT org_name, logo_url FROM organizations WHERE user_id = ?', [tourneyRow.user_id]);
    if (org) {
      orgName = org.org_name || null;
      orgLogoUrl = org.logo_url || null;
    }
  }
  return {
    ...tourneyRow,
    layout_geometry_json: layoutGeomJson,
    org_name: orgName,
    org_logo_url: orgLogoUrl,
  };
}

function getParsedTemplateGeometry(tourneyRow) {
  if (!tourneyRow?.layout_geometry_json) return {};
  try {
    return typeof tourneyRow.layout_geometry_json === 'string'
      ? JSON.parse(tourneyRow.layout_geometry_json)
      : tourneyRow.layout_geometry_json || {};
  } catch {
    return {};
  }
}

export function getOrCreateRoomState(streamKey) {
  if (!activeRoomStates.has(streamKey)) {
    if (activeRoomStates.size >= MAX_ROOM_STATES) {
      const oldestKey = activeRoomStates.keys().next().value;
      activeRoomStates.delete(oldestKey);
    }
    activeRoomStates.set(streamKey, {
      controls: { ...DEFAULT_ROOM_CONTROLS },
      timer: { running: false, seconds: 0, updatedAt: null },
      latestPrediction: null,
      matchEnding: null,
      matchEndingTimers: [],
      mapIntro: null,
      mapIntroTimer: null,
      teamIntro: null,
      teamIntroTimer: null,
      presentation: {
        state: 'READY',
        matchNumber: 1,
        startedAt: null,
        endsAt: null,
        durationMs: 0,
        eventId: null,
      },
      processedLifecycleEvents: new Set(),
      processedKillEvents: new Set(),
      processedStartMatchEvents: new Set(),
      onlineOperators: new Map(),
      recentActions: [],
    });
  }
  return activeRoomStates.get(streamKey);
}

function clearRoomMapIntroTimers(roomState) {
  if (roomState.mapIntroTimer) {
    clearTimeout(roomState.mapIntroTimer);
    roomState.mapIntroTimer = null;
  }
  roomState.mapIntro = null;
}

function clearRoomTeamIntroTimers(roomState) {
  if (roomState.teamIntroTimer) {
    clearTimeout(roomState.teamIntroTimer);
    roomState.teamIntroTimer = null;
  }
  roomState.teamIntro = null;
}

function clearRoomEndingTimers(roomState) {
  if (Array.isArray(roomState.matchEndingTimers)) {
    for (const t of roomState.matchEndingTimers) {
      clearTimeout(t);
    }
    roomState.matchEndingTimers = [];
  }
  roomState.matchEnding = null;
}

export function clearRoomMatchEndingState(streamKey, resetHideAll = true) {
  const roomState = getOrCreateRoomState(streamKey);
  clearRoomEndingTimers(roomState);
  clearRoomMapIntroTimers(roomState);
  clearRoomTeamIntroTimers(roomState);
  if (resetHideAll) {
    roomState.controls.hideAll = false;
    roomState.presentation = {
      state: 'READY',
      matchNumber: roomState.presentation?.matchNumber || 1,
      startedAt: null,
      endsAt: null,
      durationMs: 0,
      eventId: null,
    };
  }
  if (roomState.processedLifecycleEvents) {
    roomState.processedLifecycleEvents.clear();
  }
  if (roomState.processedKillEvents) {
    roomState.processedKillEvents.clear();
  }
  if (resetHideAll && roomState.processedStartMatchEvents) {
    roomState.processedStartMatchEvents.clear();
  }
  if (resetHideAll && roomState.recentActions) {
    roomState.recentActions = [];
  }
  return roomState;
}

function broadcastCrewPresence(io, streamKey) {
  const roomState = getOrCreateRoomState(streamKey);
  const byOperatorKey = new Map();
  for (const op of roomState.onlineOperators.values()) {
    const key = `${op.role}:${op.userId}`;
    byOperatorKey.set(key, op);
  }
  const operators = Array.from(byOperatorKey.values());
  io.to(`stream_${streamKey}`).emit('crew_presence_updated', {
    count: operators.length,
    operators,
  });
}

function pushRoomAuditAction(io, streamKey, entry) {
  const roomState = getOrCreateRoomState(streamKey);
  if (!roomState.recentActions) roomState.recentActions = [];
  const item = {
    id: entry.id || `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    ...entry,
  };
  roomState.recentActions = [item, ...roomState.recentActions].slice(0, 20);
  io.to(`stream_${streamKey}`).emit('audit_entry', item);
}

function checkCrewSlotLock(auth, teamRow) {
  if (
    auth?.user?.role === 'crew_member' &&
    auth.slotAssignment?.enforceLock &&
    auth.slotAssignment.start &&
    auth.slotAssignment.end &&
    teamRow
  ) {
    const sNum = Number(teamRow.slot_number);
    if (sNum < auth.slotAssignment.start || sNum > auth.slotAssignment.end) {
      return {
        locked: true,
        message: `Slot #${sNum} is outside your locked assignment (#${auth.slotAssignment.start}-#${auth.slotAssignment.end}).`,
      };
    }
  }
  return { locked: false };
}

function isAnyCinematicPlayingState(stateName) {
  return (
    stateName === 'MAP_INTRO_PLAYING' ||
    stateName === 'TEAM_LOGO_INTRO_PLAYING' ||
    stateName === 'TEAM_IMAGE_INTRO_PLAYING' ||
    stateName === 'FINAL_ELIMINATION' ||
    stateName === 'BLACK_TRANSITION' ||
    stateName === 'VICTORY_PLAYING' ||
    stateName === 'CHAMPIONSHIP_PLAYING' ||
    stateName === 'WINNER_STATS_PLAYING'
  );
}

function scheduleRoomMatchEndingState(io, streamKey, tournament, winnerPayload, hasFinalElimination) {
  const roomState = getOrCreateRoomState(streamKey);
  clearRoomEndingTimers(roomState);
  clearRoomMapIntroTimers(roomState);
  clearRoomTeamIntroTimers(roomState);

  const geom = getParsedTemplateGeometry(tournament);
  const resolved = resolveTournamentAnimationSettings(tournament, geom);

  const victoryEnabled =
    tournament?.victory_animation_enabled === undefined || tournament?.victory_animation_enabled === null
      ? Boolean(roomState.controls.victoryAnimationEnabled)
      : Boolean(tournament.victory_animation_enabled);
  const winnerStatsEnabled =
    tournament?.winner_stats_enabled === undefined || tournament?.winner_stats_enabled === null
      ? Boolean(resolved.winnerStatsEnabled)
      : Boolean(tournament.winner_stats_enabled);
  const teamElimAnimEnabled =
    tournament?.team_elim_anim_enabled === undefined || tournament?.team_elim_anim_enabled === null
      ? Boolean(resolved.teamElimAnimEnabled)
      : Boolean(tournament.team_elim_anim_enabled);

  const effectiveFinalElim = Boolean(hasFinalElimination) && teamElimAnimEnabled;
  const elimWindowMs = effectiveFinalElim ? 1000 : 0;
  const victoryDurMs = victoryEnabled
    ? winnerPayload?.isTournamentChampion
      ? 5600
      : 4400
    : 0;
  const rawStatsDur = Number(geom?.winnerStats?.durationMs);
  const winnerStatsDurMs = winnerStatsEnabled
    ? Math.max(5500, Math.min(12000, Number.isFinite(rawStatsDur) ? rawStatsDur : 6000))
    : 0;

  const totalMs = elimWindowMs + victoryDurMs + winnerStatsDurMs;
  const now = Date.now();
  const elimEndsAt = now + elimWindowMs;
  const victoryEndsAt = elimEndsAt + victoryDurMs;
  const statsEndsAt = victoryEndsAt + winnerStatsDurMs;
  const matchNumber = Number(tournament?.current_match_number) || 1;

  roomState.matchEnding = {
    matchNumber,
    hasFinalElimination: effectiveFinalElim,
    elimEndsAt,
    victoryEndsAt,
    statsEndsAt,
    victoryEnabled,
    winnerStatsEnabled,
    winnerStatsDurationMs: winnerStatsDurMs,
    winnerPayload,
    completed: totalMs <= 0,
  };

  const initialState = effectiveFinalElim
    ? 'FINAL_ELIMINATION'
    : victoryEnabled
      ? winnerPayload?.isTournamentChampion
        ? 'CHAMPIONSHIP_PLAYING'
        : 'VICTORY_PLAYING'
      : winnerStatsEnabled
        ? 'WINNER_STATS_PLAYING'
        : 'MATCH_ENDED_HIDDEN';

  roomState.presentation = {
    state: initialState,
    matchNumber,
    startedAt: now,
    endsAt: statsEndsAt,
    durationMs: totalMs,
    eventId: winnerPayload?.eventId || crypto.randomUUID(),
  };

  io.to(`stream_${streamKey}`).emit('presentation_state_updated', roomState.presentation);

  if (totalMs <= 0) {
    roomState.controls.hideAll = true;
    io.to(`stream_${streamKey}`).emit('overlay_controls_updated', roomState.controls);
    return;
  }

  if (effectiveFinalElim && (victoryEnabled || winnerStatsEnabled)) {
    const tAfterElim = setTimeout(() => {
      const nextPhase = victoryEnabled
        ? winnerPayload?.isTournamentChampion
          ? 'CHAMPIONSHIP_PLAYING'
          : 'VICTORY_PLAYING'
        : 'WINNER_STATS_PLAYING';
      roomState.presentation = {
        ...roomState.presentation,
        state: nextPhase,
      };
      io.to(`stream_${streamKey}`).emit('presentation_state_updated', roomState.presentation);
    }, elimWindowMs);
    roomState.matchEndingTimers.push(tAfterElim);
  }

  if (victoryEnabled && winnerStatsEnabled) {
    const tStartStats = setTimeout(() => {
      roomState.presentation = {
        ...roomState.presentation,
        state: 'WINNER_STATS_PLAYING',
      };
      io.to(`stream_${streamKey}`).emit('presentation_state_updated', roomState.presentation);
    }, elimWindowMs + victoryDurMs);
    roomState.matchEndingTimers.push(tStartStats);
  }

  const tComplete = setTimeout(() => {
    roomState.controls.hideAll = true;
    if (roomState.matchEnding) {
      roomState.matchEnding.completed = true;
    }
    roomState.matchEndingTimers = [];
    roomState.presentation = {
      ...roomState.presentation,
      state: 'MATCH_ENDED_HIDDEN',
    };
    io.to(`stream_${streamKey}`).emit('overlay_controls_updated', roomState.controls);
    io.to(`stream_${streamKey}`).emit('presentation_state_updated', roomState.presentation);
  }, Math.max(50, totalMs + 80));
  roomState.matchEndingTimers.push(tComplete);
}

export async function broadcastPredictionState(
  io,
  streamKey,
  tournament,
  teams,
  { recordSnapshot = true, db = null } = {}
) {
  const currentMatchNum = Number(tournament?.current_match_number) || 1;
  const version = bumpMatchStateVersion(tournament?.id, currentMatchNum);
  const prediction = await computeWinPrediction(tournament, teams, {
    matchStateVersion: version,
    db,
  });
  const roomState = getOrCreateRoomState(streamKey);
  roomState.latestPrediction = prediction;

  if (recordSnapshot && prediction.remainingCount >= 2 && prediction.remainingCount <= 4) {
    recordPredictionSnapshot(tournament, prediction).catch(() => {});
  }

  io.to(`stream_${streamKey}`).emit('prediction_updated', prediction);
  return prediction;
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

function isTournamentCompleted(tournament) {
  return tournament?.status === 'completed' || Boolean(tournament?.champion_team_id);
}

/**
 * Disconnect all active sockets belonging to a specific user (or their crew members on revocation)
 */
export function disconnectUserSockets(userId) {
  if (!ioInstance) return;
  const sockets = ioInstance.sockets?.sockets;
  if (!sockets) return;

  for (const [, s] of sockets) {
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
                tm.assigned_slot_start, tm.assigned_slot_end, tm.enforce_slot_lock,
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

      const slotAssignment = {
        start: member.assigned_slot_start ? Number(member.assigned_slot_start) : null,
        end: member.assigned_slot_end ? Number(member.assigned_slot_end) : null,
        enforceLock: Boolean(member.enforce_slot_lock),
      };

      return {
        user: {
          id: member.id,
          name: member.name,
          email: member.email,
          role: 'crew_member',
          ownerUserId: member.owner_user_id,
          permissions,
          slotAssignment,
        },
        permissions,
        slotAssignment,
        tournament,
      };
    }

    // Case 2: Organizer or Super Admin
    const user = await queryOne(
      'SELECT id, name, role, is_active, access_start_date, access_expires_at, token_version FROM users WHERE id = ?',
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

    // Case 2 return inside verifyOperatorAccess
    const slotAssignment = { start: null, end: null, enforceLock: false };
    return {
      user: { ...user, name: user.name || 'Organizer' },
      permissions,
      slotAssignment,
      tournament,
    };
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
        const rawTournament = await queryOne(
          'SELECT * FROM tournaments WHERE stream_key = ?',
          [streamKey]
        );
        const tournament = await attachPresentationMeta(rawTournament);

        if (!tournament) {
          socket.emit('error', { message: 'Invalid stream key' });
          return;
        }

        // Leave previous stream rooms if switching tournaments
        for (const room of socket.rooms) {
          if (room.startsWith('stream_') && room !== `stream_${streamKey}`) {
            socket.leave(room);
          }
        }

        const roomName = `stream_${streamKey}`;
        socket.join(roomName);
        socket.data.streamKey = streamKey;
        socket.data.tournamentId = tournament.id;

        const teamsWithPoints = await computeTournamentStandings(tournament);
        const serializedTourney = serializeTournamentMeta(tournament);
        socket.emit('match_state', { teams: teamsWithPoints, tournament: serializedTourney });

        const roomState = getOrCreateRoomState(streamKey);
        roomState.controls.victoryAnimationEnabled = serializedTourney.victory_animation_enabled;
        roomState.controls.killLeaderEnabled = serializedTourney.kill_leader_enabled;
        roomState.controls.mapIntroEnabled = serializedTourney.map_intro_enabled;
        roomState.controls.winnerStatsEnabled = serializedTourney.winner_stats_enabled;
        roomState.controls.teamElimAnimEnabled = serializedTourney.team_elim_anim_enabled;
        roomState.controls.predictionEnabled = serializedTourney.prediction_enabled;
        roomState.controls.respawnEnabled = serializedTourney.respawn_enabled;

        let matchEndingSync = null;
        if (
          roomState.matchEnding &&
          roomState.matchEnding.matchNumber === (Number(serializedTourney.current_match_number) || 1)
        ) {
          const now = Date.now();
          matchEndingSync = {
            ...roomState.matchEnding,
            remainingStatsMs: Math.max(0, (roomState.matchEnding.statsEndsAt || 0) - now),
            remainingVictoryMs: Math.max(0, (roomState.matchEnding.victoryEndsAt || 0) - now),
            remainingElimMs: Math.max(0, (roomState.matchEnding.elimEndsAt || 0) - now),
          };
        }

        let mapIntroSync = null;
        if (
          roomState.mapIntro &&
          roomState.mapIntro.matchNumber === (Number(serializedTourney.current_match_number) || 1) &&
          Date.now() < (roomState.mapIntro.endsAt || 0)
        ) {
          mapIntroSync = {
            ...roomState.mapIntro,
            remainingMs: Math.max(0, roomState.mapIntro.endsAt - Date.now()),
          };
        }

        let teamIntroSync = null;
        if (roomState.teamIntro && Date.now() < (roomState.teamIntro.endsAt || 0)) {
          const now = Date.now();
          if (roomState.teamIntro.type === 'teamImageIntro') {
            const pDur = Math.max(2000, Number(roomState.teamIntro.pageDurationMs) || 5000);
            const totalPages = Math.max(1, Number(roomState.teamIntro.totalPages) || 1);
            const elapsed = Math.max(0, now - (roomState.teamIntro.startedAt || now));
            const initialPageIndex = Math.min(totalPages - 1, Math.floor(elapsed / pDur));
            const remainingPageMs = Math.max(400, pDur - (elapsed % pDur));
            teamIntroSync = {
              ...roomState.teamIntro,
              initialPageIndex,
              remainingPageMs,
              remainingMs: Math.max(0, roomState.teamIntro.endsAt - now),
            };
          } else {
            teamIntroSync = {
              ...roomState.teamIntro,
              remainingMs: Math.max(400, roomState.teamIntro.endsAt - now),
            };
          }
        }

        const prediction = await computeWinPrediction(tournament, teamsWithPoints);
        roomState.latestPrediction = prediction;

        // Register authenticated operator presence for subtle crew counter
        const authCheck = socket.handshake?.auth?.token ? await verifyOperatorAccess(socket, streamKey) : null;
        if (authCheck?.user) {
          roomState.onlineOperators.set(socket.id, {
            userId: authCheck.user.id,
            name: authCheck.user.name || (authCheck.user.role === 'organizer' ? 'Organizer' : 'Operator'),
            role: authCheck.user.role,
            slotStart: authCheck.slotAssignment?.start || null,
            slotEnd: authCheck.slotAssignment?.end || null,
          });
          broadcastCrewPresence(io, streamKey);
        }

        const uniqueOps = new Map();
        for (const op of roomState.onlineOperators.values()) {
          uniqueOps.set(`${op.role}:${op.userId}`, op);
        }

        socket.emit('sync_room_state', {
          controls: roomState.controls,
          timer: getLiveTimerState(roomState.timer),
          tournament: serializedTourney,
          prediction,
          matchEnding: matchEndingSync,
          mapIntro: mapIntroSync,
          teamIntro: teamIntroSync,
          presentation: roomState.presentation,
          recentActions: roomState.recentActions || [],
          crewPresence: {
            count: uniqueOps.size,
            operators: Array.from(uniqueOps.values()),
          },
        });
        socket.emit('prediction_updated', prediction);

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

    socket.on('leave_match', ({ streamKey } = {}) => {
      if (streamKey) {
        socket.leave(`stream_${streamKey}`);
        const roomState = activeRoomStates.get(streamKey);
        if (roomState?.onlineOperators?.delete(socket.id)) {
          broadcastCrewPresence(io, streamKey);
        }
      }
    });

    // 2. Update kills (Operator Authenticated + Atomic DB delta + Dedupe + Slot Lock + Version)
    socket.on('update_kills', async ({ teamId, delta, streamKey, clientEventId } = {}) => {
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
        if (isTournamentCompleted(tournament)) {
          socket.emit('tournament_locked', {
            code: 'TOURNAMENT_COMPLETED',
            message: 'Tournament is completed with a confirmed Champion. Reset or reopen to edit scores.',
          });
          return;
        }

        const curMatchNum = Number(tournament.current_match_number) || 1;
        const roomState = getOrCreateRoomState(streamKey);
        if (clientEventId) {
          if (!roomState.processedKillEvents) roomState.processedKillEvents = new Set();
          const dedupeKey = `${curMatchNum}:${String(clientEventId)}`;
          if (roomState.processedKillEvents.has(dedupeKey)) return;
          roomState.processedKillEvents.add(dedupeKey);
          if (roomState.processedKillEvents.size > 600) {
            roomState.processedKillEvents.delete(roomState.processedKillEvents.values().next().value);
          }
        }

        const txResult = await withTransaction(async (tx) => {
          const lockedTourney = await tx.queryOne('SELECT * FROM tournaments WHERE id = ? FOR UPDATE', [
            tournament.id,
          ]);
          if (!lockedTourney || isTournamentCompleted(lockedTourney)) {
            return { locked: true };
          }

          const teamRow = await tx.queryOne(
            'SELECT * FROM match_teams WHERE id = ? AND tournament_id = ? FOR UPDATE',
            [cleanTeamId, lockedTourney.id]
          );
          if (!teamRow) return { notFound: true };

          const lockCheck = checkCrewSlotLock(auth, teamRow);
          if (lockCheck.locked) {
            return { slotLocked: lockCheck.message };
          }

          const prevKills = Number(teamRow.kills) || 0;
          const newKills = Math.max(0, Math.min(999, prevKills + cleanDelta));
          const actualDelta = newKills - prevKills;
          await tx.execute(
            'UPDATE match_teams SET kills = ?, version = version + 1 WHERE id = ? AND tournament_id = ?',
            [newKills, cleanTeamId, lockedTourney.id]
          );

          await evaluateChampionRushQualifications(lockedTourney, tx);
          const killLeaderResult = await evaluateKillLeaderTx(tx, lockedTourney, cleanTeamId, actualDelta);
          const teamsWithPoints = await computeTournamentStandings(lockedTourney, null, tx);
          return { locked: false, teamRow, tournament: lockedTourney, teams: teamsWithPoints, killLeaderResult };
        });

        if (txResult.locked) {
          socket.emit('tournament_locked', {
            code: 'TOURNAMENT_COMPLETED',
            message: 'Tournament is already completed.',
          });
          return;
        }
        if (txResult.notFound) return;
        if (txResult.slotLocked) {
          socket.emit('permission_denied', {
            code: 'SLOT_LOCKED',
            action: 'update_kills',
            message: txResult.slotLocked,
          });
          return;
        }

        if (cleanDelta > 0) {
          recordTeamMomentumEvent(
            tournament.id,
            curMatchNum,
            cleanTeamId,
            'kill',
            cleanDelta
          );
        }

        const updatedTeam = txResult.teams.find((t) => Number(t.id) === cleanTeamId);
        pushRoomAuditAction(io, streamKey, {
          teamId: cleanTeamId,
          slotNumber: txResult.teamRow.slot_number,
          teamTag: updatedTeam?.team_tag || txResult.teamRow.team_tag,
          playerIndex: null,
          action: cleanDelta >= 0 ? `KILLS +${cleanDelta}` : `KILLS ${cleanDelta}`,
          fromStatus: null,
          toStatus: `${updatedTeam?.kills ?? txResult.teamRow.kills} KILLS`,
          isCorrection: false,
          actorName: auth.user?.name || 'Operator',
        });

        const serializedMeta = serializeTournamentMeta(txResult.tournament);
        io.to(`stream_${streamKey}`).emit('match_state_updated', {
          teams: txResult.teams,
          tournament: serializedMeta,
        });

        const killLeaderEnabled =
          serializedMeta?.kill_leader_enabled !== undefined
            ? Boolean(serializedMeta.kill_leader_enabled)
            : Boolean(roomState.controls.killLeaderEnabled);
        if (txResult.killLeaderResult?.state) {
          io.to(`stream_${streamKey}`).emit('kill_leader_state_updated', txResult.killLeaderResult.state);
        }
        if (txResult.killLeaderResult?.triggered && killLeaderEnabled) {
          io.to(`stream_${streamKey}`).emit('kill_leader_animation', txResult.killLeaderResult.killLeaderPayload);
        } else if (txResult.killLeaderResult?.cancelled) {
          io.to(`stream_${streamKey}`).emit('kill_leader_cancelled', txResult.killLeaderResult.cancelPayload);
        }

        await broadcastPredictionState(io, streamKey, txResult.tournament, txResult.teams);
      } catch (error) {
        logger.error('SOCKET_UPDATE_KILLS_ERROR', { message: error.message });
      }
    });

    // 3. Toggle player alive status (Auto-eliminates squad when all 4 players die)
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
        if (isTournamentCompleted(tournament)) {
          socket.emit('tournament_locked', {
            code: 'TOURNAMENT_COMPLETED',
            message: 'Tournament is completed with a confirmed Champion. Reset or reopen to edit players.',
          });
          return;
        }

        const aliveBool = parseBool(isAlive, false);
        const statusStr = aliveBool ? PLAYER_STATUS.ALIVE : PLAYER_STATUS.ELIMINATED;
        const column = `p${cleanPlayerIdx}_alive`;
        const knockCol = `p${cleanPlayerIdx}_knocked`;
        const statusCol = `p${cleanPlayerIdx}_status`;

        const txResult = await withTransaction(async (tx) => {
          const lockedTourney = await tx.queryOne('SELECT * FROM tournaments WHERE id = ? FOR UPDATE', [
            tournament.id,
          ]);
          if (!lockedTourney || isTournamentCompleted(lockedTourney)) {
            return { locked: true };
          }

          const teamRow = await tx.queryOne(
            'SELECT * FROM match_teams WHERE id = ? AND tournament_id = ? FOR UPDATE',
            [cleanTeamId, lockedTourney.id]
          );
          if (!teamRow) return { notFound: true };

          await tx.execute(
            `UPDATE match_teams SET ${column} = ?, ${knockCol} = FALSE, ${statusCol} = ? WHERE id = ? AND tournament_id = ?`,
            [aliveBool, statusStr, cleanTeamId, lockedTourney.id]
          );

          let elimResult = null;
          let momentumType = null;

          if (aliveBool) {
            momentumType = 'revive';
            // Reviving a player on an eliminated team revives the squad safely
            if (teamRow.is_eliminated) {
              await tx.execute(
                'UPDATE match_teams SET is_eliminated = FALSE, placement_rank = NULL WHERE id = ? AND tournament_id = ?',
                [cleanTeamId, lockedTourney.id]
              );
              // Clear provisional rank 1 on any surviving team if match continues
              await tx.execute(
                'UPDATE match_teams SET placement_rank = NULL WHERE tournament_id = ? AND is_eliminated = FALSE AND placement_rank = 1',
                [lockedTourney.id]
              );
            }
          } else {
            if (Boolean(teamRow[column])) momentumType = 'death';
            const updatedTeam = await tx.queryOne(
              'SELECT * FROM match_teams WHERE id = ? AND tournament_id = ?',
              [cleanTeamId, lockedTourney.id]
            );
            const allDead = getTeamPlayerStatuses(updatedTeam).every((s) => s === PLAYER_STATUS.ELIMINATED);

            if (allDead && !Boolean(updatedTeam.is_eliminated)) {
              elimResult = await eliminateTeamTx(tx, lockedTourney, cleanTeamId);
            }
          }

          const refreshedTourney = await tx.queryOne('SELECT * FROM tournaments WHERE id = ?', [
            lockedTourney.id,
          ]);
          const teamsWithPoints = await computeTournamentStandings(refreshedTourney, null, tx);
          const overallStandings = elimResult?.winnerPayload?.isTournamentChampion
            ? await computeOverallStandings(refreshedTourney, tx)
            : null;

          return {
            locked: false,
            elimResult,
            momentumType,
            wasRevived: aliveBool && Boolean(teamRow.is_eliminated),
            tournament: refreshedTourney,
            teams: teamsWithPoints,
            overallStandings,
          };
        });

        if (txResult.locked) {
          socket.emit('tournament_locked', {
            code: 'TOURNAMENT_COMPLETED',
            message: 'Tournament is already completed.',
          });
          return;
        }
        if (txResult.notFound) return;

        if (txResult.momentumType) {
          recordTeamMomentumEvent(
            txResult.tournament.id,
            Number(txResult.tournament.current_match_number) || 1,
            cleanTeamId,
            txResult.momentumType,
            1
          );
        }
        if (txResult.wasRevived) {
          clearRoomMatchEndingState(streamKey, false);
        }

        const enrichedTourney = await attachPresentationMeta(txResult.tournament);
        const serializedTourney = serializeTournamentMeta(enrichedTourney);
        const roomName = `stream_${streamKey}`;

        if (
          txResult.elimResult &&
          !txResult.elimResult.alreadyEliminated &&
          txResult.elimResult.eliminatedTeam &&
          serializedTourney.team_elim_anim_enabled
        ) {
          io.to(roomName).emit('team_eliminated_animation', {
            eventId: txResult.elimResult.eventId,
            isFinalElimination: Boolean(txResult.elimResult.isFinalElimination),
            matchNumber: txResult.elimResult.matchNumber,
            team: {
              ...txResult.elimResult.eliminatedTeam,
              rank: txResult.elimResult.placementRank,
            },
            placementRank: txResult.elimResult.placementRank,
          });
        }

        io.to(roomName).emit('match_state_updated', {
          teams: txResult.teams,
          tournament: serializedTourney,
        });

        await broadcastPredictionState(io, streamKey, txResult.tournament, txResult.teams);

        if (txResult.elimResult?.winnerPayload) {
          const wp = {
            ...txResult.elimResult.winnerPayload,
            winnerStatsEventId: txResult.elimResult.winnerPayload.eventId || crypto.randomUUID(),
            triggeredByFinalElimination: Boolean(txResult.elimResult.isFinalElimination) && serializedTourney.team_elim_anim_enabled,
          };
          scheduleRoomMatchEndingState(
            io,
            streamKey,
            enrichedTourney,
            wp,
            Boolean(txResult.elimResult.isFinalElimination)
          );
          io.to(roomName).emit('match_champion_reveal', wp);
          if (wp.isTournamentChampion) {
            io.to(roomName).emit('tournament_completed', {
              tournament: serializedTourney,
              champion: wp,
              overallStandings: txResult.overallStandings,
            });
            io.to(roomName).emit('match_updated', {
              tournament: serializedTourney,
              teams: txResult.teams,
              overallStandings: txResult.overallStandings,
            });
          }
        }
      } catch (error) {
        logger.error('SOCKET_TOGGLE_PLAYER_ERROR', { message: error.message });
      }
    });

    // 3b. Toggle player knocked status (Operator tracked separate from healthy alive)
    socket.on('toggle_player_knocked', async ({ teamId, playerIndex, isKnocked, streamKey }) => {
      try {
        const cleanTeamId = toPositiveInt(teamId);
        const cleanPlayerIdx = parseInt(playerIndex, 10);
        if (!cleanTeamId || !Number.isInteger(cleanPlayerIdx) || cleanPlayerIdx < 1 || cleanPlayerIdx > 4) return;

        const auth = await verifyOperatorAccess(socket, streamKey);
        if (!auth) return;

        if (auth.permissions && !auth.permissions.can_manage_players) {
          socket.emit('permission_denied', {
            code: 'PERMISSION_DENIED',
            action: 'toggle_player_knocked',
            message: 'You do not have permission to manage player states.',
          });
          return;
        }

        const { tournament } = auth;
        if (isTournamentCompleted(tournament)) return;

        const knockedBool = parseBool(isKnocked, true);
        const aliveCol = `p${cleanPlayerIdx}_alive`;
        const knockCol = `p${cleanPlayerIdx}_knocked`;
        const statusCol = `p${cleanPlayerIdx}_status`;

        const txResult = await withTransaction(async (tx) => {
          const lockedTourney = await tx.queryOne('SELECT * FROM tournaments WHERE id = ? FOR UPDATE', [
            tournament.id,
          ]);
          if (!lockedTourney || isTournamentCompleted(lockedTourney)) return { locked: true };

          const teamRow = await tx.queryOne(
            'SELECT * FROM match_teams WHERE id = ? AND tournament_id = ? FOR UPDATE',
            [cleanTeamId, lockedTourney.id]
          );
          if (!teamRow || teamRow.is_eliminated || !Boolean(teamRow[aliveCol])) {
            return { invalid: true };
          }

          await tx.execute(
            `UPDATE match_teams SET ${knockCol} = ?, ${statusCol} = ? WHERE id = ? AND tournament_id = ?`,
            [knockedBool, knockedBool ? PLAYER_STATUS.KNOCKED : PLAYER_STATUS.ALIVE, cleanTeamId, lockedTourney.id]
          );

          const refreshedTourney = await tx.queryOne('SELECT * FROM tournaments WHERE id = ?', [
            lockedTourney.id,
          ]);
          const teamsWithPoints = await computeTournamentStandings(refreshedTourney, null, tx);
          return { locked: false, invalid: false, tournament: refreshedTourney, teams: teamsWithPoints };
        });

        if (txResult.locked || txResult.invalid) return;

        recordTeamMomentumEvent(
          txResult.tournament.id,
          Number(txResult.tournament.current_match_number) || 1,
          cleanTeamId,
          knockedBool ? 'knock' : 'revive',
          1
        );

        const roomName = `stream_${streamKey}`;
        io.to(roomName).emit('match_state_updated', {
          teams: txResult.teams,
          tournament: serializeTournamentMeta(txResult.tournament),
        });
        await broadcastPredictionState(io, streamKey, txResult.tournament, txResult.teams);
      } catch (error) {
        logger.error('SOCKET_TOGGLE_PLAYER_KNOCKED_ERROR', { message: error.message });
      }
    });

    // 3c. Authoritative 3-State Player Lifecycle Transition Handler (KNOCK / REVIVE / ELIMINATE / RESPAWN / CORRECTION)
    socket.on(
      'player_lifecycle_action',
      async ({
        streamKey,
        teamId,
        playerIndex,
        action,
        targetStatus,
        expectedStatus,
        expectedVersion,
        matchNumber,
        clientEventId,
      } = {}) => {
        try {
          const cleanTeamId = toPositiveInt(teamId);
          const cleanPlayerIdx = parseInt(playerIndex, 10);
          if (!cleanTeamId || !Number.isInteger(cleanPlayerIdx) || cleanPlayerIdx < 1 || cleanPlayerIdx > 4) {
            socket.emit('player_lifecycle_rejected', {
              code: 'INVALID_PAYLOAD',
              message: 'Valid teamId and playerIndex (1-4) required.',
            });
            return;
          }

          const auth = await verifyOperatorAccess(socket, streamKey);
          if (!auth) return;

          if (auth.permissions && !auth.permissions.can_manage_players) {
            socket.emit('permission_denied', {
              code: 'PERMISSION_DENIED',
              action: 'player_lifecycle_action',
              message: 'You do not have permission to manage player lifecycle states.',
            });
            return;
          }

          const { tournament } = auth;
          if (isTournamentCompleted(tournament)) {
            socket.emit('tournament_locked', {
              code: 'TOURNAMENT_COMPLETED',
              message: 'Tournament is completed with a confirmed Champion. Reset or reopen to edit players.',
            });
            return;
          }

          const curMatchNum = Number(tournament.current_match_number) || 1;
          if (matchNumber !== undefined && matchNumber !== null && Number(matchNumber) !== curMatchNum) {
            socket.emit('player_lifecycle_rejected', {
              code: 'STALE_MATCH_EVENT',
              message: `Ignored stale event for Match ${matchNumber} (live match is Match ${curMatchNum}).`,
            });
            return;
          }

          const roomState = getOrCreateRoomState(streamKey);
          if (clientEventId) {
            if (!roomState.processedLifecycleEvents) roomState.processedLifecycleEvents = new Set();
            const dedupeKey = `${curMatchNum}:${String(clientEventId)}`;
            if (roomState.processedLifecycleEvents.has(dedupeKey)) {
              return;
            }
            roomState.processedLifecycleEvents.add(dedupeKey);
            if (roomState.processedLifecycleEvents.size > 600) {
              const firstKey = roomState.processedLifecycleEvents.values().next().value;
              roomState.processedLifecycleEvents.delete(firstKey);
            }
          }

          const txResult = await withTransaction(async (tx) => {
            const lockedTourney = await tx.queryOne('SELECT * FROM tournaments WHERE id = ? FOR UPDATE', [
              tournament.id,
            ]);
            if (!lockedTourney || isTournamentCompleted(lockedTourney)) {
              return { locked: true };
            }

            if (
              matchNumber !== undefined &&
              matchNumber !== null &&
              Number(matchNumber) !== (Number(lockedTourney.current_match_number) || 1)
            ) {
              return { stale: true };
            }

            const slotCheckRow = await tx.queryOne(
              'SELECT slot_number FROM match_teams WHERE id = ? AND tournament_id = ?',
              [cleanTeamId, lockedTourney.id]
            );
            const lockCheck = checkCrewSlotLock(auth, slotCheckRow);
            if (lockCheck.locked) {
              return { slotLocked: lockCheck.message };
            }

            const transition = await applyPlayerLifecycleTransitionTx(tx, lockedTourney, {
              teamId: cleanTeamId,
              playerIndex: cleanPlayerIdx,
              action,
              targetStatus,
              expectedStatus,
              expectedVersion,
              clientEventId,
              actorUserId: socket.data.userId || null,
              actorName: auth.user?.name || 'Operator',
            });

            if (!transition.valid) {
              return { rejected: transition };
            }

            const refreshedTourney = await tx.queryOne('SELECT * FROM tournaments WHERE id = ?', [
              lockedTourney.id,
            ]);
            const teamsWithPoints = await computeTournamentStandings(refreshedTourney, null, tx);
            const overallStandings = transition.elimResult?.winnerPayload?.isTournamentChampion
              ? await computeOverallStandings(refreshedTourney, tx)
              : null;

            return {
              locked: false,
              transition,
              tournament: refreshedTourney,
              teams: teamsWithPoints,
              overallStandings,
            };
          });

          if (txResult.locked) {
            socket.emit('tournament_locked', {
              code: 'TOURNAMENT_COMPLETED',
              message: 'Tournament is already completed.',
            });
            return;
          }
          if (txResult.slotLocked) {
            socket.emit('permission_denied', {
              code: 'SLOT_LOCKED',
              action: 'player_lifecycle_action',
              message: txResult.slotLocked,
            });
            return;
          }
          if (txResult.stale) {
            socket.emit('player_lifecycle_rejected', {
              code: 'STALE_MATCH_EVENT',
              message: 'Ignored stale match lifecycle event.',
            });
            return;
          }
          if (txResult.rejected) {
            socket.emit('player_lifecycle_rejected', {
              code: txResult.rejected.code,
              message: txResult.rejected.message,
              teamId: cleanTeamId,
              playerIndex: cleanPlayerIdx,
              action,
              currentStatus: txResult.rejected.currentStatus,
              currentVersion: txResult.rejected.currentVersion,
            });
            return;
          }

          const { transition } = txResult;
          if (transition.momentumType) {
            recordTeamMomentumEvent(
              txResult.tournament.id,
              Number(txResult.tournament.current_match_number) || 1,
              cleanTeamId,
              transition.momentumType,
              1
            );
          }

          if (transition.wasTeamRecovered) {
            clearRoomMatchEndingState(streamKey, false);
          }

          const enrichedTourney = await attachPresentationMeta(txResult.tournament);
          const serializedTourney = serializeTournamentMeta(enrichedTourney);
          const roomName = `stream_${streamKey}`;

          if (
            transition.elimResult &&
            !transition.elimResult.alreadyEliminated &&
            transition.elimResult.eliminatedTeam &&
            serializedTourney.team_elim_anim_enabled
          ) {
            io.to(roomName).emit('team_eliminated_animation', {
              eventId: transition.elimResult.eventId,
              isFinalElimination: Boolean(transition.elimResult.isFinalElimination),
              matchNumber: transition.elimResult.matchNumber,
              team: {
                ...transition.elimResult.eliminatedTeam,
                rank: transition.elimResult.placementRank,
              },
              placementRank: transition.elimResult.placementRank,
            });
          }

          io.to(roomName).emit('player_lifecycle_updated', {
            teamId: transition.teamId,
            slotNumber: transition.slotNumber,
            teamTag: transition.teamTag,
            playerIndex: transition.playerIndex,
            action: transition.action,
            fromStatus: transition.fromStatus,
            toStatus: transition.toStatus,
            isCorrection: transition.isCorrection,
            wasTeamRecovered: transition.wasTeamRecovered,
            newVersion: transition.newVersion,
            actorName: transition.actorName,
            matchNumber: serializedTourney.current_match_number,
          });

          pushRoomAuditAction(io, streamKey, {
            teamId: transition.teamId,
            slotNumber: transition.slotNumber,
            teamTag: transition.teamTag,
            playerIndex: transition.playerIndex,
            action: transition.action,
            fromStatus: transition.fromStatus,
            toStatus: transition.toStatus,
            isCorrection: transition.isCorrection,
            actorName: transition.actorName || auth.user?.name || 'Operator',
          });

          io.to(roomName).emit('match_state_updated', {
            teams: txResult.teams,
            tournament: serializedTourney,
          });

          await broadcastPredictionState(io, streamKey, txResult.tournament, txResult.teams);

          if (transition.elimResult?.winnerPayload) {
            const wp = {
              ...transition.elimResult.winnerPayload,
              winnerStatsEventId: transition.elimResult.winnerPayload.eventId || crypto.randomUUID(),
              triggeredByFinalElimination: Boolean(transition.elimResult.isFinalElimination) && serializedTourney.team_elim_anim_enabled,
            };
            scheduleRoomMatchEndingState(
              io,
              streamKey,
              enrichedTourney,
              wp,
              Boolean(transition.elimResult.isFinalElimination)
            );
            io.to(roomName).emit('match_champion_reveal', wp);
            if (wp.isTournamentChampion) {
              io.to(roomName).emit('tournament_completed', {
                tournament: serializedTourney,
                champion: wp,
                overallStandings: txResult.overallStandings,
              });
              io.to(roomName).emit('match_updated', {
                tournament: serializedTourney,
                teams: txResult.teams,
                overallStandings: txResult.overallStandings,
              });
            }
          }
        } catch (error) {
          logger.error('SOCKET_PLAYER_LIFECYCLE_ERROR', { message: error.message });
        }
      }
    );

    // 4. Toggle team eliminated (Atomic transactional placement & auto-victory)
    socket.on('toggle_team_eliminated', async ({ teamId, isEliminated, streamKey }) => {
      try {
        const cleanTeamId = toPositiveInt(teamId);
        if (!cleanTeamId) return;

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
        if (isTournamentCompleted(tournament)) {
          socket.emit('tournament_locked', {
            code: 'TOURNAMENT_COMPLETED',
            message: 'Tournament is completed with a confirmed Champion. Reset or reopen to modify teams.',
          });
          return;
        }

        const elimBool = parseBool(isEliminated, true);

        const txResult = await withTransaction(async (tx) => {
          const lockedTourney = await tx.queryOne('SELECT * FROM tournaments WHERE id = ? FOR UPDATE', [
            tournament.id,
          ]);
          if (!lockedTourney || isTournamentCompleted(lockedTourney)) {
            return { locked: true };
          }

          const slotCheckRow = await tx.queryOne(
            'SELECT slot_number FROM match_teams WHERE id = ? AND tournament_id = ?',
            [cleanTeamId, lockedTourney.id]
          );
          const lockCheck = checkCrewSlotLock(auth, slotCheckRow);
          if (lockCheck.locked) {
            return { slotLocked: lockCheck.message };
          }

          let elimResult = null;
          let reviveResult = null;
          if (elimBool) {
            elimResult = await eliminateTeamTx(tx, lockedTourney, cleanTeamId);
          } else {
            reviveResult = await reviveTeamTx(tx, lockedTourney, cleanTeamId);
            if (reviveResult.matchCompleted) {
              return { matchCompleted: true };
            }
          }

          const refreshedTourney = await tx.queryOne('SELECT * FROM tournaments WHERE id = ?', [
            lockedTourney.id,
          ]);
          const teamsWithPoints = await computeTournamentStandings(refreshedTourney, null, tx);
          const overallStandings = elimResult?.winnerPayload?.isTournamentChampion
            ? await computeOverallStandings(refreshedTourney, tx)
            : null;

          return {
            locked: false,
            matchCompleted: false,
            slotLocked: null,
            slotNumber: slotCheckRow?.slot_number,
            elimResult,
            reviveResult,
            wasRevived: !elimBool && !reviveResult?.alreadyActive && !reviveResult?.notFound,
            tournament: refreshedTourney,
            teams: teamsWithPoints,
            overallStandings,
          };
        });

        if (txResult.locked) {
          socket.emit('tournament_locked', {
            code: 'TOURNAMENT_COMPLETED',
            message: 'Tournament is already completed.',
          });
          return;
        }
        if (txResult.matchCompleted) {
          socket.emit('player_lifecycle_rejected', {
            code: 'MATCH_COMPLETED',
            teamId: cleanTeamId,
            message: 'Match already completed. Start Next Match or Reset Points instead of reviving.',
          });
          return;
        }
        if (txResult.slotLocked) {
          socket.emit('permission_denied', {
            code: 'SLOT_LOCKED',
            action: 'toggle_team_eliminated',
            message: txResult.slotLocked,
          });
          return;
        }

        const updatedTeamObj = txResult.teams.find((t) => Number(t.id) === cleanTeamId);
        pushRoomAuditAction(io, streamKey, {
          teamId: cleanTeamId,
          slotNumber: txResult.slotNumber || updatedTeamObj?.slot_number,
          teamTag: updatedTeamObj?.team_tag,
          playerIndex: null,
          action: txResult.wasRevived ? 'SQUAD RESTORE' : 'SQUAD ELIM',
          fromStatus: null,
          toStatus: txResult.wasRevived ? 'ACTIVE' : 'ELIMINATED',
          isCorrection: true,
          actorName: auth.user?.name || 'Operator',
        });

        if (txResult.wasRevived) {
          clearRoomMatchEndingState(streamKey, false);
          recordTeamMomentumEvent(
            txResult.tournament.id,
            Number(txResult.tournament.current_match_number) || 1,
            cleanTeamId,
            'revive',
            1
          );
        } else if (txResult.elimResult && !txResult.elimResult.alreadyEliminated) {
          recordTeamMomentumEvent(
            txResult.tournament.id,
            Number(txResult.tournament.current_match_number) || 1,
            cleanTeamId,
            'death',
            1
          );
        }

        const enrichedTourney = await attachPresentationMeta(txResult.tournament);
        const serializedTourney = serializeTournamentMeta(enrichedTourney);
        const roomName = `stream_${streamKey}`;

        if (
          txResult.elimResult &&
          !txResult.elimResult.alreadyEliminated &&
          txResult.elimResult.eliminatedTeam &&
          serializedTourney.team_elim_anim_enabled
        ) {
          io.to(roomName).emit('team_eliminated_animation', {
            eventId: txResult.elimResult.eventId,
            isFinalElimination: Boolean(txResult.elimResult.isFinalElimination),
            matchNumber: txResult.elimResult.matchNumber,
            team: {
              ...txResult.elimResult.eliminatedTeam,
              rank: txResult.elimResult.placementRank,
            },
            placementRank: txResult.elimResult.placementRank,
          });
        }

        io.to(roomName).emit('match_state_updated', {
          teams: txResult.teams,
          tournament: serializedTourney,
        });

        await broadcastPredictionState(io, streamKey, txResult.tournament, txResult.teams);

        if (txResult.elimResult?.winnerPayload) {
          const wp = {
            ...txResult.elimResult.winnerPayload,
            winnerStatsEventId: txResult.elimResult.winnerPayload.eventId || crypto.randomUUID(),
            triggeredByFinalElimination: Boolean(txResult.elimResult.isFinalElimination) && serializedTourney.team_elim_anim_enabled,
          };
          scheduleRoomMatchEndingState(
            io,
            streamKey,
            enrichedTourney,
            wp,
            Boolean(txResult.elimResult.isFinalElimination)
          );
          io.to(roomName).emit('match_champion_reveal', wp);
          if (wp.isTournamentChampion) {
            io.to(roomName).emit('tournament_completed', {
              tournament: serializedTourney,
              champion: wp,
              overallStandings: txResult.overallStandings,
            });
            io.to(roomName).emit('match_updated', {
              tournament: serializedTourney,
              teams: txResult.teams,
              overallStandings: txResult.overallStandings,
            });
          }
        }
      } catch (error) {
        logger.error('SOCKET_TOGGLE_TEAM_ELIM_ERROR', { message: error.message });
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

      if (controls.hideAll === true) {
        clearRoomEndingTimers(roomState);
        clearRoomMapIntroTimers(roomState);
        clearRoomTeamIntroTimers(roomState);
        roomState.controls = { ...roomState.controls, ...controls, hideAll: true };
        roomState.presentation = {
          state: 'CLEAN_SCREEN',
          matchNumber: Number(auth.tournament?.current_match_number) || 1,
          startedAt: null,
          endsAt: null,
          durationMs: 0,
          eventId: null,
        };
        io.to(`stream_${streamKey}`).emit('animations_cleared', { reason: 'clean_screen' });
        io.to(`stream_${streamKey}`).emit('overlay_controls_updated', roomState.controls);
        io.to(`stream_${streamKey}`).emit('presentation_state_updated', roomState.presentation);
        return;
      }

      if (controls.hideAll === false) {
        if (isAnyCinematicPlayingState(roomState.presentation?.state)) {
          socket.emit('overlay_controls_updated', roomState.controls);
          socket.emit('presentation_state_updated', roomState.presentation);
          return;
        }
        clearRoomMatchEndingState(streamKey, true);
        roomState.presentation = {
          ...roomState.presentation,
          state: 'LIVE_HUD',
        };
        io.to(`stream_${streamKey}`).emit('presentation_state_updated', roomState.presentation);
      }
      roomState.controls = { ...roomState.controls, ...controls };

      if (controls.victoryAnimationEnabled !== undefined) {
        const enabledBool = parseBool(controls.victoryAnimationEnabled, true);
        roomState.controls.victoryAnimationEnabled = enabledBool;
        await execute(
          'UPDATE tournaments SET victory_animation_enabled = ? WHERE id = ?',
          [enabledBool, auth.tournament.id]
        );
        io.to(`stream_${streamKey}`).emit('victory_animation_toggled', {
          victoryAnimationEnabled: enabledBool,
        });
      }

      if (controls.predictionEnabled !== undefined) {
        const predBool = parseBool(controls.predictionEnabled, true);
        roomState.controls.predictionEnabled = predBool;
        await execute(
          'UPDATE tournaments SET prediction_enabled = ? WHERE id = ?',
          [predBool, auth.tournament.id]
        );
        const refreshedTourney = await queryOne('SELECT * FROM tournaments WHERE id = ?', [auth.tournament.id]);
        const teamsWithPoints = await computeTournamentStandings(refreshedTourney);
        await broadcastPredictionState(io, streamKey, refreshedTourney, teamsWithPoints, { recordSnapshot: false });
        io.to(`stream_${streamKey}`).emit('prediction_toggled', {
          predictionEnabled: predBool,
        });
      }

      io.to(`stream_${streamKey}`).emit('overlay_controls_updated', roomState.controls);
    });

    // Dedicated Live Win Prediction ON/OFF toggle
    socket.on('toggle_win_prediction', async ({ streamKey, enabled }) => {
      try {
        const auth = await verifyOperatorAccess(socket, streamKey);
        if (!auth) return;

        if (auth.permissions && !auth.permissions.can_manage_overlay) {
          socket.emit('permission_denied', {
            code: 'PERMISSION_DENIED',
            action: 'toggle_win_prediction',
            message: 'You do not have permission to toggle live win prediction.',
          });
          return;
        }

        const enabledBool = parseBool(enabled, true);
        await execute(
          'UPDATE tournaments SET prediction_enabled = ? WHERE id = ?',
          [enabledBool, auth.tournament.id]
        );

        const roomState = getOrCreateRoomState(streamKey);
        roomState.controls.predictionEnabled = enabledBool;

        const refreshedTourney = await queryOne('SELECT * FROM tournaments WHERE id = ?', [auth.tournament.id]);
        const teamsWithPoints = await computeTournamentStandings(refreshedTourney);
        await broadcastPredictionState(io, streamKey, refreshedTourney, teamsWithPoints, { recordSnapshot: false });

        io.to(`stream_${streamKey}`).emit('prediction_toggled', {
          predictionEnabled: enabledBool,
        });
        io.to(`stream_${streamKey}`).emit('overlay_controls_updated', roomState.controls);
      } catch (error) {
        logger.error('SOCKET_TOGGLE_PREDICTION_ERROR', { message: error.message });
      }
    });

    // Dedicated victory animation toggle (persists in MySQL & syncs all clients)
    socket.on('toggle_victory_animation', async ({ streamKey, enabled }) => {
      try {
        const auth = await verifyOperatorAccess(socket, streamKey);
        if (!auth) return;

        if (auth.permissions && !auth.permissions.can_manage_overlay) {
          socket.emit('permission_denied', {
            code: 'PERMISSION_DENIED',
            action: 'toggle_victory_animation',
            message: 'You do not have permission to toggle victory animations.',
          });
          return;
        }

        const enabledBool = parseBool(enabled, true);
        await execute(
          'UPDATE tournaments SET victory_animation_enabled = ? WHERE id = ?',
          [enabledBool, auth.tournament.id]
        );

        const roomState = getOrCreateRoomState(streamKey);
        roomState.controls.victoryAnimationEnabled = enabledBool;

        io.to(`stream_${streamKey}`).emit('victory_animation_toggled', {
          victoryAnimationEnabled: enabledBool,
        });
        io.to(`stream_${streamKey}`).emit('overlay_controls_updated', roomState.controls);
      } catch (error) {
        logger.error('SOCKET_TOGGLE_VICTORY_ANIM_ERROR', { message: error.message });
      }
    });

    // Dedicated New Kill Leader Animation toggle (persists in MySQL & syncs all clients; backend continues tracking leader while OFF)
    socket.on('toggle_kill_leader', async ({ streamKey, enabled }) => {
      try {
        const auth = await verifyOperatorAccess(socket, streamKey);
        if (!auth) return;

        if (auth.permissions && !auth.permissions.can_manage_overlay) {
          socket.emit('permission_denied', {
            code: 'PERMISSION_DENIED',
            action: 'toggle_kill_leader',
            message: 'You do not have permission to toggle New Kill Leader animations.',
          });
          return;
        }

        const enabledBool = parseBool(enabled, true);
        await execute(
          'UPDATE tournaments SET kill_leader_enabled = ? WHERE id = ?',
          [enabledBool, auth.tournament.id]
        );

        const roomState = getOrCreateRoomState(streamKey);
        roomState.controls.killLeaderEnabled = enabledBool;

        io.to(`stream_${streamKey}`).emit('kill_leader_toggled', {
          killLeaderEnabled: enabledBool,
        });
        io.to(`stream_${streamKey}`).emit('overlay_controls_updated', roomState.controls);
      } catch (error) {
        logger.error('SOCKET_TOGGLE_KILL_LEADER_ERROR', { message: error.message });
      }
    });

    // Independent Map Introduction toggle (persists as explicit tournament override)
    socket.on('toggle_map_intro', async ({ streamKey, enabled }) => {
      try {
        const auth = await verifyOperatorAccess(socket, streamKey);
        if (!auth) return;

        if (auth.permissions && !auth.permissions.can_manage_overlay) {
          socket.emit('permission_denied', {
            code: 'PERMISSION_DENIED',
            action: 'toggle_map_intro',
            message: 'You do not have permission to toggle Map Introduction.',
          });
          return;
        }

        const enabledBool = parseBool(enabled, false);
        await execute('UPDATE tournaments SET map_intro_enabled = ? WHERE id = ?', [
          enabledBool,
          auth.tournament.id,
        ]);

        const roomState = getOrCreateRoomState(streamKey);
        roomState.controls.mapIntroEnabled = enabledBool;

        io.to(`stream_${streamKey}`).emit('map_intro_toggled', { mapIntroEnabled: enabledBool });
        io.to(`stream_${streamKey}`).emit('overlay_controls_updated', roomState.controls);
      } catch (error) {
        logger.error('SOCKET_TOGGLE_MAP_INTRO_ERROR', { message: error.message });
      }
    });

    // Independent Winner Statistics toggle (persists as explicit tournament override)
    socket.on('toggle_winner_stats', async ({ streamKey, enabled }) => {
      try {
        const auth = await verifyOperatorAccess(socket, streamKey);
        if (!auth) return;

        if (auth.permissions && !auth.permissions.can_manage_overlay) {
          socket.emit('permission_denied', {
            code: 'PERMISSION_DENIED',
            action: 'toggle_winner_stats',
            message: 'You do not have permission to toggle Winner Statistics.',
          });
          return;
        }

        const enabledBool = parseBool(enabled, false);
        await execute('UPDATE tournaments SET winner_stats_enabled = ? WHERE id = ?', [
          enabledBool,
          auth.tournament.id,
        ]);

        const roomState = getOrCreateRoomState(streamKey);
        roomState.controls.winnerStatsEnabled = enabledBool;

        io.to(`stream_${streamKey}`).emit('winner_stats_toggled', { winnerStatsEnabled: enabledBool });
        io.to(`stream_${streamKey}`).emit('overlay_controls_updated', roomState.controls);
      } catch (error) {
        logger.error('SOCKET_TOGGLE_WINNER_STATS_ERROR', { message: error.message });
      }
    });

    // Independent Team Elimination Animation toggle (persists as explicit tournament override; scoring/elimination unaffected)
    socket.on('toggle_team_elim_anim', async ({ streamKey, enabled }) => {
      try {
        const auth = await verifyOperatorAccess(socket, streamKey);
        if (!auth) return;

        if (auth.permissions && !auth.permissions.can_manage_overlay) {
          socket.emit('permission_denied', {
            code: 'PERMISSION_DENIED',
            action: 'toggle_team_elim_anim',
            message: 'You do not have permission to toggle Team Elimination Animation.',
          });
          return;
        }

        const enabledBool = parseBool(enabled, true);
        await execute('UPDATE tournaments SET team_elim_anim_enabled = ? WHERE id = ?', [
          enabledBool,
          auth.tournament.id,
        ]);

        const roomState = getOrCreateRoomState(streamKey);
        roomState.controls.teamElimAnimEnabled = enabledBool;

        io.to(`stream_${streamKey}`).emit('team_elim_anim_toggled', { teamElimAnimEnabled: enabledBool });
        io.to(`stream_${streamKey}`).emit('overlay_controls_updated', roomState.controls);
      } catch (error) {
        logger.error('SOCKET_TOGGLE_TEAM_ELIM_ANIM_ERROR', { message: error.message });
      }
    });

    // Manual HUD activation (`SHOW ALL HUD`) - respects disabled widgets & active cinematics
    socket.on('show_all_hud', async ({ streamKey } = {}) => {
      try {
        const auth = await verifyOperatorAccess(socket, streamKey);
        if (!auth) return;

        if (auth.permissions && !auth.permissions.can_manage_overlay) {
          socket.emit('permission_denied', {
            code: 'PERMISSION_DENIED',
            action: 'show_all_hud',
            message: 'You do not have permission to show HUD graphics.',
          });
          return;
        }

        const roomState = getOrCreateRoomState(streamKey);
        if (isAnyCinematicPlayingState(roomState.presentation?.state)) {
          socket.emit('presentation_state_updated', roomState.presentation);
          socket.emit('overlay_controls_updated', roomState.controls);
          return;
        }

        clearRoomMatchEndingState(streamKey, true);
        roomState.controls.hideAll = false;
        roomState.presentation = {
          state: 'LIVE_HUD',
          matchNumber: Number(auth.tournament?.current_match_number) || 1,
          startedAt: null,
          endsAt: null,
          durationMs: 0,
          eventId: null,
        };

        io.to(`stream_${streamKey}`).emit('overlay_controls_updated', roomState.controls);
        io.to(`stream_${streamKey}`).emit('presentation_state_updated', roomState.presentation);
      } catch (error) {
        logger.error('SOCKET_SHOW_ALL_HUD_ERROR', { message: error.message });
      }
    });

    // Explicit `START MATCH` -> validates map, hides HUD, clears obsolete animations, triggers Map Intro (if enabled) -> waits for SHOW ALL HUD
    socket.on('start_match', async ({ streamKey, clientEventId } = {}) => {
      try {
        const auth = await verifyOperatorAccess(socket, streamKey);
        if (!auth) return;

        if (auth.permissions && !auth.permissions.can_manage_overlay) {
          socket.emit('permission_denied', {
            code: 'PERMISSION_DENIED',
            action: 'start_match',
            message: 'You do not have permission to start matches.',
          });
          return;
        }

        const enrichedTourney = await attachPresentationMeta(auth.tournament);
        if (!enrichedTourney) return;
        if (isTournamentCompleted(enrichedTourney)) {
          socket.emit('tournament_locked', {
            code: 'TOURNAMENT_COMPLETED',
            message: 'Tournament is completed with a confirmed Champion. Reset or reopen to start a match.',
          });
          return;
        }

        const roomState = getOrCreateRoomState(streamKey);
        const matchNumber = Number(enrichedTourney.current_match_number) || 1;

        if (clientEventId) {
          if (!roomState.processedStartMatchEvents) roomState.processedStartMatchEvents = new Set();
          const dedupeKey = `${matchNumber}:${String(clientEventId)}`;
          if (roomState.processedStartMatchEvents.has(dedupeKey)) return;
          roomState.processedStartMatchEvents.add(dedupeKey);
        }

        if (isAnyCinematicPlayingState(roomState.presentation?.state)) {
          socket.emit('presentation_state_updated', roomState.presentation);
          socket.emit('overlay_controls_updated', roomState.controls);
          return;
        }

        clearRoomEndingTimers(roomState);
        clearRoomMapIntroTimers(roomState);
        clearRoomTeamIntroTimers(roomState);

        const resolvedMap = resolveMapEntry(enrichedTourney.game_name, enrichedTourney.current_map_name);
        const geom = getParsedTemplateGeometry(enrichedTourney);
        const resolvedAnims = resolveTournamentAnimationSettings(enrichedTourney, geom);
        const mapIntroEnabled =
          roomState.controls.mapIntroEnabled !== undefined
            ? Boolean(roomState.controls.mapIntroEnabled)
            : resolvedAnims.mapIntroEnabled;

        roomState.controls.hideAll = true;
        const roomName = `stream_${streamKey}`;
        io.to(roomName).emit('animations_cleared', { reason: 'start_match' });
        io.to(roomName).emit('overlay_controls_updated', roomState.controls);

        if (!mapIntroEnabled) {
          roomState.presentation = {
            state: 'WAITING_FOR_HUD',
            matchNumber,
            startedAt: Date.now(),
            endsAt: null,
            durationMs: 0,
            eventId: null,
          };
          io.to(roomName).emit('presentation_state_updated', roomState.presentation);
          return;
        }

        const rawIntroDur = Number(geom?.mapIntro?.durationMs);
        const durationMs = Math.max(2000, Math.min(10000, Number.isFinite(rawIntroDur) ? rawIntroDur : 4500));
        const now = Date.now();
        const eventId = crypto.randomUUID();
        const mapIntroPayload = {
          eventId,
          matchNumber,
          mapId: resolvedMap.id,
          mapName: resolvedMap.name,
          mapImageUrl: resolvedMap.imageUrl,
          hasAsset: Boolean(resolvedMap.hasAsset),
          gameName: enrichedTourney.game_name,
          tournamentName: enrichedTourney.tournament_name,
          matchLabel: enrichedTourney.match_label || `GAME ${matchNumber}`,
          orgLogoUrl: enrichedTourney.org_logo_url || null,
          startedAt: now,
          endsAt: now + durationMs,
          durationMs,
        };

        roomState.mapIntro = mapIntroPayload;
        roomState.presentation = {
          state: 'MAP_INTRO_PLAYING',
          matchNumber,
          startedAt: now,
          endsAt: now + durationMs,
          durationMs,
          eventId,
        };

        io.to(roomName).emit('presentation_state_updated', roomState.presentation);
        io.to(roomName).emit('map_intro_started', mapIntroPayload);

        roomState.mapIntroTimer = setTimeout(() => {
          roomState.mapIntroTimer = null;
          roomState.mapIntro = null;
          if (roomState.presentation?.state === 'MAP_INTRO_PLAYING' && roomState.presentation?.eventId === eventId) {
            roomState.controls.hideAll = true;
            roomState.presentation = {
              state: 'WAITING_FOR_HUD',
              matchNumber,
              startedAt: null,
              endsAt: null,
              durationMs: 0,
              eventId: null,
            };
            io.to(roomName).emit('overlay_controls_updated', roomState.controls);
            io.to(roomName).emit('presentation_state_updated', roomState.presentation);
          }
        }, durationMs + 60);
      } catch (error) {
        logger.error('SOCKET_START_MATCH_ERROR', { message: error.message });
      }
    });

    // Toggle Respawn / Recall Rules dynamically via Socket.IO
    socket.on('toggle_respawn_enabled', async ({ streamKey, enabled }) => {
      try {
        const auth = await verifyOperatorAccess(socket, streamKey);
        if (!auth) return;

        if (
          auth.permissions &&
          !auth.permissions.can_manage_players &&
          !auth.permissions.can_manage_overlay
        ) {
          socket.emit('permission_denied', {
            code: 'PERMISSION_DENIED',
            action: 'toggle_respawn_enabled',
            message: 'You do not have permission to change tournament respawn rules.',
          });
          return;
        }

        const enabledBool = parseBool(enabled, true);
        await execute(
          'UPDATE tournaments SET respawn_enabled = ? WHERE id = ?',
          [enabledBool, auth.tournament.id]
        );

        const roomState = getOrCreateRoomState(streamKey);
        roomState.controls.respawnEnabled = enabledBool;

        io.to(`stream_${streamKey}`).emit('respawn_enabled_toggled', {
          respawnEnabled: enabledBool,
        });
        io.to(`stream_${streamKey}`).emit('overlay_controls_updated', roomState.controls);
      } catch (error) {
        logger.error('SOCKET_TOGGLE_RESPAWN_ERROR', { message: error.message });
      }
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

    // 8. Declare Match Winner (Transactional + Champion Rush Championship Check)
    const handleDeclareWinner = async ({ streamKey, teamId }) => {
      try {
        const cleanTeamId = toPositiveInt(teamId);
        if (!cleanTeamId) return;

        const auth = await verifyOperatorAccess(socket, streamKey);
        if (!auth) return;

        if (auth.permissions && !auth.permissions.can_manage_players) {
          socket.emit('permission_denied', {
            code: 'PERMISSION_DENIED',
            action: 'declare_match_winner',
            message: 'You do not have permission to declare match winners.',
          });
          return;
        }

        const { tournament } = auth;
        if (isTournamentCompleted(tournament)) {
          socket.emit('tournament_locked', {
            code: 'TOURNAMENT_COMPLETED',
            message: 'Tournament champion has already been confirmed.',
          });
          return;
        }

        const txResult = await withTransaction(async (tx) => {
          const lockedTourney = await tx.queryOne('SELECT * FROM tournaments WHERE id = ? FOR UPDATE', [
            tournament.id,
          ]);
          if (!lockedTourney || isTournamentCompleted(lockedTourney)) {
            return { locked: true };
          }

          const winnerPayload = await concludeMatchWithWinnerTx(tx, lockedTourney, cleanTeamId);
          const refreshedTourney = await tx.queryOne('SELECT * FROM tournaments WHERE id = ?', [
            lockedTourney.id,
          ]);
          const teamsWithPoints = await computeTournamentStandings(refreshedTourney, null, tx);
          const overallStandings = winnerPayload.isTournamentChampion
            ? await computeOverallStandings(refreshedTourney, tx)
            : null;

          return {
            locked: false,
            winnerPayload,
            tournament: refreshedTourney,
            teams: teamsWithPoints,
            overallStandings,
          };
        });

        if (txResult.locked) {
          socket.emit('tournament_locked', {
            code: 'TOURNAMENT_COMPLETED',
            message: 'Tournament champion has already been confirmed.',
          });
          return;
        }

        const enrichedTourney = await attachPresentationMeta(txResult.tournament);
        const serializedTourney = serializeTournamentMeta(enrichedTourney);
        const roomName = `stream_${streamKey}`;

        io.to(roomName).emit('match_state_updated', {
          teams: txResult.teams,
          tournament: serializedTourney,
        });
        io.to(roomName).emit('match_state', {
          teams: txResult.teams,
          tournament: serializedTourney,
        });

        await broadcastPredictionState(io, streamKey, txResult.tournament, txResult.teams, {
          recordSnapshot: false,
        });

        if (txResult.winnerPayload) {
          const wp = {
            ...txResult.winnerPayload,
            winnerStatsEventId: txResult.winnerPayload.eventId || crypto.randomUUID(),
            triggeredByFinalElimination: false,
          };
          scheduleRoomMatchEndingState(io, streamKey, enrichedTourney, wp, false);
          io.to(roomName).emit('match_champion_reveal', wp);

          if (wp.isTournamentChampion) {
            io.to(roomName).emit('tournament_completed', {
              tournament: serializedTourney,
              champion: wp,
              overallStandings: txResult.overallStandings,
            });
            io.to(roomName).emit('match_updated', {
              tournament: serializedTourney,
              teams: txResult.teams,
              overallStandings: txResult.overallStandings,
            });
          }
        }
      } catch (error) {
        logger.error('SOCKET_DECLARE_WINNER_ERROR', { message: error.message });
        socket.emit('error', { message: error.message || 'Failed to declare winner' });
      }
    };

    socket.on('declare_match_winner', handleDeclareWinner);
    socket.on('trigger_winner', handleDeclareWinner);

    // 9. Broadcast Director Live Controls (never mutates scores or tournament results)
    socket.on('director_action', async ({ streamKey, action } = {}) => {
      try {
        if (!streamKey || !action) return;
        const auth = await verifyOperatorAccess(socket, streamKey);
        if (!auth) return;
        if (auth.permissions && !auth.permissions.can_manage_overlay) {
          socket.emit('permission_denied', {
            code: 'PERMISSION_DENIED',
            action: 'director_action',
            message: 'You do not have permission to operate broadcast director controls.',
          });
          return;
        }

        const roomName = `stream_${streamKey}`;
        const roomState = getOrCreateRoomState(streamKey);
        const enrichedTourney = await attachPresentationMeta(auth.tournament);
        const serializedTourney = serializeTournamentMeta(enrichedTourney);
        const mapEntry = resolveMapEntry(
          enrichedTourney?.game_name,
          enrichedTourney?.current_map_name
        );

        if (action === 'stop_current' || action === 'cancel_pending' || action === 'return_gameplay') {
          if (action === 'stop_current') {
            clearRoomTeamIntroTimers(roomState);
            clearRoomMapIntroTimers(roomState);
          }
          if (action === 'cancel_pending') {
            clearRoomEndingTimers(roomState);
          }
          if (action === 'return_gameplay') {
            clearRoomEndingTimers(roomState);
            clearRoomMapIntroTimers(roomState);
            clearRoomTeamIntroTimers(roomState);
            roomState.controls.hideAll = false;
            roomState.controls.showOverallBoard = false;
            roomState.presentation = {
              state: 'LIVE_HUD',
              matchNumber: Number(enrichedTourney?.current_match_number) || 1,
              startedAt: null,
              endsAt: null,
              durationMs: 0,
              eventId: null,
            };
            io.to(roomName).emit('overall_board_toggled', { showOverallBoard: false });
            io.to(roomName).emit('overlay_controls_updated', roomState.controls);
            io.to(roomName).emit('presentation_state_updated', roomState.presentation);
          }
          io.to(roomName).emit('director_graphic_triggered', { action });
          return;
        }

        if (action === 'stop_team_logo_intro' || action === 'stop_team_image_intro') {
          clearRoomTeamIntroTimers(roomState);
          roomState.presentation = {
            state: 'WAITING_FOR_HUD',
            matchNumber: Number(enrichedTourney?.current_match_number) || 1,
            startedAt: null,
            endsAt: null,
            durationMs: 0,
            eventId: null,
          };
          io.to(roomName).emit('presentation_state_updated', roomState.presentation);
          io.to(roomName).emit('director_graphic_triggered', { action: 'stop_current' });
          return;
        }

        if (action === 'show_team_logo_intro' || action === 'show_team_image_intro') {
          const isLogoIntro = action === 'show_team_logo_intro';
          const targetState = isLogoIntro ? 'TEAM_LOGO_INTRO_PLAYING' : 'TEAM_IMAGE_INTRO_PLAYING';

          if (roomState.presentation?.state === targetState) {
            clearRoomTeamIntroTimers(roomState);
            roomState.presentation = {
              state: 'WAITING_FOR_HUD',
              matchNumber: Number(enrichedTourney?.current_match_number) || 1,
              startedAt: null,
              endsAt: null,
              durationMs: 0,
              eventId: null,
            };
            io.to(roomName).emit('presentation_state_updated', roomState.presentation);
            io.to(roomName).emit('director_graphic_triggered', { action: 'stop_current' });
            return;
          }

          if (isAnyCinematicPlayingState(roomState.presentation?.state)) {
            socket.emit('presentation_conflict', {
              message: `Another full-screen presentation (${roomState.presentation.state}) is currently playing.`,
            });
            return;
          }

          const geom = getParsedTemplateGeometry(enrichedTourney);
          const gTiming = geom?.graphicsTiming || {};
          const rosterRows = await query(
            `SELECT id, slot_number, team_name, team_tag, team_logo_url, team_image_url
             FROM match_teams
             WHERE tournament_id = ?
             ORDER BY slot_number ASC, id ASC`,
            [enrichedTourney.id]
          );

          if (roomState.controls.showOverallBoard) {
            roomState.controls.showOverallBoard = false;
            io.to(roomName).emit('overall_board_toggled', { showOverallBoard: false });
          }
          roomState.controls.hideAll = true;
          io.to(roomName).emit('overlay_controls_updated', roomState.controls);

          const now = Date.now();
          const eventId = `dir-${isLogoIntro ? 'tli' : 'tii'}-${now}-${Math.random().toString(36).slice(2, 6)}`;
          const totalTeamsCount = rosterRows.length;

          if (isLogoIntro) {
            const rawSec = Number(gTiming?.teamLogoIntro?.visibleDurationSec);
            const rawMs = Number(geom?.teamLogoIntro?.durationMs);
            const durationMs = Math.max(
              2000,
              Math.min(120000, Number.isFinite(rawSec) && rawSec > 0 ? rawSec * 1000 : Number.isFinite(rawMs) ? rawMs : 5000)
            );
            const payload = {
              type: 'teamLogoIntro',
              eventId,
              tournamentId: enrichedTourney.id,
              tournamentName: enrichedTourney.tournament_name || 'TOURNAMENT',
              gameName: enrichedTourney.game_name || 'BGMI',
              orgLogoUrl: enrichedTourney.org_logo_url || enrichedTourney.logo_url || null,
              teams: rosterRows,
              startedAt: now,
              durationMs,
              endsAt: now + durationMs,
            };
            clearRoomTeamIntroTimers(roomState);
            roomState.teamIntro = payload;
            roomState.presentation = {
              state: 'TEAM_LOGO_INTRO_PLAYING',
              matchNumber: Number(enrichedTourney?.current_match_number) || 1,
              startedAt: now,
              endsAt: now + durationMs,
              durationMs,
              eventId,
            };
            roomState.teamIntroTimer = setTimeout(() => {
              const rs = getOrCreateRoomState(streamKey);
              if (rs.teamIntro?.eventId === eventId) {
                clearRoomTeamIntroTimers(rs);
                rs.presentation = {
                  state: 'WAITING_FOR_HUD',
                  matchNumber: Number(enrichedTourney?.current_match_number) || 1,
                  startedAt: null,
                  endsAt: null,
                  durationMs: 0,
                  eventId: null,
                };
                io.to(roomName).emit('presentation_state_updated', rs.presentation);
              }
            }, durationMs + 500);
            roomState.lastDirectorGraphic = { graphicKey: 'teamLogoIntro', payload };
            io.to(roomName).emit('presentation_state_updated', roomState.presentation);
            io.to(roomName).emit('director_graphic_triggered', {
              action,
              graphicKey: 'teamLogoIntro',
              payload,
            });
            return;
          }

          const rawPageSec = Number(gTiming?.teamImageIntro?.visibleDurationSec);
          const rawPageMs = Number(geom?.teamImageIntro?.pageDurationMs);
          const pageDurationMs = Math.max(
            2000,
            Math.min(120000, Number.isFinite(rawPageSec) && rawPageSec > 0 ? rawPageSec * 1000 : Number.isFinite(rawPageMs) ? rawPageMs : 5000)
          );
          const totalPages = Math.max(1, Math.ceil(totalTeamsCount / 6));
          const totalDurationMs = totalPages * pageDurationMs;
          const payload = {
            type: 'teamImageIntro',
            eventId,
            tournamentId: enrichedTourney.id,
            tournamentName: enrichedTourney.tournament_name || 'TOURNAMENT',
            gameName: enrichedTourney.game_name || 'BGMI',
            orgLogoUrl: enrichedTourney.org_logo_url || enrichedTourney.logo_url || null,
            teams: rosterRows,
            pageDurationMs,
            totalPages,
            initialPageIndex: 0,
            startedAt: now,
            durationMs: totalDurationMs,
            endsAt: now + totalDurationMs,
          };
          clearRoomTeamIntroTimers(roomState);
          roomState.teamIntro = payload;
          roomState.presentation = {
            state: 'TEAM_IMAGE_INTRO_PLAYING',
            matchNumber: Number(enrichedTourney?.current_match_number) || 1,
            startedAt: now,
            endsAt: now + totalDurationMs,
            durationMs: totalDurationMs,
            eventId,
          };
          roomState.teamIntroTimer = setTimeout(() => {
            const rs = getOrCreateRoomState(streamKey);
            if (rs.teamIntro?.eventId === eventId) {
              clearRoomTeamIntroTimers(rs);
              rs.presentation = {
                state: 'WAITING_FOR_HUD',
                matchNumber: Number(enrichedTourney?.current_match_number) || 1,
                startedAt: null,
                endsAt: null,
                durationMs: 0,
                eventId: null,
              };
              io.to(roomName).emit('presentation_state_updated', rs.presentation);
            }
          }, totalDurationMs + 500);
          roomState.lastDirectorGraphic = { graphicKey: 'teamImageIntro', payload };
          io.to(roomName).emit('presentation_state_updated', roomState.presentation);
          io.to(roomName).emit('director_graphic_triggered', {
            action,
            graphicKey: 'teamImageIntro',
            payload,
          });
          return;
        }

        if (action === 'show_map_intro') {
          if (roomState.controls.showOverallBoard) {
            roomState.controls.showOverallBoard = false;
            io.to(roomName).emit('overall_board_toggled', { showOverallBoard: false });
          }
          const payload = {
            eventId: `dir-mi-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            matchNumber: Number(enrichedTourney?.current_match_number) || 1,
            gameName: enrichedTourney?.game_name || 'BGMI',
            mapId: mapEntry.id,
            mapName: mapEntry.name,
            mapImageUrl: mapEntry.imageUrl,
            orgLogoUrl: enrichedTourney?.org_logo_url || enrichedTourney?.logo_url || null,
            tournamentName: enrichedTourney?.tournament_name || 'TOURNAMENT',
          };
          roomState.lastDirectorGraphic = { graphicKey: 'mapIntro', payload };
          io.to(roomName).emit('director_graphic_triggered', {
            action: 'show_map_intro',
            graphicKey: 'mapIntro',
            payload,
          });
          return;
        }

        if (action === 'show_victory' || action === 'show_winner_stats' || action === 'show_top3') {
          const lastWinner = roomState.matchEnding?.winnerPayload || null;
          let fallbackSnapshot = lastWinner;
          if (!fallbackSnapshot) {
            const standings = await computeTournamentStandings(enrichedTourney);
            const sorted = [...standings].sort((a, b) => {
              const rA = Number(a.placement_rank) || 99;
              const rB = Number(b.placement_rank) || 99;
              if (rA !== rB) return rA - rB;
              return (Number(b.total_points) || 0) - (Number(a.total_points) || 0);
            });
            const top = sorted[0];
            if (top) {
              const kVal = Number.isFinite(Number(enrichedTourney?.kill_point_value))
                ? Number(enrichedTourney.kill_point_value)
                : 1;
              fallbackSnapshot = {
                eventId: `dir-snap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                id: top.id,
                team_id: top.id,
                team_name: top.team_name,
                team_tag: top.team_tag,
                team_logo_url: top.team_logo_url || null,
                team_image_url: top.team_image_url || null,
                kills: Number(top.kills) || 0,
                matchKills: Number(top.kills) || 0,
                placement_rank: Number(top.placement_rank) || 1,
                matchPlacementPoints: Number(top.placement_points) || 0,
                matchTotalPoints:
                  (Number(top.placement_points) || 0) + (Number(top.kills) || 0) * kVal,
                totalPoints: Number(top.total_points) || 0,
                gameName: enrichedTourney?.game_name || 'BGMI',
                matchNumber: Number(enrichedTourney?.current_match_number) || 1,
                tournamentName: serializedTourney?.tournament_name || 'TOURNAMENT',
                top3Teams: sorted.slice(0, 3).map((t, i) => ({
                  team_id: t.id,
                  team_name: t.team_name,
                  team_tag: t.team_tag,
                  team_logo_url: t.team_logo_url || null,
                  team_image_url: t.team_image_url || null,
                  placement_rank: Number(t.placement_rank) || i + 1,
                  matchKills: Number(t.kills) || 0,
                  matchPlacementPoints: Number(t.placement_points) || 0,
                  matchTotalPoints:
                    (Number(t.placement_points) || 0) + (Number(t.kills) || 0) * kVal,
                })),
              };
            }
          }

          if (fallbackSnapshot) {
            if (roomState.controls.showOverallBoard) {
              roomState.controls.showOverallBoard = false;
              io.to(roomName).emit('overall_board_toggled', { showOverallBoard: false });
            }
            const gKey =
              action === 'show_victory'
                ? 'victory'
                : action === 'show_winner_stats'
                  ? 'winnerStats'
                  : 'top3Performance';
            const trigPayload = {
              ...fallbackSnapshot,
              eventId: `dir-${gKey}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            };
            roomState.lastDirectorGraphic = { graphicKey: gKey, payload: trigPayload };
            io.to(roomName).emit('director_graphic_triggered', {
              action,
              graphicKey: gKey,
              payload: trigPayload,
            });
          }
          return;
        }

        if (action === 'replay_current') {
          const fallbackGraphic = roomState.lastDirectorGraphic || (
            roomState.matchEnding?.winnerPayload
              ? { graphicKey: 'victory', payload: roomState.matchEnding.winnerPayload }
              : roomState.mapIntro
                ? { graphicKey: 'mapIntro', payload: roomState.mapIntro }
                : null
          );
          io.to(roomName).emit('director_graphic_triggered', {
            action: 'replay_current',
            fallbackGraphic,
          });
        }
      } catch (error) {
        logger.error('SOCKET_DIRECTOR_ACTION_ERROR', { message: error.message });
      }
    });

    socket.on('disconnect', () => {
      const sk = socket.data?.streamKey;
      if (sk) {
        const roomState = activeRoomStates.get(sk);
        if (roomState?.onlineOperators?.delete(socket.id)) {
          broadcastCrewPresence(io, sk);
        }
      }
    });
  });
}
