import React from 'react';

function svgToDataUri(svgMarkup) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
}

// Crisp inline SVG sample assets strictly for Template Builder preview
export const SAMPLE_TEAM_LOGO_DATA_URI = svgToDataUri(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#facc15"/>
      <stop offset="100%" stop-color="#d97706"/>
    </linearGradient>
  </defs>
  <path d="M60 8 L104 26 V60 C104 88 84 106 60 114 C36 106 16 88 16 60 V26 Z" fill="#18122b" stroke="url(#g)" stroke-width="6"/>
  <path d="M40 44 H80 L72 64 H56 L70 86 H48 L36 60 Z" fill="url(#g)"/>
</svg>
`);

export const SAMPLE_SQUAD_LANDSCAPE_URI = svgToDataUri(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 280">
  <g fill="none">
    <circle cx="130" cy="76" r="34" fill="#cbd5e1"/>
    <path d="M72 260 C72 175 102 130 130 130 C158 130 188 175 188 260 Z" fill="#334155" stroke="#facc15" stroke-width="4"/>
    <circle cx="255" cy="64" r="36" fill="#e2e8f0"/>
    <path d="M192 260 C192 168 225 120 255 120 C285 120 318 168 318 260 Z" fill="#1e293b" stroke="#facc15" stroke-width="4"/>
    <circle cx="385" cy="64" r="36" fill="#e2e8f0"/>
    <path d="M322 260 C322 168 355 120 385 120 C415 120 448 168 448 260 Z" fill="#1e293b" stroke="#facc15" stroke-width="4"/>
    <circle cx="510" cy="76" r="34" fill="#cbd5e1"/>
    <path d="M452 260 C452 175 482 130 510 130 C538 130 568 175 568 260 Z" fill="#334155" stroke="#facc15" stroke-width="4"/>
  </g>
</svg>
`);

export const SAMPLE_SQUAD_PORTRAIT_URI = svgToDataUri(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 400">
  <rect x="4" y="4" width="252" height="392" rx="14" fill="#111827" stroke="#facc15" stroke-width="4"/>
  <circle cx="130" cy="112" r="46" fill="#e2e8f0"/>
  <path d="M46 376 C46 250 84 188 130 188 C176 188 214 250 214 376 Z" fill="#1e293b" stroke="#ef4444" stroke-width="5"/>
  <text x="130" y="346" text-anchor="middle" fill="#facc15" font-family="sans-serif" font-size="22" font-weight="800">PORTRAIT 260x400</text>
</svg>
`);

export const SAMPLE_SQUAD_SQUARE_URI = svgToDataUri(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320">
  <rect x="4" y="4" width="312" height="312" rx="14" fill="#0f172a" stroke="#38bdf8" stroke-width="4"/>
  <circle cx="110" cy="110" r="34" fill="#cbd5e1"/>
  <path d="M58 286 C58 205 84 164 110 164 C136 164 162 205 162 286 Z" fill="#334155"/>
  <circle cx="210" cy="110" r="34" fill="#e2e8f0"/>
  <path d="M158 286 C158 205 184 164 210 164 C236 164 262 205 262 286 Z" fill="#1e293b"/>
  <text x="160" y="274" text-anchor="middle" fill="#38bdf8" font-family="sans-serif" font-size="20" font-weight="800">SQUARE 1:1</text>
</svg>
`);

export const SAMPLE_ELIMINATION_PRESETS = [
  {
    id: 'sample-landscape',
    label: 'Sample Transparent Squad (Wide)',
    teamName: 'Indian Elite',
    teamTag: 'IE',
    teamLogoUrl: SAMPLE_TEAM_LOGO_DATA_URI,
    teamImageUrl: SAMPLE_SQUAD_LANDSCAPE_URI,
    kills: 8,
    rank: 4,
  },
  {
    id: 'sample-portrait',
    label: 'Sample Portrait Image (No Crop Test)',
    teamName: 'Demonsphere',
    teamTag: 'DS',
    teamLogoUrl: SAMPLE_TEAM_LOGO_DATA_URI,
    teamImageUrl: SAMPLE_SQUAD_PORTRAIT_URI,
    kills: 11,
    rank: 3,
  },
  {
    id: 'sample-square',
    label: 'Sample Square Image (1:1 Test)',
    teamName: 'Godlike Esports',
    teamTag: 'GE',
    teamLogoUrl: SAMPLE_TEAM_LOGO_DATA_URI,
    teamImageUrl: SAMPLE_SQUAD_SQUARE_URI,
    kills: 6,
    rank: 7,
  },
  {
    id: 'sample-missing',
    label: 'Sample Missing Photo (Fallback Test)',
    teamName: 'Night Warriors',
    teamTag: 'NW',
    teamLogoUrl: SAMPLE_TEAM_LOGO_DATA_URI,
    teamImageUrl: null,
    kills: 5,
    rank: 9,
  },
];

