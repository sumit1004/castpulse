import { useState, useEffect, useRef, useCallback } from 'react';
import { resolveAssetUrl } from '../utils/mediaUrl';

export const PRESENTATION_STATES = {
  READY: 'READY',
  MAP_INTRO_PLAYING: 'MAP_INTRO_PLAYING',
  WAITING_FOR_HUD: 'WAITING_FOR_HUD',
  LIVE_HUD: 'LIVE_HUD',
  CLEAN_SCREEN: 'CLEAN_SCREEN',
  FINAL_ELIMINATION: 'FINAL_ELIMINATION',
  BLACK_TRANSITION: 'BLACK_TRANSITION',
  VICTORY_PLAYING: 'VICTORY_PLAYING',
  CHAMPIONSHIP_PLAYING: 'CHAMPIONSHIP_PLAYING',
  WINNER_STATS_PLAYING: 'WINNER_STATS_PLAYING',
  MATCH_ENDED_HIDDEN: 'MATCH_ENDED_HIDDEN',
};

const DEFAULT_ELIMINATION_DURATION_MS = 4000;
const DEFAULT_KILL_LEADER_DURATION_MS = 2500;
const DEFAULT_MAP_INTRO_DURATION_MS = 4500;
const DEFAULT_WINNER_STATS_DURATION_MS = 6000;
export const FINAL_ELIMINATION_DURATION_MS = 1000;
const MATCH_VICTORY_DURATION_MS = 4400;
const CHAMPION_RUSH_VICTORY_DURATION_MS = 5600;

function isHudVisiblePresentationState(stateName) {
  return stateName === PRESENTATION_STATES.READY || stateName === PRESENTATION_STATES.LIVE_HUD;
}

export function isCinematicPresentationState(stateName) {
  return (
    stateName === PRESENTATION_STATES.MAP_INTRO_PLAYING ||
    stateName === PRESENTATION_STATES.FINAL_ELIMINATION ||
    stateName === PRESENTATION_STATES.BLACK_TRANSITION ||
    stateName === PRESENTATION_STATES.VICTORY_PLAYING ||
    stateName === PRESENTATION_STATES.CHAMPIONSHIP_PLAYING ||
    stateName === PRESENTATION_STATES.WINNER_STATS_PLAYING
  );
}

function preloadImageWithTimeout(url, timeoutMs = 280) {
  if (!url || typeof window === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    img.onload = () => {
      clearTimeout(timer);
      finish();
    };
    img.onerror = () => {
      clearTimeout(timer);
      finish();
    };
    img.src = url;
  });
}

