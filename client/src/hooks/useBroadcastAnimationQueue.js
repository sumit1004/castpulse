import { useState, useEffect, useRef, useCallback } from 'react';
import { resolveAssetUrl } from '../utils/mediaUrl';

export const PRESENTATION_STATES = {
  READY: 'READY',
  MAP_INTRO_PLAYING: 'MAP_INTRO_PLAYING',
  TEAM_LOGO_INTRO_PLAYING: 'TEAM_LOGO_INTRO_PLAYING',
  TEAM_IMAGE_INTRO_PLAYING: 'TEAM_IMAGE_INTRO_PLAYING',
  WAITING_FOR_HUD: 'WAITING_FOR_HUD',
  LIVE_HUD: 'LIVE_HUD',
  CLEAN_SCREEN: 'CLEAN_SCREEN',
  FINAL_ELIMINATION: 'FINAL_ELIMINATION',
  BLACK_TRANSITION: 'BLACK_TRANSITION',
  VICTORY_PLAYING: 'VICTORY_PLAYING',
  CHAMPIONSHIP_PLAYING: 'CHAMPIONSHIP_PLAYING',
  WINNER_STATS_PLAYING: 'WINNER_STATS_PLAYING',
  TOP3_PLAYING: 'TOP3_PLAYING',
  MATCH_ENDED_HIDDEN: 'MATCH_ENDED_HIDDEN',
};

const DEFAULT_ELIMINATION_DURATION_MS = 5000;
const DEFAULT_KILL_LEADER_DURATION_MS = 5000;
const DEFAULT_MAP_INTRO_DURATION_MS = 8000;
const DEFAULT_TEAM_LOGO_INTRO_DURATION_MS = 5000;
const DEFAULT_TEAM_IMAGE_PAGE_DURATION_MS = 5000;
const DEFAULT_WINNER_STATS_DURATION_MS = 12000;
const DEFAULT_TOP3_DURATION_MS = 12000;
export const FINAL_ELIMINATION_DURATION_MS = 1000;
const MATCH_VICTORY_DURATION_MS = 10000;
const CHAMPION_RUSH_VICTORY_DURATION_MS = 10000;

function isHudVisiblePresentationState(stateName) {
  return stateName === PRESENTATION_STATES.READY || stateName === PRESENTATION_STATES.LIVE_HUD;
}

