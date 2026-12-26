import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { adminApi } from '../api/client';
import { useAuth } from '../context/AuthContext';
import BrandLogo from '../components/BrandLogo';
import './AdminDashboard.css';

function generateRandomPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  let pw = '';
  for (let i = 0; i < 10; i++) {
    pw += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return pw;
}

const AdminDashboard = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState('requests'); // 'requests' | 'clients'
  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState({
    activeClients: 0,
    pendingRequests: 0,
    expiredOrRevoked: 0,
    totalTournaments: 0,
    totalMatches: 0,
  });
  const [requests, setRequests] = useState([]);
  const [clients, setClients] = useState([]);
  const [clientSearch, setClientSearch] = useState('');

  // Modals state
  const [grantModal, setGrantModal] = useState({
    isOpen: false,
    requestId: null,
    name: '',
    email: '',
    mobile: '',
    orgName: '',
    password: '',
    accessStartDate: '',
    accessExpiresAt: '',
    submitting: false,
    error: null,
  });

  const [extendModal, setExtendModal] = useState({
    isOpen: false,
    client: null,
    accessStartDate: '',
    accessExpiresAt: '',
    submitting: false,
    error: null,
  });

  const fetchData = async () => {
    try {
      setLoading(true);
      const [metricsRes, requestsRes, usersRes] = await Promise.all([
        adminApi.getMetrics(),
        adminApi.getRequests(),
        adminApi.getUsers(),
      ]);

      if (metricsRes.data?.metrics) setMetrics(metricsRes.data.metrics);
      if (requestsRes.data?.requests) setRequests(requestsRes.data.requests);
      if (usersRes.data?.clients) setClients(usersRes.data.clients);
    } catch (err) {
      console.error('Failed to load admin data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const openGrantModal = (req) => {
    const today = new Date().toISOString().split('T')[0];
    const defaultExpiry = new Date();
    defaultExpiry.setDate(defaultExpiry.getDate() + 30);
    const expStr = defaultExpiry.toISOString().split('T')[0];

    setGrantModal({
      isOpen: true,
      requestId: req?.id || null,
      name: req?.name || '',
      email: req?.email || '',
      mobile: req?.mobile || '',
      orgName: req?.org_name || '',
      password: generateRandomPassword(),
      accessStartDate: today,
      accessExpiresAt: expStr,
      submitting: false,
      error: null,
    });
  };

  const handleGrantSubmit = async (e) => {
    e.preventDefault();
    setGrantModal((prev) => ({ ...prev, submitting: true, error: null }));

    try {
      await adminApi.grantAccess({
        requestId: grantModal.requestId,
        name: grantModal.name,
        email: grantModal.email,
        mobile: grantModal.mobile,
        orgName: grantModal.orgName,
        password: grantModal.password,
        accessStartDate: grantModal.accessStartDate,
        accessExpiresAt: grantModal.accessExpiresAt,
      });

      setGrantModal((prev) => ({ ...prev, isOpen: false, submitting: false }));
      await fetchData();
    } catch (err) {
      setGrantModal((prev) => ({
        ...prev,
        submitting: false,
        error: err.response?.data?.error || 'Failed to grant access.',
      }));
    }
  };

  const handleReject = async (requestId) => {
    if (!window.confirm('Are you sure you want to reject this request?')) return;
    try {
      await adminApi.rejectRequest(requestId, 'Rejected by admin');
      await fetchData();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to reject request');
    }
  };

  const handleRevoke = async (clientId, clientName) => {
    if (!window.confirm(`Revoke studio access for ${clientName}? They will be immediately disconnected and invalidated.`)) {
      return;
    }
    try {
      await adminApi.revokeUser(clientId);
      await fetchData();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to revoke user');
    }
  };

  const openExtendModal = (client) => {
    const today = new Date().toISOString().split('T')[0];
    const defaultExpiry = new Date();
    defaultExpiry.setDate(defaultExpiry.getDate() + 30);

    setExtendModal({
      isOpen: true,
      client,
      accessStartDate: client.access_start_date ? client.access_start_date.split('T')[0] : today,
      accessExpiresAt: client.access_expires_at ? client.access_expires_at.split('T')[0] : defaultExpiry.toISOString().split('T')[0],
      submitting: false,
      error: null,
    });
  };

  const handleExtendSubmit = async (e) => {
    e.preventDefault();
    if (!extendModal.client) return;
    setExtendModal((prev) => ({ ...prev, submitting: true, error: null }));

    try {
      await adminApi.extendUser(extendModal.client.id, {
        accessStartDate: extendModal.accessStartDate,
        accessExpiresAt: extendModal.accessExpiresAt,
      });
      setExtendModal((prev) => ({ ...prev, isOpen: false, submitting: false }));
      await fetchData();
    } catch (err) {
      setExtendModal((prev) => ({
        ...prev,
        submitting: false,
        error: err.response?.data?.error || 'Failed to extend access.',
      }));
    }
  };

  const addDaysToExpiry = (days, isGrant = true) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    const dateStr = d.toISOString().split('T')[0];
    if (isGrant) {
      setGrantModal((prev) => ({ ...prev, accessExpiresAt: dateStr }));
    } else {
      setExtendModal((prev) => ({ ...prev, accessExpiresAt: dateStr }));
    }
  };

  const filteredClients = clients.filter((c) => {
    if (!clientSearch) return true;
    const term = clientSearch.toLowerCase();
    return (
      (c.name || '').toLowerCase().includes(term) ||
      (c.email || '').toLowerCase().includes(term) ||
      (c.mobile || '').toLowerCase().includes(term) ||
      (c.org_name || '').toLowerCase().includes(term)
    );
  });

  const pendingCount = requests.filter((r) => r.status === 'pending').length;

  return (
    <div className="admin-layout">
      {/* Navbar */}
      <header className="admin-navbar">
        <div className="admin-brand">
          <Link to="/admin" style={{ textDecoration: 'none', display: 'flex', alignItems: 'center' }}>
            <BrandLogo size="sm" />
          </Link>
          <span className="admin-super-badge">SUPER ADMIN</span>
        </div>

        <div className="admin-nav-actions">
          <Link to="/dashboard" style={{ color: '#94a3b8', fontSize: '0.85rem', textDecoration: 'none', fontWeight: 600 }}>
            Go to Organizer Studio &rarr;
          </Link>
          <div className="admin-user-pill">
            <div className="admin-user-avatar">SA</div>
            <span>{user?.name || 'Super Admin'}</span>
          </div>
          <button
            type="button"
            className="admin-btn-logout"
            onClick={() => {
              logout();
              navigate('/login');
            }}
          >
            Logout
          </button>
        </div>
      </header>

      {/* Main Container */}
      <main className="admin-main">
        <div className="admin-header">
          <h1 className="admin-title">Broadcast Command Center</h1>
          <p className="admin-subtitle">
            Manage client subscriptions, approve access requests, and monitor production platform telemetry.
          </p>
        </div>

        {/* Overview Metrics Cards */}
        <div className="admin-metrics-grid">
          <div className="admin-kpi-card is-success">
            <span className="admin-kpi-label">Active Clients</span>
            <span className="admin-kpi-value">{metrics.activeClients}</span>
          </div>
          <div className="admin-kpi-card is-warning">
            <span className="admin-kpi-label">Pending Requests</span>
            <span className="admin-kpi-value">{metrics.pendingRequests}</span>
          </div>
          <div className="admin-kpi-card is-danger">
            <span className="admin-kpi-label">Expired / Revoked</span>
            <span className="admin-kpi-value">{metrics.expiredOrRevoked}</span>
          </div>
          <div className="admin-kpi-card is-accent">
            <span className="admin-kpi-label">Tournaments Hosted</span>
            <span className="admin-kpi-value">{metrics.totalTournaments}</span>
          </div>
          <div className="admin-kpi-card is-info">
            <span className="admin-kpi-label">Matches Completed</span>
            <span className="admin-kpi-value">{metrics.totalMatches}</span>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="admin-tabs">
          <button
            type="button"
            className={`admin-tab-btn ${activeTab === 'requests' ? 'active' : ''}`}
            onClick={() => setActiveTab('requests')}
          >
            Pending Access Requests
            <span className="admin-tab-pill">{pendingCount}</span>
          </button>
          <button
            type="button"
            className={`admin-tab-btn ${activeTab === 'clients' ? 'active' : ''}`}
            onClick={() => setActiveTab('clients')}
          >
            All Clients &amp; Organizations
            <span className="admin-tab-pill">{clients.length}</span>
          </button>
        </div>

        {/* TAB 1: Pending Access Requests */}
        {activeTab === 'requests' && (
          <div className="admin-card">
            <div className="admin-table-toolbar">
              <span style={{ fontWeight: 700, fontSize: '0.95rem', color: '#ffffff' }}>
                Recent Access Applications ({requests.length})
              </span>
              <button
                type="button"
                className="admin-btn-action admin-btn-grant"
                onClick={() => openGrantModal(null)}
              >
                + Provision Client Manually
              </button>
            </div>

            <div className="admin-table-responsive">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Applicant / Org</th>
                    <th>Contact &amp; WhatsApp</th>
                    <th>Email Address</th>
                    <th>Submitted Date</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {requests.length === 0 ? (
                    <tr>
                      <td colSpan="6" style={{ textAlign: 'center', padding: '36px', color: '#94a3b8' }}>
                        No access requests received yet.
                      </td>
                    </tr>
                  ) : (
                    requests.map((req) => {
                      const cleanPhone = (req.mobile || '').replace(/[^0-9]/g, '');
                      const waUrl = cleanPhone
                        ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(`Hello ${req.name}, regarding your CASTPULSE access request:`)}`
                        : null;

                      return (
                        <tr key={req.id}>
                          <td>
                            <div className="admin-client-name">{req.name}</div>
                            <div className="admin-client-org">{req.org_name || 'Individual Organizer'}</div>
                          </td>
                          <td>
                            <div className="admin-contact-links">
                              {waUrl ? (
                                <a href={waUrl} target="_blank" rel="noopener noreferrer" className="admin-wa-link">
                                  <span>💬 WhatsApp</span> {req.mobile}
                                </a>
                              ) : (
                                <span>{req.mobile}</span>
                              )}
                            </div>
                          </td>
                          <td>
                            <a href={`mailto:${req.email}`} className="admin-email-link">
                              {req.email}
                            </a>
                          </td>
                          <td style={{ color: '#94a3b8', fontSize: '0.82rem' }}>
                            {new Date(req.created_at).toLocaleDateString()}
                          </td>
                          <td>
                            <span
                              className={`admin-status-badge ${
                                req.status === 'approved'
                                  ? 'is-active'
                                  : req.status === 'rejected'
                                  ? 'is-revoked'
                                  : 'is-scheduled'
                              }`}
                            >
                              {req.status}
                            </span>
                          </td>
                          <td>
                            <div className="admin-actions-cell">
                              {req.status === 'pending' ? (
                                <>
                                  <button
                                    type="button"
                                    className="admin-btn-action admin-btn-grant"
                                    onClick={() => openGrantModal(req)}
                                  >
                                    Grant Access
                                  </button>
                                  <button
                                    type="button"
                                    className="admin-btn-action admin-btn-reject"
                                    onClick={() => handleReject(req.id)}
                                  >
                                    Reject
                                  </button>
                                </>
                              ) : (
                                <span style={{ color: '#64748b', fontSize: '0.8rem' }}>
                                  {req.admin_notes || 'Processed'}
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: All Clients & Organizations */}
        {activeTab === 'clients' && (
          <div className="admin-card">
            <div className="admin-table-toolbar">
              <input
                type="text"
                placeholder="Search clients by name, email, or organization..."
                className="admin-search-input"
                value={clientSearch}
                onChange={(e) => setClientSearch(e.target.value)}
              />
              <span style={{ fontSize: '0.82rem', color: '#94a3b8' }}>
                Showing {filteredClients.length} of {clients.length} clients
              </span>
            </div>

            <div className="admin-table-responsive">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Organization &amp; Client</th>
                    <th>Contact Info</th>
                    <th>Access Start</th>
                    <th>Access Expiry</th>
                    <th>Status</th>
                    <th>Usage Stats</th>
                    <th>Admin Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredClients.length === 0 ? (
                    <tr>
                      <td colSpan="7" style={{ textAlign: 'center', padding: '36px', color: '#94a3b8' }}>
                        No clients found matching search criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredClients.map((c) => {
                      const cleanPhone = (c.mobile || '').replace(/[^0-9]/g, '');
                      const waUrl = cleanPhone ? `https://wa.me/${cleanPhone}` : null;

                      let badgeClass = 'is-active';
                      let badgeText = 'ACTIVE';
                      if (c.status === 'REVOKED') {
                        badgeClass = 'is-revoked';
                        badgeText = 'REVOKED';
                      } else if (c.status === 'EXPIRED') {
                        badgeClass = 'is-expired';
                        badgeText = 'EXPIRED';
                      } else if (c.status === 'SCHEDULED') {
                        badgeClass = 'is-scheduled';
                        badgeText = 'SCHEDULED';
                      } else if (c.daysRemaining !== null) {
                        badgeText = `ACTIVE (${c.daysRemaining}d left)`;
                      }

                      return (
                        <tr key={c.id}>
                          <td>
                            <div className="admin-client-cell">
                              {c.logo_url ? (
                                <img src={c.logo_url} alt="" className="admin-client-logo" />
                              ) : (
                                <div className="admin-client-logo-fallback">
                                  {(c.org_name || c.name || 'BS').slice(0, 2).toUpperCase()}
                                </div>
                              )}
                              <div>
                                <div className="admin-client-name">{c.name}</div>
                                <div className="admin-client-org">{c.org_name || 'No Org Profile'}</div>
                              </div>
                            </div>
                          </td>
                          <td>
                            <div className="admin-contact-links">
                              <span style={{ color: '#e2e8f0' }}>{c.email}</span>
                              {waUrl && (
                                <a href={waUrl} target="_blank" rel="noopener noreferrer" className="admin-wa-link">
                                  💬 {c.mobile}
                                </a>
                              )}
                            </div>
                          </td>
                          <td style={{ color: '#cbd5e1', fontSize: '0.82rem' }}>
                            {c.access_start_date ? new Date(c.access_start_date).toLocaleDateString() : 'N/A'}
                          </td>
                          <td style={{ color: '#cbd5e1', fontSize: '0.82rem' }}>
                            {c.access_expires_at ? new Date(c.access_expires_at).toLocaleDateString() : 'Lifetime'}
                          </td>
                          <td>
                            <span className={`admin-status-badge ${badgeClass}`}>
                              {badgeText}
                            </span>
                          </td>
                          <td>
                            <div style={{ fontSize: '0.8rem', color: '#94a3b8' }}>
                              <div><strong>{c.total_tournaments || 0}</strong> Tournaments</div>
                              <div><strong>{c.total_matches || 0}</strong> Matches</div>
                            </div>
                          </td>
                          <td>
                            <div className="admin-actions-cell">
                              {c.status === 'REVOKED' || c.status === 'EXPIRED' ? (
                                <button
                                  type="button"
                                  className="admin-btn-action admin-btn-extend"
                                  onClick={() => openExtendModal(c)}
                                >
                                  Re-Activate / Extend
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className="admin-btn-action admin-btn-extend"
                                    onClick={() => openExtendModal(c)}
                                  >
                                    Extend
                                  </button>
                                  <button
                                    type="button"
                                    className="admin-btn-action admin-btn-revoke"
                                    onClick={() => handleRevoke(c.id, c.name)}
                                  >
                                    Revoke
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {/* MODAL 1: Grant Access Approval Modal */}
      {grantModal.isOpen && (
        <div className="admin-modal-backdrop" onClick={() => setGrantModal((p) => ({ ...p, isOpen: false }))}>
          <div className="admin-modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <h2 className="admin-modal-title">Grant Studio Access</h2>
              <button
                type="button"
                className="admin-modal-close"
                onClick={() => setGrantModal((p) => ({ ...p, isOpen: false }))}
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleGrantSubmit}>
              <div className="admin-modal-body">
                {grantModal.error && (
                  <div className="alert alert-danger" style={{ margin: 0 }}>
                    {grantModal.error}
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div className="input-group">
                    <label className="input-label">Full Name</label>
                    <input
                      type="text"
                      className="form-input"
                      value={grantModal.name}
                      onChange={(e) => setGrantModal((p) => ({ ...p, name: e.target.value }))}
                      required
                    />
                  </div>
                  <div className="input-group">
                    <label className="input-label">Organization Name</label>
                    <input
                      type="text"
                      className="form-input"
                      value={grantModal.orgName}
                      onChange={(e) => setGrantModal((p) => ({ ...p, orgName: e.target.value }))}
                      placeholder="e.g. Esports League"
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div className="input-group">
                    <label className="input-label">Email ID</label>
                    <input
                      type="email"
                      className="form-input"
                      value={grantModal.email}
                      onChange={(e) => setGrantModal((p) => ({ ...p, email: e.target.value }))}
                      required
                    />
                  </div>
                  <div className="input-group">
                    <label className="input-label">Mobile Number</label>
                    <input
                      type="tel"
                      className="form-input"
                      value={grantModal.mobile}
                      onChange={(e) => setGrantModal((p) => ({ ...p, mobile: e.target.value }))}
                      required
                    />
                  </div>
                </div>

                <div className="input-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <label className="input-label" style={{ margin: 0 }}>Provisioned Password</label>
                    <button
                      type="button"
                      style={{ background: 'none', border: 'none', color: '#ffd000', fontSize: '0.78rem', cursor: 'pointer', fontWeight: 700 }}
                      onClick={() => setGrantModal((p) => ({ ...p, password: generateRandomPassword() }))}
                    >
                      ⚡ Generate Strong Password
                    </button>
                  </div>
                  <input
                    type="text"
                    className="form-input"
                    style={{ fontFamily: 'monospace', letterSpacing: 1 }}
                    value={grantModal.password}
                    onChange={(e) => setGrantModal((p) => ({ ...p, password: e.target.value }))}
                    minLength={8}
                    maxLength={128}
                    required
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div className="input-group">
                    <label className="input-label">Access Start Date</label>
                    <input
                      type="date"
                      className="form-input"
                      value={grantModal.accessStartDate}
                      onChange={(e) => setGrantModal((p) => ({ ...p, accessStartDate: e.target.value }))}
                      required
                    />
                  </div>
                  <div className="input-group">
                    <label className="input-label">Access Expiry Date</label>
                    <input
                      type="date"
                      className="form-input"
                      value={grantModal.accessExpiresAt}
                      onChange={(e) => setGrantModal((p) => ({ ...p, accessExpiresAt: e.target.value }))}
                      required
                    />
                  </div>
                </div>

                {/* Quick Presets */}
                <div>
                  <span style={{ fontSize: '0.74rem', color: '#94a3b8', textTransform: 'uppercase', fontWeight: 700 }}>
                    Quick Expiry Presets:
                  </span>
                  <div className="admin-quick-pills">
                    <button type="button" className="admin-quick-pill-btn" onClick={() => addDaysToExpiry(7, true)}>+7 Days</button>
                    <button type="button" className="admin-quick-pill-btn" onClick={() => addDaysToExpiry(30, true)}>+30 Days</button>
                    <button type="button" className="admin-quick-pill-btn" onClick={() => addDaysToExpiry(90, true)}>+90 Days</button>
                    <button type="button" className="admin-quick-pill-btn" onClick={() => addDaysToExpiry(365, true)}>+1 Year</button>
                  </div>
                </div>
              </div>

              <div className="admin-modal-footer">
                <button
                  type="button"
                  className="btn-esports btn-esports-secondary"
                  onClick={() => setGrantModal((p) => ({ ...p, isOpen: false }))}
                  disabled={grantModal.submitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-esports"
                  disabled={grantModal.submitting}
                >
                  {grantModal.submitting ? 'Granting Access & Dispatching Email...' : 'Approve & Email Credentials'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: Extend / Re-Activate Access Modal */}
      {extendModal.isOpen && (
        <div className="admin-modal-backdrop" onClick={() => setExtendModal((p) => ({ ...p, isOpen: false }))}>
          <div className="admin-modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <h2 className="admin-modal-title">Extend / Re-Activate Access</h2>
              <button
                type="button"
                className="admin-modal-close"
                onClick={() => setExtendModal((p) => ({ ...p, isOpen: false }))}
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleExtendSubmit}>
              <div className="admin-modal-body">
                {extendModal.error && (
                  <div className="alert alert-danger" style={{ margin: 0 }}>
                    {extendModal.error}
                  </div>
                )}

                <p style={{ color: '#cbd5e1', fontSize: '0.9rem', margin: 0 }}>
                  Adjust studio access dates for <strong>{extendModal.client?.name}</strong> ({extendModal.client?.email}). Setting active dates will restore their live broadcast studio access immediately.
                </p>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div className="input-group">
                    <label className="input-label">Access Start Date</label>
                    <input
                      type="date"
                      className="form-input"
                      value={extendModal.accessStartDate}
                      onChange={(e) => setExtendModal((p) => ({ ...p, accessStartDate: e.target.value }))}
                      required
                    />
                  </div>
                  <div className="input-group">
                    <label className="input-label">Access Expiry Date</label>
                    <input
                      type="date"
                      className="form-input"
                      value={extendModal.accessExpiresAt}
                      onChange={(e) => setExtendModal((p) => ({ ...p, accessExpiresAt: e.target.value }))}
                      required
                    />
                  </div>
                </div>

                <div>
                  <span style={{ fontSize: '0.74rem', color: '#94a3b8', textTransform: 'uppercase', fontWeight: 700 }}>
                    Quick Extension Presets:
                  </span>
                  <div className="admin-quick-pills">
                    <button type="button" className="admin-quick-pill-btn" onClick={() => addDaysToExpiry(7, false)}>+7 Days</button>
                    <button type="button" className="admin-quick-pill-btn" onClick={() => addDaysToExpiry(30, false)}>+30 Days</button>
                    <button type="button" className="admin-quick-pill-btn" onClick={() => addDaysToExpiry(90, false)}>+90 Days</button>
                    <button type="button" className="admin-quick-pill-btn" onClick={() => addDaysToExpiry(365, false)}>+1 Year</button>
                  </div>
                </div>
              </div>

              <div className="admin-modal-footer">
                <button
                  type="button"
                  className="btn-esports btn-esports-secondary"
                  onClick={() => setExtendModal((p) => ({ ...p, isOpen: false }))}
                  disabled={extendModal.submitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-esports"
                  disabled={extendModal.submitting}
                >
                  {extendModal.submitting ? 'Updating...' : 'Save & Restore Access'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminDashboard;
