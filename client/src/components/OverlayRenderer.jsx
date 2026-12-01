import React, { useEffect, useRef, useState } from 'react';
import './OverlayRenderer.css';

export const DEFAULT_LAYOUT_GEOMETRY = {
  autoTop4Mode: true,
  themeColors: {
    accentColor: '#ffd000',
    rowBgColor: '#24145c',
    textColor: '#ffffff',
    aliveBarColor: '#ffd000',
  },
  leaderboard: { visible: true, x: 1892, y: 185, anchor: 'top-right', width: 350, scale: 1.0, rowSize: 'standard' },
  matchRibbon: { visible: true, x: 1892, y: 1052, anchor: 'bottom-right', scale: 1.0 },
  top4Box: { visible: false, x: 960, y: 20, anchor: 'top-center', scale: 1.0 },
  tournamentPill: { visible: true, x: 28, y: 28, anchor: 'top-left', scale: 1.0 },
  telemetryBar: { visible: true, x: 1892, y: 24, anchor: 'top-right', scale: 1.0 },
};

function hexToRgb(hex) {
  const clean = String(hex || '').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 36, g: 20, b: 92 };
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function hexToRgba(hex, alpha = 1, darkenFactor = 1) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${Math.round(r * darkenFactor)}, ${Math.round(g * darkenFactor)}, ${Math.round(b * darkenFactor)}, ${alpha})`;
}

function getContrastText(hex) {
  const { r, g, b } = hexToRgb(hex);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? '#110c00' : '#ffffff';
}

function getAnchorTransform(anchor, scale = 1, fallbackAnchor = 'top-left') {
  const a = anchor || fallbackAnchor;
  const tx = a.endsWith('right') ? '-100%' : a.endsWith('center') || a === 'center' ? '-50%' : '0%';
  const ty = a.startsWith('bottom') ? '-100%' : a.startsWith('middle') || a === 'center' ? '-50%' : '0%';
  return `translate(${tx}, ${ty}) scale(${scale})`;
}

import { getMediaUrl, resolveAssetUrl } from '../utils/mediaUrl';
export { getMediaUrl, resolveAssetUrl };

function formatOrdinal(n) {
  const s = ['TH', 'ST', 'ND', 'RD'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

function formatTimerMMSS(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds || 0));
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

const OverlayRenderer = ({
  tournament,
  template,
  organization,
  teams = [],
  matchLabel = 'GAME 1',
  stageLabel = 'GRAND FINALS',
  eliminationBanner = null,
  winnerBanner = null,
  widgetVisibility = {
    hideAll: false,
    autoTop4Mode: true,
    showLeaderboard: true,
    showMatchRibbon: true,
    showTop4: true,
    showTournamentPill: true,
    showTelemetryBar: true,
    showExtraGraphics: true,
    showTotalPts: false,
  },
  timerState = { running: false, seconds: 0, updatedAt: Date.now() },
  isLiveObs = false,
  showSafeZones = false,
  backdropClass = '',
  editable = false,
  selectedId = null,
  onSelectElement,
  onDragElement,
}) => {
  const viewportRef = useRef(null);
  const [scaleFactor, setScaleFactor] = useState(1);
  const [offset, setOffset] = useState({ left: 0, top: 0 });
  const [displaySeconds, setDisplaySeconds] = useState(timerState?.seconds || 0);
  const dragStateRef = useRef(null);

  useEffect(() => {
    const computeSeconds = () => {
      const base = Number(timerState?.seconds) || 0;
      if (!timerState?.running || !timerState?.updatedAt) return base;
      const elapsed = Math.floor((Date.now() - timerState.updatedAt) / 1000);
      return Math.max(0, base + elapsed);
    };

    setDisplaySeconds(computeSeconds());
    if (!timerState?.running) return;

    const interval = setInterval(() => {
      setDisplaySeconds(computeSeconds());
    }, 500);
    return () => clearInterval(interval);
  }, [timerState?.running, timerState?.seconds, timerState?.updatedAt]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const updateScale = () => {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const scale = Math.min(rect.width / 1920, rect.height / 1080);
      const scaledW = 1920 * scale;
      const scaledH = 1080 * scale;
      setScaleFactor(scale);
      setOffset({
        left: Math.max(0, (rect.width - scaledW) / 2),
        top: Math.max(0, (rect.height - scaledH) / 2),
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

  const geometry = {
    autoTop4Mode: template?.layout_geometry?.autoTop4Mode ?? DEFAULT_LAYOUT_GEOMETRY.autoTop4Mode,
    themeColors: {
      ...DEFAULT_LAYOUT_GEOMETRY.themeColors,
      ...(template?.layout_geometry?.themeColors || {}),
    },
    leaderboard: { ...DEFAULT_LAYOUT_GEOMETRY.leaderboard, ...(template?.layout_geometry?.leaderboard || {}) },
    matchRibbon: { ...DEFAULT_LAYOUT_GEOMETRY.matchRibbon, ...(template?.layout_geometry?.matchRibbon || {}) },
    top4Box: { ...DEFAULT_LAYOUT_GEOMETRY.top4Box, ...(template?.layout_geometry?.top4Box || {}) },
    tournamentPill: { ...DEFAULT_LAYOUT_GEOMETRY.tournamentPill, ...(template?.layout_geometry?.tournamentPill || {}) },
    telemetryBar: { ...DEFAULT_LAYOUT_GEOMETRY.telemetryBar, ...(template?.layout_geometry?.telemetryBar || {}) },
  };

  const extraElements = Array.isArray(template?.extra_elements) ? template.extra_elements : [];
  const rawOpacity = template?.bg_opacity;
  const bgOpacity =
    rawOpacity !== undefined && rawOpacity !== null && Number(rawOpacity) > 0
      ? Math.max(0.25, Math.min(1, Number(rawOpacity)))
      : 0.92;
  const maxTeams = Number(template?.max_leaderboard_teams) > 0 ? Number(template.max_leaderboard_teams) : 16;

  const accentColor =
    template?.layout_geometry?.themeColors?.accentColor ||
    template?.accent_color ||
    '#ffd000';
  const rowBgColor =
    template?.layout_geometry?.themeColors?.rowBgColor || '#24145c';
  const textColor =
    template?.layout_geometry?.themeColors?.textColor || '#ffffff';
  const aliveBarColor =
    template?.layout_geometry?.themeColors?.aliveBarColor || accentColor;

  const canvasThemeVars = {
    '--ov-accent': accentColor,
    '--ov-accent-text': getContrastText(accentColor),
    '--ov-row-bg': hexToRgba(rowBgColor, bgOpacity, 1),
    '--ov-row-bg-dark': hexToRgba(rowBgColor, Math.min(1, bgOpacity + 0.04), 0.58),
    '--ov-row-badge-bg': hexToRgba(rowBgColor, 0.95, 1.35),
    '--ov-text': textColor,
    '--ov-alive': aliveBarColor,
    '--ov-border-accent': hexToRgba(accentColor, 0.45, 1),
  };

  const isFlagOn = (val) => (val === undefined || val === null ? true : val !== false && val !== 0);
  const showRank = isFlagOn(template?.show_rank);
  const showLogo = isFlagOn(template?.show_logo);
  const showAliveDots = isFlagOn(template?.show_alive_dots);
  const showKills = isFlagOn(template?.show_kills);
  const showTotalPts =
    widgetVisibility.showTotalPts !== undefined
      ? Boolean(widgetVisibility.showTotalPts)
      : template?.show_total_pts === true || template?.show_total_pts === 1;

  const killPointValue = Number(tournament?.kill_point_value) || 1;

  // Exact Points Calculation Rule: previousMatchesPoints + liveMatchKillPoints (no live placement pts)
  const fullSortedTeams = [...teams]
    .map((team) => {
      const previousMatchesPoints = Number(team.previous_points) || 0;
      const liveMatchKillPoints = (Number(team.kills) || 0) * killPointValue;
      const displayedTotalPoints = previousMatchesPoints + liveMatchKillPoints;
      return { ...team, total_points: displayedTotalPoints };
    })
    .sort((a, b) => {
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

  const sortedTeams = fullSortedTeams.slice(0, maxTeams);
  const aliveTeams = fullSortedTeams.filter((t) => !t.is_eliminated);
  const aliveTeamsCount = aliveTeams.length;
  const alivePlayersCount = teams.reduce((sum, t) => {
    if (t.is_eliminated) return sum;
    const aliveInSquad = [t.p1_alive, t.p2_alive, t.p3_alive, t.p4_alive].filter(
      (v) => v !== false && v !== 0
    ).length;
    return sum + aliveInSquad;
  }, 0);

  const handlePointerDown = (e, elementType, elementId, currentX, currentY) => {
    if (!editable) return;
    e.stopPropagation();
    onSelectElement?.(elementId);

    dragStateRef.current = {
      elementType,
      elementId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: currentX,
      startY: currentY,
    };

    const handlePointerMove = (moveEvent) => {
      if (!dragStateRef.current) return;
      const dx = (moveEvent.clientX - dragStateRef.current.startClientX) / scaleFactor;
      const dy = (moveEvent.clientY - dragStateRef.current.startClientY) / scaleFactor;
      const nextX = Math.max(0, Math.min(1880, Math.round(dragStateRef.current.startX + dx)));
      const nextY = Math.max(0, Math.min(1040, Math.round(dragStateRef.current.startY + dy)));
      onDragElement?.(dragStateRef.current.elementType, dragStateRef.current.elementId, nextX, nextY);
    };

    const handlePointerUp = () => {
      dragStateRef.current = null;
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
  };

  const rowHeight =
    geometry.leaderboard.rowSize === 'compact'
      ? 26
      : geometry.leaderboard.rowSize === 'large'
      ? 38
      : 32;

  const hideAll = Boolean(widgetVisibility.hideAll);
  const autoTop4Enabled =
    widgetVisibility.autoTop4Mode !== undefined
      ? Boolean(widgetVisibility.autoTop4Mode)
      : Boolean(geometry.autoTop4Mode);

  const isFinalFourActive = autoTop4Enabled && !editable && aliveTeamsCount > 0 && aliveTeamsCount <= 4;

  const isTournamentPillVisible =
    !hideAll &&
    widgetVisibility.showTournamentPill !== false &&
    widgetVisibility.sponsors !== false &&
    geometry.tournamentPill.visible !== false;

  const isTelemetryBarVisible =
    !hideAll &&
    widgetVisibility.showTelemetryBar !== false &&
    geometry.telemetryBar.visible !== false;

  const isLeaderboardVisible =
    !hideAll &&
    !isFinalFourActive &&
    widgetVisibility.showLeaderboard !== false &&
    widgetVisibility.leaderboard !== false &&
    geometry.leaderboard.visible !== false;

  const isMatchRibbonVisible =
    !hideAll &&
    widgetVisibility.showMatchRibbon !== false &&
    widgetVisibility.matchRibbon !== false &&
    geometry.matchRibbon.visible !== false;

  const isTop4Visible =
    !hideAll &&
    (isFinalFourActive
      ? widgetVisibility.showTop4 !== false
      : !autoTop4Enabled && widgetVisibility.showTop4 !== false);

  const isExtraGraphicsVisible =
    !hideAll && widgetVisibility.showExtraGraphics !== false;

  return (
    <div
      ref={viewportRef}
      className={`overlay-scale-viewport ${isLiveObs ? 'is-live-obs' : ''} ${backdropClass}`}
    >
      <div
        className={`overlay-canvas-1920 ${isLiveObs ? 'is-live-obs' : ''}`}
        style={{
          ...canvasThemeVars,
          transform: `scale(${scaleFactor})`,
          left: `${offset.left}px`,
          top: `${offset.top}px`,
        }}
      >
        {/* Safe Zone Guides in Studio */}
        {showSafeZones && (
          <div className="ov-safe-zones">
            <div className="ov-safe-action" />
            <div className="ov-safe-title" />
          </div>
        )}

        {/* 1. Top-Left Tournament Header Pill */}
        <div
          className={`ov-widget ${editable ? 'is-editable' : ''} ${selectedId === 'tournamentPill' ? 'is-selected' : ''}`}
          style={{
            left: `${geometry.tournamentPill.x}px`,
            top: `${geometry.tournamentPill.y}px`,
            transform: getAnchorTransform(geometry.tournamentPill.anchor, geometry.tournamentPill.scale || 1, 'top-left'),
          }}
          onPointerDown={(e) =>
            handlePointerDown(e, 'widget', 'tournamentPill', geometry.tournamentPill.x, geometry.tournamentPill.y)
          }
        >
          <div
            className={`ov-tournament-pill top-left-widget ${isTournamentPillVisible ? 'hud-visible' : 'hud-hidden'}`}
            style={{ opacity: isTournamentPillVisible ? 1 : 0 }}
          >
            <span className="ov-pill-title">{tournament?.tournament_name || 'CHAMPIONSHIP SERIES'}</span>
            <span className="ov-pill-divider" />
            <span className="ov-pill-game">{tournament?.game_name || 'BATTLE ROYALE'}</span>
          </div>
        </div>

        {/* 2. Top-Right Live Match Telemetry Bar (Timer + Alive Teams + Alive Players) */}
        <div
          className={`ov-widget ${editable ? 'is-editable' : ''} ${selectedId === 'telemetryBar' ? 'is-selected' : ''}`}
          style={{
            left: `${geometry.telemetryBar.x}px`,
            top: `${geometry.telemetryBar.y}px`,
            transform: getAnchorTransform(geometry.telemetryBar.anchor, geometry.telemetryBar.scale || 1, 'top-left'),
          }}
          onPointerDown={(e) =>
            handlePointerDown(e, 'widget', 'telemetryBar', geometry.telemetryBar.x, geometry.telemetryBar.y)
          }
        >
          <div className={`ov-telemetry-bar telemetry-bar-widget ${isTelemetryBarVisible ? 'hud-visible' : 'hud-hidden'}`}>
            <div className="ov-tele-segment ov-tele-timer">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" width="14" height="14">
                <circle cx="12" cy="12" r="9" />
                <polyline points="12 7 12 12 15 14" />
              </svg>
              <span>{formatTimerMMSS(displaySeconds)}</span>
            </div>

            <div className="ov-tele-segment" title="Alive Teams">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" width="14" height="14">
                <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
                <line x1="4" y1="22" x2="4" y2="15" />
              </svg>
              <span className="ov-tele-num">{aliveTeamsCount}</span>
            </div>

            <div className="ov-tele-segment" title="Alive Players">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" width="14" height="14">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
              <span className="ov-tele-num">{alivePlayersCount}</span>
            </div>
          </div>
        </div>

        {/* 3. OVERALL STANDINGS Live Leaderboard */}
        <div
          className={`ov-widget ${editable ? 'is-editable' : ''} ${selectedId === 'leaderboard' ? 'is-selected' : ''}`}
          style={{
            left: `${geometry.leaderboard.x}px`,
            top: `${geometry.leaderboard.y}px`,
            width: `${geometry.leaderboard.width || 350}px`,
            transform: getAnchorTransform(geometry.leaderboard.anchor, geometry.leaderboard.scale || 1, 'top-left'),
          }}
          onPointerDown={(e) =>
            handlePointerDown(e, 'widget', 'leaderboard', geometry.leaderboard.x, geometry.leaderboard.y)
          }
        >
          <div className={`ov-leaderboard leaderboard-widget ${isLeaderboardVisible ? 'hud-visible' : 'hud-hidden'}`}>
            {/* Unified Compact Header Bar */}
            <div className="ov-gs-header">
              <div className="ov-gs-title-plate">
                <span>GAME STANDINGS</span>
              </div>
              <div className="ov-gs-cols-plate">
                {showKills && <span className="ov-gs-col-lbl">ELIMS</span>}
                {showTotalPts && <span className="ov-gs-col-lbl">TOTAL</span>}
                {showAliveDots && <span className="ov-gs-col-spacer" />}
              </div>
            </div>

            <div className="ov-lb-rows leaderboard-body">
              {sortedTeams.map((team, idx) => {
                const rank = idx + 1;
                const isEliminated = Boolean(team.is_eliminated);
                const teamTag = (team.team_tag || team.team_name || `T${idx + 1}`).toUpperCase();
                const logoSrc = resolveAssetUrl(team.team_logo_url);

                return (
                  <div
                    key={team.id || team.slot_number || idx}
                    className={`ov-lb-row standings-row ${isEliminated ? 'is-eliminated' : ''}`}
                    style={{
                      height: `${rowHeight}px`,
                      '--row-index': idx,
                    }}
                  >
                    {/* Left Angled Crest Zone (Rank + Logo) */}
                    {(showRank || showLogo) && (
                      <div className={`ov-gs-left-crest ${rank === 1 ? 'is-first' : ''}`}>
                        {showRank && <span className="ov-gs-rank">{formatOrdinal(rank)}</span>}
                        {showLogo && (
                          <div className="ov-team-logo-wrap">
                            {logoSrc ? (
                              <img src={logoSrc} alt={teamTag} className="ov-team-logo-img" />
                            ) : (
                              <span className="ov-team-logo-fallback">{teamTag.slice(0, 2)}</span>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Right Data Zone */}
                    <div className="ov-gs-right-data">
                      <span className="ov-team-tag">{teamTag}</span>

                      <div className="ov-stats-cell">
                        {showKills && <span className="ov-stat-num">{team.kills || 0}</span>}
                        {showKills && showTotalPts && <span className="ov-stat-sep" />}
                        {showTotalPts && (
                          <span className="ov-stat-num ov-stat-pts">{team.total_points || 0}</span>
                        )}
                        {showAliveDots && (
                          <div className="ov-alive-bars" aria-label="Squad status">
                            {[1, 2, 3, 4].map((pIdx) => {
                              const isAlive =
                                team[`p${pIdx}_alive`] !== false && team[`p${pIdx}_alive`] !== 0;
                              return (
                                <span
                                  key={pIdx}
                                  className={`ov-alive-bar ${isAlive ? 'is-alive' : 'is-dead'}`}
                                />
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* 4. Top-Center 4-Squad Strip Widget */}
        <div
          className={`ov-widget ${editable ? 'is-editable' : ''} ${selectedId === 'top4Box' ? 'is-selected' : ''}`}
          style={{
            left: `${geometry.top4Box.x}px`,
            top: `${geometry.top4Box.y}px`,
          }}
          onPointerDown={(e) =>
            handlePointerDown(e, 'widget', 'top4Box', geometry.top4Box.x, geometry.top4Box.y)
          }
        >
          <div
            className={`ov-top4-strip top4-widget ${isTop4Visible ? 'hud-visible' : 'hud-hidden'}`}
            style={{ '--widget-scale': geometry.top4Box.scale || 1 }}
          >
            {(aliveTeams.length > 0 ? aliveTeams : sortedTeams).slice(0, 4).map((team, idx) => {
              const teamTag = (team.team_tag || team.team_name || `T${idx + 1}`).toUpperCase();
              const logoSrc = resolveAssetUrl(team.team_logo_url);
              const aliveCount = team.is_eliminated
                ? 0
                : [team.p1_alive, team.p2_alive, team.p3_alive, team.p4_alive].filter(
                    (v) => v !== false && v !== 0
                  ).length;

              return (
                <div key={team.id || idx} className="ov-top4-card">
                  <div className="ov-top4-card-inner">
                    {/* 1. Team Logo */}
                    <div className="ov-top4-logo-wrap">
                      {logoSrc ? (
                        <img src={logoSrc} alt={teamTag} className="ov-top4-logo" />
                      ) : (
                        <span className="ov-top4-logo-fallback">{teamTag.slice(0, 2)}</span>
                      )}
                    </div>

                    {/* 2. Alive Players Count & Bars */}
                    <div className="ov-top4-alive-wrap">
                      <div className="ov-alive-bars">
                        {[1, 2, 3, 4].map((pIdx) => {
                          const isAlive =
                            !team.is_eliminated &&
                            team[`p${pIdx}_alive`] !== false &&
                            team[`p${pIdx}_alive`] !== 0;
                          return (
                            <span
                              key={pIdx}
                              className={`ov-alive-bar ${isAlive ? 'is-alive' : 'is-dead'}`}
                            />
                          );
                        })}
                      </div>
                      <span className="ov-top4-alive-badge">{aliveCount}/4</span>
                    </div>

                    {/* 3. Total Points */}
                    <div className="ov-top4-pts-wrap">
                      <span className="ov-top4-pts-val">{team.total_points || 0}</span>
                      <span className="ov-top4-pts-label">PTS</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 5. Organization Emblem & Match Stage Ribbon */}
        <div
          className={`ov-widget ${editable ? 'is-editable' : ''} ${selectedId === 'matchRibbon' ? 'is-selected' : ''}`}
          style={{
            left: `${geometry.matchRibbon.x}px`,
            top: `${geometry.matchRibbon.y}px`,
            transform: getAnchorTransform(geometry.matchRibbon.anchor, geometry.matchRibbon.scale || 1, 'top-left'),
          }}
          onPointerDown={(e) =>
            handlePointerDown(e, 'widget', 'matchRibbon', geometry.matchRibbon.x, geometry.matchRibbon.y)
          }
        >
          <div className={`ov-match-ribbon-wrap match-ribbon-widget ${isMatchRibbonVisible ? 'hud-visible' : 'hud-hidden'}`}>
            {organization?.logo_url ? (
              <img
                src={resolveAssetUrl(organization.logo_url)}
                alt={organization.org_name || 'Organization Emblem'}
                className="ov-org-emblem"
              />
            ) : (
              <div className="ov-org-emblem-fallback" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="#ffd000" strokeWidth="1.75" width="44" height="44">
                  <path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3z" fill="rgba(35,20,89,0.9)" />
                  <path d="M9 12l2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
            )}

            <div className="ov-dual-ribbon">
              <div className="ov-ribbon-gold">
                {tournament?.current_match_number ? `MATCH ${tournament.current_match_number}` : matchLabel || 'MATCH 1'}
              </div>
              <div className="ov-ribbon-purple">
                {(tournament?.current_map_name || tournament?.tournament_name || stageLabel || 'ERANGEL').toUpperCase()}
              </div>
            </div>
          </div>
        </div>

        {/* 6. Custom Extra Images / Graphics Layer */}
        {extraElements.map((el) => (
          <div
            key={el.id}
            className={`ov-widget ov-extra-image-wrap ${editable ? 'is-editable' : ''} ${selectedId === el.id ? 'is-selected' : ''}`}
            style={{
              left: `${el.x ?? 40}px`,
              top: `${el.y ?? 900}px`,
              width: `${el.width ?? 180}px`,
              transform: getAnchorTransform(el.anchor, 1, 'top-left'),
            }}
            onPointerDown={(e) => handlePointerDown(e, 'extra', el.id, el.x ?? 40, el.y ?? 900)}
          >
            <div
              className={`extra-graphic-item ${isExtraGraphicsVisible ? 'hud-visible' : 'hud-hidden'}`}
              style={{ '--item-opacity': el.opacity ?? 1 }}
            >
              <img
                src={resolveAssetUrl(el.url)}
                alt={el.label || 'Custom Graphic'}
                className="ov-extra-image"
                draggable={false}
              />
            </div>
          </div>
        ))}

        {/* 7. Cinematic Elimination Pop-Up Banner */}
        {eliminationBanner && (
          <div className="ov-elim-banner">
            <div className="ov-elim-accent" />
            {eliminationBanner.teamLogoUrl ? (
              <img
                src={resolveAssetUrl(eliminationBanner.teamLogoUrl)}
                alt={eliminationBanner.teamTag}
                className="ov-elim-logo"
              />
            ) : (
              <div className="ov-elim-logo-fallback">
                {(eliminationBanner.teamTag || 'TM').slice(0, 3)}
              </div>
            )}
            <div>
              <div className="ov-elim-label">TEAM ELIMINATED</div>
              <div className="ov-elim-team">
                {eliminationBanner.teamName} [{eliminationBanner.teamTag}] • {eliminationBanner.kills} KILLS
              </div>
            </div>
            <div className="ov-elim-rank">#{eliminationBanner.rank}</div>
          </div>
        )}

        {/* 8. Clean Minimal Champion Reveal + Full-Screen Animated Victory Typography */}
        {winnerBanner && (
          <div className="ov-champion-stage" role="status" aria-live="polite">
            {/* Full-Screen 1920x1080 Animated Victory Text Layer */}
            <div className="ov-champ-victory-bg" aria-hidden="true">
              {tournament?.game_name === 'Free Fire' ? (
                <div className="ov-champ-victory-text ov-champ-vt-ff">
                  BOOYAH!
                </div>
              ) : (
                <div className="ov-champ-victory-text ov-champ-vt-bgmi">
                  <span>WINNER WINNER</span>
                  <span>CHICKEN DINNER</span>
                </div>
              )}
            </div>

            {/* Clean Floating Hero Elements (Logo, Ribbon, Team Name only) */}
            <div className="ov-champ-floating-core">
              <div className="ov-champ-logo-wrap">
                {winnerBanner.team_logo_url ? (
                  <img
                    src={resolveAssetUrl(winnerBanner.team_logo_url)}
                    alt={winnerBanner.team_tag || winnerBanner.team_name}
                    className="ov-champ-logo-img"
                  />
                ) : (
                  <span className="ov-champ-logo-monogram">
                    {(winnerBanner.team_tag || winnerBanner.team_name || 'WIN').slice(0, 4).toUpperCase()}
                  </span>
                )}
              </div>

              <div className="ov-champ-ribbon">
                <span>&#9733; MATCH CHAMPION &#9733;</span>
              </div>

              <div className="ov-champ-team-name">
                {winnerBanner.team_name || winnerBanner.team_tag}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default OverlayRenderer;
