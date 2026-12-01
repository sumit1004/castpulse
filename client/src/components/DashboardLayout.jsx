import React, { useState, useEffect } from 'react';
import { NavLink, Link, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import BrandLogo from './BrandLogo';
import './DashboardLayout.css';

const DashboardLayout = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const isControlPanel =
    location.pathname.includes('/control') || location.pathname.startsWith('/control/');
  const isFullViewportWorkspace =
    isControlPanel || location.pathname.includes('/templates');

  const [isMinimized, setIsMinimized] = useState(isControlPanel);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const isCrew = user?.role === 'crew_member';

  useEffect(() => {
    setIsMinimized(isControlPanel);
  }, [isControlPanel]);

  useEffect(() => {
    setMobileDrawerOpen(false);
  }, [location.pathname]);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const navItems = [
    {
      to: '/dashboard',
      end: true,
      label: 'Dashboard',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="18" height="18">
          <rect x="3" y="3" width="7" height="9" rx="1" />
          <rect x="14" y="3" width="7" height="5" rx="1" />
          <rect x="14" y="12" width="7" height="9" rx="1" />
          <rect x="3" y="16" width="7" height="5" rx="1" />
        </svg>
      ),
    },
    ...(!isCrew
      ? [
          {
            to: '/dashboard/templates',
            end: false,
            label: 'Overlay Templates',
            icon: (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="18" height="18">
                <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                <line x1="3" y1="9" x2="21" y2="9" />
                <line x1="9" y1="21" x2="9" y2="9" />
              </svg>
            ),
          },
        ]
      : []),
    {
      to: '/dashboard/tournaments',
      end: false,
      label: 'Tournaments',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="18" height="18">
          <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
          <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
          <path d="M4 22h16" />
          <path d="M10 14.66V17c0 .55-.45 1-1 1H7" />
          <path d="M14 14.66V17c0 .55.45 1 1 1h2" />
          <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
        </svg>
      ),
    },
  ];

  const getHeaderTitle = () => {
    if (location.pathname.includes('/settings')) return 'Settings';
    if (location.pathname.includes('/tournaments/')) return 'Tournament Hub';
    if (location.pathname.includes('/tournaments')) return 'Tournaments';
    return 'Dashboard';
  };

  return (
    <div className={`dashboard-shell ${isFullViewportWorkspace ? 'is-control-mode' : ''}`}>
      {/* Mobile Slide-Over Backdrop */}
      {mobileDrawerOpen && (
        <div
          className="mobile-drawer-backdrop"
          onClick={() => setMobileDrawerOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Auto-Minimizing Icon Rail Sidebar (Slide-Over Drawer on <=1024px) */}
      <aside className={`dashboard-sidebar ${isMinimized ? 'is-minimized' : ''} ${mobileDrawerOpen ? 'is-mobile-open' : ''}`}>
        <div className="sidebar-top-group">
          <div className="sidebar-brand-row">
            <NavLink to="/dashboard" className="sidebar-brand" title="CASTPULSE Studio" onClick={() => setMobileDrawerOpen(false)}>
              <BrandLogo size="sm" iconOnly={isMinimized && !mobileDrawerOpen} />
            </NavLink>

            <button
              type="button"
              className="sidebar-hamburger-btn"
              onClick={() => {
                if (window.innerWidth <= 900) {
                  setMobileDrawerOpen(false);
                } else {
                  setIsMinimized((prev) => !prev);
                }
              }}
              title={isMinimized ? 'Expand Sidebar' : 'Minimize Sidebar'}
              aria-label={isMinimized ? 'Expand Sidebar' : 'Minimize Sidebar'}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="18" height="18">
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>
          </div>

          <nav className="sidebar-nav" aria-label="Dashboard Navigation">
            {(!isMinimized || mobileDrawerOpen) && <div className="sidebar-nav-label">PRODUCTION MODULES</div>}
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileDrawerOpen(false)}
                className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
              >
                <span className="sidebar-link-icon">{item.icon}</span>
                {(!isMinimized || mobileDrawerOpen) && <span className="sidebar-link-text">{item.label}</span>}
                {isMinimized && !mobileDrawerOpen && <span className="sidebar-tooltip">{item.label}</span>}
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="sidebar-footer">
          {(!isMinimized || mobileDrawerOpen) && (
            <>
              <div className="system-online-pill">
                <span>SYSTEM ONLINE</span>
                <span className="system-dot" />
              </div>

              <div className="sidebar-user-card">
                <div className="sidebar-user-avatar">
                  {user?.name ? user.name.slice(0, 2).toUpperCase() : 'OP'}
                </div>
                <div className="sidebar-user-info">
                  <div className="sidebar-user-name">{user?.name || user?.email || 'Producer'}</div>
                  <div className="sidebar-user-role">{isCrew ? 'CREW OPERATOR' : 'BROADCAST ADMIN'}</div>
                </div>
              </div>
            </>
          )}

          <button
            type="button"
            onClick={handleLogout}
            className={`sidebar-logout-btn ${isMinimized && !mobileDrawerOpen ? 'is-icon-only' : ''}`}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="17" height="17">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            {(!isMinimized || mobileDrawerOpen) && <span>Sign Out</span>}
            {isMinimized && !mobileDrawerOpen && <span className="sidebar-tooltip">Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Main Content View */}
      <main className={`dashboard-main ${isFullViewportWorkspace ? 'is-control-main' : ''}`}>
        {!isFullViewportWorkspace && (
          <header className="dashboard-top-header">
            <div className="top-header-left">
              <button
                type="button"
                className="mobile-menu-toggle-btn"
                onClick={() => setMobileDrawerOpen(true)}
                aria-label="Open Navigation Menu"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="20" height="20">
                  <line x1="3" y1="6" x2="21" y2="6" />
                  <line x1="3" y1="12" x2="21" y2="12" />
                  <line x1="3" y1="18" x2="21" y2="18" />
                </svg>
              </button>
              <div className="top-header-mobile-logo">
                <BrandLogo size="sm" iconOnly />
              </div>
              <div className="top-header-title">{getHeaderTitle()}</div>
            </div>
            <div className="top-header-right">
              {user?.role === 'super_admin' && (
                <Link
                  to="/admin"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '6px 14px',
                    borderRadius: '6px',
                    background: 'rgba(255, 208, 0, 0.15)',
                    border: '1px solid #ffd000',
                    color: '#ffd000',
                    fontWeight: 800,
                    fontSize: '0.82rem',
                    textDecoration: 'none',
                    letterSpacing: '0.5px',
                  }}
                >
                  ⚡ Admin Console
                </Link>
              )}

              {isCrew && (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    padding: '4px 10px',
                    borderRadius: '4px',
                    background: 'rgba(56, 189, 248, 0.15)',
                    border: '1px solid #38bdf8',
                    color: '#38bdf8',
                    fontWeight: 700,
                    fontSize: '0.72rem',
                    letterSpacing: '0.5px',
                  }}
                >
                  CREW OPERATOR
                </span>
              )}

              <Link
                to="/dashboard/settings"
                className={`top-settings-btn ${location.pathname.includes('/settings') ? 'active' : ''}`}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="16" height="16">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
                <span className="top-settings-label">Settings</span>
              </Link>

              <div className="top-header-user">
                <span className="top-user-avatar">
                  {user?.name ? user.name.slice(0, 2).toUpperCase() : 'OP'}
                </span>
                <span className="top-user-name">{user?.name || user?.email || 'Producer'}</span>
              </div>
            </div>
          </header>
        )}

        <div className={isFullViewportWorkspace ? '' : 'dashboard-content-pad'}>
          <Outlet />
        </div>
      </main>
    </div>
  );
};

export default DashboardLayout;
