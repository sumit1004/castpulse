import { useState, useEffect, useRef, useLayoutEffect, useCallback, useMemo } from 'react';

const LABEL_PHASE_START_MS = 150;
const REORDER_HOLD_MS = 700;
const FLIP_DURATION_MS = 450;
const TOTAL_ELIM_SEQ_MS = 1150;

/**
 * Coordinates Leaderboard row elimination highlights, ELIMINATED label overlays,
 * and scale-compensated FLIP row repositioning without disturbing authoritative scoring.
 */
export function useLeaderboardTransition(
  authoritativeSortedTeams = [],
  {
    matchKey = 'default',
    isVisible = true,
    isSuppressed = false,
    canvasScale = 1,
    widgetScale = 1,
  } = {}
) {
  const [elimPhases, setElimPhases] = useState({});
  const [heldTeamIds, setHeldTeamIds] = useState({});

  const rowNodesRef = useRef(new Map());
  const prevRectsRef = useRef(new Map());
  const latestTeamsRef = useRef(authoritativeSortedTeams);
  latestTeamsRef.current = authoritativeSortedTeams;

  const prevStateRef = useRef({
    initialized: false,
    matchKey: null,
    wasSuppressed: false,
    elimByTeam: new Map(),
    committedOrderIds: [],
  });
  const activeTimersRef = useRef(new Map());
  const flipCleanupTimersRef = useRef(new Map());

  const registerRowRef = useCallback((teamId, node) => {
    const key = String(teamId);
    if (node) {
      rowNodesRef.current.set(key, node);
    } else {
      rowNodesRef.current.delete(key);
    }
  }, []);

  const clearTeamTimers = useCallback((teamId) => {
    const key = String(teamId);
    const list = activeTimersRef.current.get(key);
    if (Array.isArray(list)) {
      list.forEach((t) => clearTimeout(t));
      activeTimersRef.current.delete(key);
    }
  }, []);

  const clearAllTransitionTimers = useCallback(() => {
    activeTimersRef.current.forEach((list) => {
      if (Array.isArray(list)) list.forEach((t) => clearTimeout(t));
    });
    activeTimersRef.current.clear();
    flipCleanupTimersRef.current.forEach((t) => clearTimeout(t));
    flipCleanupTimersRef.current.clear();
    setElimPhases((curr) => (Object.keys(curr).length === 0 ? curr : {}));
    setHeldTeamIds((curr) => (Object.keys(curr).length === 0 ? curr : {}));
  }, []);

  const captureCurrentRects = useCallback(() => {
    const rects = new Map();
    rowNodesRef.current.forEach((node, key) => {
      if (node && node.isConnected) {
        rects.set(key, node.getBoundingClientRect().top);
      }
    });
    prevRectsRef.current = rects;
  }, []);

  // Stable signature of team IDs & elimination status (prevents timer resets or render loops on unrelated parent updates)
  const teamElimSig = authoritativeSortedTeams
    .map((t) => `${t.id}:${Boolean(t.is_eliminated) ? 1 : 0}`)
    .join('|');

  // Detect new eliminations / revivals synchronously on commit before paint
  useLayoutEffect(() => {
    const teamsSnapshot = latestTeamsRef.current;
    const prev = prevStateRef.current;

    if (!prev.initialized || prev.matchKey !== matchKey || isSuppressed) {
      if (
        !prev.initialized ||
        prev.matchKey !== matchKey ||
        !prev.wasSuppressed
      ) {
        clearAllTransitionTimers();
      }
      const nextElimMap = new Map();
      teamsSnapshot.forEach((t) => {
        nextElimMap.set(String(t.id), Boolean(t.is_eliminated));
      });
      prevStateRef.current = {
        initialized: true,
        matchKey,
        wasSuppressed: Boolean(isSuppressed),
        elimByTeam: nextElimMap,
        committedOrderIds: teamsSnapshot.map((t) => String(t.id)),
      };
      return;
    }

    const nextElimMap = new Map();
    const prevOrder = prev.committedOrderIds;

    teamsSnapshot.forEach((t) => {
      const tid = String(t.id);
      const nowElim = Boolean(t.is_eliminated);
      const wasElim = prev.elimByTeam.get(tid) === true;
      nextElimMap.set(tid, nowElim);

      // Revival / Restoration -> cancel pending elimination immediately & smoothly FLIP back
      if (wasElim && !nowElim) {
        clearTeamTimers(tid);
        setHeldTeamIds((curr) => {
          if (curr[tid] === undefined) return curr;
          const copy = { ...curr };
          delete copy[tid];
          return copy;
        });
        setElimPhases((curr) => {
          if (!curr[tid]) return curr;
          const copy = { ...curr };
          delete copy[tid];
          return copy;
        });
        return;
      }

      // Fresh elimination: hold at exact previous committed visual index for 0-700ms
      if (!wasElim && nowElim) {
        clearTeamTimers(tid);
        const rawPrevIdx = prevOrder.indexOf(tid);
        const holdIdx = rawPrevIdx >= 0 ? rawPrevIdx : 0;

        setHeldTeamIds((curr) => ({ ...curr, [tid]: holdIdx }));
        setElimPhases((curr) => ({ ...curr, [tid]: 'highlight' }));

        const tLabel = setTimeout(() => {
          setElimPhases((curr) => (curr[tid] ? { ...curr, [tid]: 'label' } : curr));
        }, LABEL_PHASE_START_MS);

        const tRelease = setTimeout(() => {
          captureCurrentRects();
          setHeldTeamIds((curr) => {
            if (curr[tid] === undefined) return curr;
            const copy = { ...curr };
            delete copy[tid];
            return copy;
          });
          setElimPhases((curr) => (curr[tid] ? { ...curr, [tid]: 'moving' } : curr));
        }, REORDER_HOLD_MS);

        const tFinish = setTimeout(() => {
          setElimPhases((curr) => {
            if (!curr[tid]) return curr;
            const copy = { ...curr };
            delete copy[tid];
            return copy;
          });
          activeTimersRef.current.delete(tid);
        }, TOTAL_ELIM_SEQ_MS);

        activeTimersRef.current.set(tid, [tLabel, tRelease, tFinish]);
      }
    });

    prevStateRef.current = {
      ...prev,
      initialized: true,
      matchKey,
      wasSuppressed: false,
      elimByTeam: nextElimMap,
    };
  }, [
    teamElimSig,
    matchKey,
    isSuppressed,
    clearTeamTimers,
    clearAllTransitionTimers,
    captureCurrentRects,
  ]);

  useEffect(() => {
    return () => {
      clearAllTransitionTimers();
    };
  }, [clearAllTransitionTimers]);

  // Build effective held map including synchronous pre-effect hold so Render 1 never jumps before useLayoutEffect flushes
  const effectiveHolds = useMemo(() => {
    if (isSuppressed) return {};
    const prev = prevStateRef.current;
    const merged = { ...heldTeamIds };
    if (prev.initialized && prev.matchKey === matchKey && !prev.wasSuppressed) {
      authoritativeSortedTeams.forEach((t) => {
        const tid = String(t.id);
        const nowElim = Boolean(t.is_eliminated);
        const wasElim = prev.elimByTeam.get(tid) === true;
        if (!wasElim && nowElim && merged[tid] === undefined) {
          const idx = prev.committedOrderIds.indexOf(tid);
          merged[tid] = idx >= 0 ? idx : 0;
        }
      });
    }
    return merged;
  }, [authoritativeSortedTeams, heldTeamIds, isSuppressed, matchKey]);

  // Compute display teams: hold newly eliminated rows at their pre-elimination visual index during 0-700ms
  const displayTeams = useMemo(() => {
    const heldEntries = Object.entries(effectiveHolds);
    if (heldEntries.length === 0 || isSuppressed) {
      return authoritativeSortedTeams;
    }

    const heldIdSet = new Set(heldEntries.map(([id]) => id));
    const heldTeamById = new Map();
    authoritativeSortedTeams.forEach((t) => {
      const key = String(t.id);
      if (heldIdSet.has(key)) heldTeamById.set(key, t);
    });

    const baseList = authoritativeSortedTeams.filter((t) => !heldIdSet.has(String(t.id)));
    const sortedHolds = heldEntries
      .filter(([id]) => heldTeamById.has(id))
      .sort((a, b) => a[1] - b[1]);

    const result = [...baseList];
    sortedHolds.forEach(([id, targetIdx]) => {
      const clamped = Math.max(0, Math.min(result.length, targetIdx));
      result.splice(clamped, 0, heldTeamById.get(id));
    });

    return result;
  }, [authoritativeSortedTeams, effectiveHolds, isSuppressed]);

  const displayOrderKey = displayTeams.map((t) => t.id).join(',');

  useLayoutEffect(() => {
    prevStateRef.current.committedOrderIds = latestTeamsRef.current.length > 0
      ? displayTeams.map((t) => String(t.id))
      : [];

    if (!isVisible || isSuppressed) {
      prevRectsRef.current = new Map();
      return;
    }

    const totalScale = Math.max(0.1, (Number(canvasScale) || 1) * (Number(widgetScale) || 1));
    const prevRects = prevRectsRef.current;
    const nextRects = new Map();

    displayTeams.forEach((t) => {
      const key = String(t.id);
      const node = rowNodesRef.current.get(key);
      if (!node || !node.isConnected) return;

      const nextTop = node.getBoundingClientRect().top;
      nextRects.set(key, nextTop);

      const prevTop = prevRects.get(key);
      if (prevTop !== undefined) {
        const dy = (prevTop - nextTop) / totalScale;
        if (Math.abs(dy) >= 1) {
          const existingCleanup = flipCleanupTimersRef.current.get(key);
          if (existingCleanup) clearTimeout(existingCleanup);

          node.style.transition = 'none';
          node.style.transitionDelay = '0ms';
          node.style.transform = `translateY(${dy}px)`;

          void node.offsetHeight;

          node.style.transition = `transform ${FLIP_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
          node.style.transitionDelay = '0ms';
          node.style.transform = 'translateY(0px)';

          const cleanup = setTimeout(() => {
            if (node && node.isConnected) {
              node.style.transition = '';
              node.style.transitionDelay = '';
              node.style.transform = '';
            }
            flipCleanupTimersRef.current.delete(key);
          }, FLIP_DURATION_MS + 30);

          flipCleanupTimersRef.current.set(key, cleanup);
        }
      }
    });

    prevRectsRef.current = nextRects;
  }, [displayOrderKey, isVisible, isSuppressed, canvasScale, widgetScale]);

  return {
    displayTeams,
    elimPhases,
    registerRowRef,
    resetLeaderboardTransitions: clearAllTransitionTimers,
  };
}
