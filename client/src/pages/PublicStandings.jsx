import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { publicApi } from '../api/client';
import { resolveAssetUrl } from '../components/OverlayRenderer';
import BrandLogo from '../components/BrandLogo';
import CrownIcon from '../components/CrownIcon';
import './PublicStandings.css';

const PublicStandings = () => {
  const { streamKey } = useParams();
  const [data, setData] = useState(null);
  const [filterMatch, setFilterMatch] = useState('overall');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!streamKey) return;
    setLoading(true);
    publicApi
      .getStandings(streamKey)
      .then((res) => {
        setData(res.data);
      })
      .catch(() => {
        setError('Standings not found or unavailable.');
      })
      .finally(() => setLoading(false));
  }, [streamKey]);

  if (loading) {
    return (
      <div className="pub-loading">
        <div className="spinner-lg" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="pub-loading">
        <p>{error || 'Standings unavailable'}</p>
      </div>
    );
  }

  const { tournament, organization, themeColors, overallStandings, matchesBreakdown } = data;
  const accent = themeColors?.accentColor || '#ffd000';
  const rowBg = themeColors?.rowBgColor || '#24145c';
  const textColor = themeColors?.textColor || '#ffffff';
  const winLabel = tournament.game_name === 'Free Fire' ? 'BOOYAH' : 'WWCD';
  const championRushEnabled = Boolean(tournament.champion_rush_enabled);

  const selectedMatchObj =
    filterMatch === 'overall'
      ? null
      : matchesBreakdown.find((m) => String(m.match_number) === String(filterMatch));

  const displayedRows = selectedMatchObj
    ? selectedMatchObj.teams.map((t, idx) => ({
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

  const top3 = overallStandings.slice(0, 3);

  return (
    <div
      className="pub-standings-page"
      style={{
        '--pub-accent': accent,
        '--pub-row-bg': rowBg,
        '--pub-text': textColor,
      }}
    >
      <div className="pub-container">
        {/* Organization & Tournament Header */}
        <header className="pub-header">
          <div className="pub-brand">
            {organization?.logo_url ? (
              <img src={resolveAssetUrl(organization.logo_url)} alt={organization.org_name} className="pub-org-logo" />
            ) : (
              <div className="pub-org-fallback">{(organization?.org_name || 'BS').slice(0, 2).toUpperCase()}</div>
            )}
            <div>
              <div className="pub-org-name">{organization?.org_name}</div>
              <h1 className="pub-tourney-title">{tournament.tournament_name}</h1>
            </div>
          </div>

          <div className="pub-header-meta">
            <span className="pub-live-badge">
              <span className="pub-live-dot" />
              OFFICIAL STANDINGS
            </span>
            {championRushEnabled && (
              <span className="pub-cr-pill">
                <CrownIcon size={12} />
                CHAMPION RUSH • {tournament.champion_rush_target} PTS
              </span>
            )}
            <span className="pub-game-pill">
              {tournament.game_name === 'Free Fire' ? 'Free Fire MAX' : tournament.game_name}
            </span>
          </div>
        </header>

        {/* Confirmed Tournament Champion Banner */}
        {tournament.champion_team && (
          <div className="pub-champion-banner">
            <div className="pub-champion-left">
              <CrownIcon size={28} />
              {tournament.champion_team.team_logo_url && (
                <img
                  src={resolveAssetUrl(tournament.champion_team.team_logo_url)}
                  alt={tournament.champion_team.team_tag}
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
          </div>
        )}

        {/* Top 3 Podium Highlight Cards */}
        {top3.length > 0 && (
          <section className="pub-podium-grid" aria-label="Top 3 Standings">
            {top3.map((team) => {
              const isCr = championRushEnabled && Boolean(team.champion_rush_qualified);
              return (
                <div key={team.team_id} className={`pub-podium-card is-rank-${team.rank}`}>
                  <div className="pub-podium-rank">
                    {isCr && <CrownIcon size={16} />}
                    <span>#{team.rank}</span>
                  </div>
                  <div className="pub-podium-team">
                    {team.team_logo_url ? (
                      <img src={resolveAssetUrl(team.team_logo_url)} alt={team.team_tag} className="pub-podium-logo" />
                    ) : (
                      <div className="pub-podium-logo-fallback">{team.team_tag}</div>
                    )}
                    <div>
                      <div className="pub-podium-name">{team.team_name}</div>
                      <div className="pub-podium-sub">
                        {team.is_tournament_champion
                          ? 'Tournament Champion'
                          : `${team.wins_count} ${winLabel} • ${team.kills} Kills`}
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

        {/* Filter Bar */}
        <div className="pub-filter-bar">
          <h2>{selectedMatchObj ? `Match ${selectedMatchObj.match_number} Standings` : 'Overall Standings'}</h2>
          <select
            value={filterMatch}
            onChange={(e) => setFilterMatch(e.target.value)}
            className="pub-match-select"
            aria-label="Filter by Match"
          >
            <option value="overall">Overall Standings</option>
            {matchesBreakdown.map((m) => (
              <option key={m.match_number} value={m.match_number}>
                Match {m.match_number} {m.map_name ? `(${m.map_name})` : ''}
              </option>
            ))}
          </select>
        </div>

        {/* Full Standings Table */}
        <div className="pub-table-wrap">
          <table className="pub-table">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Team</th>
                {!selectedMatchObj && <th>M</th>}
                <th>{winLabel}</th>
                <th>Pos Pts</th>
                <th>Kills</th>
                <th>Total Pts</th>
              </tr>
            </thead>
            <tbody>
              {displayedRows.map((row, idx) => {
                const isCr = !selectedMatchObj && championRushEnabled && Boolean(row.champion_rush_qualified);
                return (
                  <tr key={row.team_id} style={{ '--row-idx': idx }} className="pub-anim-row">
                    <td className="pub-td-rank">
                      <span className="pub-rank-cell">
                        {isCr && <CrownIcon size={14} />}
                        <span>#{row.rank}</span>
                      </span>
                    </td>
                    <td>
                      <div className="pub-td-team">
                        {row.team_logo_url ? (
                          <img src={resolveAssetUrl(row.team_logo_url)} alt={row.team_tag} className="pub-row-logo" />
                        ) : (
                          <span className="pub-row-tag">{row.team_tag}</span>
                        )}
                        <span>{row.team_name}</span>
                        {row.is_tournament_champion && (
                          <span className="pub-champ-badge">CHAMPION</span>
                        )}
                      </div>
                    </td>
                    {!selectedMatchObj && <td className="pub-td-mono">{row.matches_played}</td>}
                    <td className="pub-td-wins">{row.wins_count}</td>
                    <td className="pub-td-mono">{row.placement_points}</td>
                    <td className="pub-td-mono">{row.kills}</td>
                    <td className="pub-td-total">{row.total_points}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Footer Attribution */}
        <div className="pub-attribution-bar">
          <span className="pub-attribution-label">Powered by</span>
          <BrandLogo size="sm" showTagline={false} />
        </div>
      </div>
    </div>
  );
};

export default PublicStandings;