export function isCinematicPresentationState(stateName) {
  return (
    stateName === PRESENTATION_STATES.MAP_INTRO_PLAYING ||
    stateName === PRESENTATION_STATES.TEAM_LOGO_INTRO_PLAYING ||
    stateName === PRESENTATION_STATES.TEAM_IMAGE_INTRO_PLAYING ||
    stateName === PRESENTATION_STATES.FINAL_ELIMINATION ||
    stateName === PRESENTATION_STATES.BLACK_TRANSITION ||
    stateName === PRESENTATION_STATES.VICTORY_PLAYING ||
    stateName === PRESENTATION_STATES.CHAMPIONSHIP_PLAYING ||
    stateName === PRESENTATION_STATES.WINNER_STATS_PLAYING ||
    stateName === PRESENTATION_STATES.TOP3_PLAYING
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
    graphicsTiming = null,
  } = {}
) {
  const safeElimDuration = Math.max(
    1000,
    Math.min(120000, Number(graphicsTiming?.teamElimination?.visibleDurationSec ? graphicsTiming.teamElimination.visibleDurationSec * 1000 : eliminationDurationMs) || DEFAULT_ELIMINATION_DURATION_MS)
  );
  const safeKillLeaderDuration = Math.max(
    1000,
    Math.min(120000, Number(graphicsTiming?.newKillLeader?.visibleDurationSec ? graphicsTiming.newKillLeader.visibleDurationSec * 1000 : killLeaderDurationMs) || DEFAULT_KILL_LEADER_DURATION_MS)
  );
  const safeMapIntroDuration = Math.max(
    2000,
    Math.min(120000, Number(graphicsTiming?.mapIntro?.visibleDurationSec ? graphicsTiming.mapIntro.visibleDurationSec * 1000 : mapIntroDurationMs) || DEFAULT_MAP_INTRO_DURATION_MS)
  );
  const safeVictoryDuration = Math.max(
    2000,
    Math.min(120000, Number(graphicsTiming?.victory?.visibleDurationSec ? graphicsTiming.victory.visibleDurationSec * 1000 : MATCH_VICTORY_DURATION_MS))
  );
  const safeWinnerStatsDuration = Math.max(
    2000,
    Math.min(120000, Number(graphicsTiming?.winnerStats?.visibleDurationSec ? graphicsTiming.winnerStats.visibleDurationSec * 1000 : winnerStatsDurationMs) || DEFAULT_WINNER_STATS_DURATION_MS)
  );
  const safeTop3Duration = Math.max(
    2000,
    Math.min(120000, Number(graphicsTiming?.top3Performance?.visibleDurationSec ? graphicsTiming.top3Performance.visibleDurationSec * 1000 : DEFAULT_TOP3_DURATION_MS))
  );
  const safeTeamLogoIntroDuration = Math.max(
    2000,
    Math.min(120000, Number(graphicsTiming?.teamLogoIntro?.visibleDurationSec ? graphicsTiming.teamLogoIntro.visibleDurationSec * 1000 : DEFAULT_TEAM_LOGO_INTRO_DURATION_MS))
  );
  const safeTeamImagePageDuration = Math.max(
    2000,
    Math.min(120000, Number(graphicsTiming?.teamImageIntro?.visibleDurationSec ? graphicsTiming.teamImageIntro.visibleDurationSec * 1000 : DEFAULT_TEAM_IMAGE_PAGE_DURATION_MS))
  );
  const graphicsTimingRef = useRef(graphicsTiming);
  graphicsTimingRef.current = graphicsTiming;

  const [presentationState, setPresentationState] = useState(PRESENTATION_STATES.READY);
  const [activeMapIntro, setActiveMapIntro] = useState(null);
  const [mapIntroRemainingOverrideMs, setMapIntroRemainingOverrideMs] = useState(null);
  const [activeTeamLogoIntro, setActiveTeamLogoIntro] = useState(null);
  const [teamLogoIntroRemainingOverrideMs, setTeamLogoIntroRemainingOverrideMs] = useState(null);
  const [activeTeamImageIntro, setActiveTeamImageIntro] = useState(null);
  const [teamImageIntroPageIndex, setTeamImageIntroPageIndex] = useState(0);
  const [teamImageIntroRemainingOverrideMs, setTeamImageIntroRemainingOverrideMs] = useState(null);
  const [activeElimination, setActiveElimination] = useState(null);
  const [elimQueue, setElimQueue] = useState([]);
  const [activeKillLeader, setActiveKillLeader] = useState(null);
  const [pendingKillLeader, setPendingKillLeader] = useState(null);
  const [activeVictory, setActiveVictory] = useState(null);
  const [victoryRemainingOverrideMs, setVictoryRemainingOverrideMs] = useState(null);
  const [activeWinnerStats, setActiveWinnerStats] = useState(null);
  const [winnerStatsRemainingOverrideMs, setWinnerStatsRemainingOverrideMs] = useState(null);
  const [activeTop3, setActiveTop3] = useState(null);
  const [top3RemainingOverrideMs, setTop3RemainingOverrideMs] = useState(null);
  const [lastCompletedGraphic, setLastCompletedGraphic] = useState(null);
  const [lastMatchSnapshot, setLastMatchSnapshot] = useState(null);
  const [nextScheduledKey, setNextScheduledKey] = useState(null);
  const [playbackMeta, setPlaybackMeta] = useState({
    phase: 'IDLE',
    activeKey: null,
    startedAt: 0,
    durationMs: 0,
    remainingMs: 0,
  });
  const delayTimerRef = useRef(null);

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
  const cancelledPendingRef = useRef(false);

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

  useEffect(() => {
    if (!activeTeamLogoIntro || presentationState !== PRESENTATION_STATES.TEAM_LOGO_INTRO_PLAYING) {
      return;
    }

    const baseDur = Math.max(
      2000,
      Math.min(120000, Number(activeTeamLogoIntro.durationMs) || safeTeamLogoIntroDuration)
    );
    const dur =
      Number.isFinite(teamLogoIntroRemainingOverrideMs) && teamLogoIntroRemainingOverrideMs > 0
        ? teamLogoIntroRemainingOverrideMs
        : baseDur;

    setPlaybackMeta({
      phase: 'VISIBLE',
      activeKey: 'teamLogoIntro',
      startedAt: Date.now(),
      durationMs: dur,
      remainingMs: dur,
    });

    const timer = setTimeout(() => {
      setLastCompletedGraphic({ key: 'teamLogoIntro', payload: activeTeamLogoIntro });
      setActiveTeamLogoIntro(null);
      setTeamLogoIntroRemainingOverrideMs(null);
      setPlaybackMeta({ phase: 'IDLE', activeKey: null, startedAt: 0, durationMs: 0, remainingMs: 0 });
      setPresentationState(PRESENTATION_STATES.WAITING_FOR_HUD);
    }, dur);

    return () => clearTimeout(timer);
  }, [activeTeamLogoIntro, presentationState, safeTeamLogoIntroDuration, teamLogoIntroRemainingOverrideMs]);

  useEffect(() => {
    if (!activeTeamImageIntro || presentationState !== PRESENTATION_STATES.TEAM_IMAGE_INTRO_PLAYING) {
      return;
    }

    const roster = Array.isArray(activeTeamImageIntro.teams) ? activeTeamImageIntro.teams : [];
    const totalPages = Math.max(1, Math.ceil(roster.length / 6));
    const pageDur = Math.max(
      2000,
      Math.min(120000, Number(activeTeamImageIntro.pageDurationMs) || safeTeamImagePageDuration)
    );
    const dur =
      Number.isFinite(teamImageIntroRemainingOverrideMs) && teamImageIntroRemainingOverrideMs > 0
        ? teamImageIntroRemainingOverrideMs
        : pageDur;

    setPlaybackMeta({
      phase: 'VISIBLE',
      activeKey: 'teamImageIntro',
      startedAt: Date.now(),
      durationMs: dur,
      remainingMs: dur,
    });

    const timer = setTimeout(() => {
      setTeamImageIntroRemainingOverrideMs(null);
      if (teamImageIntroPageIndex + 1 < totalPages) {
        setTeamImageIntroPageIndex((p) => p + 1);
      } else {
        setLastCompletedGraphic({ key: 'teamImageIntro', payload: activeTeamImageIntro });
        setActiveTeamImageIntro(null);
        setTeamImageIntroPageIndex(0);
        setPlaybackMeta({ phase: 'IDLE', activeKey: null, startedAt: 0, durationMs: 0, remainingMs: 0 });
        setPresentationState(PRESENTATION_STATES.WAITING_FOR_HUD);
      }
    }, dur);

    return () => clearTimeout(timer);
  }, [
    activeTeamImageIntro,
    teamImageIntroPageIndex,
    presentationState,
    safeTeamImagePageDuration,
    teamImageIntroRemainingOverrideMs,
  ]);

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

  // Victory / Championship playback timer -> respects triggerMode & triggerDelaySec (no forced Winner Stats in manual mode)
  useEffect(() => {
    if (
      !activeVictory ||
      (presentationState !== PRESENTATION_STATES.VICTORY_PLAYING &&
        presentationState !== PRESENTATION_STATES.CHAMPIONSHIP_PLAYING)
    ) {
      return;
    }

    const baseDur = safeVictoryDuration;
    const duration =
      Number.isFinite(victoryRemainingOverrideMs) && victoryRemainingOverrideMs > 0
        ? victoryRemainingOverrideMs
        : baseDur;

    const wsTiming = graphicsTimingRef.current?.winnerStats;
    const t3Timing = graphicsTimingRef.current?.top3Performance;
    const autoWsAllowed =
      winnerStatsEnabledRef.current &&
      (!wsTiming || wsTiming.enabled !== false) &&
      (!wsTiming || wsTiming.triggerMode !== 'manual');
    const autoT3Allowed =
      winnerStatsEnabledRef.current &&
      t3Timing &&
      t3Timing.enabled !== false &&
      t3Timing.triggerMode !== 'manual';

    const nextKey = autoWsAllowed ? 'winnerStats' : autoT3Allowed ? 'top3Performance' : null;
    setNextScheduledKey(nextKey);
    setPlaybackMeta({
      phase: 'VISIBLE',
      activeKey: 'victory',
      startedAt: Date.now(),
      durationMs: duration,
      remainingMs: duration,
    });

    const timer = setTimeout(() => {
      const winnerForStats = pendingWinnerStatsRef.current || activeVictory;
      setLastMatchSnapshot(winnerForStats);
      setLastCompletedGraphic({ key: 'victory', payload: winnerForStats });
      pendingWinnerStatsRef.current = null;
      setActiveVictory(null);
      setVictoryRemainingOverrideMs(null);

      if (cancelledPendingRef.current) {
        setActiveWinnerStats(null);
        setActiveTop3(null);
        setNextScheduledKey(null);
        setPlaybackMeta({ phase: 'IDLE', activeKey: null, startedAt: 0, durationMs: 0, remainingMs: 0 });
        setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
        return;
      }

      if (autoWsAllowed && winnerForStats) {
        const delayMs = Math.max(0, Math.round((Number(wsTiming?.triggerDelaySec) || 0) * 1000));
        if (delayMs > 0) {
          setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
          delayTimerRef.current = setTimeout(() => {
            delayTimerRef.current = null;
            setActiveWinnerStats(winnerForStats);
            setPresentationState(PRESENTATION_STATES.WINNER_STATS_PLAYING);
          }, delayMs);
        } else {
          setActiveWinnerStats(winnerForStats);
          setPresentationState(PRESENTATION_STATES.WINNER_STATS_PLAYING);
        }
      } else if (autoT3Allowed && winnerForStats) {
        const delayMs = Math.max(0, Math.round((Number(t3Timing?.triggerDelaySec) || 0) * 1000));
        if (delayMs > 0) {
          setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
          delayTimerRef.current = setTimeout(() => {
            delayTimerRef.current = null;
            setActiveTop3(winnerForStats);
            setPresentationState(PRESENTATION_STATES.TOP3_PLAYING);
          }, delayMs);
        } else {
          setActiveTop3(winnerForStats);
          setPresentationState(PRESENTATION_STATES.TOP3_PLAYING);
        }
      } else {
        setActiveWinnerStats(null);
        setActiveTop3(null);
        setNextScheduledKey(null);
        setPlaybackMeta({ phase: 'IDLE', activeKey: null, startedAt: 0, durationMs: 0, remainingMs: 0 });
        setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
      }
    }, duration);

    return () => clearTimeout(timer);
  }, [activeVictory, presentationState, victoryRemainingOverrideMs, safeVictoryDuration]);

  // Winner Team Statistics playback timer -> optionally advances to Top 3 Podium (if auto/manual_auto) or MATCH_ENDED_HIDDEN
  useEffect(() => {
    if (!activeWinnerStats || presentationState !== PRESENTATION_STATES.WINNER_STATS_PLAYING) {
      return;
    }

    const duration =
      Number.isFinite(winnerStatsRemainingOverrideMs) && winnerStatsRemainingOverrideMs > 0
        ? winnerStatsRemainingOverrideMs
        : safeWinnerStatsDuration;

    const t3Timing = graphicsTimingRef.current?.top3Performance;
    const autoT3Allowed =
      Boolean(t3Timing && t3Timing.enabled !== false && t3Timing.triggerMode !== 'manual') &&
      Array.isArray(activeWinnerStats?.top3Teams) &&
      activeWinnerStats.top3Teams.length > 0;

    setNextScheduledKey(autoT3Allowed ? 'top3Performance' : null);
    setPlaybackMeta({
      phase: 'VISIBLE',
      activeKey: 'winnerStats',
      startedAt: Date.now(),
      durationMs: duration,
      remainingMs: duration,
    });

    const timer = setTimeout(() => {
      const snapshot = activeWinnerStats;
      setLastMatchSnapshot(snapshot);
      setLastCompletedGraphic({ key: 'winnerStats', payload: snapshot });
      setActiveWinnerStats(null);
      setWinnerStatsRemainingOverrideMs(null);

      if (autoT3Allowed && snapshot && !cancelledPendingRef.current) {
        const delayMs = Math.max(0, Math.round((Number(t3Timing?.triggerDelaySec) || 0) * 1000));
        if (delayMs > 0) {
          setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
          delayTimerRef.current = setTimeout(() => {
            delayTimerRef.current = null;
            setActiveTop3(snapshot);
            setPresentationState(PRESENTATION_STATES.TOP3_PLAYING);
          }, delayMs);
        } else {
          setActiveTop3(snapshot);
          setPresentationState(PRESENTATION_STATES.TOP3_PLAYING);
        }
      } else {
        setNextScheduledKey(null);
        setPlaybackMeta({ phase: 'IDLE', activeKey: null, startedAt: 0, durationMs: 0, remainingMs: 0 });
        setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
      }
    }, duration);

    return () => clearTimeout(timer);
  }, [activeWinnerStats, presentationState, safeWinnerStatsDuration, winnerStatsRemainingOverrideMs]);

  // Top 3 Teams Performance Podium playback timer -> finishes into transparent MATCH_ENDED_HIDDEN
  useEffect(() => {
    if (!activeTop3 || presentationState !== PRESENTATION_STATES.TOP3_PLAYING) {
      return;
    }

    const duration =
      Number.isFinite(top3RemainingOverrideMs) && top3RemainingOverrideMs > 0
        ? top3RemainingOverrideMs
        : safeTop3Duration;

    setNextScheduledKey(null);
    setPlaybackMeta({
      phase: 'VISIBLE',
      activeKey: 'top3Performance',
      startedAt: Date.now(),
      durationMs: duration,
      remainingMs: duration,
    });

    const timer = setTimeout(() => {
      setLastCompletedGraphic({ key: 'top3Performance', payload: activeTop3 });
      setActiveTop3(null);
      setTop3RemainingOverrideMs(null);
      setPlaybackMeta({ phase: 'IDLE', activeKey: null, startedAt: 0, durationMs: 0, remainingMs: 0 });
      setPresentationState(PRESENTATION_STATES.MATCH_ENDED_HIDDEN);
    }, duration);

    return () => clearTimeout(timer);
  }, [activeTop3, presentationState, safeTop3Duration, top3RemainingOverrideMs]);

  // Live remaining-ms countdown ticker only while a fullscreen graphic is playing
  useEffect(() => {
    if (!playbackMeta.activeKey || !playbackMeta.startedAt || !playbackMeta.durationMs) return;
    const interval = setInterval(() => {
      const elapsed = Date.now() - playbackMeta.startedAt;
      const rem = Math.max(0, playbackMeta.durationMs - elapsed);
      setPlaybackMeta((prev) =>
        prev.activeKey ? { ...prev, remainingMs: rem } : prev
      );
    }, 250);
    return () => clearInterval(interval);
  }, [playbackMeta.activeKey, playbackMeta.startedAt, playbackMeta.durationMs]);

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
    cancelledPendingRef.current = false;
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

    setLastCompletedGraphic({ key: 'mapIntro', payload });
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
    (presentationMeta, matchEnding, mapIntroSync, controls, teamIntroSync = null) => {
      if (teamIntroSync && Number(teamIntroSync.remainingMs) > 250) {
        if (teamIntroSync.type === 'teamLogoIntro') {
          setActiveTeamImageIntro(null);
          setTeamImageIntroPageIndex(0);
          setTeamLogoIntroRemainingOverrideMs(Number(teamIntroSync.remainingMs));
          setActiveTeamLogoIntro(teamIntroSync);
          setPresentationState(PRESENTATION_STATES.TEAM_LOGO_INTRO_PLAYING);
          return;
        }
        if (teamIntroSync.type === 'teamImageIntro') {
          setActiveTeamLogoIntro(null);
          setTeamLogoIntroRemainingOverrideMs(null);
          setTeamImageIntroPageIndex(Number(teamIntroSync.initialPageIndex) || 0);
          setTeamImageIntroRemainingOverrideMs(Number(teamIntroSync.remainingPageMs) || null);
          setActiveTeamImageIntro(teamIntroSync);
          setPresentationState(PRESENTATION_STATES.TEAM_IMAGE_INTRO_PLAYING);
          return;
        }
      }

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
          setActiveTeamLogoIntro(null);
          setActiveTeamImageIntro(null);
          setTeamImageIntroPageIndex(0);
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
      setActiveTeamLogoIntro(null);
      setTeamLogoIntroRemainingOverrideMs(null);
      setActiveTeamImageIntro(null);
      setTeamImageIntroPageIndex(0);
      setTeamImageIntroRemainingOverrideMs(null);
      setPresentationState(PRESENTATION_STATES.WAITING_FOR_HUD);
    } else if (nextState === PRESENTATION_STATES.CLEAN_SCREEN) {
      awaitingFinalElimTimerRef.current = false;
      pendingVictoryRef.current = null;
      pendingWinnerStatsRef.current = null;
      setActiveMapIntro(null);
      setMapIntroRemainingOverrideMs(null);
      setActiveTeamLogoIntro(null);
      setTeamLogoIntroRemainingOverrideMs(null);
      setActiveTeamImageIntro(null);
      setTeamImageIntroPageIndex(0);
      setTeamImageIntroRemainingOverrideMs(null);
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

  const cancelPendingGraphic = useCallback(() => {
    if (delayTimerRef.current) {
      clearTimeout(delayTimerRef.current);
      delayTimerRef.current = null;
    }
    cancelledPendingRef.current = true;
    awaitingFinalElimTimerRef.current = false;
    pendingVictoryRef.current = null;
    pendingWinnerStatsRef.current = null;
    setElimQueue([]);
    setPendingKillLeader(null);
    setNextScheduledKey(null);
  }, []);

  const stopCurrentGraphic = useCallback(() => {
    if (delayTimerRef.current) {
      clearTimeout(delayTimerRef.current);
      delayTimerRef.current = null;
    }
    setActiveMapIntro(null);
    setMapIntroRemainingOverrideMs(null);
    setActiveTeamLogoIntro(null);
    setTeamLogoIntroRemainingOverrideMs(null);
    setActiveTeamImageIntro(null);
    setTeamImageIntroPageIndex(0);
    setTeamImageIntroRemainingOverrideMs(null);
    setActiveElimination(null);
    setActiveKillLeader(null);
    setActiveVictory(null);
    setVictoryRemainingOverrideMs(null);
    setActiveWinnerStats(null);
    setWinnerStatsRemainingOverrideMs(null);
    setActiveTop3(null);
    setTop3RemainingOverrideMs(null);
    setNextScheduledKey(null);
    setPlaybackMeta({ phase: 'IDLE', activeKey: null, startedAt: 0, durationMs: 0, remainingMs: 0 });
    setPresentationState((prev) =>
      prev === PRESENTATION_STATES.MAP_INTRO_PLAYING ||
      prev === PRESENTATION_STATES.TEAM_LOGO_INTRO_PLAYING ||
      prev === PRESENTATION_STATES.TEAM_IMAGE_INTRO_PLAYING
        ? PRESENTATION_STATES.WAITING_FOR_HUD
        : prev === PRESENTATION_STATES.LIVE_HUD || prev === PRESENTATION_STATES.READY
          ? prev
          : PRESENTATION_STATES.MATCH_ENDED_HIDDEN
    );
  }, []);

  const triggerManualGraphic = useCallback((graphicKey, payload = null) => {
    if (delayTimerRef.current) {
      clearTimeout(delayTimerRef.current);
      delayTimerRef.current = null;
    }
    cancelledPendingRef.current = false;
    const snap = payload || lastMatchSnapshot;
    const uniqueEventId = `manual-${graphicKey}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setElimQueue([]);
    setActiveElimination(null);
    setPendingKillLeader(null);
    setActiveKillLeader(null);
    setActiveMapIntro(null);
    setActiveTeamLogoIntro(null);
    setTeamLogoIntroRemainingOverrideMs(null);
    setActiveTeamImageIntro(null);
    setTeamImageIntroPageIndex(0);
    setTeamImageIntroRemainingOverrideMs(null);
    setActiveVictory(null);
    setActiveWinnerStats(null);
    setActiveTop3(null);

    if (graphicKey === 'teamLogoIntro' && snap) {
      const dur = Math.max(2000, Number(snap.durationMs) || safeTeamLogoIntroDuration);
      setLastCompletedGraphic({ key: 'teamLogoIntro', payload: snap });
      setTeamLogoIntroRemainingOverrideMs(dur);
      setActiveTeamLogoIntro({ ...snap, eventId: uniqueEventId, durationMs: dur });
      setPresentationState(PRESENTATION_STATES.TEAM_LOGO_INTRO_PLAYING);
      return true;
    }
    if (graphicKey === 'teamImageIntro' && snap) {
      const pDur = Math.max(2000, Number(snap.pageDurationMs) || safeTeamImagePageDuration);
      setLastCompletedGraphic({ key: 'teamImageIntro', payload: snap });
      setTeamImageIntroPageIndex(Number(snap.initialPageIndex) || 0);
      setTeamImageIntroRemainingOverrideMs(pDur);
      setActiveTeamImageIntro({ ...snap, eventId: uniqueEventId, pageDurationMs: pDur });
      setPresentationState(PRESENTATION_STATES.TEAM_IMAGE_INTRO_PLAYING);
      return true;
    }

    if (graphicKey === 'mapIntro' && snap) {
      setLastCompletedGraphic({ key: 'mapIntro', payload: snap });
      setMapIntroRemainingOverrideMs(safeMapIntroDuration);
      setActiveMapIntro({ ...snap, eventId: uniqueEventId, durationMs: safeMapIntroDuration });
      setPresentationState(PRESENTATION_STATES.MAP_INTRO_PLAYING);
      return true;
    }
    if (graphicKey === 'victory' && snap) {
      setLastMatchSnapshot(snap);
      setLastCompletedGraphic({ key: 'victory', payload: snap });
      setVictoryRemainingOverrideMs(safeVictoryDuration);
      setActiveVictory({ ...snap, eventId: uniqueEventId });
      setPresentationState(
        snap.isTournamentChampion
          ? PRESENTATION_STATES.CHAMPIONSHIP_PLAYING
          : PRESENTATION_STATES.VICTORY_PLAYING
      );
      return true;
    }
    if (graphicKey === 'winnerStats' && snap) {
      setLastMatchSnapshot(snap);
      setLastCompletedGraphic({ key: 'winnerStats', payload: snap });
      setWinnerStatsRemainingOverrideMs(safeWinnerStatsDuration);
      setActiveWinnerStats({ ...snap, winnerStatsEventId: uniqueEventId, durationMs: safeWinnerStatsDuration });
      setPresentationState(PRESENTATION_STATES.WINNER_STATS_PLAYING);
      return true;
    }
    if (graphicKey === 'top3Performance' && snap) {
      setLastMatchSnapshot(snap);
      setLastCompletedGraphic({ key: 'top3Performance', payload: snap });
      setTop3RemainingOverrideMs(safeTop3Duration);
      setActiveTop3({ ...snap, top3EventId: uniqueEventId, durationMs: safeTop3Duration });
      setPresentationState(PRESENTATION_STATES.TOP3_PLAYING);
      return true;
    }
    if (graphicKey === 'elimination' && snap) {
      setLastCompletedGraphic({ key: 'elimination', payload: snap });
      setActiveElimination({ ...snap, eventId: uniqueEventId });
      return true;
    }
    if (graphicKey === 'killLeader' && snap) {
      setLastCompletedGraphic({ key: 'killLeader', payload: snap });
      setActiveKillLeader({ ...snap, eventId: uniqueEventId });
      return true;
    }
    return false;
  }, [lastMatchSnapshot, safeMapIntroDuration, safeVictoryDuration, safeWinnerStatsDuration, safeTop3Duration]);

  const replayCurrentGraphic = useCallback((fallbackGraphic = null) => {
    if (activeMapIntro) return triggerManualGraphic('mapIntro', activeMapIntro);
    if (activeTeamLogoIntro) return triggerManualGraphic('teamLogoIntro', activeTeamLogoIntro);
    if (activeTeamImageIntro) return triggerManualGraphic('teamImageIntro', activeTeamImageIntro);
    if (activeVictory) return triggerManualGraphic('victory', activeVictory);
    if (activeWinnerStats) return triggerManualGraphic('winnerStats', activeWinnerStats);
    if (activeTop3) return triggerManualGraphic('top3Performance', activeTop3);
    if (activeElimination) return triggerManualGraphic('elimination', activeElimination);
    if (activeKillLeader) return triggerManualGraphic('killLeader', activeKillLeader);
    if (lastCompletedGraphic?.key) {
      return triggerManualGraphic(lastCompletedGraphic.key, lastCompletedGraphic.payload);
    }
    if (fallbackGraphic?.graphicKey && fallbackGraphic?.payload) {
      return triggerManualGraphic(fallbackGraphic.graphicKey, fallbackGraphic.payload);
    }
    return false;
  }, [activeMapIntro, activeTeamLogoIntro, activeTeamImageIntro, activeVictory, activeWinnerStats, activeTop3, activeElimination, activeKillLeader, lastCompletedGraphic, triggerManualGraphic]);

  const clearAllAnimations = useCallback((reason = null) => {
    if (delayTimerRef.current) {
      clearTimeout(delayTimerRef.current);
      delayTimerRef.current = null;
    }
    awaitingFinalElimTimerRef.current = false;
    cancelledPendingRef.current = false;
    pendingVictoryRef.current = null;
    pendingWinnerStatsRef.current = null;
    setActiveMapIntro(null);
    setMapIntroRemainingOverrideMs(null);
    setActiveTeamLogoIntro(null);
    setTeamLogoIntroRemainingOverrideMs(null);
    setActiveTeamImageIntro(null);
    setTeamImageIntroPageIndex(0);
    setTeamImageIntroRemainingOverrideMs(null);
    setElimQueue([]);
    setActiveElimination(null);
    setPendingKillLeader(null);
    setActiveKillLeader(null);
    setActiveVictory(null);
    setVictoryRemainingOverrideMs(null);
    setActiveWinnerStats(null);
    setWinnerStatsRemainingOverrideMs(null);
    setActiveTop3(null);
    setTop3RemainingOverrideMs(null);
    setNextScheduledKey(null);
    setPlaybackMeta({ phase: 'IDLE', activeKey: null, startedAt: 0, durationMs: 0, remainingMs: 0 });
    if (reason === 'next_match' || reason === 'points_reset' || reason === 'reopen') {
      seenEventIdsRef.current.clear();
      latestKillLeaderSeqRef.current = { matchNumber: matchNumberRef.current, seq: 0 };
      setPresentationState(PRESENTATION_STATES.READY);
    } else if (reason === 'clean_screen') {
      setPresentationState(PRESENTATION_STATES.CLEAN_SCREEN);
    } else if (reason === 'start_match') {
      setPresentationState(PRESENTATION_STATES.WAITING_FOR_HUD);
    } else if (reason === 'return_gameplay') {
      setPresentationState(PRESENTATION_STATES.LIVE_HUD);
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
    presentationState === PRESENTATION_STATES.TEAM_LOGO_INTRO_PLAYING ||
    presentationState === PRESENTATION_STATES.TEAM_IMAGE_INTRO_PLAYING ||
    presentationState === PRESENTATION_STATES.WAITING_FOR_HUD ||
    presentationState === PRESENTATION_STATES.CLEAN_SCREEN ||
    presentationState === PRESENTATION_STATES.BLACK_TRANSITION ||
    presentationState === PRESENTATION_STATES.VICTORY_PLAYING ||
    presentationState === PRESENTATION_STATES.CHAMPIONSHIP_PLAYING ||
    presentationState === PRESENTATION_STATES.WINNER_STATS_PLAYING ||
    presentationState === PRESENTATION_STATES.TOP3_PLAYING ||
    presentationState === PRESENTATION_STATES.MATCH_ENDED_HIDDEN;

  return {
    presentationState,
    activeMapIntro,
    activeTeamLogoIntro,
    activeTeamImageIntro,
    teamImageIntroPageIndex,
    activeElimination,
    activeKillLeader,
    pendingKillLeader,
    activeVictory,
    activeWinnerStats,
    activeTop3,
    isVictoryPlaying,
    showBlackBackdrop,
    hideOrdinaryHud,
    playbackMeta,
    nextScheduledKey,
    pendingCount: elimQueue.length + (pendingKillLeader ? 1 : 0) + (nextScheduledKey ? 1 : 0),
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
  };
}
