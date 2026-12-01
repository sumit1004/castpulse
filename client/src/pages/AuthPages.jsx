import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import BrandLogo from '../components/BrandLogo';
import './AuthPages.css';

const AuthPages = () => {
  const [formData, setFormData] = useState({
    email: '',
    password: '',
  });

  const [formErrors, setFormErrors] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loginError, setLoginError] = useState(null);

  const { login } = useAuth();
  const navigate = useNavigate();

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (formErrors[name]) {
      setFormErrors((prev) => ({ ...prev, [name]: null }));
    }
    if (loginError) {
      setLoginError(null);
    }
  };

  const validateForm = () => {
    const errors = {};
    if (!formData.email.trim()) {
      errors.email = 'Email address is required';
    } else if (!/\S+@\S+\.\S+/.test(formData.email)) {
      errors.email = 'Please enter a valid email address';
    }

    if (!formData.password) {
      errors.password = 'Password is required';
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validateForm()) return;

    setIsSubmitting(true);
    setLoginError(null);

    const result = await login(formData.email, formData.password);
    setIsSubmitting(false);

    if (result.success) {
      if (result.isSuperAdmin || result.user?.role === 'super_admin') {
        navigate('/admin', { replace: true });
      } else {
        navigate('/dashboard', { replace: true });
      }
    } else {
      setLoginError(result.error || 'Authentication failed. Please check your credentials.');
    }
  };

  return (
    <div className="auth-page">
      {/* Left Esports Broadcast Control Room Showcase */}
      <aside className="auth-showcase">
        <Link to="/" className="auth-logo" aria-label="CASTPULSE Home">
          <BrandLogo size="lg" showTagline={true} />
        </Link>

        <div className="auth-showcase-center">
          <div className="auth-showcase-badge">
            Production Control Room
          </div>
          <h2 className="auth-showcase-title">
            Zero-Lag Telemetry for <span>Live Esports</span>
          </h2>
          <p className="auth-showcase-desc">
            Command match leaderboards, 4-player squad status, and animated elimination banners directly from your browser to OBS Studio.
          </p>

          <div className="auth-metrics-grid">
            <div className="auth-metric-card">
              <div className="auth-metric-value">&lt; 35ms</div>
              <div className="auth-metric-label">WebSocket Latency</div>
            </div>
            <div className="auth-metric-card">
              <div className="auth-metric-value">1080p 60FPS</div>
              <div className="auth-metric-label">Transparent HUD</div>
            </div>
            <div className="auth-metric-card">
              <div className="auth-metric-value">BGMI &amp; FF</div>
              <div className="auth-metric-label">Point Presets</div>
            </div>
            <div className="auth-metric-card">
              <div className="auth-metric-value">1-Click</div>
              <div className="auth-metric-label">Squad Wipe Alert</div>
            </div>
          </div>
        </div>

        <div className="auth-showcase-footer">
          SYS_STATUS: ONLINE • SOCKET ENGINE V4 • OBS BROWSER READY
        </div>
      </aside>

      {/* Right Auth Card Panel */}
      <div className="auth-form-panel">
        <div className="auth-container">
          <div className="auth-mobile-logo">
            <Link to="/" className="auth-logo" aria-label="CASTPULSE Home">
              <BrandLogo size="md" />
            </Link>
          </div>

          {/* Auth Card */}
          <div className="auth-card animate-scaleIn">
            <header className="auth-header">
              <h1 className="auth-title">Welcome Back</h1>
              <p className="auth-subtitle">
                Sign in to access your live broadcast control panel
              </p>
            </header>

            {/* Error Banner */}
            {loginError && (
              <div className="alert alert-danger animate-fadeIn" role="alert">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="alert-icon">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
                <span>{loginError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="auth-form" noValidate>
              <div className="form-group">
                <label htmlFor="email" className="form-label">Email Address</label>
                <div className="input-icon-wrapper">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="input-icon">
                    <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                    <polyline points="22,6 12,13 2,6" />
                  </svg>
                  <input
                    type="email"
                    id="email"
                    name="email"
                    autoComplete="email"
                    className={`form-input ${formErrors.email ? 'is-invalid' : ''}`}
                    placeholder="caster@esports.com"
                    value={formData.email}
                    onChange={handleChange}
                    disabled={isSubmitting}
                  />
                </div>
                {formErrors.email && <span className="form-error">{formErrors.email}</span>}
              </div>

              <div className="form-group">
                <div className="auth-field-header">
                  <label htmlFor="password" className="form-label" style={{ margin: 0 }}>Password</label>
                  <Link to="/forgot-password" className="auth-forgot-link">
                    Forgot Password?
                  </Link>
                </div>
                <div className="input-icon-wrapper">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="input-icon">
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                  <input
                    type="password"
                    id="password"
                    name="password"
                    autoComplete="current-password"
                    className={`form-input ${formErrors.password ? 'is-invalid' : ''}`}
                    placeholder="••••••••"
                    value={formData.password}
                    onChange={handleChange}
                    disabled={isSubmitting}
                  />
                </div>
                {formErrors.password && <span className="form-error">{formErrors.password}</span>}
              </div>

              <button
                type="submit"
                className="btn-esports auth-submit"
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <>
                    <span className="spinner spinner-sm"></span>
                    <span>Signing In...</span>
                  </>
                ) : (
                  <>
                    <span>Sign In to Studio</span>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 18, height: 18 }}>
                      <line x1="5" y1="12" x2="19" y2="12" />
                      <polyline points="12 5 19 12 12 19" />
                    </svg>
                  </>
                )}
              </button>
            </form>

            <div className="auth-request-cta-box">
              <span>Don't have an active studio account yet?</span>
              <br />
              <Link to="/request-access" className="auth-request-cta-link">
                Request Broadcast Studio Access &rarr;
              </Link>
            </div>
          </div>

          <div style={{ textAlign: 'center', fontSize: '0.75rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', marginTop: 20 }}>
            PROTECTED WITH 256-BIT JWT ENCRYPTION
          </div>
        </div>
      </div>
    </div>
  );
};

export default AuthPages;
