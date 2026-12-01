import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { authApi } from '../api/client';
import BrandLogo from '../components/BrandLogo';
import './AuthPages.css';

const RequestAccess = () => {
  const [formData, setFormData] = useState({
    name: '',
    mobile: '',
    email: '',
    orgName: '',
  });

  const [formErrors, setFormErrors] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [isSubmitted, setIsSubmitted] = useState(false);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (formErrors[name]) {
      setFormErrors((prev) => ({ ...prev, [name]: null }));
    }
    if (submitError) {
      setSubmitError(null);
    }
  };

  const validate = () => {
    const errors = {};
    if (!formData.name.trim()) {
      errors.name = 'Full name is required';
    }
    if (!formData.mobile.trim()) {
      errors.mobile = 'Mobile / WhatsApp number is required';
    } else if (formData.mobile.trim().length < 8) {
      errors.mobile = 'Please enter a valid mobile number with country code';
    }
    if (!formData.email.trim()) {
      errors.email = 'Email address is required';
    } else if (!/\S+@\S+\.\S+/.test(formData.email)) {
      errors.email = 'Please enter a valid email address';
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validate()) return;

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      await authApi.requestAccess(formData);
      setIsSubmitted(true);
    } catch (err) {
      setSubmitError(err.response?.data?.error || 'Failed to submit access request. Please try again.');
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
            Invitation &amp; Approval Access
          </div>
          <h2 className="auth-showcase-title">
            Join Premier <span>Esports Casters</span>
          </h2>
          <p className="auth-showcase-desc">
            CASTPULSE delivers zero-latency OBS graphic engines for official tournament production. Request early studio access to onboard your production team.
          </p>

          <div className="auth-metrics-grid">
            <div className="auth-metric-card">
              <div className="auth-metric-value">Instant</div>
              <div className="auth-metric-label">WhatsApp Approval</div>
            </div>
            <div className="auth-metric-card">
              <div className="auth-metric-value">Multi-Match</div>
              <div className="auth-metric-label">Verified Scoring</div>
            </div>
            <div className="auth-metric-card">
              <div className="auth-metric-value">BGMI / FF</div>
              <div className="auth-metric-label">Official Rulebooks</div>
            </div>
            <div className="auth-metric-card">
              <div className="auth-metric-value">100% Custom</div>
              <div className="auth-metric-label">Overlays &amp; Sponsoring</div>
            </div>
          </div>
        </div>

        <div className="auth-showcase-footer">
          STUDIO ENROLLMENT • SECURE VERIFICATION • 24/7 SUPPORT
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
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                </div>
                <h2 className="auth-success-title">Request Received!</h2>
                <p className="auth-success-text">
                  Our team will contact you on WhatsApp/Email shortly to activate your broadcast studio access.
                </p>
                <Link to="/login" className="btn-esports auth-submit" style={{ display: 'inline-flex', justifyContent: 'center' }}>
                  Return to Studio Login
                </Link>
              </div>
            ) : (
              <>
                <header className="auth-header">
                  <h1 className="auth-title">Request Studio Access</h1>
                  <p className="auth-subtitle">
                    Submit your application for verified esports broadcast tools
                  </p>
                </header>

                {submitError && (
                  <div className="alert alert-danger animate-fadeIn" role="alert">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="alert-icon">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                    <span>{submitError}</span>
                  </div>
                )}

                <form onSubmit={handleSubmit} className="auth-form" noValidate>
                  <div className="form-group">
                    <label htmlFor="name" className="form-label">Full Name *</label>
                    <div className="input-icon-wrapper">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="input-icon">
                        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                        <circle cx="12" cy="7" r="4" />
                      </svg>
                      <input
                        type="text"
                        id="name"
                        name="name"
                        className={`form-input ${formErrors.name ? 'is-invalid' : ''}`}
                        placeholder="e.g. Rahul Sharma"
                        value={formData.name}
                        onChange={handleChange}
                        disabled={isSubmitting}
                      />
                    </div>
                    {formErrors.name && <span className="form-error">{formErrors.name}</span>}
                  </div>

                  <div className="form-group">
                    <label htmlFor="mobile" className="form-label">Mobile / WhatsApp Number *</label>
                    <div className="input-icon-wrapper">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="input-icon">
                        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                      </svg>
                      <input
                        type="tel"
                        id="mobile"
                        name="mobile"
                        className={`form-input ${formErrors.mobile ? 'is-invalid' : ''}`}
                        placeholder="+91 98765 43210"
                        value={formData.mobile}
                        onChange={handleChange}
                        disabled={isSubmitting}
                      />
                    </div>
                    {formErrors.mobile && <span className="form-error">{formErrors.mobile}</span>}
                  </div>

                  <div className="form-group">
                    <label htmlFor="email" className="form-label">Email Address *</label>
                    <div className="input-icon-wrapper">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="input-icon">
                        <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                        <polyline points="22,6 12,13 2,6" />
                      </svg>
                      <input
                        type="email"
                        id="email"
                        name="email"
                        className={`form-input ${formErrors.email ? 'is-invalid' : ''}`}
                        placeholder="organizer@esports.com"
                        value={formData.email}
                        onChange={handleChange}
                        disabled={isSubmitting}
                      />
                    </div>
                    {formErrors.email && <span className="form-error">{formErrors.email}</span>}
                  </div>

                  <div className="form-group">
                    <label htmlFor="orgName" className="form-label">Organization / YouTube Channel (Optional)</label>
                    <div className="input-icon-wrapper">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="input-icon">
                        <polygon points="12 2 2 7 12 12 22 7 12 2" />
                        <polyline points="2 17 12 22 22 17" />
                        <polyline points="2 12 12 17 22 12" />
                      </svg>
                      <input
                        type="text"
                        id="orgName"
                        name="orgName"
                        className="form-input"
                        placeholder="e.g. Apex Gaming League"
                        value={formData.orgName}
                        onChange={handleChange}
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
                        <span>Submitting Application...</span>
                      </>
                    ) : (
                      <>
                        <span>Submit Access Request</span>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 18, height: 18 }}>
                          <line x1="5" y1="12" x2="19" y2="12" />
                          <polyline points="12 5 19 12 12 19" />
                        </svg>
                      </>
                    )}
                  </button>
                </form>

                <div className="auth-request-cta-box" style={{ marginTop: 20 }}>
                  <span>Already have your approved credentials?</span>
                  <br />
                  <Link to="/login" className="auth-request-cta-link">
                    Sign In to Broadcast Studio &rarr;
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

export default RequestAccess;
