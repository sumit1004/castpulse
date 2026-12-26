import React, { useEffect, useRef, useState } from 'react';
import { resolveAssetUrl } from './OverlayRenderer';
import { resolveTeamTag } from '../utils/teamTag';
import CrownIcon from './CrownIcon';
import { API_URL } from '../utils/config';
import './OverallStandingsBoard.css';

function hexToRgb(hex) {
  const clean = String(hex || '').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 255, g: 208, b: 0 };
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

const OverallStandingsBoard = ({
  tournament,
  template,
  organization,
  standings = [],
  teams = [],
  visible = true,
  isLiveObs = false,
}) => {
  const viewportRef = useRef(null);
  const [scaleFactor, setScaleFactor] = useState(1);
  const [offset, setOffset] = useState({ left: 0, top: 0 });
  const [fetchedStandings, setFetchedStandings] = useState([]);

  useEffect(() => {
    if (!visible || !tournament?.stream_key) return;
    let cancelled = false;
    fetch(`${API_URL}/public/standings/${tournament.stream_key}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const list = data?.overallStandings || data?.standings;
        if (!cancelled && Array.isArray(list) && list.length > 0) {
          setFetchedStandings(list);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [visible, tournament?.stream_key]);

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

  const accentColor =
    template?.layout_geometry?.themeColors?.accentColor ||
    template?.accent_color ||
    '#ffd000';
  const rowBgColor =
    template?.layout_geometry?.themeColors?.rowBgColor || '#24145c';
  const textColor =
    template?.layout_geometry?.themeColors?.textColor || '#ffffff';

  const cssVars = {
    '--osb-accent': accentColor,
    '--osb-accent-text': getContrastText(accentColor),
    '--osb-accent-soft': hexToRgba(accentColor, 0.16, 1),
    '--osb-accent-glow': hexToRgba(accentColor, 0.35, 1),
    '--osb-row-bg': hexToRgba(rowBgColor, 0.92, 1),
    '--osb-row-bg-dark': hexToRgba(rowBgColor, 0.96, 0.55),
    '--osb-text': textColor,
  };

  const winLabel = tournament?.game_name === 'Free Fire' ? 'BOOYAH' : 'WWCD';
  const championRushEnabled = Boolean(tournament?.champion_rush_enabled);
  const afterMatchNum = Number(tournament?.current_match_number) || 1;
  const fallbackFromTeams = Array.isArray(teams) && teams.length > 0
    ? [...teams]
        .map((t) => {
          const kills = Number(t.kills || 0);
          const posPts = Number(t.placement_points ?? t.placementPoints ?? 0);
          const totalPts = Number(t.total_points ?? t.totalPoints ?? kills + posPts);
          return {
            team_id: t.id || t.team_id,
            team_name: t.team_name,
            team_tag: resolveTeamTag(t.team_name, t.team_tag, t.slot_number),
            team_logo_url: t.team_logo_url,
            champion_rush_qualified: championRushEnabled ? Boolean(t.champion_rush_qualified) : false,
            is_tournament_champion: Number(tournament?.champion_team_id) === Number(t.id || t.team_id),
            matches_played: 1,
            wins_count: Number(t.placement_rank) === 1 ? 1 : 0,
            placement_points: posPts,
            kills,
            total_points: totalPts,
          };
        })
        .sort((a, b) => b.total_points - a.total_points || b.kills - a.kills)
        .map((row, i) => ({ ...row, rank: i + 1 }))
    : [];

  const resolvedStandings =
    fetchedStandings.length > 0
      ? fetchedStandings
      : standings.length > 0
        ? standings
        : fallbackFromTeams;
  const rows = resolvedStandings.slice(0, 16);

  return (
    <div
      ref={viewportRef}
      className={`overall-board-overlay osb-viewport ${visible ? 'board-open' : 'board-closed'} ${isLiveObs ? 'is-live-obs' : ''}`}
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
        {/* Theme-Matched Animated Backdrop */}
        <div className="osb-backdrop-grid" />
        <div className="osb-light-beam osb-beam-1" />
        <div className="osb-light-beam osb-beam-2" />

        {organization?.logo_url && (
          <img
            src={resolveAssetUrl(organization.logo_url)}
            alt=""
            aria-hidden="true"
            className="osb-bg-watermark"
          />
        )}

        {/* Main Content Container */}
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
                  {(organization?.org_name || 'BS').slice(0, 2).toUpperCase()}
                </div>
              )}
              <div>
                <div className="osb-tourney-name">
                  {tournament?.tournament_name || 'CHAMPIONSHIP SERIES'}
                </div>
                <div className="osb-org-sub">
                  {organization?.org_name || 'OFFICIAL BROADCAST'} • {tournament?.game_name || 'ESPORTS'}
                </div>
              </div>
            </div>

            <div className="osb-header-right">
              <div className="osb-title-badge">
                <span>OVERALL STANDINGS</span>
              </div>
              <div className="osb-after-pill">
                AFTER MATCH {afterMatchNum}
              </div>
            </div>
          </header>

          {/* Hero Top-3 Podium (when at least 4 teams exist) */}
          {rows.length >= 4 && (
            <section className="osb-podium-row" aria-label="Top 3 Teams">
              {[rows[1], rows[0], rows[2]].map((team, slotIdx) => {
                if (!team) return null;
                const rank = team.rank || (slotIdx === 0 ? 2 : slotIdx === 1 ? 1 : 3);
                const isFirst = rank === 1;
                return (
                  <div
                    key={team.team_id || `podium-${rank}`}
                    className={`osb-podium-card is-podium-${rank}`}
                    style={{ '--podium-delay': `${isFirst ? 120 : slotIdx === 0 ? 180 : 220}ms` }}
                  >
                    {isFirst && (
                      <div className="osb-podium-crown" aria-hidden="true">
                        <svg viewBox="0 0 24 24" fill="currentColor" width="26" height="26">
                          <path d="M5 16L3 5l5.5 5L12 4l3.5 6L21 5l-2 11H5zm14 3c0 .6-.4 1-1 1H6c-.6 0-1-.4-1-1v-1h14v1z" />
                        </svg>
                      </div>
                    )}

                    <div className="osb-podium-top">
                      <span className={`osb-podium-medal is-rank-${rank}`}>
                        {championRushEnabled && team.champion_rush_qualified && (
                          <CrownIcon size={18} className="osb-inline-crown" />
                        )}
                        #{rank}
                      </span>
                      <span className="osb-podium-win-badge">
                        {team.is_tournament_champion ? (
                          <>
                            <CrownIcon size={13} />
                            TOURNAMENT CHAMPION
                          </>
                        ) : (
                          <>
                            <svg viewBox="0 0 24 24" fill="currentColor" width="13" height="13">
                              <path d="M5 16L3 5l5.5 5L12 4l3.5 6L21 5l-2 11H5zm14 3c0 .6-.4 1-1 1H6c-.6 0-1-.4-1-1v-1h14v1z" />
                            </svg>
                            {team.wins_count || 0} {winLabel}
                          </>
                        )}
                      </span>
                    </div>

                    <div className="osb-podium-identity">
                      {team.team_logo_url ? (
                        <img
                          src={resolveAssetUrl(team.team_logo_url)}
                          alt={team.team_tag || team.team_name}
                          className="osb-podium-logo"
                        />
                      ) : (
                        <div className="osb-podium-logo-fallback">
                          {(team.team_tag || team.team_name || 'TM').slice(0, 4)}
                        </div>
                      )}
                      <div className="osb-podium-names">
                        <div className="osb-podium-team-name">{team.team_name}</div>
                        <div className="osb-podium-team-tag">{team.team_tag}</div>
                      </div>
                    </div>

                    <div className="osb-podium-stats">
                      <div className="osb-podium-stat">
                        <span className="osb-podium-stat-label">ELIMS</span>
                        <span className="osb-podium-stat-val">{team.kills || 0}</span>
                      </div>
                      <div className="osb-podium-stat">
                        <span className="osb-podium-stat-label">POS PTS</span>
                        <span className="osb-podium-stat-val">{team.placement_points || 0}</span>
                      </div>
                      <div className="osb-podium-stat is-total">
                        <span className="osb-podium-stat-label">TOTAL PTS</span>
                        <span className="osb-podium-stat-val">{team.total_points || 0}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </section>
          )}

          {/* Table Column Headers */}
          <div className="osb-table-head">
            <span className="osb-col-rank">RANK</span>
            <span className="osb-col-team">TEAM</span>
            <span className="osb-col-num">MATCHES</span>
            <span className="osb-col-num">{winLabel}</span>
            <span className="osb-col-num">POS PTS</span>
            <span className="osb-col-num">ELIMS</span>
            <span className="osb-col-total">TOTAL PTS</span>
          </div>

          {/* Staggered Animated Rows (#4-#16 when podium shown, else #1-#16) */}
          <div className="osb-rows-list">
            {(rows.length >= 4 ? rows.slice(3) : rows).map((row, idx) => {
              const rank = row.rank || (rows.length >= 4 ? idx + 4 : idx + 1);
              const isCr = championRushEnabled && Boolean(row.champion_rush_qualified);
              return (
                <div
                  key={row.team_id || idx}
                  className={`osb-row ${rank === 1 ? 'is-rank-1' : ''}`}
                  style={{ '--row-index': idx }}
                >
                  <div className={`osb-cell-rank ${rank === 1 ? 'is-first' : ''}`}>
                    {isCr && <CrownIcon size={16} className="osb-inline-crown" />}
                    <span>#{rank}</span>
                  </div>

                  <div className="osb-cell-team">
                    {row.team_logo_url ? (
                      <img
                        src={resolveAssetUrl(row.team_logo_url)}
                        alt={row.team_tag}
                        className="osb-team-logo"
                      />
                    ) : (
                      <span className="osb-team-tag-fallback">{row.team_tag}</span>
                    )}
                    <span className="osb-team-name">{row.team_name}</span>
                  </div>

                  <div className="osb-cell-num">{row.matches_played || 0}</div>

                  <div className="osb-cell-num osb-cell-wins">
                    {(row.wins_count || 0) > 0 && (
                      <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16" className="osb-trophy-icon">
                        <path d="M5 16L3 5l5.5 5L12 4l3.5 6L21 5l-2 11H5zm14 3c0 .6-.4 1-1 1H6c-.6 0-1-.4-1-1v-1h14v1z" />
                      </svg>
                    )}
                    <span>{row.wins_count || 0}</span>
                  </div>

                  <div className="osb-cell-num">{row.placement_points || 0}</div>
                  <div className="osb-cell-num">{row.kills || 0}</div>
                  <div className="osb-cell-total">{row.total_points || 0}</div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

export default OverallStandingsBoard;
