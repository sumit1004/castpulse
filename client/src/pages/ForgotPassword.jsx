import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { authApi } from '../api/client';
import BrandLogo from '../components/BrandLogo';
import './AuthPages.css';

const ForgotPassword = () => {
  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [isSubmitted, setIsSubmitted] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email.trim()) {
      setError('Please enter your account email address');
      return;
    }
    if (!/\S+@\S+\.\S+/.test(email)) {
      setError('Please enter a valid email address');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      await authApi.forgotPassword({ email: email.trim() });
      setIsSubmitted(true);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to dispatch reset link. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      {/* Left Showcase */}
      <aside className="auth-showcase">
        <Link to="/" className="auth-logo" aria-label="CASTPULSE Home">
          <BrandLogo size="lg" showTagline={true} />
        </Link>

        <div className="auth-showcase-center">
          <div className="auth-showcase-badge">
            Security &amp; Account Recovery
          </div>
          <h2 className="auth-showcase-title">
            Reset Your <span>Studio Credentials</span>
          </h2>
          <p className="auth-showcase-desc">
            We will dispatch a cryptographically signed password reset link valid for 30 minutes to your registered organizer email address.
          </p>
        </div>

        <div className="auth-showcase-footer">
          SHA-256 RECOVERY TOKENS • TIME-BOUND ENCRYPTION
        </div>
      </aside>

      {/* Right Form */}
      <div className="auth-form-panel">
        <div className="auth-container">
          <div className="auth-mobile-logo">
            <Link to="/" className="auth-logo" aria-label="CASTPULSE Home">
              <BrandLogo size="md" />
            </Link>
          </div>

          <div className="auth-card animate-scaleIn">
            {isSubmitted ? (
              <div className="auth-success-card animate-fadeIn">
                <div className="auth-success-icon-wrap">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ width: 28, height: 28 }}>
                    <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                    <polyline points="22,6 12,13 2,6" />
                  </svg>
                </div>
                <h2 className="auth-success-title">Check Your Inbox</h2>
                <p className="auth-success-text">
                  If an eligible account matches <strong>{email}</strong>, a password reset link has been dispatched. The link expires in <strong>30 minutes</strong>.
                </p>
                <Link to="/login" className="btn-esports auth-submit" style={{ display: 'inline-flex', justifyContent: 'center' }}>
                  Return to Studio Login
                </Link>
              </div>
            ) : (
              <>
                <header className="auth-header">
                  <h1 className="auth-title">Forgot Password?</h1>
                  <p className="auth-subtitle">
                    Enter your email to receive a secure 30-minute reset link
                  </p>
                </header>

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
                    <label htmlFor="email" className="form-label">Email Address</label>
                    <div className="input-icon-wrapper">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="input-icon">
                        <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                        <polyline points="22,6 12,13 2,6" />
                      </svg>
                      <input
                        type="email"
                        id="email"
                        className="form-input"
                        placeholder="caster@esports.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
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
                        <span>Sending Link...</span>
                      </>
                    ) : (
                      <>
                        <span>Send Password Reset Link</span>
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

export default ForgotPassword;
