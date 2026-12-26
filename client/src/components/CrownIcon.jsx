import React, { useId } from 'react';

function adjustHexColor(hex, factor) {
  const clean = String(hex || '#facc15').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return '#facc15';
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  if (factor >= 1) {
    const t = factor - 1;
    const lr = clamp(r + (255 - r) * t);
    const lg = clamp(g + (255 - g) * t);
    const lb = clamp(b + (255 - b) * t);
    return `#${[lr, lg, lb].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
  }
  const dr = clamp(r * factor);
  const dg = clamp(g * factor);
  const db = clamp(b * factor);
  return `#${[dr, dg, db].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

const CrownIcon = ({
  size = 14,
  color = '#facc15',
  className = '',
  title = 'Champion Rush Qualified',
}) => {
  const gradId = useId();
  const baseColor = /^#[0-9a-fA-F]{3,6}$/.test(String(color || '')) ? color : '#facc15';
  const lightStop = adjustHexColor(baseColor, 1.55);
  const darkStop = adjustHexColor(baseColor, 0.72);
  const strokeColor = adjustHexColor(baseColor, 0.45);

  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={`cp-crown-svg ${className}`.trim()}
      aria-label={title}
      role="img"
      fill="none"
      style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
    >
      <title>{title}</title>
      <path
        d="M3 17.5L2 6.5L7.5 11L12 4L16.5 11L22 6.5L21 17.5H3Z"
        fill={`url(#${gradId})`}
        stroke={strokeColor}
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <rect
        x="3.5"
        y="18.8"
        width="17"
        height="2.4"
        rx="1"
        fill={adjustHexColor(baseColor, 0.92)}
        stroke={strokeColor}
        strokeWidth="0.8"
      />
      <defs>
        <linearGradient id={gradId} x1="2" y1="4" x2="22" y2="18" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={lightStop} />
          <stop offset="50%" stopColor={baseColor} />
          <stop offset="100%" stopColor={darkStop} />
        </linearGradient>
      </defs>
    </svg>
  );
};

export default CrownIcon;
