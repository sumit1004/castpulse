import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import BrandLogo from './BrandLogo';

export const PublicNavbar = () => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const closeMenu = () => setMobileMenuOpen(false);

  return (
    <header className="cp-navbar" role="banner">
      <nav className="cp-navbar-inner" aria-label="Main navigation">
        <Link to="/" className="cp-navbar-brand" aria-label="CASTPULSE Home" onClick={closeMenu}>
          <BrandLogo size="sm" />
        </Link>

        <div className="cp-navbar-links">
          <Link to="/free-fire-overlay" className="cp-nav-link">Free Fire</Link>
          <Link to="/bgmi-overlay" className="cp-nav-link">BGMI</Link>
          <Link to="/scarfall-overlay" className="cp-nav-link">ScarFall</Link>
          <Link to="/tournament-management" className="cp-nav-link">Tournaments</Link>
          <Link to="/guides/obs-setup" className="cp-nav-link">OBS Guide</Link>
        </div>

        <div className="cp-navbar-actions">
          <Link to="/login" className="cp-nav-btn cp-nav-btn-ghost">
            Sign In
          </Link>
          <Link to="/request-access" className="cp-nav-btn cp-nav-btn-gold">
            Get Started
          </Link>
        </div>

        <button
          type="button"
          className="cp-mobile-menu-toggle"
          aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileMenuOpen}
          aria-controls="cp-mobile-nav-drawer"
          onClick={() => setMobileMenuOpen((v) => !v)}
        >
          <span className={`cp-hamburger ${mobileMenuOpen ? 'is-open' : ''}`} aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
        </button>
      </nav>

      {mobileMenuOpen && (
        <div id="cp-mobile-nav-drawer" className="cp-mobile-nav-drawer" role="region" aria-label="Mobile navigation">
          <Link to="/free-fire-overlay" className="cp-mobile-nav-link" onClick={closeMenu}>Free Fire Overlay</Link>
          <Link to="/bgmi-overlay" className="cp-mobile-nav-link" onClick={closeMenu}>BGMI Overlay</Link>
          <Link to="/scarfall-overlay" className="cp-mobile-nav-link" onClick={closeMenu}>ScarFall Overlay</Link>
          <Link to="/tournament-management" className="cp-mobile-nav-link" onClick={closeMenu}>Tournament Management</Link>
          <Link to="/features/live-leaderboard" className="cp-mobile-nav-link" onClick={closeMenu}>Live Leaderboard</Link>
          <Link to="/features/champion-rush" className="cp-mobile-nav-link" onClick={closeMenu}>Champion Rush</Link>
          <Link to="/guides/obs-setup" className="cp-mobile-nav-link" onClick={closeMenu}>OBS Setup Guide</Link>
          <div className="cp-mobile-nav-ctas">
            <Link to="/login" className="cp-nav-btn cp-nav-btn-ghost" onClick={closeMenu}>
              Sign In
            </Link>
            <Link to="/request-access" className="cp-nav-btn cp-nav-btn-gold" onClick={closeMenu}>
              Get Started
            </Link>
          </div>
        </div>
      )}
    </header>
  );
};

export const PublicFooter = () => (
  <footer className="cp-footer" role="contentinfo">
    <div className="cp-footer-grid">
      <div className="cp-footer-brand">
        <Link to="/" className="cp-footer-logo" aria-label="CASTPULSE Home">
          <BrandLogo size="md" showTagline={true} />
        </Link>
        <p className="cp-footer-tagline">
          Real-time esports broadcast overlays, multi-operator scoring desks, and 1080p OBS streams engineered for Free Fire, BGMI, and ScarFall tournaments.
        </p>
        <div className="cp-node-status">
          <span className="cp-node-dot" aria-hidden="true" />
          <span>Production Broadcast Platform</span>
        </div>
      </div>

      <nav className="cp-footer-cols" aria-label="Footer navigation">
        <div className="cp-footer-col">
          <h4 className="cp-footer-col-title">Games &amp; Overlays</h4>
          <ul>
            <li><Link to="/free-fire-overlay">Free Fire Overlay</Link></li>
            <li><Link to="/bgmi-overlay">BGMI Overlay</Link></li>
            <li><Link to="/scarfall-overlay">ScarFall Overlay</Link></li>
            <li><Link to="/tournament-management">Tournament Management</Link></li>
          </ul>
        </div>

        <div className="cp-footer-col">
          <h4 className="cp-footer-col-title">Features &amp; Guides</h4>
          <ul>
            <li><Link to="/features/live-leaderboard">Live Leaderboard</Link></li>
            <li><Link to="/features/champion-rush">Champion Rush</Link></li>
            <li><Link to="/guides/obs-setup">OBS Setup Guide</Link></li>
            <li><Link to="/request-access">Get Started</Link></li>
          </ul>
        </div>

        <div className="cp-footer-col">
          <h4 className="cp-footer-col-title">Legal &amp; Compliance</h4>
          <ul>
            <li><Link to="/terms">Terms &amp; Conditions</Link></li>
            <li><Link to="/privacy">Privacy Policy</Link></li>
            <li><Link to="/refund-policy">Access &amp; Refund Policy</Link></li>
            <li><Link to="/terms#fair-play">Acceptable Use &amp; Fair Play</Link></li>
          </ul>
        </div>
      </nav>
    </div>

    <div className="cp-footer-bottom">
      <p className="cp-footer-copy">
        © 2026 CASTPULSE. All rights reserved. •{' '}
        <span className="cp-footer-attribution">
          Powered by{' '}
          <a
            href="https://tarqdigital.in/"
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="cp-tarq-link"
          >
            TARQ Digital
          </a>
        </span>
      </p>
      <div className="cp-footer-quick-links">
        <Link to="/guides/obs-setup">OBS Guide</Link>
        <span aria-hidden="true">·</span>
        <Link to="/terms">Terms</Link>
        <span aria-hidden="true">·</span>
        <Link to="/privacy">Privacy</Link>
        <span aria-hidden="true">·</span>
        <Link to="/refund-policy">Refund Policy</Link>
      </div>
    </div>
  </footer>
);
