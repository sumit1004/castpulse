import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { tournamentsApi } from '../api/client';
import { resolveAssetUrl } from '../components/OverlayRenderer';
import './TournamentHub.css';

const TournamentHub = () => {
  const { id } = useParams();
  const [tournament, setTournament] = useState(null);
  const [overallStandings, setOverallStandings] = useState([]);
  const [matchesBreakdown, setMatchesBreakdown] = useState([]);
  const [activeTab, setActiveTab] = useState('overall'); // 'overall' | 'matches'
  const [selectedMatchNum, setSelectedMatchNum] = useState(1);
  const [copiedType, setCopiedType] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadHub();
  }, [id]);

  const loadHub = async () => {
    try {
      setLoading(true);
      const res = await tournamentsApi.getHub(id);
      if (res.data?.tournament) {
        setTournament(res.data.tournament);
        setOverallStandings(res.data.overallStandings || []);
        const breakdown = res.data.matchesBreakdown || [];
        setMatchesBreakdown(breakdown);
        if (breakdown.length > 0) {
          setSelectedMatchNum(breakdown[breakdown.length - 1].match_number);
        }
      }
    } catch (err) {
      console.error('Failed to load tournament hub:', err);
      setError(err.response?.data?.error || 'Failed to load tournament hub');
    } finally {
      setLoading(false);
    }
  };

  const copyLink = (type) => {
    if (!tournament?.stream_key) return;
    const url =
      type === 'players'
        ? `${window.location.origin}/standings/${tournament.stream_key}`
        : `${window.location.origin}/overlay/standings/${tournament.stream_key}?obs=true`;
    navigator.clipboard.writeText(url);
    setCopiedType(type);
    setTimeout(() => setCopiedType(null), 2200);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center" style={{ minHeight: '45vh' }}>
        <div className="spinner-lg" aria-label="Loading" />
      </div>
    );
  }

  if (error || !tournament) {
    return (
      <div className="alert alert-error">
        <span>{error || 'Tournament not found'}</span>
      </div>
    );
  }

  const winLabel = tournament.game_name === 'Free Fire' ? 'BOOYAH' : 'WWCD';
  const activeMatch = matchesBreakdown.find((m) => m.match_number === selectedMatchNum) || matchesBreakdown[0];

  return (
    <div className="hub-page">
      {/* Tournament Header */}
      <header className="hub-header-card">
        <div className="hub-header-left">
          <div className="hub-breadcrumb">
            <Link to="/dashboard">Dashboard</Link>
            <span>/</span>
            <span>{tournament.tournament_name}</span>
          </div>
          <div className="hub-title-row">
            <h1>{tournament.tournament_name}</h1>
            <span className={`hub-game-badge ${tournament.game_name === 'BGMI' ? 'bgmi' : 'ffmax'}`}>
              {tournament.game_name}
            </span>
          </div>
          <p className="hub-subtitle">
            {tournament.total_teams} Teams • Current: Match {tournament.current_match_number || 1} ({tournament.current_map_name || 'Erangel'})
          </p>
        </div>

        <div className="hub-header-actions">
          <button
            type="button"
            onClick={() => copyLink('players')}
            className="btn-esports btn-esports-secondary"
            style={{ fontSize: '0.8rem', padding: '8px 14px' }}
          >
            {copiedType === 'players' ? 'Copied Standings Link' : 'Copy Players Standings Link'}
          </button>

          <button
            type="button"
            onClick={() => copyLink('obs')}
            className="btn-esports btn-esports-secondary"
            style={{ fontSize: '0.8rem', padding: '8px 14px' }}
          >
            {copiedType === 'obs' ? 'Copied OBS Overall URL' : 'Copy OBS Overall Board URL'}
          </button>

          <Link to={`/control/${tournament.id}`} className="btn-esports" style={{ fontSize: '0.82rem', padding: '8px 16px' }}>
            Launch Control Panel
          </Link>
        </div>
      </header>

      {/* Tabs */}
      <div className="hub-tabs">
        <button
          type="button"
          className={`hub-tab-btn ${activeTab === 'overall' ? 'active' : ''}`}
          onClick={() => setActiveTab('overall')}
        >
          Overall Standings
        </button>
        <button
          type="button"
          className={`hub-tab-btn ${activeTab === 'matches' ? 'active' : ''}`}
          onClick={() => setActiveTab('matches')}
        >
          Match-by-Match Breakdown ({matchesBreakdown.length})
        </button>
      </div>

      {/* Tab 1: Cumulative Overall Standings */}
      {activeTab === 'overall' && (
        <div className="hub-table-card">
          <table className="hub-table">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Team</th>
                <th>M</th>
                <th>{winLabel}</th>
                <th>POS PTS</th>
                <th>KILLS</th>
                <th>TOTAL PTS</th>
              </tr>
            </thead>
            <tbody>
              {overallStandings.map((row) => (
                <tr key={row.team_id} className={row.rank <= 3 ? `is-top-${row.rank}` : ''}>
                  <td className="hub-td-rank">#{row.rank}</td>
                  <td>
                    <div className="hub-td-team">
                      {row.team_logo_url ? (
                        <img src={resolveAssetUrl(row.team_logo_url)} alt={row.team_tag} className="hub-team-logo" />
                      ) : (
                        <span className="hub-team-tag">{row.team_tag}</span>
                      )}
                      <span className="hub-team-name">{row.team_name}</span>
                    </div>
                  </td>
                  <td className="hub-td-mono">{row.matches_played}</td>
                  <td className="hub-td-wins">{row.wins_count}</td>
                  <td className="hub-td-mono">{row.placement_points}</td>
                  <td className="hub-td-mono">{row.kills}</td>
                  <td className="hub-td-total">{row.total_points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 2: Match-by-Match Breakdown */}
      {activeTab === 'matches' && (
        <div className="hub-matches-wrap">
          {matchesBreakdown.length === 0 ? (
            <div className="hub-empty-matches">
              <h3>No Completed Matches Archived Yet</h3>
              <p>Finish a match and click "+ Next Match" or "Update Points Table" in the Control Panel to record match history.</p>
              <Link to={`/control/${tournament.id}`} className="btn-esports">
                Open Control Panel
              </Link>
            </div>
          ) : (
            <>
              <div className="hub-match-pills">
                {matchesBreakdown.map((m) => (
                  <button
                    key={m.match_number}
                    type="button"
                    className={`hub-match-pill ${activeMatch?.match_number === m.match_number ? 'active' : ''}`}
                    onClick={() => setSelectedMatchNum(m.match_number)}
                  >
                    Match {m.match_number} {m.map_name ? `• ${m.map_name}` : ''}
                  </button>
                ))}
              </div>

              {activeMatch && (
                <div className="hub-table-card">
                  <div className="hub-match-card-head">
                    <div>
                      <h3>
                        Match {activeMatch.match_number} {activeMatch.map_name ? `— ${activeMatch.map_name}` : ''}
                      </h3>
                      {activeMatch.winner && (
                        <span className="hub-winner-chip">
                          {winLabel}: {activeMatch.winner.team_name} [{activeMatch.winner.team_tag}]
                        </span>
                      )}
                    </div>
                    <Link to={`/control/${tournament.id}`} className="btn-esports btn-esports-secondary" style={{ fontSize: '0.78rem', padding: '6px 12px' }}>
                      Edit Match Points
                    </Link>
                  </div>

                  <table className="hub-table">
                    <thead>
                      <tr>
                        <th>Place</th>
                        <th>Team</th>
                        <th>Kills</th>
                        <th>Place Pts</th>
                        <th>Kill Pts</th>
                        <th>Match Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeMatch.teams.map((row) => (
                        <tr key={row.id || row.team_id}>
                          <td className="hub-td-rank">
                            {row.placement_rank > 0 ? `#${row.placement_rank}` : 'DNP'}
                          </td>
                          <td>
                            <div className="hub-td-team">
                              {row.team_logo_url ? (
                                <img src={resolveAssetUrl(row.team_logo_url)} alt={row.team_tag} className="hub-team-logo" />
                              ) : (
                                <span className="hub-team-tag">{row.team_tag}</span>
                              )}
                              <span className="hub-team-name">{row.team_name}</span>
                            </div>
                          </td>
                          <td className="hub-td-mono">{row.kills}</td>
                          <td className="hub-td-mono">{row.placement_points}</td>
                          <td className="hub-td-mono">{row.kill_points}</td>
                          <td className="hub-td-total">{row.total_match_points}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default TournamentHub;
