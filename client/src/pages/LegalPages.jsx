import React, { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { PublicNavbar, PublicFooter } from '../components/PublicChrome';
import './LandingPage.css';
import './LegalPages.css';

const LegalShell = ({ activeKey, eyebrow, title, updated, children }) => {
  const { hash } = useLocation();

  useEffect(() => {
    if (hash) {
      const target = document.getElementById(hash.slice(1));
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeKey, hash]);

  return (
    <div className="legal-page">
      <PublicNavbar />

      <main className="legal-main">
        <div className="legal-container">
          <nav className="legal-pills" aria-label="Documentation and policy pages">
            <Link to="/obs-guide" className={`legal-pill ${activeKey === 'obs' ? 'is-active' : ''}`}>
              OBS Setup Guide
            </Link>
            <Link to="/terms" className={`legal-pill ${activeKey === 'terms' ? 'is-active' : ''}`}>
              Terms &amp; Conditions
            </Link>
            <Link to="/privacy" className={`legal-pill ${activeKey === 'privacy' ? 'is-active' : ''}`}>
              Privacy Policy
            </Link>
            <Link to="/refund-policy" className={`legal-pill ${activeKey === 'refund' ? 'is-active' : ''}`}>
              Access &amp; Refund Policy
            </Link>
          </nav>

          <header className="legal-header">
            <span className="legal-eyebrow">{eyebrow}</span>
            <h1 className="legal-title">{title}</h1>
            <p className="legal-meta">Last Updated: {updated}</p>
          </header>

          <article className="legal-card">{children}</article>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
};

export const TermsPage = () => (
  <LegalShell
    activeKey="terms"
    eyebrow="LEGAL & COMPLIANCE"
    title="Terms & Conditions"
    updated="December 2026"
  >
    <section className="legal-section">
      <h2>1. SaaS License Grant &amp; Studio Access</h2>
      <p>
        CASTPULSE grants authorized tournament organizers and production houses a non-exclusive, non-transferable, time-bound license to access the Broadcast Control Desk, HUD Template Studio, Public Standings views, and OBS Browser Source endpoints solely for operating live esports broadcasts and scrim events.
      </p>
    </section>

    <section className="legal-section">
      <h2>2. Invite-Only Activation &amp; Subscription Validity</h2>
      <p>
        Studio accounts are activated via approved Access Requests with explicit start and expiry dates managed by the Super Admin Command Center. When an access window expires or is revoked due to policy breaches, live operator logins and protected studio sessions are suspended automatically.
      </p>
    </section>

    <section className="legal-section">
      <h2>3. Account &amp; Production Crew Security Responsibilities</h2>
      <ul>
        <li>Main Organizers are solely responsible for safeguarding organizer credentials and setting least-privilege permissions for assigned crew operators (`can_update_kills`, `can_manage_players`, `can_manage_overlay`).</li>
        <li>Stream keys and OBS Browser Source URLs act as live broadcast tokens and must not be embedded publicly in untrusted third-party web frames.</li>
        <li>All passwords must meet minimum length rules and be rotated immediately if a crew operator leaves your broadcast team.</li>
      </ul>
    </section>

    <section className="legal-section">
      <h2>4. Intellectual Property &amp; Uploaded Assets</h2>
      <p>
        Organizers retain full ownership of team logos, organization emblems, sponsor graphics, and tournament names uploaded into CASTPULSE. By uploading images, you warrant that you hold broadcast usage rights for those marks and accept that only safe PNG, JPEG, or WEBP raster assets are permitted.
      </p>
    </section>

    <section className="legal-section" id="fair-play">
      <h2>5. Acceptable Use, Fair Play &amp; Service Uptime</h2>
      <ul>
        <li>Automated scraping, DDoS probes, malicious upload attempts, cross-tenant tampering, or score manipulation outside live match administration are strictly prohibited and result in immediate revocation.</li>
        <li>CASTPULSE aims for continuous low-latency availability during scheduled broadcasts; scheduled maintenance and upstream network outages are excluded from consequential damages liability.</li>
      </ul>
    </section>
  </LegalShell>
);

export const PrivacyPage = () => (
  <LegalShell
    activeKey="privacy"
    eyebrow="DATA PROTECTION"
    title="Privacy Policy"
    updated="December 2026"
  >
    <section className="legal-section">
      <h2>1. Data We Collect</h2>
      <ul>
        <li>
          <strong>Access Requests &amp; Organizer Profiles:</strong> Name, organization name, email address, WhatsApp/mobile contact number, and subscription validity timestamps.
        </li>
        <li>
          <strong>Tournament &amp; Operational Records:</strong> Tournament metadata, team names/tags, uploaded team/organization/sponsor logos, crew operator assignments, and match score history.
        </li>
        <li>
          <strong>Security Logs:</strong> Authentication events, invalid upload attempts, and IP rate-limit metadata kept solely for platform integrity and abuse prevention.
        </li>
      </ul>
    </section>

    <section className="legal-section">
      <h2>2. How We Use Transactional Email (SMTP)</h2>
      <p>
        We use authenticated SMTP transactional email solely to deliver operational emails: administrator access request notifications, approved account credential onboarding, and time-limited (30-minute), SHA-256-hashed password reset instructions. We never send third-party marketing blasts.
      </p>
    </section>

    <section className="legal-section">
      <h2>3. Authentication Security &amp; Data Protection</h2>
      <p>
        Passwords are stored using salted bcrypt hashes, session JWTs use signed `HS256` tokens tied to revocable `token_version` counters, and sensitive reset tokens are hashed cleanly prior to persistence.
      </p>
    </section>

    <section className="legal-section">
      <h2>4. Zero Third-Party Data Selling</h2>
      <p>
        CASTPULSE does not sell, rent, or broker organizer contact lists, player rosters, or private match records to advertising networks or third-party data brokers. Public standings pages expose only scoreboard statistics for tournaments identified by their stream key.
      </p>
    </section>
  </LegalShell>
);

export const RefundPolicyPage = () => (
  <LegalShell
    activeKey="refund"
    eyebrow="BILLING & PASSES"
    title="Subscription, Access & Refund Policy"
    updated="December 2026"
  >
    <section className="legal-section">
      <h2>1. Custom-Activated Tournament Passes</h2>
      <p>
        Studio access passes are provisioned manually per organization with custom duration windows (7-Day Event Pass, 30-Day Monthly Scrim Pass, 90-Day Season Pass, or 1-Year Broadcast License). Once an organizer account is activated and login credentials have been dispatched, the license period begins immediately.
      </p>
    </section>

    <section className="legal-section">
      <h2>2. Eligibility for Refunds &amp; Cancellations</h2>
      <ul>
        <li>
          <strong>Duplicate Payment / Billing Error:</strong> Verified duplicate charges or accidental over-billings are eligible for a 100% refund within 7 business days upon contacting support with payment reference details.
        </li>
        <li>
          <strong>Critical Unresolved Platform Outage:</strong> If a verified CASTPULSE server outage prevents broadcast operation during a paid event and cannot be restored promptly, organizers may request a proportional pass extension or pro-rata credit.
        </li>
        <li>
          <strong>Non-Refundable After Usage:</strong> Once tournaments, HUD templates, or OBS overlays have been actively run under an issued pass, partial-period refunds are not offered except as required by applicable law.
        </li>
      </ul>
    </section>

    <section className="legal-section">
      <h2>3. Renewal Extensions &amp; Support</h2>
      <p>
        Organizers wishing to extend an upcoming tournament window before expiry—or needing billing/pass assistance—should contact the platform administrator via the registered WhatsApp or email channel referenced in their onboarding credentials.
      </p>
    </section>
  </LegalShell>
);

export const ObsGuidePage = () => (
  <LegalShell
    activeKey="obs"
    eyebrow="PRODUCTION QUICKSTART"
    title="1-Minute OBS Studio Setup Guide"
    updated="December 2026"
  >
    <section className="legal-section">
      <h2>Connect CASTPULSE to OBS Studio, Streamlabs, or vMix</h2>
      <p>
        Every tournament you create generates a dedicated transparent `1920x1080` Browser Source URL. Follow these four steps to put Championship Gold &amp; Royal Purple overlays directly above your live gameplay capture:
      </p>

      <div className="obs-steps-grid">
        <div className="obs-step-box">
          <span className="obs-step-num">STEP 01</span>
          <h3>Add Browser Source</h3>
          <p>
            In OBS Studio, locate the <strong>Sources</strong> dock for your active gameplay scene, click <strong>+</strong>, select <strong>Browser</strong>, and name it <code>CASTPULSE Live HUD</code>.
          </p>
        </div>

        <div className="obs-step-box">
          <span className="obs-step-num">STEP 02</span>
          <h3>Paste Your Stream URL</h3>
          <p>
            In your Organizer Dashboard or Control Panel, click <strong>Copy OBS Overlay URL</strong> and paste it into the OBS <strong>URL</strong> input (looks like <code>.../overlay/live/&lt;streamKey&gt;?obs=true</code>).
          </p>
        </div>

        <div className="obs-step-box">
          <span className="obs-step-num">STEP 03</span>
          <h3>Set 1920 x 1080 Resolution</h3>
          <p>
            Set <strong>Width</strong> to <code>1920</code>, <strong>Height</strong> to <code>1080</code>, and match your stream frame rate (<code>60</code> FPS recommended) for crisp 1:1 scaling.
          </p>
        </div>

        <div className="obs-step-box">
          <span className="obs-step-num">STEP 04</span>
          <h3>Verify Transparent Background</h3>
          <p>
            Leave the OBS Custom CSS default (transparent canvas enabled by <code>?obs=true</code>). Clear background pixels allow full-screen gameplay underneath with zero chroma keying.
          </p>
        </div>
      </div>

      <div className="obs-props-mockup" aria-label="Recommended OBS Browser Source properties">
        <div className="obs-props-bar">
          <span>OBS Properties · CASTPULSE Live HUD</span>
          <span>ALPHA READY</span>
        </div>
        <div className="obs-props-body">
          <div className="obs-prop-cell">
            <span>URL Path</span>
            <strong>/overlay/live/&lt;key&gt;?obs=true</strong>
          </div>
          <div className="obs-prop-cell">
            <span>Canvas Size</span>
            <strong>1920 × 1080 px</strong>
          </div>
          <div className="obs-prop-cell">
            <span>Frame Rate</span>
            <strong>60 FPS · Use custom FPS</strong>
          </div>
        </div>
      </div>
    </section>

    <section className="legal-section">
      <h2>Pre-Broadcast Sound &amp; Performance Tips</h2>
      <ul>
        <li>Enable <strong>Refresh browser when scene becomes active</strong> so OBS pulls fresh tournament state cleanly between breaks.</li>
        <li>Keep team logos under <code>250 KB</code> in PNG/WEBP for instant image decoding inside OBS Chromium.</li>
        <li>Test <strong>+1 Kill</strong> and <strong>View Overall Leaderboard</strong> toggles once from your phone/crew laptop 5 minutes before match start.</li>
      </ul>
      <div className="obs-guide-actions">
        <Link to="/request-access" className="cp-btn cp-btn-gold">
          Request Studio Access →
        </Link>
        <Link to="/login" className="cp-btn cp-btn-glass">
          Sign In to Dashboard
        </Link>
      </div>
    </section>
  </LegalShell>
);
