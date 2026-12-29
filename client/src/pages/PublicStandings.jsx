import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import { io } from 'socket.io-client';
import { publicApi } from '../api/client';
import { SOCKET_URL } from '../utils/config';
import { resolveAssetUrl } from '../components/OverlayRenderer';
import BrandLogo from '../components/BrandLogo';
import CrownIcon from '../components/CrownIcon';
import { resolveBroadcastTheme, buildThemeCssVars } from '../utils/broadcastTheme';
import { getGameConfig } from '../utils/gameConfig';
import './PublicStandings.css';

function formatRelativeUpdate(ts) {
  if (!ts) return 'Just now';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return 'Just now';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

const PublicStandings = () => {
  const { streamKey } = useParams();
  const [data, setData] = useState(null);
  const [filterMatch, setFilterMatch] = useState('overall');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [connectionState, setConnectionState] = useState('connecting'); // 'live' | 'connecting' | 'offline'
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);
  const [expandedTeamId, setExpandedTeamId] = useState(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const prevRanksRef = useRef(new Map());
  const [rankDeltas, setRankDeltas] = useState({});
  const copyTimerRef = useRef(null);

  const fetchStandings = useCallback(
    async ({ silent = false } = {}) => {
      if (!streamKey) return;
      if (!silent) setLoading(true);
      try {
        const res = await publicApi.getStandings(streamKey);
        const nextData = res.data;
        if (nextData?.overallStandings) {
          const prevMap = prevRanksRef.current;
          const nextDeltas = {};
          const nextMap = new Map();
          nextData.overallStandings.forEach((row) => {
            const tid = Number(row.team_id);
            const curRank = Number(row.rank);
            nextMap.set(tid, curRank);
            if (prevMap.has(tid)) {
              const delta = prevMap.get(tid) - curRank;
              if (delta !== 0) nextDeltas[tid] = delta;
            }
          });
          prevRanksRef.current = nextMap;
          if (Object.keys(nextDeltas).length > 0) {
            setRankDeltas(nextDeltas);
          }
        }
        setData(nextData);
        setError(null);
        setLastUpdatedAt(Date.now());
      } catch (err) {
        if (!silent) {
          setError('Tournament standings not found or unavailable.');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [streamKey]
  );

  useEffect(() => {
    fetchStandings({ silent: false });
  }, [fetchStandings]);

  // Live Socket.IO spectator synchronization (read-only) with graceful reconnect
  useEffect(() => {
    if (!streamKey) return undefined;

    const socket = io(SOCKET_URL, {
      transports: ['polling', 'websocket'],
      reconnection: true,
      reconnectionAttempts: 20,
      reconnectionDelay: 1200,
    });

    const handleConnect = () => {
      setConnectionState('live');
      socket.emit('join_match', { streamKey });
    };

    const handleDisconnect = () => {
      setConnectionState('offline');
    };

    const handleReconnectAttempt = () => {
      setConnectionState('connecting');
    };

    const handleLiveSync = () => {
      fetchStandings({ silent: true });
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.io.on('reconnect_attempt', handleReconnectAttempt);
    socket.on('match_state_updated', handleLiveSync);
    socket.on('match_updated', handleLiveSync);
    socket.on('tournament_updated', handleLiveSync);
    socket.on('tournament_completed', handleLiveSync);
    socket.on('tournament_points_reset', handleLiveSync);

    return () => {
      socket.disconnect();
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, [streamKey, fetchStandings]);

  // Set tournament-specific page title
  useEffect(() => {
    if (!data?.tournament?.tournament_name) return;
    const prevTitle = document.title;
    document.title = `${data.tournament.tournament_name} — Official Standings | CastPulse`;
    return () => {
      document.title = prevTitle;
    };
  }, [data?.tournament?.tournament_name]);

  const handleShareLink = async () => {
    const shareUrl = window.location.href;
    const title = data?.tournament?.tournament_name
      ? `${data.tournament.tournament_name} Standings`
      : 'Tournament Standings';
    try {
      if (navigator.share) {
        await navigator.share({ title, url: shareUrl });
        return;
      }
    } catch {
      // User cancelled native share or unavailable -> fall back to clipboard
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(shareUrl).catch(() => {});
    }
    setCopiedLink(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedLink(false), 2000);
  };

  const completedMatches = useMemo(() => {
    const list = data?.matchesBreakdown || [];
    return list.filter((m) => Boolean(m.winner) || (Array.isArray(m.teams) && m.teams.length > 0));
  }, [data?.matchesBreakdown]);

  const latestWinnerMatch = useMemo(() => {
    const withWinner = (data?.matchesBreakdown || []).filter((m) => Boolean(m.winner));
    if (withWinner.length === 0) return null;
    return withWinner[withWinner.length - 1];
  }, [data?.matchesBreakdown]);

  if (loading) {
    return (
      <div className="pub-standings-page">
        <div className="pub-container">
          <div className="pub-skeleton-header" aria-busy="true" aria-label="Loading tournament standings">
            <div className="pub-skel-line is-lg" />
            <div className="pub-skel-line is-sm" />
          </div>
          <div className="pub-skeleton-grid">
            <div className="pub-skel-card" />
            <div className="pub-skel-card" />
            <div className="pub-skel-card" />
          </div>
          <div className="pub-skeleton-table" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="pub-standings-page pub-error-page">
        <div className="pub-error-card" role="alert">
          <BrandLogo size="sm" />
          <h1>Standings Unavailable</h1>
          <p>{error || 'This public tournament link may be invalid or no longer active.'}</p>
          <div className="pub-error-actions">
            <button type="button" className="pub-btn-primary" onClick={() => fetchStandings({ silent: false })}>
              Retry
            </button>
            <Link to="/" className="pub-btn-outline">
              Go to CastPulse
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const { tournament, organization, themeColors, overallStandings = [], matchesBreakdown = [] } = data;
  const theme = resolveBroadcastTheme({ accent_color: themeColors?.accentColor }, themeColors);
  const themeVars = buildThemeCssVars(theme);
  const gameCfg = getGameConfig(tournament.game_name);
  const isFF = tournament.game_name === 'Free Fire';
  const winLabel = gameCfg.victoryShort;
  const championRushEnabled = Boolean(tournament.champion_rush_enabled);

  const selectedMatchObj =
    filterMatch === 'overall'
      ? null
      : matchesBreakdown.find((m) => String(m.match_number) === String(filterMatch));

  const displayedRows = selectedMatchObj
    ? [...selectedMatchObj.teams]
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
          rank: t.placement_rank > 0 ? t.placement_rank : idx + 1,
          team_id: t.team_id,
          team_name: t.team_name,
          team_tag: t.team_tag,
          team_logo_url: t.team_logo_url,
          champion_rush_qualified: false,
          is_tournament_champion: false,
          matches_played: 1,
          wins_count: Number(t.placement_rank) === 1 ? 1 : 0,
          placement_points: t.placement_points,
          kills: t.kills,
          total_points: t.total_match_points,
        }))
    : overallStandings;

  const top3Raw = overallStandings.slice(0, 3);
  const top3PodiumOrder =
    top3Raw.length === 3 ? [top3Raw[1], top3Raw[0], top3Raw[2]] : top3Raw;

  const isCompleted = tournament.status === 'completed' || Boolean(tournament.champion_team);
  const isLive = tournament.status === 'live' && !isCompleted;
  const statusLabel = isCompleted
    ? 'TOURNAMENT COMPLETED'
    : isLive
      ? connectionState === 'live'
        ? 'LIVE'
        : connectionState === 'connecting'
          ? 'RECONNECTING'
          : 'LIVE (SYNC PAUSED)'
      : completedMatches.length > 0
        ? 'MATCH COMPLETED'
        : 'UPCOMING';

  return (
    <div className="pub-standings-page" style={themeVars}>
      <div className="pub-container">
        {/* Public Tournament Header */}
        <header className="pub-header">
          <div className="pub-brand">
            {organization?.logo_url ? (
              <img
                src={resolveAssetUrl(organization.logo_url)}
                alt={organization.org_name || 'Tournament Organizer'}
                className="pub-org-logo"
              />
            ) : (
              <div className="pub-org-fallback" aria-hidden="true">
                {(organization?.org_name || 'CP').slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="pub-brand-copy">
              <div className="pub-org-name">{organization?.org_name || 'CASTPULSE TOURNAMENT'}</div>
              <h1 className="pub-tourney-title">{tournament.tournament_name}</h1>
              <div className="pub-tourney-sub">
                <span>{isFF ? 'Free Fire MAX' : tournament.game_name}</span>
                <span aria-hidden="true">•</span>
                <span>Match {String(tournament.current_match_number || 1).padStart(2, '0')}</span>
                {tournament.current_map_name && (
                  <>
                    <span aria-hidden="true">•</span>
                    <span>{tournament.current_map_name}</span>
                  </>
                )}
                {lastUpdatedAt && (
                  <>
                    <span aria-hidden="true">•</span>
                    <span>Updated {formatRelativeUpdate(lastUpdatedAt)}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="pub-header-actions">
            <div className="pub-header-badges">
              <span className={`pub-status-badge ${isLive ? 'is-live' : isCompleted ? 'is-done' : 'is-idle'}`}>
                {isLive && <span className="pub-live-dot" aria-hidden="true" />}
                {statusLabel}
              </span>
              {championRushEnabled && (
                <span className="pub-cr-pill">
                  <CrownIcon size={12} />
                  CR TARGET: {tournament.champion_rush_target} PTS
                </span>
              )}
            </div>

            <button
              type="button"
              className="pub-share-btn"
              onClick={handleShareLink}
              aria-label="Share or copy public tournament link"
            >
              {copiedLink ? 'Link Copied' : 'Share Standings'}
            </button>
          </div>
        </header>

        {/* Confirmed Tournament Champion Banner */}
        {tournament.champion_team && (
          <section className="pub-champion-banner" aria-label="Tournament Champion">
            <div className="pub-champion-left">
              <CrownIcon size={28} />
              {tournament.champion_team.team_logo_url && (
                <img
                  src={resolveAssetUrl(tournament.champion_team.team_logo_url)}
                  alt={tournament.champion_team.team_name}
                  className="pub-champion-logo"
                />
              )}
              <div>
                <div className="pub-champion-kicker">CHAMPION RUSH • TOURNAMENT CHAMPION</div>
                <div className="pub-champion-name">
                  {tournament.champion_team.team_name} [{tournament.champion_team.team_tag}]
                </div>
              </div>
            </div>
            <div className="pub-champion-right">
              <span>Crowned in Match {tournament.champion_match_number || tournament.current_match_number}</span>
              <strong>{tournament.champion_team.total_points} PTS</strong>
            </div>
          </section>
        )}

        {/* Latest Match Winner Compact Highlight (shown only when a match winner is finalized) */}
        {latestWinnerMatch?.winner && (
          <section className="pub-latest-winner" aria-label="Latest Match Winner">
            <div className="pub-lw-left">
              <span className="pub-lw-tag">
                MATCH {String(latestWinnerMatch.match_number).padStart(2, '0')} {winLabel}
              </span>
              {latestWinnerMatch.winner.team_logo_url ? (
                <img
                  src={resolveAssetUrl(latestWinnerMatch.winner.team_logo_url)}
                  alt={latestWinnerMatch.winner.team_name}
                  className="pub-lw-logo"
                />
              ) : (
                <span className="pub-row-tag">{latestWinnerMatch.winner.team_tag}</span>
              )}
              <div className="pub-lw-team">
                <strong>{latestWinnerMatch.winner.team_name}</strong>
                <span>{latestWinnerMatch.map_name || tournament.current_map_name}</span>
              </div>
            </div>
            <div className="pub-lw-stats">
              <div>
                <span className="pub-lw-lbl">ELIMS</span>
                <strong>{latestWinnerMatch.winner.kills}</strong>
              </div>
              <div>
                <span className="pub-lw-lbl">PLACE</span>
                <strong>{latestWinnerMatch.winner.placement_points}</strong>
              </div>
              <div>
                <span className="pub-lw-lbl">MATCH PTS</span>
                <strong className="is-accent">{latestWinnerMatch.winner.total_match_points}</strong>
              </div>
            </div>
          </section>
        )}

        {/* Top 3 Overall Teams Spotlight */}
        {top3PodiumOrder.length > 0 && (
          <section
            className={`pub-podium-grid is-count-${top3PodiumOrder.length}`}
            aria-label="Top 3 Overall Standings"
          >
            {top3PodiumOrder.map((team) => {
              const isCr = championRushEnabled && Boolean(team.champion_rush_qualified);
              return (
                <div key={team.team_id} className={`pub-podium-card is-rank-${team.rank}`}>
                  <div className="pub-podium-rank">
                    {isCr && <CrownIcon size={16} />}
                    <span>#{team.rank}</span>
                  </div>
                  <div className="pub-podium-team">
                    {team.team_logo_url ? (
                      <img
                        src={resolveAssetUrl(team.team_logo_url)}
                        alt={team.team_name}
                        className="pub-podium-logo"
                      />
                    ) : (
                      <div className="pub-podium-logo-fallback" aria-hidden="true">
                        {(team.team_tag || 'TM').slice(0, 4)}
                      </div>
                    )}
                    <div className="pub-podium-team-text">
                      <div className="pub-podium-name" title={team.team_name}>
                        {team.team_name}
                      </div>
                      <div className="pub-podium-sub">
                        {team.is_tournament_champion
                          ? 'Tournament Champion'
                          : `${team.wins_count} ${winLabel} • ${team.kills} Elims`}
                      </div>
                    </div>
                  </div>
                  <div className="pub-podium-pts">
                    <span className="pub-podium-pts-val">{team.total_points}</span>
                    <span className="pub-podium-pts-lbl">PTS</span>
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {/* Scope Navigation (Overall vs Completed Match Results) */}
        <div className="pub-scope-bar">
          <div className="pub-scope-heading">
            <h2>
              {selectedMatchObj
                ? `Match ${selectedMatchObj.match_number} Results${selectedMatchObj.map_name ? ` • ${selectedMatchObj.map_name}` : ''}`
                : 'Overall Tournament Standings'}
            </h2>
            <span className="pub-scope-sub">
              {selectedMatchObj
                ? 'Individual match points & placements'
                : `${displayedRows.length} Teams • Cumulative Points`}
            </span>
          </div>

          <div className="pub-match-tabs" role="tablist" aria-label="Standings Scope">
            <button
              type="button"
              role="tab"
              aria-selected={filterMatch === 'overall'}
              className={`pub-match-tab ${filterMatch === 'overall' ? 'is-active' : ''}`}
              onClick={() => setFilterMatch('overall')}
            >
              Overall
            </button>
            {matchesBreakdown.map((m) => (
              <button
                key={m.match_number}
                type="button"
                role="tab"
                aria-selected={String(filterMatch) === String(m.match_number)}
                className={`pub-match-tab ${String(filterMatch) === String(m.match_number) ? 'is-active' : ''}`}
                onClick={() => setFilterMatch(String(m.match_number))}
              >
                M{m.match_number}
              </button>
            ))}
          </div>
        </div>

        {/* Standings Table (Empty State or Full Responsive Table) */}
        {displayedRows.length === 0 ? (
          <div className="pub-empty-card">
            <h3>No Teams Recorded Yet</h3>
            <p>Standings will appear automatically once the tournament roster and match results are live.</p>
          </div>
        ) : (
          <div className="pub-table-wrap">
            <table className="pub-table">
              <thead>
                <tr>
                  <th scope="col">Rank</th>
                  <th scope="col">Team</th>
                  {!selectedMatchObj && <th scope="col" className="pub-col-hide-sm">M</th>}
                  <th scope="col" className="pub-col-hide-sm">{winLabel}</th>
                  <th scope="col">Place</th>
                  <th scope="col">Kills</th>
                  <th scope="col">Total</th>
                </tr>
              </thead>
              <tbody>
                {displayedRows.map((row) => {
                  const isCr = !selectedMatchObj && championRushEnabled && Boolean(row.champion_rush_qualified);
                  const delta = !selectedMatchObj ? rankDeltas[Number(row.team_id)] || 0 : 0;
                  const isExpanded = expandedTeamId === row.team_id;
                  return (
                    <React.Fragment key={row.team_id}>
                      <tr
                        className={`pub-table-row ${row.rank === 1 ? 'is-first' : ''} ${isExpanded ? 'is-expanded' : ''}`}
                        onClick={() =>
                          setExpandedTeamId((prev) => (prev === row.team_id ? null : row.team_id))
                        }
                      >
                        <td className="pub-td-rank">
                          <span className="pub-rank-cell">
                            {isCr && <CrownIcon size={14} />}
                            <span>#{row.rank}</span>
                            {delta > 0 && <span className="pub-delta is-up" title={`Up ${delta}`}>▲{delta}</span>}
                            {delta < 0 && <span className="pub-delta is-down" title={`Down ${Math.abs(delta)}`}>▼{Math.abs(delta)}</span>}
                          </span>
                        </td>
                        <td>
                          <div className="pub-td-team">
                            {row.team_logo_url ? (
                              <img
                                src={resolveAssetUrl(row.team_logo_url)}
                                alt={row.team_name}
                                className="pub-row-logo"
                              />
                            ) : (
                              <span className="pub-row-tag" aria-hidden="true">
                                {(row.team_tag || 'TM').slice(0, 4)}
                              </span>
                            )}
                            <span className="pub-team-name-text" title={row.team_name}>
                              {row.team_name}
                            </span>
                            {row.is_tournament_champion && (
                              <span className="pub-champ-badge">CHAMPION</span>
                            )}
                          </div>
                        </td>
                        {!selectedMatchObj && <td className="pub-td-mono pub-col-hide-sm">{row.matches_played}</td>}
                        <td className="pub-td-wins pub-col-hide-sm">{row.wins_count}</td>
                        <td className="pub-td-mono">{row.placement_points}</td>
                        <td className="pub-td-mono">{row.kills}</td>
                        <td className="pub-td-total">{row.total_points}</td>
                      </tr>
                      {isExpanded && (
                        <tr className="pub-mobile-detail-row">
                          <td colSpan={7}>
                            <div className="pub-mobile-detail-grid">
                              {!selectedMatchObj && (
                                <div><span>Matches</span><strong>{row.matches_played}</strong></div>
                              )}
                              <div><span>{winLabel}</span><strong>{row.wins_count}</strong></div>
                              <div><span>Place Pts</span><strong>{row.placement_points}</strong></div>
                              <div><span>Kills</span><strong>{row.kills}</strong></div>
                              <div><span>Total</span><strong>{row.total_points}</strong></div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Footer Attribution */}
        <footer className="pub-attribution-bar">
          <span className="pub-attribution-label">Powered by</span>
          <Link to="/" aria-label="CastPulse Home">
            <BrandLogo size="sm" showTagline={false} />
          </Link>
        </footer>
      </div>
    </div>
  );
};

export default PublicStandings;
