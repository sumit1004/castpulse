import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { tournamentsApi, orgApi } from '../api/client';
import { useAuth } from '../context/AuthContext';
import './DashboardOverview.css';

const DashboardOverview = () => {
  const { user } = useAuth();
  const isCrew = user?.role === 'crew_member';

  const [tournaments, setTournaments] = useState([]);
  const [org, setOrg] = useState(null);
  const [loading, setLoading] = useState(true);
  const [dismissedReminder, setDismissedReminder] = useState(false);

  useEffect(() => {
    loadOverview();
  }, []);

  const loadOverview = async () => {
    try {
      setLoading(true);
      const [tRes, oRes] = await Promise.all([
        tournamentsApi.list(),
        orgApi.get().catch(() => ({ data: { org: null } })),
      ]);
      setTournaments(tRes.data?.tournaments || []);
      setOrg(oRes.data?.org || null);
    } catch (err) {
      console.error('Failed to load dashboard overview:', err);
    } finally {
      setLoading(false);
    }
  };

  const totalTournaments = tournaments.length;
  const totalMatchesPlayed = tournaments.reduce((sum, t) => sum + (Number(t.matches_completed) || 0), 0);
  const totalTeamsCompeted = tournaments.reduce((sum, t) => sum + (Number(t.total_teams) || 0), 0);
  const totalEliminations = tournaments.reduce((sum, t) => sum + (Number(t.total_eliminations) || 0), 0);

  const needsOrgSetup = !isCrew && !dismissedReminder && (!org?.org_name || !org?.logo_url);

  if (loading) {
    return (
      <div className="flex items-center justify-center" style={{ minHeight: '45vh' }}>
        <div className="spinner-lg" aria-label="Loading" />
      </div>
    );
  }

  return (
    <div className="dash-overview-page">
      {/* Dismissible Org Setup Reminder */}
      {needsOrgSetup && (
        <div className="org-reminder-strip">
          <div className="org-reminder-text">
            <strong>Complete your Organization Branding:</strong> Add your organization name and logo so your broadcast overlays and player standings display your official identity.
          </div>
          <div className="org-reminder-actions">
            <Link to="/dashboard/settings" className="btn-esports" style={{ padding: '6px 12px', fontSize: '0.78rem' }}>
              Open Settings
            </Link>
            <button
              type="button"
              onClick={() => setDismissedReminder(true)}
              className="org-reminder-dismiss"
              aria-label="Dismiss reminder"
            >
              ×
            </button>
          </div>
        </div>
      )}

      <div className="dash-overview-head">
        <div>
          <h1>Dashboard</h1>
          <p>
            {isCrew
              ? 'Assigned broadcast tournaments and live production operations.'
              : 'Broadcast telemetry analytics and tournament operations overview.'}
          </p>
        </div>
        {!isCrew && (
          <Link to="/dashboard/tournaments" className="btn-esports">
            + New Tournament
          </Link>
        )}
      </div>

      {/* 4 Broadcast Telemetry Analytics Cards */}
      <div className="dash-analytics-grid">
        <div className="dash-stat-card">
          <div className="dash-stat-label">TOTAL TOURNAMENTS</div>
          <div className="dash-stat-value">{totalTournaments}</div>
        </div>
        <div className="dash-stat-card is-amber">
          <div className="dash-stat-label">TOTAL MATCHES PLAYED</div>
          <div className="dash-stat-value">{totalMatchesPlayed}</div>
        </div>
        <div className="dash-stat-card is-green">
          <div className="dash-stat-label">TOTAL TEAMS COMPETED</div>
          <div className="dash-stat-value">{totalTeamsCompeted}</div>
        </div>
        <div className="dash-stat-card is-red">
          <div className="dash-stat-label">TOTAL ELIMINATIONS LOGGED</div>
          <div className="dash-stat-value">{totalEliminations}</div>
        </div>
      </div>

      {/* Your Tournaments Grid */}
      <div className="dash-section-head">
        <h2>Your Tournaments</h2>
        <Link to="/dashboard/tournaments" className="dash-view-all-link">
          Manage All →
        </Link>
      </div>

      {tournaments.length === 0 ? (
        <div className="dash-empty-card">
          <h3>No Tournaments Available</h3>
          <p>
            {isCrew
              ? 'No broadcast tournaments are currently assigned to your production crew.'
              : 'Create your first tournament to configure teams, scoring rules, and live OBS overlays.'}
          </p>
          {!isCrew && (
            <Link to="/dashboard/tournaments" className="btn-esports">
              Create Tournament
            </Link>
          )}
        </div>
      ) : (
        <div className="dash-tournaments-grid">
          {tournaments.map((t) => (
            <div key={t.id} className="dash-tournament-card">
              <div className="dash-t-top">
                <span className={`dash-game-badge ${t.game_name === 'BGMI' ? 'bgmi' : 'ffmax'}`}>
                  {t.game_name}
                </span>
                <span className="dash-match-count">
                  {t.matches_completed || 0} {t.matches_completed === 1 ? 'Match' : 'Matches'} Completed
                </span>
              </div>

              <h3 className="dash-t-title">{t.tournament_name}</h3>
              <div className="dash-t-meta">
                <span>{t.total_teams} Teams</span>
                <span>•</span>
                <span>Match {t.current_match_number || 1} ({t.current_map_name || 'Erangel'})</span>
              </div>

              <div className="dash-t-actions">
                <Link to={`/dashboard/tournaments/${t.id}`} className="btn-esports btn-esports-secondary" style={{ flex: 1, fontSize: '0.8rem', padding: '8px 12px' }}>
                  Open Tournament Hub
                </Link>
                <Link to={`/control/${t.id}`} className="btn-esports" style={{ flex: 1, fontSize: '0.8rem', padding: '8px 12px' }}>
                  Launch Control Panel
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default DashboardOverview;