export function useBroadcastAnimationQueue(
  victoryAnimationEnabled = true,
  eliminationDurationMs = DEFAULT_ELIMINATION_DURATION_MS,
  killLeaderEnabled = true,
  killLeaderDurationMs = DEFAULT_KILL_LEADER_DURATION_MS,
  currentMatchNumber = null,
  {
    mapIntroEnabled = false,
    mapIntroDurationMs = DEFAULT_MAP_INTRO_DURATION_MS,
    winnerStatsEnabled = false,
    winnerStatsDurationMs = DEFAULT_WINNER_STATS_DURATION_MS,
    teamElimAnimEnabled = true,
  } = {}
) {
  const safeElimDuration = Math.max(
    2000,
    Math.min(10000, Number(eliminationDurationMs) || DEFAULT_ELIMINATION_DURATION_MS)
  );
  const safeKillLeaderDuration = Math.max(
    1500,
    Math.min(6000, Number(killLeaderDurationMs) || DEFAULT_KILL_LEADER_DURATION_MS)
  );
  const safeMapIntroDuration = Math.max(
    2000,
    Math.min(10000, Number(mapIntroDurationMs) || DEFAULT_MAP_INTRO_DURATION_MS)
  );
  const safeWinnerStatsDuration = Math.max(
    5500,
    Math.min(12000, Number(winnerStatsDurationMs) || DEFAULT_WINNER_STATS_DURATION_MS)
  );

  const [presentationState, setPresentationState] = useState(PRESENTATION_STATES.READY);
  const [activeMapIntro, setActiveMapIntro] = useState(null);
  const [mapIntroRemainingOverrideMs, setMapIntroRemainingOverrideMs] = useState(null);
  const [activeElimination, setActiveElimination] = useState(null);
  const [elimQueue, setElimQueue] = useState([]);
  const [activeKillLeader, setActiveKillLeader] = useState(null);
  const [pendingKillLeader, setPendingKillLeader] = useState(null);
  const [activeVictory, setActiveVictory] = useState(null);
  const [victoryRemainingOverrideMs, setVictoryRemainingOverrideMs] = useState(null);
  const [activeWinnerStats, setActiveWinnerStats] = useState(null);
  const [winnerStatsRemainingOverrideMs, setWinnerStatsRemainingOverrideMs] = useState(null);

  const victoryEnabledRef = useRef(Boolean(victoryAnimationEnabled));
  victoryEnabledRef.current = Boolean(victoryAnimationEnabled);
  const killLeaderEnabledRef = useRef(Boolean(killLeaderEnabled));
  killLeaderEnabledRef.current = Boolean(killLeaderEnabled);
  const mapIntroEnabledRef = useRef(Boolean(mapIntroEnabled));
  mapIntroEnabledRef.current = Boolean(mapIntroEnabled);
  const winnerStatsEnabledRef = useRef(Boolean(winnerStatsEnabled));
  winnerStatsEnabledRef.current = Boolean(winnerStatsEnabled);
  const teamElimEnabledRef = useRef(Boolean(teamElimAnimEnabled));
  teamElimEnabledRef.current = Boolean(teamElimAnimEnabled);
  const matchNumberRef = useRef(currentMatchNumber ? Number(currentMatchNumber) : null);
  matchNumberRef.current = currentMatchNumber ? Number(currentMatchNumber) : null;

  const seenEventIdsRef = useRef(new Set());
  const latestKillLeaderSeqRef = useRef({ matchNumber: null, seq: 0 });
  const activeElimRef = useRef(activeElimination);
  activeElimRef.current = activeElimination;
  const elimQueueRef = useRef(elimQueue);
  elimQueueRef.current = elimQueue;
  const stateRef = useRef(presentationState);
  stateRef.current = presentationState;
  const pendingVictoryRef = useRef(null);
  const pendingWinnerStatsRef = useRef(null);
  const awaitingFinalElimTimerRef = useRef(false);

  const startVictoryOrStatsOrEnd = useCallback(
    (winnerPayload, overrideVictoryMs = null, overrideStatsMs = null) => {
      pendingVictoryRef.current = null;
      setElimQueue([]);
      setActiveElimination(null);
      setPendingKillLeader(null);
      setActiveKillLeader(null);
      setActiveMapIntro(null);
      setMapIntroRemainingOverrideMs(null);

      if (!winnerPayload) {
        pendingWinnerStatsRef.current = null;
        setActiveVictory(null);
        setActiveWinnerStats(null);
        setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
        return;
      }

      if (victoryEnabledRef.current) {
        pendingWinnerStatsRef.current = winnerStatsEnabledRef.current ? winnerPayload : null;
        setWinnerStatsRemainingOverrideMs(overrideStatsMs);
        setVictoryRemainingOverrideMs(overrideVictoryMs);
        setActiveWinnerStats(null);
        setActiveVictory(winnerPayload);
        setPresentationState(
          winnerPayload.isTournamentChampion
            ? PRESENTATION_STATES.CHAMPIONSHIP_PLAYING
            : PRESENTATION_STATES.VICTORY_PLAYING
        );
        return;
      }

      setActiveVictory(null);
      setVictoryRemainingOverrideMs(null);
      pendingWinnerStatsRef.current = null;

      if (winnerStatsEnabledRef.current) {
        setWinnerStatsRemainingOverrideMs(overrideStatsMs);
        setActiveWinnerStats(winnerPayload);
        setPresentationState(PRESENTATION_STATES.WINNER_STATS_PLAYING);
      } else {
        setActiveWinnerStats(null);
        setWinnerStatsRemainingOverrideMs(null);
        setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
      }
    },
    []
  );

  // Toggle Victory OFF mid-victory -> advance cleanly to Winner Stats (if enabled) or MATCH_ENDED_HIDDEN
  useEffect(() => {
    if (!victoryAnimationEnabled) {
      pendingVictoryRef.current = null;
      if (
        stateRef.current === PRESENTATION_STATES.VICTORY_PLAYING ||
        stateRef.current === PRESENTATION_STATES.CHAMPIONSHIP_PLAYING ||
        stateRef.current === PRESENTATION_STATES.BLACK_TRANSITION
      ) {
        const statsTarget = pendingWinnerStatsRef.current;
        pendingWinnerStatsRef.current = null;
        setActiveVictory(null);
        setVictoryRemainingOverrideMs(null);
        if (winnerStatsEnabledRef.current && statsTarget) {
          setActiveWinnerStats(statsTarget);
          setPresentationState(PRESENTATION_STATES.WINNER_STATS_PLAYING);
        } else {
          setActiveWinnerStats(null);
          setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
        }
      }
    }
  }, [victoryAnimationEnabled]);

  // Toggle Winner Statistics OFF mid-stats -> exit cleanly into MATCH_ENDED_HIDDEN
  useEffect(() => {
    if (!winnerStatsEnabled) {
      pendingWinnerStatsRef.current = null;
      if (stateRef.current === PRESENTATION_STATES.WINNER_STATS_PLAYING) {
        setActiveWinnerStats(null);
        setWinnerStatsRemainingOverrideMs(null);
        setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
      }
    }
  }, [winnerStatsEnabled]);

  // Toggle New Kill Leader OFF -> clear pending/active kill leader banners immediately
  useEffect(() => {
    if (!killLeaderEnabled) {
      setPendingKillLeader(null);
      setActiveKillLeader(null);
    }
  }, [killLeaderEnabled]);

  // Toggle Team Elimination Animation OFF -> clear non-final queued elim banners immediately
  useEffect(() => {
    if (!teamElimAnimEnabled) {
      setElimQueue((prev) => prev.filter((e) => Boolean(e.isFinalElimination)));
      setActiveElimination((curr) => (curr && !curr.isFinalElimination ? null : curr));
    }
  }, [teamElimAnimEnabled]);

  // Match number changed -> drop stale queued state from previous match
  useEffect(() => {
    if (!currentMatchNumber) return;
    const mNum = Number(currentMatchNumber);
    if (latestKillLeaderSeqRef.current.matchNumber !== null && latestKillLeaderSeqRef.current.matchNumber !== mNum) {
      latestKillLeaderSeqRef.current = { matchNumber: mNum, seq: 0 };
      setPendingKillLeader(null);
      setActiveKillLeader(null);
      setActiveMapIntro(null);
      setMapIntroRemainingOverrideMs(null);
    }
  }, [currentMatchNumber]);

  // Active Map Intro timer -> transitions strictly to WAITING_FOR_HUD (ordinary HUD stays hidden!)
  useEffect(() => {
    if (!activeMapIntro || presentationState !== PRESENTATION_STATES.MAP_INTRO_PLAYING) {
      return;
    }

    const baseDur = Math.max(
      2000,
      Math.min(10000, Number(activeMapIntro.durationMs) || safeMapIntroDuration)
    );
    const dur =
      Number.isFinite(mapIntroRemainingOverrideMs) && mapIntroRemainingOverrideMs > 0
        ? mapIntroRemainingOverrideMs
        : baseDur;

    const timer = setTimeout(() => {
      setActiveMapIntro(null);
      setMapIntroRemainingOverrideMs(null);
      setPresentationState(PRESENTATION_STATES.WAITING_FOR_HUD);
    }, dur);

    return () => clearTimeout(timer);
  }, [activeMapIntro, presentationState, safeMapIntroDuration, mapIntroRemainingOverrideMs]);

  // Active elimination timer: strictly 1000ms for FINAL_ELIMINATION, safeElimDuration otherwise
  useEffect(() => {
    if (!activeElimination) return;

    const isFinal =
      presentationState === PRESENTATION_STATES.FINAL_ELIMINATION ||
      Boolean(activeElimination.isFinalElimination);
    const duration = isFinal ? FINAL_ELIMINATION_DURATION_MS : safeElimDuration;

    const timer = setTimeout(() => {
      setActiveElimination(null);
      awaitingFinalElimTimerRef.current = false;

      if (isFinal) {
        if (pendingVictoryRef.current) {
          startVictoryOrStatsOrEnd(pendingVictoryRef.current);
        } else {
          setElimQueue([]);
          setPendingKillLeader(null);
          setActiveKillLeader(null);
          if (victoryEnabledRef.current) {
            setPresentationState(PRESENTATION_STATES.BLACK_TRANSITION);
          } else {
            setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
          }
        }
      }
    }, duration);

    return () => clearTimeout(timer);
  }, [activeElimination, presentationState, safeElimDuration, startVictoryOrStatsOrEnd]);

  // Active New Kill Leader timer (~2.5s default)
  useEffect(() => {
    if (!activeKillLeader) return;

    const timer = setTimeout(() => {
      setActiveKillLeader(null);
    }, safeKillLeaderDuration);

    return () => clearTimeout(timer);
  }, [activeKillLeader, safeKillLeaderDuration]);

  // Coordinated Priority Queue Scheduler during live gameplay (READY / LIVE_HUD):
  useEffect(() => {
    if (!isHudVisiblePresentationState(presentationState)) {
      return;
    }

    if (elimQueue.length > 0) {
      if (activeElimination || activeKillLeader) return;
      const [nextElim, ...rest] = elimQueue;
      setElimQueue(rest);
      if (nextElim.isFinalElimination) {
        setPendingKillLeader(null);
        setActiveKillLeader(null);
        setPresentationState(PRESENTATION_STATES.FINAL_ELIMINATION);
      }
      setActiveElimination(nextElim);
      return;
    }

    if (
      pendingKillLeader &&
      !activeElimination &&
      !activeKillLeader &&
      killLeaderEnabledRef.current
    ) {
      setActiveKillLeader(pendingKillLeader);
      setPendingKillLeader(null);
    }
  }, [activeElimination, activeKillLeader, elimQueue, pendingKillLeader, presentationState]);

  // Victory / Championship playback timer -> transitions to WINNER_STATS_PLAYING (if enabled) or MATCH_ENDED_HIDDEN
  useEffect(() => {
    if (
      !activeVictory ||
      (presentationState !== PRESENTATION_STATES.VICTORY_PLAYING &&
        presentationState !== PRESENTATION_STATES.CHAMPIONSHIP_PLAYING)
    ) {
      return;
    }

    const baseDur = activeVictory.isTournamentChampion
      ? CHAMPION_RUSH_VICTORY_DURATION_MS
      : MATCH_VICTORY_DURATION_MS;
    const duration =
      Number.isFinite(victoryRemainingOverrideMs) && victoryRemainingOverrideMs > 0
        ? victoryRemainingOverrideMs
        : baseDur;

    const timer = setTimeout(() => {
      const winnerForStats = pendingWinnerStatsRef.current || activeVictory;
      pendingWinnerStatsRef.current = null;
      setActiveVictory(null);
      setVictoryRemainingOverrideMs(null);

      if (winnerStatsEnabledRef.current && winnerForStats) {
        setActiveWinnerStats(winnerForStats);
        setPresentationState(PRESENTATION_STATES.WINNER_STATS_PLAYING);
      } else {
        setActiveWinnerStats(null);
        setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
      }
    }, duration);

    return () => clearTimeout(timer);
  }, [activeVictory, presentationState, victoryRemainingOverrideMs]);

  // Winner Team Statistics playback timer -> finishes into transparent MATCH_ENDED_HIDDEN
  useEffect(() => {
    if (!activeWinnerStats || presentationState !== PRESENTATION_STATES.WINNER_STATS_PLAYING) {
      return;
    }

    const duration =
      Number.isFinite(winnerStatsRemainingOverrideMs) && winnerStatsRemainingOverrideMs > 0
        ? winnerStatsRemainingOverrideMs
        : safeWinnerStatsDuration;

    const timer = setTimeout(() => {
      setActiveWinnerStats(null);
      setWinnerStatsRemainingOverrideMs(null);
      setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
    }, duration);

    return () => clearTimeout(timer);
  }, [activeWinnerStats, presentationState, safeWinnerStatsDuration, winnerStatsRemainingOverrideMs]);

  const enqueueMapIntro = useCallback((payload) => {
    if (!payload) return;
    const eventId = payload.eventId || null;
    if (eventId && seenEventIdsRef.current.has(eventId)) return;
    if (
      payload.matchNumber &&
      matchNumberRef.current &&
      Number(payload.matchNumber) !== matchNumberRef.current
    ) {
      return;
    }

    if (eventId) {
      seenEventIdsRef.current.add(eventId);
    }

    awaitingFinalElimTimerRef.current = false;
    pendingVictoryRef.current = null;
    pendingWinnerStatsRef.current = null;
    setElimQueue([]);
    setActiveElimination(null);
    setPendingKillLeader(null);
    setActiveKillLeader(null);
    setActiveVictory(null);
    setActiveWinnerStats(null);

    const remaining =
      Number.isFinite(payload.remainingMs) && payload.remainingMs > 0 ? payload.remainingMs : null;

    if (payload.mapImageUrl) {
      preloadImageWithTimeout(payload.mapImageUrl, 240);
    }
    if (payload.orgLogoUrl) {
      preloadImageWithTimeout(resolveAssetUrl(payload.orgLogoUrl), 200);
    }

    setMapIntroRemainingOverrideMs(remaining);
    setActiveMapIntro(payload);
    setPresentationState(PRESENTATION_STATES.MAP_INTRO_PLAYING);
  }, []);

  const enqueueElimination = useCallback((data) => {
    if (!data?.team) return;
    if (!teamElimEnabledRef.current) return;

    const team = data.team;
    const teamId = Number(team.id || team.team_id);
    const eventId = data.eventId || null;
    const isFinalElim = Boolean(data.isFinalElimination);

    if (
      data.matchNumber &&
      matchNumberRef.current &&
      Number(data.matchNumber) !== matchNumberRef.current
    ) {
      return;
    }
    if (eventId && seenEventIdsRef.current.has(eventId)) return;
    if (!isFinalElim && activeElimRef.current?.teamId === teamId) return;
    if (!isFinalElim && elimQueueRef.current.some((item) => item.teamId === teamId)) return;

    if (!isFinalElim && !isHudVisiblePresentationState(stateRef.current)) {
      return;
    }

    if (eventId) {
      seenEventIdsRef.current.add(eventId);
      if (seenEventIdsRef.current.size > 200) {
        const first = seenEventIdsRef.current.values().next().value;
        seenEventIdsRef.current.delete(first);
      }
    }

    const normalized = {
      eventId: eventId || `elim-${teamId}-${Date.now()}`,
      teamId,
      teamName: team.team_name,
      teamTag: team.team_tag,
      teamLogoUrl: team.team_logo_url || null,
      teamImageUrl: team.team_image_url || null,
      kills: Number(team.kills) || 0,
      rank: data.placementRank || team.placement_rank || team.rank || 0,
      isFinalElimination: isFinalElim,
      matchNumber: data.matchNumber || null,
    };

    const imgUrl = normalized.teamImageUrl ? resolveAssetUrl(normalized.teamImageUrl) : null;
    const logoUrl = normalized.teamLogoUrl ? resolveAssetUrl(normalized.teamLogoUrl) : null;

    if (isFinalElim) {
      awaitingFinalElimTimerRef.current = true;
      setElimQueue([]);
      setPendingKillLeader(null);
      setActiveKillLeader(null);
      setActiveMapIntro(null);
      setPresentationState(PRESENTATION_STATES.FINAL_ELIMINATION);
      setActiveElimination(normalized);
      if (imgUrl) preloadImageWithTimeout(imgUrl, 180);
      if (logoUrl) preloadImageWithTimeout(logoUrl, 180);
      return;
    }

    Promise.all([
      preloadImageWithTimeout(imgUrl, 280),
      preloadImageWithTimeout(logoUrl, 280),
    ]).then(() => {
      if (!isHudVisiblePresentationState(stateRef.current) || !teamElimEnabledRef.current) return;
      setElimQueue((prev) => {
        if (activeElimRef.current?.teamId === teamId) return prev;
        if (prev.some((item) => item.teamId === teamId)) return prev;
        return [...prev, normalized];
      });
    });
  }, []);

  const enqueueKillLeader = useCallback((data) => {
    if (!data || !killLeaderEnabledRef.current) return;
    if (!isHudVisiblePresentationState(stateRef.current)) return;

    const teamId = Number(data.teamId);
    if (!teamId) return;
    const matchNum = Number(data.matchNumber) || matchNumberRef.current || 1;
    if (matchNumberRef.current && matchNum !== matchNumberRef.current) return;

    const eventId = data.eventId || null;
    const eventSeq = Number(data.eventSeq) || 0;
    if (eventId && seenEventIdsRef.current.has(eventId)) return;

    if (
      latestKillLeaderSeqRef.current.matchNumber === matchNum &&
      eventSeq > 0 &&
      eventSeq <= latestKillLeaderSeqRef.current.seq
    ) {
      return;
    }

    if (eventId) {
      seenEventIdsRef.current.add(eventId);
      if (seenEventIdsRef.current.size > 200) {
        const first = seenEventIdsRef.current.values().next().value;
        seenEventIdsRef.current.delete(first);
      }
    }
    latestKillLeaderSeqRef.current = {
      matchNumber: matchNum,
      seq: Math.max(eventSeq, latestKillLeaderSeqRef.current.seq),
    };

    const normalized = {
      eventId: eventId || `kl-${matchNum}-${teamId}-${Date.now()}`,
      eventSeq,
      stateVersion: Number(data.stateVersion) || 1,
      matchNumber: matchNum,
      teamId,
      teamLogoUrl: data.teamLogoUrl || null,
    };

    const logoUrl = normalized.teamLogoUrl ? resolveAssetUrl(normalized.teamLogoUrl) : null;
    preloadImageWithTimeout(logoUrl, 240).then(() => {
      if (!isHudVisiblePresentationState(stateRef.current) || !killLeaderEnabledRef.current) return;
      if (
        eventSeq > 0 &&
        latestKillLeaderSeqRef.current.matchNumber === matchNum &&
        eventSeq < latestKillLeaderSeqRef.current.seq
      ) {
        return;
      }
      setPendingKillLeader(normalized);
    });
  }, []);

  const cancelKillLeader = useCallback((data) => {
    if (!data?.demotedTeamId) return;
    const demotedId = Number(data.demotedTeamId);
    const matchNum = Number(data.matchNumber) || matchNumberRef.current || 1;

    setPendingKillLeader((curr) =>
      curr && Number(curr.teamId) === demotedId && Number(curr.matchNumber) === matchNum ? null : curr
    );
    setActiveKillLeader((curr) =>
      curr && Number(curr.teamId) === demotedId && Number(curr.matchNumber) === matchNum ? null : curr
    );
  }, []);

  const enqueueVictory = useCallback(
    (winnerPayload) => {
      if (!winnerPayload) return;

      const eventId = winnerPayload.eventId || null;
      if (eventId && seenEventIdsRef.current.has(eventId)) return;
      if (eventId) {
        seenEventIdsRef.current.add(eventId);
      }

      setPendingKillLeader(null);
      setActiveKillLeader(null);
      setActiveMapIntro(null);
      setMapIntroRemainingOverrideMs(null);

      // Preload winning team & Top 3 team assets smoothly during final elim/victory
      if (winnerPayload.team_image_url) {
        preloadImageWithTimeout(resolveAssetUrl(winnerPayload.team_image_url), 260);
      }
      if (winnerPayload.team_logo_url) {
        preloadImageWithTimeout(resolveAssetUrl(winnerPayload.team_logo_url), 240);
      }
      if (Array.isArray(winnerPayload.top3Teams)) {
        for (const pTeam of winnerPayload.top3Teams) {
          if (pTeam?.team_image_url) preloadImageWithTimeout(resolveAssetUrl(pTeam.team_image_url), 260);
          if (pTeam?.team_logo_url) preloadImageWithTimeout(resolveAssetUrl(pTeam.team_logo_url), 240);
        }
      }

      if (
        stateRef.current === PRESENTATION_STATES.FINAL_ELIMINATION ||
        awaitingFinalElimTimerRef.current
      ) {
        pendingVictoryRef.current = winnerPayload;
        return;
      }

      startVictoryOrStatsOrEnd(winnerPayload);
    },
    [startVictoryOrStatsOrEnd]
  );

  const syncPresentationFromServer = useCallback(
    (presentationMeta, matchEnding, mapIntroSync, controls) => {
      // 1. Sync active Map Introduction if currently playing with remaining time
      if (mapIntroSync && Number(mapIntroSync.remainingMs) > 250) {
        enqueueMapIntro(mapIntroSync);
        return;
      }

      // 2. Sync active post-match sequence (Victory or Winner Stats)
      if (matchEnding) {
        const eventId = matchEnding.winnerPayload?.eventId;
        if (eventId) seenEventIdsRef.current.add(eventId);

        setPendingKillLeader(null);
        setActiveKillLeader(null);
        setActiveMapIntro(null);

        const remainingStats = Number(matchEnding.remainingStatsMs) || 0;
        const remainingVictory = Number(matchEnding.remainingVictoryMs) || 0;

        if (matchEnding.completed || (remainingStats <= 200 && remainingVictory <= 200)) {
          pendingVictoryRef.current = null;
          pendingWinnerStatsRef.current = null;
          awaitingFinalElimTimerRef.current = false;
          setElimQueue([]);
          setActiveElimination(null);
          setActiveVictory(null);
          setActiveWinnerStats(null);
          setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
          return;
        }

        if (matchEnding.victoryEnabled && remainingVictory > 200 && matchEnding.winnerPayload && victoryEnabledRef.current) {
          const statsDurAfterVictory =
            matchEnding.winnerStatsEnabled && matchEnding.winnerStatsDurationMs
              ? matchEnding.winnerStatsDurationMs
              : null;
          startVictoryOrStatsOrEnd(matchEnding.winnerPayload, remainingVictory, statsDurAfterVictory);
          return;
        }

        if (matchEnding.winnerStatsEnabled && remainingStats > 200 && matchEnding.winnerPayload && winnerStatsEnabledRef.current) {
          pendingVictoryRef.current = null;
          pendingWinnerStatsRef.current = null;
          setActiveVictory(null);
          setVictoryRemainingOverrideMs(null);
          setWinnerStatsRemainingOverrideMs(remainingStats);
          setActiveWinnerStats(matchEnding.winnerPayload);
          setPresentationState(PRESENTATION_STATES.WINNER_STATS_PLAYING);
          return;
        }

        setActiveVictory(null);
        setActiveWinnerStats(null);
        setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
        return;
      }

      // 3. Reconcile stationary states (READY, WAITING_FOR_HUD, LIVE_HUD, CLEAN_SCREEN, MATCH_ENDED_HIDDEN)
      const pState = presentationMeta?.state;
      if (pState && PRESENTATION_STATES[pState]) {
        if (pState === PRESENTATION_STATES.WAITING_FOR_HUD || pState === PRESENTATION_STATES.CLEAN_SCREEN) {
          setActiveMapIntro(null);
          setActiveVictory(null);
          setActiveWinnerStats(null);
          setPresentationState(pState);
        } else if (pState === PRESENTATION_STATES.LIVE_HUD || pState === PRESENTATION_STATES.READY) {
          if (!controls?.hideAll) {
            setPresentationState(pState);
          }
        } else if (pState === PRESENTATION_STATES.MATCH_ENDED_HIDDEN) {
          setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
        }
      }
    },
    [enqueueMapIntro, startVictoryOrStatsOrEnd]
  );

  const applyServerPresentationState = useCallback((pStateObj) => {
    const nextState = pStateObj?.state;
    if (!nextState || !PRESENTATION_STATES[nextState]) return;
    if (nextState === PRESENTATION_STATES.WAITING_FOR_HUD) {
      setActiveMapIntro(null);
      setMapIntroRemainingOverrideMs(null);
      setPresentationState(PRESENTATION_STATES.WAITING_FOR_HUD);
    } else if (nextState === PRESENTATION_STATES.CLEAN_SCREEN) {
      awaitingFinalElimTimerRef.current = false;
      pendingVictoryRef.current = null;
      pendingWinnerStatsRef.current = null;
      setActiveMapIntro(null);
      setMapIntroRemainingOverrideMs(null);
      setElimQueue([]);
      setActiveElimination(null);
      setPendingKillLeader(null);
      setActiveKillLeader(null);
      setActiveVictory(null);
      setActiveWinnerStats(null);
      setPresentationState(PRESENTATION_STATES.CLEAN_SCREEN);
    } else if (nextState === PRESENTATION_STATES.LIVE_HUD || nextState === PRESENTATION_STATES.READY) {
      setPresentationState(nextState);
    } else if (nextState === PRESENTATION_STATES.MATCH_ENDED_HIDDEN) {
      setActiveVictory(null);
      setActiveWinnerStats(null);
      setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
    }
  }, []);

  const clearAllAnimations = useCallback((reason = null) => {
    awaitingFinalElimTimerRef.current = false;
    pendingVictoryRef.current = null;
    pendingWinnerStatsRef.current = null;
    setActiveMapIntro(null);
    setMapIntroRemainingOverrideMs(null);
    setElimQueue([]);
    setActiveElimination(null);
    setPendingKillLeader(null);
    setActiveKillLeader(null);
    setActiveVictory(null);
    setVictoryRemainingOverrideMs(null);
    setActiveWinnerStats(null);
    setWinnerStatsRemainingOverrideMs(null);
    if (reason === 'next_match' || reason === 'points_reset' || reason === 'reopen') {
      seenEventIdsRef.current.clear();
      latestKillLeaderSeqRef.current = { matchNumber: matchNumberRef.current, seq: 0 };
      setPresentationState(PRESENTATION_STATES.READY);
    } else if (reason === 'clean_screen') {
      setPresentationState(PRESENTATION_STATES.CLEAN_SCREEN);
    } else if (reason === 'start_match') {
      setPresentationState(PRESENTATION_STATES.WAITING_FOR_HUD);
    } else {
      seenEventIdsRef.current.clear();
      latestKillLeaderSeqRef.current = { matchNumber: matchNumberRef.current, seq: 0 };
      setPresentationState(PRESENTATION_STATES.READY);
    }
  }, []);

  const showBlackBackdrop =
    presentationState === PRESENTATION_STATES.BLACK_TRANSITION ||
    presentationState === PRESENTATION_STATES.VICTORY_PLAYING ||
    presentationState === PRESENTATION_STATES.CHAMPIONSHIP_PLAYING;

  const isVictoryPlaying =
    presentationState === PRESENTATION_STATES.VICTORY_PLAYING ||
    presentationState === PRESENTATION_STATES.CHAMPIONSHIP_PLAYING;

  const hideOrdinaryHud =
    presentationState === PRESENTATION_STATES.MAP_INTRO_PLAYING ||
    presentationState === PRESENTATION_STATES.WAITING_FOR_HUD ||
    presentationState === PRESENTATION_STATES.CLEAN_SCREEN ||
    presentationState === PRESENTATION_STATES.BLACK_TRANSITION ||
    presentationState === PRESENTATION_STATES.VICTORY_PLAYING ||
    presentationState === PRESENTATION_STATES.CHAMPIONSHIP_PLAYING ||
    presentationState === PRESENTATION_STATES.WINNER_STATS_PLAYING ||
    presentationState === PRESENTATION_STATES.MATCH_ENDED_HIDDEN;

  return {
    presentationState,
    activeMapIntro,
    activeElimination,
    activeKillLeader,
    pendingKillLeader,
    activeVictory,
    activeWinnerStats,
    isVictoryPlaying,
    showBlackBackdrop,
    hideOrdinaryHud,
    enqueueMapIntro,
    enqueueElimination,
    enqueueKillLeader,
    cancelKillLeader,
    enqueueVictory,
    syncPresentationFromServer,
    applyServerPresentationState,
    clearAllAnimations,
  };
}
