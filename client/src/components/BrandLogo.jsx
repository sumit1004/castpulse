import React from 'react';
import './BrandLogo.css';

/**
 * CASTPULSE Reusable Vector Shield Emblem & Typography
 *
 * @param {('sm'|'md'|'lg')} size - Logo dimensions ('sm', 'md', or 'lg')
 * @param {boolean} showTagline - Whether to display the ESPORTS BROADCAST ENGINE subtitle
 * @param {boolean} iconOnly - When true, only renders the centered shield icon (for 64px sidebar rail)
 * @param {string} className - Optional additional CSS class
 */
const BrandLogo = ({
  size = 'md',
  showTagline = false,
  iconOnly = false,
  className = '',
}) => {
  return (
    <div
      className={`castpulse-brand castpulse-size-${size} ${iconOnly ? 'castpulse-icon-only' : ''} ${className}`}
      aria-label="CASTPULSE — Esports Broadcast & Live HUD Engine"
    >
      {/* Octagonal Broadcast Shield SVG Emblem */}
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="castpulse-shield-svg"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="cpShieldBg" x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#3b1d8c" />
            <stop offset="55%" stopColor="#1e0e4a" />
            <stop offset="100%" stopColor="#120833" />
          </linearGradient>
          <linearGradient id="cpShieldBorder" x1="12" y1="4" x2="52" y2="60" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ffe033" />
            <stop offset="50%" stopColor="#ffd000" />
            <stop offset="100%" stopColor="#b28d00" />
          </linearGradient>
          <linearGradient id="cpGoldBar" x1="20" y1="16" x2="44" y2="48" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fff385" />
            <stop offset="100%" stopColor="#ffd000" />
          </linearGradient>
          <filter id="cpGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="2" stdDeviation="2.5" floodColor="#ffd000" floodOpacity="0.45" />
          </filter>
        </defs>

        {/* Outer Octagonal Shield */}
        <polygon
          points="18,4 46,4 60,18 60,46 46,60 18,60 4,46 4,18"
          fill="url(#cpShieldBg)"
          stroke="url(#cpShieldBorder)"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />

        {/* Inner Facet */}
        <polygon
          points="20,8 44,8 56,20 56,44 44,56 20,56 8,44 8,20"
          fill="none"
          stroke="rgba(255, 255, 255, 0.14)"
          strokeWidth="1.2"
        />

        {/* Slanted Telemetry Bars */}
        <polygon
          points="22,39 27,23 32,23 27,39"
          fill="#ffffff"
          opacity="0.95"
        />
        <polygon
          points="33,43 38,19 43,19 38,43"
          fill="url(#cpGoldBar)"
          filter="url(#cpGlow)"
        />

        {/* Crimson Live-REC Broadcast Dot */}
        <circle cx="48" cy="15" r="4.5" fill="#ff2a55" />
        <circle cx="48" cy="15" r="6.5" fill="none" stroke="#ff2a55" strokeWidth="1.2" opacity="0.65" />
      </svg>

      {/* Brand Typography */}
      {!iconOnly && (
        <div className="castpulse-brand-text">
          <div className="castpulse-wordmark">
            <span className="castpulse-cast">CAST</span>
            <span className="castpulse-pulse">PULSE</span>
          </div>
          {showTagline && (
            <span className="castpulse-tagline">ESPORTS BROADCAST ENGINE</span>
          )}
        </div>
      )}
    </div>
  );
};

export default BrandLogo;
