import { useState, useEffect, useRef, useCallback } from 'react';
import { resolveAssetUrl } from '../utils/mediaUrl';

export const PRESENTATION_STATES = {
  LIVE: 'LIVE',
  FINAL_ELIMINATION: 'FINAL_ELIMINATION',
  BLACK_TRANSITION: 'BLACK_TRANSITION',
  VICTORY_PLAYING: 'VICTORY_PLAYING',
  CHAMPIONSHIP_PLAYING: 'CHAMPIONSHIP_PLAYING',
  MATCH_ENDED_HIDDEN: 'MATCH_ENDED_HIDDEN',
};

const DEFAULT_ELIMINATION_DURATION_MS = 4000;
const DEFAULT_KILL_LEADER_DURATION_MS = 2500;
export const FINAL_ELIMINATION_DURATION_MS = 1000;
const MATCH_VICTORY_DURATION_MS = 4400;
const CHAMPION_RUSH_VICTORY_DURATION_MS = 5600;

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
  currentMatchNumber = null
) {
  const safeElimDuration = Math.max(
    2000,
    Math.min(10000, Number(eliminationDurationMs) || DEFAULT_ELIMINATION_DURATION_MS)
  );
  const safeKillLeaderDuration = Math.max(
    1500,
    Math.min(6000, Number(killLeaderDurationMs) || DEFAULT_KILL_LEADER_DURATION_MS)
  );

  const [presentationState, setPresentationState] = useState(PRESENTATION_STATES.LIVE);
  const [activeElimination, setActiveElimination] = useState(null);
  const [elimQueue, setElimQueue] = useState([]);
  const [activeKillLeader, setActiveKillLeader] = useState(null);
  const [pendingKillLeader, setPendingKillLeader] = useState(null);
  const [activeVictory, setActiveVictory] = useState(null);
  const [victoryRemainingOverrideMs, setVictoryRemainingOverrideMs] = useState(null);

  const victoryEnabledRef = useRef(Boolean(victoryAnimationEnabled));
  victoryEnabledRef.current = Boolean(victoryAnimationEnabled);
  const killLeaderEnabledRef = useRef(Boolean(killLeaderEnabled));
  killLeaderEnabledRef.current = Boolean(killLeaderEnabled);
  const matchNumberRef = useRef(currentMatchNumber ? Number(currentMatchNumber) : null);
  matchNumberRef.current = currentMatchNumber ? Number(currentMatchNumber) : null;

  const seenEventIdsRef = useRef(new Set());
  const latestKillLeaderSeqRef = useRef({ matchNumber: null, seq: 0 });
  const activeElimRef = useRef(activeElimination);
  activeElimRef.current = activeElimination;
  const elimQueueRef = useRef(elimQueue);
  elimQueueRef.current = elimQueue;
  const activeKillLeaderRef = useRef(activeKillLeader);
  activeKillLeaderRef.current = activeKillLeader;
  const stateRef = useRef(presentationState);
  stateRef.current = presentationState;
  const pendingVictoryRef = useRef(null);
  const awaitingFinalElimTimerRef = useRef(false);

  const startVictoryOrEnd = useCallback((winnerPayload, overrideDurationMs = null) => {
    pendingVictoryRef.current = null;
    setElimQueue([]);
    setActiveElimination(null);
    setPendingKillLeader(null);
    setActiveKillLeader(null);

    if (!victoryEnabledRef.current || !winnerPayload) {
      setActiveVictory(null);
      setVictoryRemainingOverrideMs(null);
      setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
      return;
    }

    setVictoryRemainingOverrideMs(overrideDurationMs);
    setActiveVictory(winnerPayload);
    setPresentationState(
      winnerPayload.isTournamentChampion
        ? PRESENTATION_STATES.CHAMPIONSHIP_PLAYING
        : PRESENTATION_STATES.VICTORY_PLAYING
    );
  }, []);

  // Toggle Victory OFF mid-victory -> cancel victory immediately without leaving blackout stuck
  useEffect(() => {
    if (!victoryAnimationEnabled) {
      pendingVictoryRef.current = null;
      if (
        stateRef.current === PRESENTATION_STATES.VICTORY_PLAYING ||
        stateRef.current === PRESENTATION_STATES.CHAMPIONSHIP_PLAYING ||
        stateRef.current === PRESENTATION_STATES.BLACK_TRANSITION
      ) {
        setActiveVictory(null);
        setVictoryRemainingOverrideMs(null);
        setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
      }
    }
  }, [victoryAnimationEnabled]);

  // Toggle New Kill Leader OFF -> clear pending/active kill leader banners immediately (do not replay stale changes)
  useEffect(() => {
    if (!killLeaderEnabled) {
      setPendingKillLeader(null);
      setActiveKillLeader(null);
    }
  }, [killLeaderEnabled]);

  // Match number changed -> drop stale queued kill leader state from previous match
  useEffect(() => {
    if (!currentMatchNumber) return;
    const mNum = Number(currentMatchNumber);
    if (latestKillLeaderSeqRef.current.matchNumber !== null && latestKillLeaderSeqRef.current.matchNumber !== mNum) {
      latestKillLeaderSeqRef.current = { matchNumber: mNum, seq: 0 };
      setPendingKillLeader(null);
      setActiveKillLeader(null);
    }
  }, [currentMatchNumber]);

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
          startVictoryOrEnd(pendingVictoryRef.current);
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
  }, [activeElimination, presentationState, safeElimDuration, startVictoryOrEnd]);

  // Active New Kill Leader timer (~2.5s default)
  useEffect(() => {
    if (!activeKillLeader) return;

    const timer = setTimeout(() => {
      setActiveKillLeader(null);
    }, safeKillLeaderDuration);

    return () => clearTimeout(timer);
  }, [activeKillLeader, safeKillLeaderDuration]);

  // Coordinated Priority Queue Scheduler:
  // 1. Victory / Final Elimination -> 2. Normal Team Elimination (priority over Kill Leader) -> 3. Latest New Kill Leader
  useEffect(() => {
    if (presentationState !== PRESENTATION_STATES.LIVE) {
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

  // Victory / Championship playback timer -> finishes into MATCH_ENDED_HIDDEN (transparent OBS, HUD hidden)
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
      setActiveVictory(null);
      setVictoryRemainingOverrideMs(null);
      setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
    }, duration);

    return () => clearTimeout(timer);
  }, [activeVictory, presentationState, victoryRemainingOverrideMs]);

  const enqueueElimination = useCallback((data) => {
    if (!data?.team) return;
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

    if (!isFinalElim && stateRef.current !== PRESENTATION_STATES.LIVE) {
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
      // Final match-ending event preempts all queued/active kill leader notifications immediately
      awaitingFinalElimTimerRef.current = true;
      setElimQueue([]);
      setPendingKillLeader(null);
      setActiveKillLeader(null);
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
      if (stateRef.current !== PRESENTATION_STATES.LIVE) return;
      setElimQueue((prev) => {
        if (activeElimRef.current?.teamId === teamId) return prev;
        if (prev.some((item) => item.teamId === teamId)) return prev;
        return [...prev, normalized];
      });
    });
  }, []);

  const enqueueKillLeader = useCallback((data) => {
    if (!data || !killLeaderEnabledRef.current) return;
    if (stateRef.current !== PRESENTATION_STATES.LIVE) return;

    const teamId = Number(data.teamId);
    if (!teamId) return;
    const matchNum = Number(data.matchNumber) || matchNumberRef.current || 1;
    if (matchNumberRef.current && matchNum !== matchNumberRef.current) return;

    const eventId = data.eventId || null;
    const eventSeq = Number(data.eventSeq) || 0;
    if (eventId && seenEventIdsRef.current.has(eventId)) return;

    // Discard out-of-order / duplicate Socket.IO leadership events cleanly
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
    latestKillLeaderSeqRef.current = { matchNumber: matchNum, seq: Math.max(eventSeq, latestKillLeaderSeqRef.current.seq) };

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
      if (stateRef.current !== PRESENTATION_STATES.LIVE || !killLeaderEnabledRef.current) return;
      // Ignore if an even newer kill leader superseded this one while preloading
      if (
        eventSeq > 0 &&
        latestKillLeaderSeqRef.current.matchNumber === matchNum &&
        eventSeq < latestKillLeaderSeqRef.current.seq
      ) {
        return;
      }
      // Single latest-wins slot: replaces any stale pending unshown kill leader immediately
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

      if (
        stateRef.current === PRESENTATION_STATES.FINAL_ELIMINATION ||
        awaitingFinalElimTimerRef.current
      ) {
        pendingVictoryRef.current = winnerPayload;
        return;
      }

      startVictoryOrEnd(winnerPayload);
    },
    [startVictoryOrEnd]
  );

  const syncMatchEndingFromServer = useCallback(
    (matchEnding, controls) => {
      if (!matchEnding) {
        if (
          controls?.hideAll &&
          stateRef.current === PRESENTATION_STATES.LIVE
        ) {
          return;
        }
        return;
      }

      const eventId = matchEnding.winnerPayload?.eventId;
      if (eventId) seenEventIdsRef.current.add(eventId);

      setPendingKillLeader(null);
      setActiveKillLeader(null);

      const remainingVictory = Number(matchEnding.remainingVictoryMs) || 0;
      if (matchEnding.completed || controls?.hideAll || remainingVictory <= 200) {
        pendingVictoryRef.current = null;
        awaitingFinalElimTimerRef.current = false;
        setElimQueue([]);
        setActiveElimination(null);
        setActiveVictory(null);
        setVictoryRemainingOverrideMs(null);
        setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
        return;
      }

      if (matchEnding.victoryEnabled && matchEnding.winnerPayload && victoryEnabledRef.current) {
        startVictoryOrEnd(matchEnding.winnerPayload, remainingVictory);
      } else {
        setActiveVictory(null);
        setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
      }
    },
    [startVictoryOrEnd]
  );

  const clearAllAnimations = useCallback(() => {
    awaitingFinalElimTimerRef.current = false;
    pendingVictoryRef.current = null;
    setElimQueue([]);
    setActiveElimination(null);
    setPendingKillLeader(null);
    setActiveKillLeader(null);
    setActiveVictory(null);
    setVictoryRemainingOverrideMs(null);
    seenEventIdsRef.current.clear();
    latestKillLeaderSeqRef.current = { matchNumber: matchNumberRef.current, seq: 0 };
    setPresentationState(PRESENTATION_STATES.LIVE);
  }, []);

  const showBlackBackdrop =
    presentationState === PRESENTATION_STATES.BLACK_TRANSITION ||
    presentationState === PRESENTATION_STATES.VICTORY_PLAYING ||
    presentationState === PRESENTATION_STATES.CHAMPIONSHIP_PLAYING;

  const isVictoryPlaying =
    presentationState === PRESENTATION_STATES.VICTORY_PLAYING ||
    presentationState === PRESENTATION_STATES.CHAMPIONSHIP_PLAYING;

  const hideOrdinaryHud =
    presentationState === PRESENTATION_STATES.BLACK_TRANSITION ||
    presentationState === PRESENTATION_STATES.VICTORY_PLAYING ||
    presentationState === PRESENTATION_STATES.CHAMPIONSHIP_PLAYING ||
    presentationState === PRESENTATION_STATES.MATCH_ENDED_HIDDEN;

  return {
    presentationState,
    activeElimination,
    activeKillLeader,
    pendingKillLeader,
    activeVictory,
    isVictoryPlaying,
    showBlackBackdrop,
    hideOrdinaryHud,
    enqueueElimination,
    enqueueKillLeader,
    cancelKillLeader,
    enqueueVictory,
    syncMatchEndingFromServer,
    clearAllAnimations,
  };
}
