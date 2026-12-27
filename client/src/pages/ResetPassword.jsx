import React, { useState, useEffect } from 'react';
import { useParams, useSearchParams, Link, useNavigate } from 'react-router-dom';
import { authApi } from '../api/client';
import BrandLogo from '../components/BrandLogo';
import './AuthPages.css';

const ResetPassword = () => {
  const { token: paramToken } = useParams();
  const [searchParams] = useSearchParams();
  const token = paramToken || searchParams.get('token');
  const navigate = useNavigate();

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [isSuccess, setIsSuccess] = useState(false);

  // Clear any stale session or token on mount
  useEffect(() => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!token) {
      setError('Missing reset token. Please request a new password reset link.');
      return;
    }
    if (!password) {
      setError('Please enter a new password');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      await authApi.resetPassword({ token, newPassword: password, confirmPassword });
      setIsSuccess(true);
      // Clean redirect to login after 1.5s
      setTimeout(() => {
        navigate('/login', { replace: true });
      }, 1500);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to reset password. The link may have expired.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <aside className="auth-showcase">
        <Link to="/" className="auth-logo" aria-label="CASTPULSE Home">
          <BrandLogo size="lg" showTagline={true} />
        </Link>

        <div className="auth-showcase-center">
          <div className="auth-showcase-badge">
            Security &amp; Encryption
          </div>
          <h2 className="auth-showcase-title">
            Set Your <span>New Password</span>
          </h2>
          <p className="auth-showcase-desc">
            Choose a strong alphanumeric password to safeguard your tournament telemetry and live overlay controls.
          </p>
        </div>
      </aside>

      <div className="auth-form-panel">
        <div className="auth-container">
          <div className="auth-mobile-logo">
            <Link to="/" className="auth-logo" aria-label="CASTPULSE Home">
              <BrandLogo size="md" />
            </Link>
          </div>
          <div className="auth-card animate-scaleIn">
            {isSuccess ? (
              <div className="auth-success-card animate-fadeIn">
                <div className="auth-success-icon-wrap" style={{ background: 'rgba(16, 185, 129, 0.15)', color: '#10b981', border: '1px solid #10b981' }}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ width: 28, height: 28 }}>
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                </div>
                <h2 className="auth-success-title" style={{ color: '#10b981' }}>Password Reset Complete!</h2>
                <p className="auth-success-text">
                  Your credentials have been securely updated. Redirecting to studio login in a moment...
                </p>
                <Link to="/login" className="btn-esports auth-submit" style={{ display: 'inline-flex', justifyContent: 'center' }}>
                  Proceed to Login Now &rarr;
                </Link>
              </div>
            ) : (
              <>
                <header className="auth-header">
                  <h1 className="auth-title">Create New Password</h1>
                  <p className="auth-subtitle">
                    Enter your new password below
                  </p>
                </header>

                {!token && (
                  <div className="alert alert-danger animate-fadeIn" role="alert">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="alert-icon">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                    <span>
                      Missing or invalid reset token.{' '}
                      <Link to="/forgot-password" style={{ color: '#ffd000', textDecoration: 'underline' }}>
                        Request a new reset link
                      </Link>
                    </span>
                  </div>
                )}

                {error && (
                  <div className="alert alert-danger animate-fadeIn" role="alert">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="alert-icon">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                    <span>{error}</span>
                  </div>
                )}

                <form onSubmit={handleSubmit} className="auth-form" noValidate>
                  <div className="form-group">
                    <label htmlFor="password" className="form-label">New Password</label>
                    <div className="input-icon-wrapper">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="input-icon">
                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                      <input
                        type="password"
                        id="password"
                        className="form-input"
                        placeholder="••••••••"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        disabled={isSubmitting}
                      />
                    </div>
                  </div>

                  <div className="form-group">
                    <label htmlFor="confirmPassword" className="form-label">Confirm New Password</label>
                    <div className="input-icon-wrapper">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="input-icon">
                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                      <input
                        type="password"
                        id="confirmPassword"
                        className="form-input"
                        placeholder="••••••••"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        disabled={isSubmitting}
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="btn-esports auth-submit"
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? (
                      <>
                        <span className="spinner spinner-sm"></span>
                        <span>Updating Password...</span>
                      </>
                    ) : (
                      <>
                        <span>Update Password</span>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 18, height: 18 }}>
                          <line x1="5" y1="12" x2="19" y2="12" />
                          <polyline points="12 5 19 12 12 19" />
                        </svg>
                      </>
                    )}
                  </button>
                </form>

                <div className="auth-request-cta-box" style={{ marginTop: 20 }}>
                  <Link to="/login" className="auth-request-cta-link">
                    &larr; Back to Studio Login
                  </Link>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ResetPassword;
