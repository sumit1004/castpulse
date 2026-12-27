/**
 * Server-side Broadcast Theme Resolver
 * Keeps template default themes & public standings API theme tokens consistent
 * with client/src/utils/broadcastTheme.js.
 */

export const PRO_BROADCAST_THEMES = [
  {
    id: 'champ-gold',
    name: 'Championship Gold & Purple',
    primaryColor: '#24145c',
    secondaryColor: '#170c3d',
    accentColor: '#ffd000',
    bgColor: '#10082b',
    panelColor: '#1c1047',
    panelAltColor: '#150b38',
    textColor: '#ffffff',
    secondaryTextColor: '#d8cef5',
    borderColor: '#452c9e',
    aliveBarColor: '#ffd000',
    crHighlightColor: '#facc15',
    borderRadius: 4,
    borderWidth: 1,
    shapeStyle: 'angular',
  },
  {
    id: 'cyber-cyan',
    name: 'Cyber Neon Cyan',
    primaryColor: '#0c1c30',
    secondaryColor: '#081322',
    accentColor: '#00e5ff',
    bgColor: '#060d18',
    panelColor: '#10243d',
    panelAltColor: '#0b192c',
    textColor: '#ffffff',
    secondaryTextColor: '#b7e5f5',
    borderColor: '#184b73',
    aliveBarColor: '#00e5ff',
    crHighlightColor: '#facc15',
    borderRadius: 3,
    borderWidth: 1,
    shapeStyle: 'tech',
  },
  {
    id: 'crimson-inferno',
    name: 'Crimson Inferno',
    primaryColor: '#2b0c15',
    secondaryColor: '#1b070d',
    accentColor: '#ff2e58',
    bgColor: '#120509',
    panelColor: '#310f19',
    panelAltColor: '#220911',
    textColor: '#ffffff',
    secondaryTextColor: '#f3c2cd',
    borderColor: '#691b31',
    aliveBarColor: '#ff4d6d',
    crHighlightColor: '#facc15',
    borderRadius: 3,
    borderWidth: 1,
    shapeStyle: 'aggressive',
  },
  {
    id: 'emerald-tactical',
    name: 'Emerald Tactical',
    primaryColor: '#0a241a',
    secondaryColor: '#071811',
    accentColor: '#00e676',
    bgColor: '#05110c',
    panelColor: '#0e2e21',
    panelAltColor: '#092017',
    textColor: '#ffffff',
    secondaryTextColor: '#bce8d5',
    borderColor: '#18593f',
    aliveBarColor: '#00e676',
    crHighlightColor: '#facc15',
    borderRadius: 4,
    borderWidth: 1,
    shapeStyle: 'tactical',
  },
  {
    id: 'stealth-obsidian',
    name: 'Stealth Obsidian',
    primaryColor: '#14161d',
    secondaryColor: '#0c0e13',
    accentColor: '#f8fafc',
    bgColor: '#08090c',
    panelColor: '#1a1d26',
    panelAltColor: '#111319',
    textColor: '#f8fafc',
    secondaryTextColor: '#cbd5e1',
    borderColor: '#343a4b',
    aliveBarColor: '#ffd000',
    crHighlightColor: '#facc15',
    borderRadius: 2,
    borderWidth: 1,
    shapeStyle: 'stealth',
  },
];

function normalizeHexColor(hex, fallback = '#24145c') {
  const raw = String(hex || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
    const [, a, b, c] = raw;
    return `#${a}${a}${b}${b}${c}${c}`.toLowerCase();
  }
  return fallback;
}

function hexToRgb(hex) {
  const clean = normalizeHexColor(hex, '#24145c').slice(1);
  const num = parseInt(clean, 16);
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function mixHex(hexA, hexB, weightA = 0.5) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, Number(weightA) || 0));
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [
      clamp(a.r * w + b.r * (1 - w)),
      clamp(a.g * w + b.g * (1 - w)),
      clamp(a.b * w + b.b * (1 - w)),
    ]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
  );
}

export function resolveServerThemeColors(layoutGeom = null, fallbackAccent = '#ffd000') {
  const rawTc = layoutGeom?.themeColors || {};
  const primaryInput = rawTc.primaryColor || rawTc.rowBgColor || null;
  const byIdPreset = rawTc.themeId
    ? PRO_BROADCAST_THEMES.find((t) => t.id === rawTc.themeId) || null
    : null;
  const accentInput =
    rawTc.accentColor ||
    (byIdPreset ? byIdPreset.accentColor : fallbackAccent) ||
    null;

  const preset =
    byIdPreset ||
    PRO_BROADCAST_THEMES.find(
      (t) =>
        primaryInput &&
        accentInput &&
        t.primaryColor === normalizeHexColor(primaryInput, '') &&
        t.accentColor === normalizeHexColor(accentInput, '')
    ) ||
    PRO_BROADCAST_THEMES[0];

  const primaryColor = normalizeHexColor(primaryInput || preset.primaryColor, preset.primaryColor);
  const accentColor = normalizeHexColor(accentInput || preset.accentColor, preset.accentColor);
  const textColor = normalizeHexColor(rawTc.textColor || preset.textColor, preset.textColor);
  const bgColor = normalizeHexColor(rawTc.bgColor || preset.bgColor || mixHex(primaryColor, '#05060a', 0.45));
  const panelColor = normalizeHexColor(rawTc.panelColor || preset.panelColor || mixHex(primaryColor, '#090b10', 0.86));
  const secondaryColor = normalizeHexColor(rawTc.secondaryColor || preset.secondaryColor || mixHex(primaryColor, '#05060a', 0.68));
  const borderColor = normalizeHexColor(rawTc.borderColor || preset.borderColor || mixHex(accentColor, primaryColor, 0.34));
  const aliveBarColor = normalizeHexColor(rawTc.aliveBarColor || accentColor, accentColor);

  return {
    themeId: preset?.id || rawTc.themeId || 'custom',
    primaryColor,
    secondaryColor,
    accentColor,
    bgColor,
    panelColor,
    rowBgColor: primaryColor,
    textColor,
    borderColor,
    aliveBarColor,
  };
}
