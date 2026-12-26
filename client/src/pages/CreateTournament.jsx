import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { tournamentsApi, templatesApi } from '../api/client';
import { useAuth } from '../context/AuthContext';
import TournamentFormModal from '../components/TournamentFormModal';
import CrownIcon from '../components/CrownIcon';
import './Overview.css';

const CreateTournament = () => {
  const { user } = useAuth();
  const isOrganizer = user?.role !== 'crew_member';
  const [tournaments, setTournaments] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState(null);
  const [modalState, setModalState] = useState({ open: false, mode: 'create', tournamentId: null });
  const navigate = useNavigate();

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      setLoading(true);
      const [tRes, tmplRes] = await Promise.all([
        tournamentsApi.list(),
        templatesApi.list(),
      ]);
      setTournaments(tRes.data?.tournaments || []);
      setTemplates(tmplRes.data?.templates || []);
    } catch (err) {
      console.error('Failed to load tournaments/templates:', err);
    } finally {
      setLoading(false);
    }
  };

  const copyObsUrl = (streamKey) => {
    const url = `${window.location.origin}/overlay/live/${streamKey}?obs=true`;
    navigator.clipboard.writeText(url);
    setMessage({ type: 'success', text: `Copied OBS Browser Source URL:\n${url}` });
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this tournament?')) return;
    try {
      await tournamentsApi.delete(id);
      setTournaments((prev) => prev.filter((t) => t.id !== id));
      setMessage({ type: 'success', text: 'Tournament deleted.' });
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to delete tournament' });
    }
  };

  const handleModalSuccess = async (savedTournament) => {
    const wasCreate = modalState.mode === 'create';
    setModalState({ open: false, mode: 'create', tournamentId: null });
    setMessage({
      type: 'success',
      text: wasCreate ? 'Tournament created successfully!' : 'Tournament updated successfully!',
    });
    await loadData();
    if (wasCreate && savedTournament?.id) {
      navigate(`/dashboard/tournaments/${savedTournament.id}/control`);
    }
  };

  return (
    <div className="overview-page">
      <div className="overview-header">
        <div>
          <h1>Tournaments &amp; Matches</h1>
          <p>
            Manage tournaments, configure team rosters, and launch live 1-Click speed-tap control rooms.
          </p>
        </div>
        {isOrganizer && (
          <button
            onClick={() => setModalState({ open: true, mode: 'create', tournamentId: null })}
            className="btn-esports"
          >
            + Create Tournament
          </button>
        )}
      </div>

      {/* Telemetry Overview Metric Cards */}
      <div className="telemetry-stats-grid">
        <div className="broadcast-card telemetry-stat-card">
          <div className="telemetry-stat-label">TOTAL TOURNAMENTS</div>
          <div className="telemetry-stat-value">{tournaments.length}</div>
        </div>
        <div className="broadcast-card telemetry-stat-card" style={{ borderLeftColor: 'var(--accent-amber)' }}>
          <div className="telemetry-stat-label">LIVE / ACTIVE ROOMS</div>
          <div className="telemetry-stat-value" style={{ color: 'var(--accent-amber)' }}>
            {tournaments.filter((t) => t.status === 'live').length}
          </div>
        </div>
        <div className="broadcast-card telemetry-stat-card" style={{ borderLeftColor: 'var(--accent-purple)' }}>
          <div className="telemetry-stat-label">SAVED HUD TEMPLATES</div>
          <div className="telemetry-stat-value" style={{ color: 'var(--accent-purple)' }}>
            {templates.length}
          </div>
        </div>
      </div>

      {message && (
        <div className={`alert ${message.type === 'success' ? 'alert-success' : 'alert-error'}`}>
          <span>{message.text}</span>
        </div>
      )}

      {/* Tournaments List */}
      {loading ? (
        <div className="flex items-center justify-center" style={{ minHeight: '30vh' }}>
          <div className="spinner-lg" aria-label="Loading"></div>
        </div>
      ) : tournaments.length === 0 ? (
        <div className="broadcast-card text-center" style={{ padding: '48px' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 48,
              height: 48,
              borderRadius: 10,
              background: 'var(--color-bg-tertiary)',
              border: '1px solid var(--border-subtle)',
              marginBottom: 16,
              color: 'var(--text-secondary)',
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" style={{ width: 24, height: 24 }}>
              <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
              <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
              <path d="M4 22h16" />
              <path d="M10 14.66V17c0 .55-.45 1-1 1H7" />
              <path d="M14 14.66V17c0 .55.45 1 1 1h2" />
              <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
            </svg>
          </div>
          <h3 style={{ marginBottom: '8px' }}>No Tournaments Yet</h3>
          <p style={{ color: 'var(--text-secondary)', marginBottom: '24px', maxWidth: 400, margin: '0 auto 24px' }}>
            Create your first BGMI or Free Fire MAX tournament and start broadcasting live within seconds.
          </p>
          {isOrganizer && (
            <button
              onClick={() => setModalState({ open: true, mode: 'create', tournamentId: null })}
              className="btn-esports"
            >
              Create Tournament
            </button>
          )}
        </div>
      ) : (
        <div className="tournaments-grid">
          {tournaments.map((t) => (
            <div key={t.id} className="broadcast-card pro-match-card">
              <div className="match-card-badges">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span className={`game-badge ${t.game_name === 'BGMI' ? 'bgmi' : 'ffmax'}`}>
                    {t.game_name === 'Free Fire' ? 'Free Fire MAX' : t.game_name}
                  </span>
                  {t.champion_rush_enabled && (
                    <span
                      className="status-pill"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        background: 'rgba(245, 158, 11, 0.14)',
                        borderColor: 'rgba(245, 158, 11, 0.4)',
                        color: '#fbbf24',
                      }}
                    >
                      <CrownIcon size={11} />
                      RUSH {t.champion_rush_target} PTS
                    </span>
                  )}
                </div>
                <span className={`status-pill ${t.status === 'live' ? 'live' : 'upcoming'}`}>
                  {t.status.toUpperCase()}
                </span>
              </div>

              <div>
                <h3 className="match-card-title">{t.tournament_name}</h3>
                <div className="match-card-meta" style={{ marginTop: 6 }}>
                  <span>{t.total_teams} TEAMS</span>
                  <span>/</span>
                  <span>{t.template_name || 'DEFAULT HUD'}</span>
                </div>
              </div>

              <div className="obs-key-strip">
                <div>
                  <div className="obs-key-label">OBS Browser Source</div>
                  <div className="obs-key-value">{t.stream_key.slice(0, 12)}...</div>
                </div>
                <button
                  onClick={() => copyObsUrl(t.stream_key)}
                  className="btn-esports btn-esports-secondary"
                  style={{ padding: '6px 12px', fontSize: '0.75rem' }}
                >
                  Copy OBS URL
                </button>
              </div>

              <div style={{ display: 'flex', gap: '8px', marginTop: 'auto', flexWrap: 'wrap' }}>
                <Link
                  to={`/dashboard/tournaments/${t.id}`}
                  className="btn-esports btn-esports-secondary"
                  style={{ flex: 1, padding: '9px 10px', fontSize: '0.8rem' }}
                >
                  Open Hub
                </Link>
                <Link
                  to={`/control/${t.id}`}
                  className="btn-esports"
                  style={{ flex: 1, padding: '9px 10px', fontSize: '0.8rem' }}
                >
                  Control Panel
                </Link>
                {isOrganizer && (
                  <>
                    <button
                      type="button"
                      onClick={() => setModalState({ open: true, mode: 'edit', tournamentId: t.id })}
                      className="btn btn-ghost btn-sm"
                      style={{ border: '1px solid var(--border-subtle)' }}
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => handleDelete(t.id)}
                      className="btn btn-ghost btn-sm"
                      style={{ color: 'var(--accent-danger)' }}
                    >
                      Delete
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <TournamentFormModal
        isOpen={modalState.open}
        mode={modalState.mode}
        tournamentId={modalState.tournamentId}
        onClose={() => setModalState({ open: false, mode: 'create', tournamentId: null })}
        onSuccess={handleModalSuccess}
      />
    </div>
  );
};

export default CreateTournament;
