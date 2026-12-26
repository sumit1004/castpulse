import React, { useState, useEffect } from 'react';
import { orgApi, authApi, membersApi } from '../api/client';
import { getMediaUrl } from '../utils/mediaUrl';

const OrgProfile = () => {
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || '{}');
    } catch {
      return {};
    }
  });

  const [org, setOrg] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [logoPreview, setLogoPreview] = useState(null);
  const [logoFile, setLogoFile] = useState(null);

  // Production Crew state
  const [crewList, setCrewList] = useState([]);
  const [crewLoading, setCrewLoading] = useState(false);
  const [crewMessage, setCrewMessage] = useState(null);
  const [crewError, setCrewError] = useState(null);
  const [addingMember, setAddingMember] = useState(false);
  const [newMember, setNewMember] = useState({
    name: '',
    email: '',
    password: '',
    can_update_kills: true,
    can_manage_players: true,
    can_manage_overlay: false,
    assigned_slot_start: '',
    assigned_slot_end: '',
    enforce_slot_lock: false,
  });

  // Change Password state
  const [pwData, setPwData] = useState({
    currentPassword: '',
    newPassword: '',
    confirmNewPassword: '',
  });
  const [pwLoading, setPwLoading] = useState(false);
  const [pwMessage, setPwMessage] = useState(null);
  const [pwError, setPwError] = useState(null);

  const [formData, setFormData] = useState({
    org_name: '',
    tagline: '',
    description: '',
    youtube_url: '',
    instagram_url: '',
    discord_url: '',
  });

  const isOrganizer = currentUser?.role === 'organizer' || currentUser?.role === 'super_admin';

  useEffect(() => {
    fetchInitialData();
  }, []);

  const fetchInitialData = async () => {
    try {
      setLoading(true);
      const [orgRes, meRes] = await Promise.allSettled([
        orgApi.get(),
        authApi.me(),
      ]);

      if (meRes.status === 'fulfilled' && meRes.value.data?.user) {
        setCurrentUser(meRes.value.data.user);
        localStorage.setItem('user', JSON.stringify(meRes.value.data.user));
      }

      if (orgRes.status === 'fulfilled' && orgRes.value.data?.org) {
        const o = orgRes.value.data.org;
        setOrg(o);
        setFormData({
          org_name: o.org_name || '',
          tagline: o.tagline || '',
          description: o.description || '',
          youtube_url: o.youtube_url || '',
          instagram_url: o.instagram_url || '',
          discord_url: o.discord_url || '',
        });
        if (o.logo_url) {
          setLogoPreview(getMediaUrl(o.logo_url));
        }
      }

      if (isOrganizer) {
        fetchCrew();
      }
    } catch (err) {
      console.error('Failed to load initial settings data:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchCrew = async () => {
    try {
      setCrewLoading(true);
      const res = await membersApi.list();
      setCrewList(res.data?.members || []);
    } catch (err) {
      console.error('Failed to load crew members:', err);
    } finally {
      setCrewLoading(false);
    }
  };

  const generatePassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$';
    let pw = '';
    for (let i = 0; i < 10; i++) {
      pw += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setNewMember((prev) => ({ ...prev, password: pw }));
  };

  const handleAddMember = async (e) => {
    e.preventDefault();
    setCrewMessage(null);
    setCrewError(null);

    if (!newMember.name.trim() || !newMember.email.trim() || !newMember.password.trim()) {
      setCrewError('Operator name, email, and password are required.');
      return;
    }
    if (newMember.password.length < 8) {
      setCrewError('Password must be at least 8 characters.');
      return;
    }

    setAddingMember(true);
    try {
      await membersApi.create({
        ...newMember,
        assigned_slot_start: newMember.assigned_slot_start === '' ? null : parseInt(newMember.assigned_slot_start, 10),
        assigned_slot_end: newMember.assigned_slot_end === '' ? null : parseInt(newMember.assigned_slot_end, 10),
      });
      setCrewMessage(`Crew operator "${newMember.name}" created successfully! Login credentials are active.`);
      setNewMember({
        name: '',
        email: '',
        password: '',
        can_update_kills: true,
        can_manage_players: true,
        can_manage_overlay: false,
        assigned_slot_start: '',
        assigned_slot_end: '',
        enforce_slot_lock: false,
      });
      await fetchCrew();
    } catch (err) {
      setCrewError(err.response?.data?.error || 'Failed to add crew member.');
    } finally {
      setAddingMember(false);
    }
  };

  const handleTogglePermission = async (member, permKey) => {
    try {
      const nextVal = !member[permKey];
      await membersApi.update(member.id, {
        [permKey]: nextVal,
      });
      setCrewList((prev) =>
        prev.map((m) => (m.id === member.id ? { ...m, [permKey]: nextVal } : m))
      );
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to update permission');
    }
  };

  const handleUpdateSlotAssignment = async (member, patch) => {
    try {
      const payload = {
        assigned_slot_start: patch.assigned_slot_start !== undefined ? patch.assigned_slot_start : member.assigned_slot_start,
        assigned_slot_end: patch.assigned_slot_end !== undefined ? patch.assigned_slot_end : member.assigned_slot_end,
        enforce_slot_lock: patch.enforce_slot_lock !== undefined ? patch.enforce_slot_lock : member.enforce_slot_lock,
      };
      const res = await membersApi.update(member.id, payload);
      if (res.data?.member) {
        setCrewList((prev) => prev.map((m) => (m.id === member.id ? res.data.member : m)));
      }
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to update slot assignment');
    }
  };

  const handleToggleActive = async (member) => {
    try {
      const nextState = !member.is_active;
      await membersApi.update(member.id, { is_active: nextState });
      setCrewList((prev) =>
        prev.map((m) => (m.id === member.id ? { ...m, is_active: nextState } : m))
      );
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to update operator status');
    }
  };

  const handleDeleteMember = async (memberId, name) => {
    if (!window.confirm(`Are you sure you want to remove operator "${name}"? Their active session will be disconnected immediately.`)) {
      return;
    }
    try {
      await membersApi.delete(memberId);
      setCrewList((prev) => prev.filter((m) => m.id !== memberId));
      setCrewMessage(`Crew operator "${name}" removed.`);
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to delete member');
    }
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleLogoChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      setLogoFile(file);
      setLogoPreview(URL.createObjectURL(file));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);

    try {
      const data = new FormData();
      Object.keys(formData).forEach((key) => {
        data.append(key, formData[key]);
      });
      if (logoFile) {
        data.append('logo', logoFile);
      }

      if (org) {
        await orgApi.update(data);
      } else {
        await orgApi.create(data);
      }

      setMessage({ type: 'success', text: 'Organization profile updated successfully!' });
      const refreshed = await orgApi.get();
      if (refreshed.data?.org) {
        setOrg(refreshed.data.org);
        if (refreshed.data.org.logo_url) {
          setLogoPreview(getMediaUrl(refreshed.data.org.logo_url));
        }
      }
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to save organization' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center" style={{ minHeight: '50vh' }}>
        <div className="spinner-lg" aria-label="Loading"></div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '880px', margin: '0 auto', paddingBottom: 'var(--space-8)' }}>
      <div style={{ marginBottom: 'var(--space-6)' }}>
        <h1 style={{ fontSize: 'var(--font-size-2xl)', marginBottom: 'var(--space-2)' }}>
          {isOrganizer ? 'Settings & Broadcast Studio' : 'Account Settings'}
        </h1>
        <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--font-size-sm)' }}>
          {isOrganizer
            ? 'Configure organization branding, invite production crew operators, and manage broadcast security credentials.'
            : 'View your account details and update your broadcast operator password.'}
        </p>
      </div>

      {/* Crew Operator Notice */}
      {!isOrganizer && (
        <div className="broadcast-card" style={{ padding: '20px', marginBottom: 'var(--space-6)', borderLeft: '4px solid var(--color-accent-primary)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span style={{ fontSize: '1.4rem' }}>🎮</span>
            <div>
              <div style={{ fontWeight: '700', fontSize: '0.95rem', color: '#fff' }}>
                Production Crew Operator Account
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                You are operating as crew for organizer account ID #{currentUser.ownerUserId}. Your live permissions:
                <span style={{ marginLeft: 8, fontWeight: 'bold', color: currentUser.permissions?.can_update_kills ? '#10b981' : '#6b7280' }}>
                  {currentUser.permissions?.can_update_kills ? '✓ Kills' : '✗ Kills'}
                </span>
                <span style={{ marginLeft: 8, fontWeight: 'bold', color: currentUser.permissions?.can_manage_players ? '#10b981' : '#6b7280' }}>
                  {currentUser.permissions?.can_manage_players ? '✓ Players' : '✗ Players'}
                </span>
                <span style={{ marginLeft: 8, fontWeight: 'bold', color: currentUser.permissions?.can_manage_overlay ? '#38bdf8' : '#6b7280' }}>
                  {currentUser.permissions?.can_manage_overlay ? '✓ Overlays' : '✗ Overlays'}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Organizer Brand Profile Form (Organizers & Admins only) */}
      {isOrganizer && (
        <>
          {message && (
            <div className={`alert ${message.type === 'success' ? 'alert-success' : 'alert-error'}`} style={{ marginBottom: 'var(--space-4)' }}>
              <span>{message.text}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="broadcast-card" style={{ padding: '28px', marginBottom: 'var(--space-6)' }}>
            <h2 style={{ fontSize: '1.1rem', fontWeight: '700', marginBottom: 'var(--space-4)', color: '#fff', display: 'flex', alignItems: 'center', gap: 8 }}>
              <span>🏢</span> Organization Brand Profile
            </h2>

            {/* Logo preview and upload */}
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-4)', marginBottom: 'var(--space-6)' }}>
              <div
                style={{
                  width: 96,
                  height: 96,
                  borderRadius: 'var(--radius-lg)',
                  border: '2px dashed var(--color-border-primary)',
                  background: 'var(--color-bg-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                  flexShrink: 0,
                }}
              >
                {logoPreview ? (
                  <img src={logoPreview} alt="Org Logo" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                ) : (
                  <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)', textAlign: 'center', padding: 'var(--space-2)' }}>
                    No Logo
                  </span>
                )}
              </div>
              <div>
                <label className="input-label" htmlFor="logo-upload">Organization Brand Logo</label>
                <input
                  id="logo-upload"
                  type="file"
                  accept="image/*"
                  onChange={handleLogoChange}
                  style={{ display: 'block', fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)' }}
                />
                <p className="input-help">PNG, JPG, or WEBP with transparent background recommended (Max 3MB)</p>
              </div>
            </div>

            {/* Inputs */}
            <div className="input-group" style={{ marginBottom: 'var(--space-4)' }}>
              <label className="input-label">Organization Name *</label>
              <input
                type="text"
                name="org_name"
                required
                value={formData.org_name}
                onChange={handleChange}
                placeholder="e.g. GodLike Esports, S8UL, Team Soul"
                className="input-field"
              />
            </div>

            <div className="input-group" style={{ marginBottom: 'var(--space-4)' }}>
              <label className="input-label">Tagline / Slogan</label>
              <input
                type="text"
                name="tagline"
                value={formData.tagline}
                onChange={handleChange}
                placeholder="e.g. Born to Win | Official Broadcast"
                className="input-field"
              />
            </div>

            <div className="input-group" style={{ marginBottom: 'var(--space-4)' }}>
              <label className="input-label">Bio / Description</label>
              <textarea
                name="description"
                rows={3}
                value={formData.description}
                onChange={handleChange}
                placeholder="Brief bio about the organization or tournament organizer"
                className="input-field"
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-4)', marginBottom: 'var(--space-6)' }}>
              <div className="input-group">
                <label className="input-label">YouTube Channel URL</label>
                <input
                  type="url"
                  name="youtube_url"
                  value={formData.youtube_url}
                  onChange={handleChange}
                  placeholder="https://youtube.com/@..."
                  className="input-field"
                />
              </div>

              <div className="input-group">
                <label className="input-label">Instagram Profile URL</label>
                <input
                  type="url"
                  name="instagram_url"
                  value={formData.instagram_url}
                  onChange={handleChange}
                  placeholder="https://instagram.com/..."
                  className="input-field"
                />
              </div>

              <div className="input-group">
                <label className="input-label">Discord Server URL</label>
                <input
                  type="url"
                  name="discord_url"
                  value={formData.discord_url}
                  onChange={handleChange}
                  placeholder="https://discord.gg/..."
                  className="input-field"
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
              <button type="submit" disabled={saving} className="btn-esports">
                {saving ? 'Saving Profile...' : org ? 'Update Organization' : 'Create Organization'}
              </button>
            </div>
          </form>

          {/* MULTI-OPERATOR PRODUCTION CREW CARD */}
          <div className="broadcast-card" style={{ padding: '28px', marginBottom: 'var(--space-6)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 'var(--space-4)', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <h2 style={{ fontSize: '1.1rem', fontWeight: '700', margin: 0, color: '#fff', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span>👥</span> Multi-Operator Production Crew
                </h2>
                <p style={{ fontSize: '0.82rem', color: 'var(--color-text-secondary)', margin: '4px 0 0 0' }}>
                  Enable 2–3 operators to run the Live Control Panel simultaneously with granular permissions.
                </p>
              </div>
              <span className="badge badge-accent" style={{ fontSize: '0.75rem', padding: '4px 8px' }}>
                {crewList.length} Operators Registered
              </span>
            </div>

            {crewMessage && (
              <div className="alert alert-success" style={{ marginBottom: 'var(--space-4)' }}>
                <span>{crewMessage}</span>
              </div>
            )}
            {crewError && (
              <div className="alert alert-error" style={{ marginBottom: 'var(--space-4)' }}>
                <span>{crewError}</span>
              </div>
            )}

            {/* Add Operator Form */}
            <form
              onSubmit={handleAddMember}
              style={{
                background: 'rgba(255, 255, 255, 0.02)',
                border: '1px solid var(--color-border-primary)',
                borderRadius: 'var(--radius-md)',
                padding: '16px',
                marginBottom: 'var(--space-6)',
              }}
            >
              <div style={{ fontSize: '0.88rem', fontWeight: '700', color: 'var(--color-accent-primary)', marginBottom: '12px' }}>
                + Add Production Operator
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 'var(--space-3)', marginBottom: '14px' }}>
                <div className="input-group">
                  <label className="input-label">Operator Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Alex (Kills Desk)"
                    value={newMember.name}
                    onChange={(e) => setNewMember((prev) => ({ ...prev, name: e.target.value }))}
                    className="input-field"
                  />
                </div>
                <div className="input-group">
                  <label className="input-label">Operator Email *</label>
                  <input
                    type="email"
                    required
                    placeholder="operator@studio.com"
                    value={newMember.email}
                    onChange={(e) => setNewMember((prev) => ({ ...prev, email: e.target.value }))}
                    className="input-field"
                  />
                </div>
                <div className="input-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label className="input-label">Password *</label>
                    <button
                      type="button"
                      onClick={generatePassword}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--color-accent-primary)',
                        cursor: 'pointer',
                        fontSize: '0.72rem',
                        padding: 0,
                      }}
                      title="Generate random password"
                    >
                      🎲 Generate
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    placeholder="Min 6 characters"
                    value={newMember.password}
                    onChange={(e) => setNewMember((prev) => ({ ...prev, password: e.target.value }))}
                    className="input-field"
                  />
                </div>
              </div>

              {/* Granular Permission Checkboxes */}
              <div style={{ marginBottom: '14px' }}>
                <label className="input-label" style={{ marginBottom: '6px' }}>Operator Permissions &amp; Optional Slot Range</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px', marginBottom: '10px' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.8rem', color: '#e5e7eb' }}>
                    <input
                      type="checkbox"
                      checked={newMember.can_update_kills}
                      onChange={(e) => setNewMember((prev) => ({ ...prev, can_update_kills: e.target.checked }))}
                    />
                    <span><strong>Kill Stepper</strong> (Update kills + / -)</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.8rem', color: '#e5e7eb' }}>
                    <input
                      type="checkbox"
                      checked={newMember.can_manage_players}
                      onChange={(e) => setNewMember((prev) => ({ ...prev, can_manage_players: e.target.checked }))}
                    />
                    <span><strong>Roster Status</strong> (Alive dots, elim, winner)</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.8rem', color: '#e5e7eb' }}>
                    <input
                      type="checkbox"
                      checked={newMember.can_manage_overlay}
                      onChange={(e) => setNewMember((prev) => ({ ...prev, can_manage_overlay: e.target.checked }))}
                    />
                    <span><strong>Overlay &amp; Timers</strong> (HUD, board, next match)</span>
                  </label>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px', paddingTop: '8px', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', color: '#cbd5e1' }}>
                    <span>Assigned Slots (Optional):</span>
                    <input
                      type="number"
                      min="1"
                      max="64"
                      placeholder="1"
                      value={newMember.assigned_slot_start}
                      onChange={(e) => setNewMember((p) => ({ ...p, assigned_slot_start: e.target.value }))}
                      className="input-field"
                      style={{ width: 62, padding: '4px 6px', fontSize: '0.78rem', textAlign: 'center' }}
                    />
                    <span>to</span>
                    <input
                      type="number"
                      min="1"
                      max="64"
                      placeholder="16"
                      value={newMember.assigned_slot_end}
                      onChange={(e) => setNewMember((p) => ({ ...p, assigned_slot_end: e.target.value }))}
                      className="input-field"
                      style={{ width: 62, padding: '4px 6px', fontSize: '0.78rem', textAlign: 'center' }}
                    />
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '0.78rem', color: '#e5e7eb' }}>
                    <input
                      type="checkbox"
                      checked={newMember.enforce_slot_lock}
                      onChange={(e) => setNewMember((p) => ({ ...p, enforce_slot_lock: e.target.checked }))}
                    />
                    <span>Enforce strict slot lock (unchecked = coordination aid)</span>
                  </label>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="submit" disabled={addingMember} className="btn-esports" style={{ padding: '6px 16px', fontSize: '0.82rem' }}>
                  {addingMember ? 'Adding Operator...' : '+ Save Operator'}
                </button>
              </div>
            </form>

            {/* Operator List Table */}
            {crewLoading ? (
              <div style={{ textAlign: 'center', padding: '20px', color: 'var(--color-text-secondary)', fontSize: '0.85rem' }}>
                Loading production crew...
              </div>
            ) : crewList.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '24px', color: 'var(--color-text-muted)', fontSize: '0.85rem', border: '1px dashed var(--color-border-primary)', borderRadius: 'var(--radius-sm)' }}>
                No crew operators added yet. Invite operators above so your production team can manage live matches together.
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--color-border-primary)', color: 'var(--color-text-muted)', textAlign: 'left' }}>
                      <th style={{ padding: '8px 10px' }}>Operator</th>
                      <th style={{ padding: '8px 10px' }}>Permissions (Click to toggle)</th>
                      <th style={{ padding: '8px 10px' }}>Slot Range</th>
                      <th style={{ padding: '8px 10px' }}>Status</th>
                      <th style={{ padding: '8px 10px', textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {crewList.map((m) => (
                      <tr key={m.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                        <td style={{ padding: '10px' }}>
                          <div style={{ fontWeight: '700', color: '#fff' }}>{m.name}</div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>{m.email}</div>
                        </td>
                        <td style={{ padding: '10px' }}>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              onClick={() => handleTogglePermission(m, 'can_update_kills')}
                              style={{
                                cursor: 'pointer',
                                border: 'none',
                                borderRadius: 4,
                                padding: '2px 8px',
                                fontSize: '0.7rem',
                                fontWeight: '700',
                                background: m.can_update_kills ? 'rgba(16, 185, 129, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                                color: m.can_update_kills ? '#10b981' : '#6b7280',
                              }}
                              title="Click to toggle Kills permission"
                            >
                              Kills: {m.can_update_kills ? 'ON' : 'OFF'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleTogglePermission(m, 'can_manage_players')}
                              style={{
                                cursor: 'pointer',
                                border: 'none',
                                borderRadius: 4,
                                padding: '2px 8px',
                                fontSize: '0.7rem',
                                fontWeight: '700',
                                background: m.can_manage_players ? 'rgba(16, 185, 129, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                                color: m.can_manage_players ? '#10b981' : '#6b7280',
                              }}
                              title="Click to toggle Players permission"
                            >
                              Players: {m.can_manage_players ? 'ON' : 'OFF'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleTogglePermission(m, 'can_manage_overlay')}
                              style={{
                                cursor: 'pointer',
                                border: 'none',
                                borderRadius: 4,
                                padding: '2px 8px',
                                fontSize: '0.7rem',
                                fontWeight: '700',
                                background: m.can_manage_overlay ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                                color: m.can_manage_overlay ? '#38bdf8' : '#6b7280',
                              }}
                              title="Click to toggle Overlay permission"
                            >
                              Overlay: {m.can_manage_overlay ? 'ON' : 'OFF'}
                            </button>
                          </div>
                        </td>
                        <td style={{ padding: '10px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '0.74rem', color: m.assigned_slot_start ? '#fde047' : '#6b7280', fontWeight: 700 }}>
                              {m.assigned_slot_start && m.assigned_slot_end
                                ? `Slots ${m.assigned_slot_start}-${m.assigned_slot_end}`
                                : 'All Slots'}
                            </span>
                            {m.assigned_slot_start && (
                              <button
                                type="button"
                                onClick={() => handleUpdateSlotAssignment(m, { enforce_slot_lock: !m.enforce_slot_lock })}
                                style={{
                                  cursor: 'pointer',
                                  border: 'none',
                                  borderRadius: 4,
                                  padding: '2px 6px',
                                  fontSize: '0.68rem',
                                  fontWeight: 700,
                                  background: m.enforce_slot_lock ? 'rgba(239, 68, 68, 0.2)' : 'rgba(255, 255, 255, 0.06)',
                                  color: m.enforce_slot_lock ? '#f87171' : '#94a3b8',
                                }}
                                title="Toggle strict slot lock vs flexible coordination aid"
                              >
                                {m.enforce_slot_lock ? 'Locked' : 'Flexible'}
                              </button>
                            )}
                          </div>
                        </td>
                        <td style={{ padding: '10px' }}>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(m)}
                            style={{
                              cursor: 'pointer',
                              border: 'none',
                              borderRadius: 12,
                              padding: '2px 8px',
                              fontSize: '0.7rem',
                              fontWeight: '700',
                              background: m.is_active ? 'rgba(16, 185, 129, 0.2)' : 'rgba(239, 68, 68, 0.2)',
                              color: m.is_active ? '#34d399' : '#f87171',
                            }}
                          >
                            {m.is_active ? '● Active' : '○ Paused'}
                          </button>
                        </td>
                        <td style={{ padding: '10px', textAlign: 'right' }}>
                          <button
                            type="button"
                            onClick={() => handleDeleteMember(m.id, m.name)}
                            style={{
                              background: 'rgba(239, 68, 68, 0.15)',
                              color: '#f87171',
                              border: '1px solid rgba(239, 68, 68, 0.3)',
                              borderRadius: 4,
                              padding: '3px 8px',
                              fontSize: '0.72rem',
                              cursor: 'pointer',
                            }}
                            title="Remove operator"
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Account Security — Change Password Card */}
      <div className="broadcast-card" style={{ padding: '28px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: 'var(--space-4)' }}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 22, height: 22, color: 'var(--color-accent-primary)' }}>
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
          <div>
            <h2 style={{ fontSize: '1.1rem', fontWeight: '700', color: '#fff', margin: 0 }}>
              Account Security — Change Password
            </h2>
            <p style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-secondary)', margin: 0 }}>
              Update your broadcast studio password. Updating will invalidate all previous sessions.
            </p>
          </div>
        </div>

        {pwMessage && (
          <div className="alert alert-success" style={{ marginBottom: 'var(--space-4)' }}>
            <span>{pwMessage}</span>
          </div>
        )}

        {pwError && (
          <div className="alert alert-error" style={{ marginBottom: 'var(--space-4)' }}>
            <span>{pwError}</span>
          </div>
        )}

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setPwMessage(null);
            setPwError(null);

            if (!pwData.currentPassword || !pwData.newPassword) {
              setPwError('Please enter current and new passwords.');
              return;
            }
            if (pwData.newPassword.length < 8) {
              setPwError('New password must be at least 8 characters.');
              return;
            }
            if (pwData.newPassword !== pwData.confirmNewPassword) {
              setPwError('New passwords do not match.');
              return;
            }

            setPwLoading(true);
            try {
              const res = await authApi.changePassword({
                currentPassword: pwData.currentPassword,
                newPassword: pwData.newPassword,
              });
              if (res.data?.token) {
                localStorage.setItem('token', res.data.token);
              }
              setPwMessage('Password updated successfully! Session refreshed.');
              setPwData({ currentPassword: '', newPassword: '', confirmNewPassword: '' });
            } catch (err) {
              setPwError(err.response?.data?.error || 'Failed to update password.');
            } finally {
              setPwLoading(false);
            }
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-4)', marginBottom: 'var(--space-4)' }}>
            <div className="input-group">
              <label className="input-label">Current Password</label>
              <input
                type="password"
                value={pwData.currentPassword}
                onChange={(e) => setPwData((prev) => ({ ...prev, currentPassword: e.target.value }))}
                placeholder="••••••••"
                className="input-field"
                disabled={pwLoading}
              />
            </div>

            <div className="input-group">
              <label className="input-label">New Password</label>
              <input
                type="password"
                value={pwData.newPassword}
                onChange={(e) => setPwData((prev) => ({ ...prev, newPassword: e.target.value }))}
                placeholder="At least 8 characters"
                className="input-field"
                disabled={pwLoading}
              />
            </div>

            <div className="input-group">
              <label className="input-label">Confirm New Password</label>
              <input
                type="password"
                value={pwData.confirmNewPassword}
                onChange={(e) => setPwData((prev) => ({ ...prev, confirmNewPassword: e.target.value }))}
                placeholder="••••••••"
                className="input-field"
                disabled={pwLoading}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" disabled={pwLoading} className="btn-esports">
              {pwLoading ? 'Updating Password...' : 'Update Password'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default OrgProfile;
