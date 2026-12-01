import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { tournamentsApi, templatesApi } from '../api/client';
import { getMediaUrl } from '../utils/mediaUrl';
import './Overview.css';

const BGMI_DEFAULT_POINTS = [10, 6, 5, 4, 3, 2, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0];
const FF_DEFAULT_POINTS = [12, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0];

const GAME_MAPS = {
  BGMI: ['Erangel', 'Miramar', 'Sanhok', 'Vikendi'],
  'Free Fire': ['Bermuda', 'Purgatory', 'Kalahari', 'Alpine', 'Nexterra'],
};

const CreateTournament = () => {
  const [tournaments, setTournaments] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const navigate = useNavigate();

  const [formData, setFormData] = useState({
    tournament_name: '',
    game_name: 'BGMI',
    template_id: '',
    total_teams: 16,
    kill_point_value: 1,
    current_match_number: 1,
    current_map_name: 'Erangel',
    placement_points: [...BGMI_DEFAULT_POINTS],
  });

  // Team roster states (up to 20 teams)
  const [roster, setRoster] = useState(
    Array.from({ length: 16 }, (_, i) => ({
      slot: i + 1,
      name: `Team ${i + 1}`,
      tag: `T${i + 1}`,
      logo: null,
      previewUrl: null,
    }))
  );

  useEffect(() => {
    loadData();
    return () => {
      // Clean up object URLs on unmount
      roster.forEach((team) => {
        if (team.previewUrl && team.previewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(team.previewUrl);
        }
      });
    };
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
      if (tmplRes.data?.templates?.length > 0) {
        setFormData((prev) => ({ ...prev, template_id: tmplRes.data.templates[0].id }));
      }
    } catch (err) {
      console.error('Failed to load tournaments/templates:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleGameChange = (gameName) => {
    const isFF = gameName === 'Free Fire';
    const defaultTotal = isFF ? 12 : 16;
    const defaultPts = isFF ? [...FF_DEFAULT_POINTS] : [...BGMI_DEFAULT_POINTS];
    const defaultMap = GAME_MAPS[gameName][0];

    setFormData((prev) => ({
      ...prev,
      game_name: gameName,
      total_teams: defaultTotal,
      kill_point_value: 1,
      current_map_name: defaultMap,
      placement_points: defaultPts,
    }));

    setRoster((prevRoster) => {
      if (prevRoster.length > defaultTotal) {
        for (let i = defaultTotal; i < prevRoster.length; i++) {
          if (prevRoster[i]?.previewUrl?.startsWith('blob:')) {
            URL.revokeObjectURL(prevRoster[i].previewUrl);
          }
        }
      }
      return Array.from({ length: defaultTotal }, (_, i) => ({
        slot: i + 1,
        name: prevRoster[i]?.name || `Team ${i + 1}`,
        tag: prevRoster[i]?.tag || `T${i + 1}`,
        logo: prevRoster[i]?.logo || null,
        previewUrl: prevRoster[i]?.previewUrl || null,
      }));
    });
  };

  const handleTotalTeamsChange = (count) => {
    const num = parseInt(count, 10);
    setFormData((prev) => {
      const nextPts = Array.from({ length: num }, (_, i) => prev.placement_points[i] ?? 0);
      return { ...prev, total_teams: num, placement_points: nextPts };
    });
    setRoster((prevRoster) => {
      if (prevRoster.length > num) {
        for (let i = num; i < prevRoster.length; i++) {
          if (prevRoster[i]?.previewUrl?.startsWith('blob:')) {
            URL.revokeObjectURL(prevRoster[i].previewUrl);
          }
        }
      }
      return Array.from({ length: num }, (_, i) => ({
        slot: i + 1,
        name: prevRoster[i]?.name || `Team ${i + 1}`,
        tag: prevRoster[i]?.tag || `T${i + 1}`,
        logo: prevRoster[i]?.logo || null,
        previewUrl: prevRoster[i]?.previewUrl || null,
      }));
    });
  };

  const handlePlacementPointChange = (index, val) => {
    const pts = Math.max(0, parseInt(val, 10) || 0);
    setFormData((prev) => {
      const next = [...prev.placement_points];
      next[index] = pts;
      return { ...prev, placement_points: next };
    });
  };

  const handleRosterChange = (index, field, value) => {
    setRoster((prev) => {
      const updated = [...prev];
      if (field === 'logo') {
        const file = value;
        const currentPreview = updated[index]?.previewUrl;
        if (currentPreview && currentPreview.startsWith('blob:')) {
          URL.revokeObjectURL(currentPreview);
        }
        if (file && file instanceof File) {
          const previewUrl = URL.createObjectURL(file);
          updated[index] = { ...updated[index], logo: file, previewUrl };
        } else {
          updated[index] = { ...updated[index], logo: null, previewUrl: null };
        }
      } else {
        updated[index] = { ...updated[index], [field]: value };
      }
      return updated;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);

    try {
      const data = new FormData();
      data.append('tournament_name', formData.tournament_name);
      data.append('game_name', formData.game_name);
      if (formData.template_id) data.append('template_id', formData.template_id);
      data.append('total_teams', formData.total_teams);
      data.append('kill_point_value', formData.kill_point_value);
      data.append('current_match_number', formData.current_match_number);
      data.append('current_map_name', formData.current_map_name);
      data.append('match_label', `GAME ${formData.current_match_number}`);
      data.append('placement_points_json', JSON.stringify(formData.placement_points));

      // Append team roster
      roster.forEach((team, idx) => {
        data.append(`team_name_${idx + 1}`, team.name);
        data.append(`team_tag_${idx + 1}`, team.tag);
        if (team.logo) {
          data.append(`team_logo_${idx}`, team.logo);
          data.append(`team_logo_slot_${idx + 1}`, team.logo);
        }
      });

      const res = await tournamentsApi.create(data);
      setMessage({ type: 'success', text: 'Tournament created successfully!' });
      setShowCreateModal(false);
      await loadData();
      if (res.data?.tournament?.id) {
        navigate(`/dashboard/tournaments/${res.data.tournament.id}/control`);
      }
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to create tournament' });
    } finally {
      setSaving(false);
    }
  };

  const copyObsUrl = (streamKey) => {
    const url = `${window.location.origin}/overlay/live/${streamKey}?obs=true`;
    navigator.clipboard.writeText(url);
    alert(`Copied OBS Browser Source URL:\n${url}`);
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this tournament?')) return;
    try {
      await tournamentsApi.delete(id);
      setTournaments((prev) => prev.filter((t) => t.id !== id));
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to delete tournament');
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
        <button onClick={() => setShowCreateModal(true)} className="btn-esports">
          + Create Tournament
        </button>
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
          <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 48, height: 48, borderRadius: 10, background: 'var(--color-bg-tertiary)', border: '1px solid var(--border-subtle)', marginBottom: 16, color: 'var(--text-secondary)' }}>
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
            Create your first BGMI or Free Fire tournament and start broadcasting live within seconds.
          </p>
          <button onClick={() => setShowCreateModal(true)} className="btn-esports">
            Create Tournament
          </button>
        </div>
      ) : (
        <div className="tournaments-grid">
          {tournaments.map((t) => (
            <div key={t.id} className="broadcast-card pro-match-card">
              <div className="match-card-badges">
                <span className={`game-badge ${t.game_name === 'BGMI' ? 'bgmi' : 'ffmax'}`}>
                  {t.game_name}
                </span>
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
                  <div className="obs-key-value">
                    {t.stream_key.slice(0, 12)}...
                  </div>
                </div>
                <button onClick={() => copyObsUrl(t.stream_key)} className="btn-esports btn-esports-secondary" style={{ padding: '6px 12px', fontSize: '0.75rem' }}>
                  Copy OBS URL
                </button>
              </div>

              <div style={{ display: 'flex', gap: '10px', marginTop: 'auto' }}>
                <Link to={`/dashboard/tournaments/${t.id}`} className="btn-esports btn-esports-secondary" style={{ flex: 1, padding: '9px 12px', fontSize: '0.82rem' }}>
                  Open Hub
                </Link>
                <Link to={`/control/${t.id}`} className="btn-esports" style={{ flex: 1, padding: '9px 12px', fontSize: '0.82rem' }}>
                  Control Panel
                </Link>
                <button onClick={() => handleDelete(t.id)} className="btn btn-ghost btn-sm" style={{ color: 'var(--accent-danger)' }}>
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create Tournament Modal */}
      {showCreateModal && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '850px', maxHeight: '90vh' }}>
            <div className="modal-header">
              <h2 className="modal-title">Create New Tournament</h2>
              <button onClick={() => setShowCreateModal(false)} className="modal-close">✕</button>
            </div>

            <form onSubmit={handleSubmit} style={{ overflowY: 'auto', padding: 'var(--space-6)' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-4)', marginBottom: 'var(--space-4)' }}>
                <div className="input-group">
                  <label className="input-label">Tournament Title *</label>
                  <input
                    type="text"
                    required
                    value={formData.tournament_name}
                    onChange={(e) => setFormData((p) => ({ ...p, tournament_name: e.target.value }))}
                    placeholder="e.g. BGMI Pro Invitational Season 1"
                    className="input-field"
                  />
                </div>

                <div className="input-group">
                  <label className="input-label">Game</label>
                  <select
                    value={formData.game_name}
                    onChange={(e) => handleGameChange(e.target.value)}
                    className="input-field"
                  >
                    <option value="BGMI">BGMI (Battlegrounds Mobile India)</option>
                    <option value="Free Fire">Free Fire</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 'var(--space-4)', marginBottom: 'var(--space-4)' }}>
                <div className="input-group">
                  <label className="input-label">Lobby Size</label>
                  <select
                    value={formData.total_teams}
                    onChange={(e) => handleTotalTeamsChange(e.target.value)}
                    className="input-field"
                  >
                    <option value={12}>12 Teams</option>
                    <option value={16}>16 Teams (Standard)</option>
                    <option value={20}>20 Teams</option>
                  </select>
                </div>

                <div className="input-group">
                  <label className="input-label">Kill Point Value</label>
                  <input
                    type="number"
                    min="0"
                    value={formData.kill_point_value}
                    onChange={(e) => setFormData((p) => ({ ...p, kill_point_value: e.target.value }))}
                    className="input-field"
                  />
                </div>

                <div className="input-group">
                  <label className="input-label">Overlay Theme</label>
                  <select
                    value={formData.template_id}
                    onChange={(e) => setFormData((p) => ({ ...p, template_id: e.target.value }))}
                    className="input-field"
                  >
                    <option value="">Default Esports HUD</option>
                    {templates.map((tmpl) => (
                      <option key={tmpl.id} value={tmpl.id}>
                        {tmpl.template_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Initial Match & Map Setup */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-4)', marginBottom: 'var(--space-4)' }}>
                <div className="input-group">
                  <label className="input-label">Starting Match Number</label>
                  <input
                    type="number"
                    min="1"
                    value={formData.current_match_number}
                    onChange={(e) => setFormData((p) => ({ ...p, current_match_number: Math.max(1, parseInt(e.target.value, 10) || 1) }))}
                    className="input-field"
                  />
                </div>

                <div className="input-group">
                  <label className="input-label">Starting Map Name</label>
                  <select
                    value={formData.current_map_name}
                    onChange={(e) => setFormData((p) => ({ ...p, current_map_name: e.target.value }))}
                    className="input-field"
                  >
                    {(GAME_MAPS[formData.game_name] || GAME_MAPS.BGMI).map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Editable Game Scoring Matrix */}
              <div style={{ marginBottom: 'var(--space-5)' }}>
                <label className="input-label" style={{ display: 'block', marginBottom: 8 }}>
                  Placement Points Matrix (#1 to #{formData.placement_points.length})
                </label>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(76px, 1fr))',
                    gap: 8,
                    padding: 12,
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--color-bg-secondary)',
                    border: '1px solid var(--color-border-primary)',
                  }}
                >
                  {formData.placement_points.map((pts, idx) => (
                    <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <span style={{ fontSize: '0.68rem', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                        #{idx + 1}
                      </span>
                      <input
                        type="number"
                        min="0"
                        value={pts}
                        onChange={(e) => handlePlacementPointChange(idx, e.target.value)}
                        className="input-field"
                        style={{ padding: '4px 6px', fontSize: '0.78rem', textAlign: 'center' }}
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Dynamic Roster Grid */}
              <h3 style={{ fontSize: 'var(--font-size-md)', marginBottom: 'var(--space-3)' }}>
                Team Roster ({roster.length} Teams)
              </h3>
              <div
                style={{
                  maxHeight: '320px',
                  overflowY: 'auto',
                  border: '1px solid var(--color-border-primary)',
                  borderRadius: 'var(--radius-md)',
                  padding: 'var(--space-3)',
                  marginBottom: 'var(--space-6)',
                  background: 'var(--color-bg-secondary)',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 260px), 1fr))',
                  gap: 'var(--space-3)',
                }}
              >
                {roster.map((team, index) => (
                  <div
                    key={team.slot}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 'var(--space-2)',
                      padding: '6px 8px',
                      background: 'var(--color-bg-card)',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--color-border-primary)',
                    }}
                  >
                    <span style={{ width: 24, fontSize: '0.75rem', fontWeight: 'bold', color: 'var(--color-accent-primary)', textAlign: 'center' }}>
                      #{team.slot}
                    </span>
                    <input
                      type="text"
                      placeholder="Team Name"
                      value={team.name}
                      onChange={(e) => handleRosterChange(index, 'name', e.target.value)}
                      className="input-field"
                      style={{ flex: 2, padding: '4px 8px', fontSize: 'var(--font-size-xs)' }}
                    />
                    <input
                      type="text"
                      placeholder="TAG"
                      maxLength={4}
                      value={team.tag}
                      onChange={(e) => handleRosterChange(index, 'tag', e.target.value.toUpperCase())}
                      className="input-field"
                      style={{ width: 52, padding: '4px 6px', fontSize: 'var(--font-size-xs)', textTransform: 'uppercase', textAlign: 'center' }}
                    />
                    {/* Instant Logo Preview & File Picker */}
                    <div style={{ display: 'flex', alignItems: 'center', minWidth: 42, justifyContent: 'center' }}>
                      {team.previewUrl ? (
                        <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                          <img
                            src={team.previewUrl}
                            alt={`Logo ${team.slot}`}
                            style={{
                              width: 32,
                              height: 32,
                              objectFit: 'contain',
                              borderRadius: 4,
                              background: 'rgba(0, 0, 0, 0.45)',
                              border: '1px solid var(--color-accent-primary)',
                              padding: 2,
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => handleRosterChange(index, 'logo', null)}
                            title="Remove logo"
                            style={{
                              position: 'absolute',
                              top: -6,
                              right: -6,
                              width: 16,
                              height: 16,
                              borderRadius: '50%',
                              background: '#ff2a55',
                              color: '#fff',
                              border: 'none',
                              fontSize: '10px',
                              lineHeight: 1,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              padding: 0,
                              boxShadow: '0 2px 4px rgba(0,0,0,0.5)',
                            }}
                          >
                            ×
                          </button>
                        </div>
                      ) : (
                        <label
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 3,
                            padding: '4px 7px',
                            background: 'rgba(255, 255, 255, 0.05)',
                            border: '1px dashed var(--color-border-primary)',
                            borderRadius: 4,
                            cursor: 'pointer',
                            fontSize: '0.68rem',
                            color: 'var(--color-text-secondary)',
                            whiteSpace: 'nowrap',
                            transition: 'all 0.15s ease',
                          }}
                          title="Upload team logo (PNG, JPG, WEBP)"
                        >
                          <span>📷</span>
                          <input
                            type="file"
                            accept=".png,.jpg,.jpeg,.webp,image/*"
                            onChange={(e) => {
                              if (e.target.files && e.target.files[0]) {
                                handleRosterChange(index, 'logo', e.target.files[0]);
                              }
                            }}
                            style={{ display: 'none' }}
                          />
                        </label>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="modal-footer" style={{ margin: '0 calc(-1 * var(--space-6)) calc(-1 * var(--space-6))' }}>
                <button type="button" onClick={() => setShowCreateModal(false)} className="btn btn-ghost">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="btn btn-primary">
                  {saving ? 'Creating Tournament...' : 'Launch Tournament'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default CreateTournament;
