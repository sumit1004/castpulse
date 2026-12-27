import React from 'react';
import './BroadcastBackground.css';

/**
 * Reusable GPU-accelerated Dynamic Broadcast Environment
 * Styles: tactical-grid | championship-arena | digital-competition | minimal-broadcast
 * Strictly uses solid theme colors + crisp angular geometry + composited transforms.
 * Renders null when `active` is false so hidden scenes consume zero GPU/CPU.
 */
const BroadcastBackground = React.memo(function BroadcastBackground({
  style = 'tactical-grid',
  intensity = 0.7,
  lowMotion = false,
  accentColor = null,
  active = true,
  className = '',
}) {
  if (!active) return null;

  const clampedIntensity = Number.isFinite(Number(intensity))
    ? Math.max(0, Math.min(1, Number(intensity)))
    : 0.7;
  const effectiveStyle = style || 'tactical-grid';
  const motionClass = lowMotion || clampedIntensity <= 0.05 ? 'is-low-motion' : 'is-animated';

  return (
    <div
      className={`bbg-root bbg-style-${effectiveStyle} ${motionClass} ${className}`}
      style={{
        '--bbg-intensity': clampedIntensity,
        ...(accentColor ? { '--bbg-accent': accentColor } : {}),
      }}
      aria-hidden="true"
    >
      {/* Solid Base Architectural Framing Bands */}
      <div className="bbg-band bbg-band-top" />
      <div className="bbg-band bbg-band-bottom" />
      <div className="bbg-pillar bbg-pillar-left" />
      <div className="bbg-pillar bbg-pillar-right" />

      {/* Tactical Grid: Perspective Floor + Horizon Line */}
      {effectiveStyle === 'tactical-grid' && (
        <>
          <div className="bbg-horizon-line" />
          <div className="bbg-perspective-floor">
            <div className="bbg-grid-plane" />
          </div>
          <div className="bbg-tech-corner is-tl" />
          <div className="bbg-tech-corner is-tr" />
          <div className="bbg-tech-corner is-bl" />
          <div className="bbg-tech-corner is-br" />
        </>
      )}

      {/* Championship Arena: Dimensional Stage Monoliths & Beams */}
      {effectiveStyle === 'championship-arena' && (
        <>
          <div className="bbg-arena-monolith is-m1" />
          <div className="bbg-arena-monolith is-m2" />
          <div className="bbg-arena-monolith is-m3" />
          <div className="bbg-arena-monolith is-m4" />
          <div className="bbg-arena-stage-floor" />
          <div className="bbg-arena-chevron is-left" />
          <div className="bbg-arena-chevron is-right" />
        </>
      )}

      {/* Digital Competition: Technical Layered Rails & Diagonal Bars */}
      {effectiveStyle === 'digital-competition' && (
        <>
          <div className="bbg-digi-rail is-r1" />
          <div className="bbg-digi-rail is-r2" />
          <div className="bbg-digi-rail is-r3" />
          <div className="bbg-digi-blocks is-left">
            <span />
            <span />
            <span />
          </div>
          <div className="bbg-digi-blocks is-right">
            <span />
            <span />
            <span />
          </div>
        </>
      )}

      {/* Minimal Broadcast: Crisp Static Structural Lines */}
      {effectiveStyle === 'minimal-broadcast' && (
        <>
          <div className="bbg-min-frame" />
          <div className="bbg-min-tick is-left" />
          <div className="bbg-min-tick is-right" />
        </>
      )}
    </div>
  );
});

export default BroadcastBackground;
