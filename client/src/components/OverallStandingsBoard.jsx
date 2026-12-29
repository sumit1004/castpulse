import React, { useEffect, useRef, useState } from 'react';
import { resolveAssetUrl } from './OverlayRenderer';
import { resolveTeamTag } from '../utils/teamTag';
import { resolveMapEntry } from '../utils/mapCatalog';
import { getGameConfig } from '../utils/gameConfig';
import { resolveBroadcastTheme, buildThemeCssVars } from '../utils/broadcastTheme';
import { resolveBackgroundConfig } from '../utils/graphicsConfig';
import BroadcastBackground from './BroadcastBackground';
import CrownIcon from './CrownIcon';
import { API_URL } from '../utils/config';
import './OverallStandingsBoard.css';

const OverallStandingsBoard = ({
  tournament,
  template,
  organization,
  standings = [],
  matchesBreakdown = [],
  teams = [],
  mode = 'overall', // 'overall' | 'game'
  selectedMatchNumber = null,
  visible = true,
  isLiveObs = false,
}) => {
  const viewportRef = useRef(null);
  const [scaleFactor, setScaleFactor] = useState(1);
  const [offset, setOffset] = useState({ left: 0, top: 0 });
  const [fetchedData, setFetchedData] = useState(null);

  useEffect(() => {
    if (!visible || !tournament?.stream_key) return;
    let cancelled = false;
    fetch(`${API_URL}/public/standings/${tournament.stream_key}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) {
          setFetchedData(data);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [visible, tournament?.stream_key, tournament?.current_match_number]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const updateScale = () => {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const scale = Math.min(rect.width / 1920, rect.height / 1080);
      setScaleFactor(scale);
      setOffset({
        left: Math.max(0, (rect.width - 1920 * scale) / 2),
        top: Math.max(0, (rect.height - 1080 * scale) / 2),
      });
    };

    updateScale();
    const observer = new ResizeObserver(updateScale);
    observer.observe(el);
    window.addEventListener('resize', updateScale);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateScale);
    };
  }, []);

  const theme = resolveBroadcastTheme(template, fetchedData?.themeColors || null);
  const bgCfg = resolveBackgroundConfig(template?.layout_geometry);
  const crColor = template?.layout_geometry?.leaderboard?.qualifiedHighlightColor || theme.crHighlightColor;
  const crIntensity = template?.layout_geometry?.leaderboard?.qualifiedHighlightIntensity ?? 0.78;
  const cssVars = buildThemeCssVars(theme, {
    crColorOverride: crColor,
    crIntensity,
  });

  const isGameMode = mode === 'game';
  const activeGameName = tournament?.game_name || fetchedData?.tournament?.game_name || 'BGMI';
  const activeGameCfg = getGameConfig(activeGameName);
  const isFF = activeGameName === 'Free Fire';
  const winLabel = activeGameCfg.victoryTitle === 'WINNER WINNER CHICKEN DINNER' ? 'CHICKEN DINNER' : activeGameCfg.victoryTitle;
  const winShort = activeGameCfg.victoryShort;
  const championRushEnabled = Boolean(tournament?.champion_rush_enabled);
  const killPointValue = Number.isFinite(Number(tournament?.kill_point_value))
    ? Number(tournament.kill_point_value)
    : Number.isFinite(Number(fetchedData?.tournament?.kill_point_value))
      ? Number(fetchedData.tournament.kill_point_value)
      : 1;
  const placementArr = Array.isArray(tournament?.placement_points)
    ? tournament.placement_points
    : Array.isArray(fetchedData?.tournament?.placement_points)
      ? fetchedData.tournament.placement_points
      : isFF
        ? [12, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0]
        : [10, 6, 5, 4, 3, 2, 1, 1];

  const effectiveBreakdown =
    Array.isArray(matchesBreakdown) && matchesBreakdown.length > 0
      ? matchesBreakdown
      : Array.isArray(fetchedData?.matchesBreakdown)
        ? fetchedData.matchesBreakdown
        : [];

  const curMatchNum = Number(tournament?.current_match_number) || 1;
  const targetMatchNum = selectedMatchNumber ? Number(selectedMatchNumber) : curMatchNum;
  const activeMatchBreakdown =
    effectiveBreakdown.find((m) => Number(m.match_number) === targetMatchNum) || null;

  const teamImageMap = new Map();
  for (const t of teams) {
    if (t?.team_image_url) {
      teamImageMap.set(Number(t.id || t.team_id), t.team_image_url);
    }
  }

  // Live current-match fallback rows
  const liveMatchRows = Array.isArray(teams) && teams.length > 0
    ? [...teams]
        .map((t) => {
          const kills = Number(t.kills || 0);
          const pRank = Number(t.placement_rank) || 0;
          const posPts =
            pRank >= 1 && pRank <= placementArr.length
              ? Number(placementArr[pRank - 1]) || 0
              : Number(t.placement_points ?? 0);
          const killPts = kills * killPointValue;
          const totalPts = posPts + killPts;
          return {
            team_id: t.id || t.team_id,
            slot_number: Number(t.slot_number) || 0,
            team_name: t.team_name,
            team_tag: resolveTeamTag(t.team_name, t.team_tag, t.slot_number),
            team_logo_url: t.team_logo_url || null,
            team_image_url: t.team_image_url || null,
            placement_rank: pRank,
            champion_rush_qualified: championRushEnabled ? Boolean(t.champion_rush_qualified) : false,
            is_tournament_champion: Number(tournament?.champion_team_id) === Number(t.id || t.team_id),
            matches_played: 1,
            wins_count: pRank === 1 ? 1 : 0,
            placement_points: posPts,
            kills,
            kill_points: killPts,
            total_points: totalPts,
          };
        })
        .sort((a, b) => {
          if (a.placement_rank > 0 && b.placement_rank > 0 && a.placement_rank !== b.placement_rank) {
            return a.placement_rank - b.placement_rank;
          }
          if (b.total_points !== a.total_points) return b.total_points - a.total_points;
          if (b.kills !== a.kills) return b.kills - a.kills;
          return (a.slot_number || 0) - (b.slot_number || 0);
        })
        .map((row, i) => ({ ...row, rank: row.placement_rank > 0 ? row.placement_rank : i + 1 }))
    : [];

  // Overall standings rows resolution
  const overallSource =
    standings.length > 0
      ? standings
      : Array.isArray(fetchedData?.overallStandings) && fetchedData.overallStandings.length > 0
        ? fetchedData.overallStandings
        : liveMatchRows;

  // Game standings rows resolution
  const gameSource = activeMatchBreakdown?.teams?.length
    ? [...activeMatchBreakdown.teams]
        .sort((a, b) => {
          const ar = Number(a.placement_rank) || 999;
          const br = Number(b.placement_rank) || 999;
          if (ar !== br) return ar - br;
          if ((Number(b.total_match_points) || 0) !== (Number(a.total_match_points) || 0)) {
            return (Number(b.total_match_points) || 0) - (Number(a.total_match_points) || 0);
          }
          return (Number(b.kills) || 0) - (Number(a.kills) || 0);
        })
        .map((t, idx) => ({
          team_id: t.team_id,
          slot_number: Number(t.slot_number) || 0,
          team_name: t.team_name,
          team_tag: resolveTeamTag(t.team_name, t.team_tag, t.slot_number),
          team_logo_url: t.team_logo_url || null,
          team_image_url: t.team_image_url || teamImageMap.get(Number(t.team_id)) || null,
          placement_rank: Number(t.placement_rank) || 0,
          wins_count: Number(t.placement_rank) === 1 ? 1 : 0,
          placement_points: Number(t.placement_points) || 0,
          kills: Number(t.kills) || 0,
          kill_points: Number(t.kill_points ?? (Number(t.kills) || 0) * killPointValue),
          total_points: Number(t.total_match_points) || 0,
          rank: Number(t.placement_rank) > 0 ? Number(t.placement_rank) : idx + 1,
        }))
    : liveMatchRows;

  const totalTeamLimit = Math.max(2, Math.min(24, Number(tournament?.total_teams) || 16));
  const rawRows = (isGameMode ? gameSource : overallSource).slice(0, totalTeamLimit);
  const rows = rawRows.map((r, idx) => ({
    ...r,
    rank: r.rank || idx + 1,
    team_image_url: r.team_image_url || teamImageMap.get(Number(r.team_id || r.id)) || null,
  }));

  // Winner showcase: authentic confirmed match winner ONLY (never fabricated!)
  let showcaseWinner = null;
  let showcaseMatchNum = targetMatchNum;
  let showcaseMapName = activeMatchBreakdown?.map_name || tournament?.current_map_name || '';

  if (isGameMode) {
    if (activeMatchBreakdown?.winner) {
      showcaseWinner = activeMatchBreakdown.winner;
      showcaseMatchNum = activeMatchBreakdown.match_number;
      showcaseMapName = activeMatchBreakdown.map_name || showcaseMapName;
    } else {
      const liveRank1 = liveMatchRows.find((r) => Number(r.placement_rank) === 1);
      if (liveRank1) {
        showcaseWinner = {
          team_id: liveRank1.team_id,
          team_name: liveRank1.team_name,
          team_tag: liveRank1.team_tag,
          team_logo_url: liveRank1.team_logo_url,
          team_image_url: liveRank1.team_image_url,
          kills: liveRank1.kills,
          placement_points: liveRank1.placement_points,
          total_match_points: liveRank1.total_points,
        };
      }
    }
  } else {
    const withWinner = effectiveBreakdown.filter((m) => Boolean(m.winner));
    const latestCompleted = withWinner[withWinner.length - 1] || null;
    if (latestCompleted?.winner) {
      showcaseWinner = latestCompleted.winner;
      showcaseMatchNum = latestCompleted.match_number;
      showcaseMapName = latestCompleted.map_name || showcaseMapName;
    } else {
      const liveRank1 = liveMatchRows.find((r) => Number(r.placement_rank) === 1);
      if (liveRank1) {
        showcaseWinner = {
          team_id: liveRank1.team_id,
          team_name: liveRank1.team_name,
          team_tag: liveRank1.team_tag,
          team_logo_url: liveRank1.team_logo_url,
          team_image_url: liveRank1.team_image_url,
          kills: liveRank1.kills,
          placement_points: liveRank1.placement_points,
          total_match_points: liveRank1.total_points,
        };
      }
    }
  }

  const resolvedMapLabel = showcaseMapName
    ? resolveMapEntry(tournament?.game_name, showcaseMapName).name.toUpperCase()
    : '';
  const completedCount = effectiveBreakdown.filter((m) => Boolean(m.winner)).length;
  const overallAfterMatch = completedCount > 0 ? completedCount : curMatchNum;
  const overallLeader = !isGameMode && rows.length > 0 && Number(rows[0]?.total_points || 0) > 0 ? rows[0] : null;

  // Balanced two-column split: Free Fire 12 -> 1-6 / 7-12; BGMI 16 -> 1-8 / 9-16
  const splitIdx = Math.ceil(rows.length / 2);
  const leftRows = rows.slice(0, splitIdx);
  const rightRows = rows.slice(splitIdx);
  const showKillPtsCol = killPointValue !== 1;
  const isDense = splitIdx >= 8;

  const renderColumnTable = (colRows, colKey) => (
    <div key={colKey} className={`osb-col-table ${isDense ? 'is-dense' : 'is-roomy'}`}>
      <div className={`osb-col-head ${showKillPtsCol ? 'has-kill-pts' : ''}`}>
        <span className="osb-ch-rank">RANK</span>
        <span className="osb-ch-team">TEAM</span>
        <span className="osb-ch-num">ELIMS</span>
        {showKillPtsCol && <span className="osb-ch-num">K.PTS</span>}
        <span className="osb-ch-num">PLACE</span>
        <span className="osb-ch-total">TOTAL</span>
      </div>
      <div className="osb-col-rows">
        {colRows.map((row, rIdx) => {
          const isLeader = row.rank === 1;
          const isCr = !isGameMode && championRushEnabled && Boolean(row.champion_rush_qualified);
          const logoSrc = row.team_logo_url ? resolveAssetUrl(row.team_logo_url) : null;
          return (
            <div
              key={row.team_id || `${colKey}-${rIdx}`}
              className={`osb-row-item ${isLeader ? 'is-leader' : ''} ${isCr ? 'is-cr' : ''} ${showKillPtsCol ? 'has-kill-pts' : ''}`}
              style={{ '--row-index': rIdx }}
            >
              <div className={`osb-r-rank ${isLeader ? 'is-leader' : ''}`}>
                {isCr && <CrownIcon size={15} color={crColor} className="osb-inline-crown" />}
                <span>#{row.rank}</span>
              </div>
              <div className="osb-r-team">
                {logoSrc ? (
                  <img src={logoSrc} alt={row.team_tag} className="osb-r-logo" />
                ) : (
                  <span className="osb-r-tag-fallback">{(row.team_tag || 'TM').slice(0, 4)}</span>
                )}
                <span className="osb-r-name">{row.team_name}</span>
                {!isGameMode && row.is_tournament_champion && (
                  <span className="osb-r-champ-pill">CHAMPION</span>
                )}
                {!isGameMode && Number(row.wins_count) > 0 && (
                  <span className="osb-r-win-count">
                    {row.wins_count} {winShort}
                  </span>
                )}
              </div>
              <div className="osb-r-num">{row.kills ?? 0}</div>
              {showKillPtsCol && <div className="osb-r-num">{row.kill_points ?? (Number(row.kills) || 0) * killPointValue}</div>}
              <div className="osb-r-num">{row.placement_points ?? 0}</div>
              <div className="osb-r-total">{row.total_points ?? 0}</div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const winnerPhotoUrl =
    showcaseWinner?.team_image_url || teamImageMap.get(Number(showcaseWinner?.team_id))
      ? resolveAssetUrl(showcaseWinner.team_image_url || teamImageMap.get(Number(showcaseWinner.team_id)))
      : null;
  const winnerLogoUrl = showcaseWinner?.team_logo_url ? resolveAssetUrl(showcaseWinner.team_logo_url) : null;

  return (
    <div
      ref={viewportRef}
      className={`overall-board-overlay osb-viewport ${visible ? 'board-open' : 'board-closed'} ${isLiveObs ? 'is-live-obs' : ''}`}
      data-standings-mode={mode}
      data-theme-id={theme.themeId}
      style={cssVars}
    >
      <div
        className="osb-canvas-1920"
        style={{
          transform: `scale(${scaleFactor})`,
          left: `${offset.left}px`,
          top: `${offset.top}px`,
        }}
      >
        {/* GPU-Accelerated Solid Broadcast Background Environment (unmounted when hidden) */}
        <BroadcastBackground
          style={bgCfg.style}
          intensity={bgCfg.intensity}
          lowMotion={bgCfg.lowMotion}
          active={visible}
        />

        <div className="osb-content">
          {/* Header Banner */}
          <header className="osb-header">
            <div className="osb-header-left">
              {organization?.logo_url ? (
                <img
                  src={resolveAssetUrl(organization.logo_url)}
                  alt={organization.org_name || 'Organization'}
                  className="osb-org-logo"
                />
              ) : (
                <div className="osb-org-fallback">
                  {(organization?.org_name || 'CP').slice(0, 2).toUpperCase()}
                </div>
              )}
              <div>
                <div className="osb-heading-title">
                  {isGameMode ? 'GAME STANDINGS' : 'OVERALL STANDINGS'}
                </div>
                <div className="osb-org-sub">
                  {tournament?.tournament_name || 'CHAMPIONSHIP SERIES'}
                  {tournament?.stage_label ? ` • ${tournament.stage_label}` : ''}
                  {tournament?.game_name ? ` • ${tournament.game_name === 'Free Fire' ? 'FREE FIRE MAX' : tournament.game_name}` : ''}
                </div>
              </div>
            </div>

            <div className="osb-header-right">
              {showKillPtsCol && (
                <div className="osb-scoring-pill">
                  1 ELIM = {killPointValue} PTS
                </div>
              )}
              <div className="osb-context-pill">
                {isGameMode
                  ? `MATCH ${String(showcaseMatchNum).padStart(2, '0')}${resolvedMapLabel ? ` • ${resolvedMapLabel}` : ''}`
                  : `AFTER MATCH ${String(overallAfterMatch).padStart(2, '0')}`}
              </div>
            </div>
          </header>

          {/* Match Winner Showcase Banner (Displayed ONLY when a real winner exists; zero fabrication) */}
          {showcaseWinner ? (
            <section className={`osb-winner-showcase ${winnerPhotoUrl ? 'has-photo' : 'no-photo'}`} aria-label="Match Winner Showcase">
              {winnerPhotoUrl && (
                <div className="osb-ws-photo-frame">
                  <img
                    src={winnerPhotoUrl}
                    alt={showcaseWinner.team_name}
                    className="osb-ws-photo"
                  />
                </div>
              )}

              <div className="osb-ws-center">
                <div className="osb-ws-logo-box">
                  {winnerLogoUrl ? (
                    <img
                      src={winnerLogoUrl}
                      alt={showcaseWinner.team_tag || showcaseWinner.team_name}
                      className="osb-ws-logo"
                    />
                  ) : (
                    <span className="osb-ws-logo-monogram">
                      {(showcaseWinner.team_tag || showcaseWinner.team_name || 'WIN').slice(0, 4).toUpperCase()}
                    </span>
                  )}
                </div>

                <div className="osb-ws-info">
                  <div className="osb-ws-kicker-row">
                    <span className="osb-ws-win-pill">{winLabel}</span>
                    <span className="osb-ws-context-lbl">
                      {isGameMode
                        ? `MATCH ${String(showcaseMatchNum).padStart(2, '0')} WINNER`
                        : `MATCH ${String(showcaseMatchNum).padStart(2, '0')} WINNER`}
                      {resolvedMapLabel ? ` • ${resolvedMapLabel}` : ''}
                    </span>
                  </div>
                  <div className="osb-ws-team-name">{showcaseWinner.team_name}</div>
                </div>
              </div>

              <div className="osb-ws-metrics">
                <div className="osb-ws-metric">
                  <span className="lbl">MATCH ELIMS</span>
                  <span className="val">{showcaseWinner.kills ?? 0}</span>
                </div>
                <div className="osb-ws-metric">
                  <span className="lbl">PLACE PTS</span>
                  <span className="val">{showcaseWinner.placement_points ?? 0}</span>
                </div>
                <div className="osb-ws-metric is-highlight">
                  <span className="lbl">MATCH PTS</span>
                  <span className="val">{showcaseWinner.total_match_points ?? 0}</span>
                </div>
                {overallLeader && (
                  <div className="osb-ws-metric is-leader-note">
                    <span className="lbl">STANDINGS #1</span>
                    <span className="val is-sm">{overallLeader.team_tag} ({overallLeader.total_points} PTS)</span>
                  </div>
                )}
              </div>
            </section>
          ) : (
            <section className="osb-awaiting-banner" aria-label="Tournament Status">
              <span className="osb-awaiting-badge">
                {isGameMode ? `MATCH ${String(targetMatchNum).padStart(2, '0')}` : 'TOURNAMENT IN PROGRESS'}
              </span>
              <span className="osb-awaiting-text">
                Awaiting confirmed match winner • {rows.length} Participating Squads Ranked
              </span>
            </section>
          )}

          {/* Balanced Two-Column Standings Table (1-6 / 7-12 or 1-8 / 9-16) */}
          <section className="osb-two-col-grid" aria-label="Standings Table">
            {renderColumnTable(leftRows, 'left')}
            {rightRows.length > 0 && renderColumnTable(rightRows, 'right')}
          </section>
        </div>
      </div>
    </div>
  );
};

export default OverallStandingsBoard;