function FreeFireHudGuide() {
  return (
    <svg viewBox="0 0 1920 1080" width="1920" height="1080" style={{ display: 'block', width: '100%', height: '100%' }}>
      <defs>
        <radialGradient id="ffBg" cx="50%" cy="45%" r="70%">
          <stop offset="0%" stopColor="#1c2738" />
          <stop offset="100%" stopColor="#0a0e16" />
        </radialGradient>
      </defs>
      <rect width="1920" height="1080" fill="url(#ffBg)" />
      {/* Top-Left Minimap Zone (Free Fire) */}
      <rect x="28" y="28" width="230" height="230" rx="10" fill="rgba(15,23,42,0.72)" stroke="#f97316" strokeWidth="2" strokeDasharray="8 6" />
      <text x="143" y="140" textAnchor="middle" fill="#fdba74" fontFamily="monospace" fontSize="16" fontWeight="700">FF MINIMAP</text>
      <text x="143" y="164" textAnchor="middle" fill="#94a3b8" fontFamily="monospace" fontSize="12">(IN-GAME HUD)</text>
      {/* Top-Right Kill Feed & Alive */}
      <rect x="1480" y="28" width="412" height="58" rx="6" fill="rgba(15,23,42,0.65)" stroke="#f97316" strokeWidth="1.5" strokeDasharray="6 6" />
      <text x="1686" y="62" textAnchor="middle" fill="#fdba74" fontFamily="monospace" fontSize="14" fontWeight="700">FF ALIVE / KILL FEED ZONE</text>
      {/* Bottom-Left Squad HP */}
      <rect x="28" y="830" width="320" height="218" rx="8" fill="rgba(15,23,42,0.72)" stroke="#f97316" strokeWidth="1.5" strokeDasharray="6 6" />
      <text x="188" y="944" textAnchor="middle" fill="#fdba74" fontFamily="monospace" fontSize="15" fontWeight="700">FF SQUAD HP BARS</text>
      {/* Bottom-Right Weapons */}
      <rect x="1500" y="875" width="392" height="175" rx="8" fill="rgba(15,23,42,0.72)" stroke="#f97316" strokeWidth="1.5" strokeDasharray="6 6" />
      <text x="1696" y="968" textAnchor="middle" fill="#fdba74" fontFamily="monospace" fontSize="15" fontWeight="700">FF WEAPON CARDS</text>
      {/* Center Reference Watermark */}
      <text x="960" y="520" textAnchor="middle" fill="rgba(255,255,255,0.22)" fontFamily="sans-serif" fontSize="34" fontWeight="800">
        FREE FIRE IN-MATCH HUD GUIDE
      </text>
      <text x="960" y="558" textAnchor="middle" fill="rgba(251,146,60,0.65)" fontFamily="monospace" fontSize="18" fontWeight="600">
        Upload your real Free Fire gameplay screenshot in Preview Backgrounds for pixel-exact alignment
      </text>
    </svg>
  );
}

function BgmiHudGuide() {
  return (
    <svg viewBox="0 0 1920 1080" width="1920" height="1080" style={{ display: 'block', width: '100%', height: '100%' }}>
      <defs>
        <radialGradient id="bgmiBg" cx="50%" cy="45%" r="70%">
          <stop offset="0%" stopColor="#1e2923" />
          <stop offset="100%" stopColor="#090d0b" />
        </radialGradient>
      </defs>
      <rect width="1920" height="1080" fill="url(#bgmiBg)" />
      {/* Top-Right Minimap Zone (BGMI) */}
      <rect x="1642" y="28" width="250" height="250" rx="10" fill="rgba(15,23,42,0.72)" stroke="#f59e0b" strokeWidth="2" strokeDasharray="8 6" />
      <text x="1767" y="150" textAnchor="middle" fill="#fcd34d" fontFamily="monospace" fontSize="16" fontWeight="700">BGMI MINIMAP</text>
      <text x="1767" y="174" textAnchor="middle" fill="#94a3b8" fontFamily="monospace" fontSize="12">(IN-GAME HUD)</text>
      {/* Top-Left Kill Feed & Alive */}
      <rect x="28" y="28" width="420" height="72" rx="6" fill="rgba(15,23,42,0.65)" stroke="#f59e0b" strokeWidth="1.5" strokeDasharray="6 6" />
      <text x="238" y="69" textAnchor="middle" fill="#fcd34d" fontFamily="monospace" fontSize="14" fontWeight="700">BGMI ALIVE / KILL FEED ZONE</text>
      {/* Bottom-Left Squad HP */}
      <rect x="28" y="840" width="340" height="210" rx="8" fill="rgba(15,23,42,0.72)" stroke="#f59e0b" strokeWidth="1.5" strokeDasharray="6 6" />
      <text x="198" y="948" textAnchor="middle" fill="#fcd34d" fontFamily="monospace" fontSize="15" fontWeight="700">BGMI SQUAD HP BARS</text>
      {/* Bottom-Center Weapons */}
      <rect x="690" y="920" width="540" height="132" rx="8" fill="rgba(15,23,42,0.72)" stroke="#f59e0b" strokeWidth="1.5" strokeDasharray="6 6" />
      <text x="960" y="990" textAnchor="middle" fill="#fcd34d" fontFamily="monospace" fontSize="15" fontWeight="700">BGMI WEAPON SLOTS</text>
      {/* Center Reference Watermark */}
      <text x="960" y="520" textAnchor="middle" fill="rgba(255,255,255,0.22)" fontFamily="sans-serif" fontSize="34" fontWeight="800">
        BGMI IN-MATCH HUD GUIDE
      </text>
      <text x="960" y="558" textAnchor="middle" fill="rgba(245,158,11,0.65)" fontFamily="monospace" fontSize="18" fontWeight="600">
        Upload your real BGMI gameplay screenshot in Preview Backgrounds for pixel-exact alignment
      </text>
    </svg>
  );
}

export const BUILTIN_PREVIEW_BACKGROUNDS = [
  {
    key: 'blank',
    game_category: 'Other',
    label: 'Blank / Dark Canvas',
    type: 'blank',
  },
  {
    key: 'builtin-ff',
    game_category: 'Free Fire',
    label: 'Free Fire HUD Guide (Upload Screenshot)',
    type: 'guide',
    renderGuide: () => <FreeFireHudGuide />,
  },
  {
    key: 'builtin-bgmi',
    game_category: 'BGMI',
    label: 'BGMI HUD Guide (Upload Screenshot)',
    type: 'guide',
    renderGuide: () => <BgmiHudGuide />,
  },
];
