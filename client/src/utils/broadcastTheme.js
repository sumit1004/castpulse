/**
 * Centralized Solid-Color Esports Broadcast Theme System
 *
 * Single source of truth for all 5 CastPulse broadcast presets, custom theme
 * derivation, WCAG contrast safety, and CSS custom property generation.
 * Enforces solid opaque graphic surfaces (zero gradients, zero blur, zero glass).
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
    fontFamily: "'Rajdhani', 'Inter', sans-serif",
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
    fontFamily: "'Rajdhani', 'Inter', sans-serif",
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
    fontFamily: "'Rajdhani', 'Inter', sans-serif",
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
    fontFamily: "'Rajdhani', 'Inter', sans-serif",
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
    fontFamily: "'Rajdhani', 'Inter', sans-serif",
  },
];

export function normalizeHexColor(hex, fallback = '#24145c') {
  const raw = String(hex || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
    const [, a, b, c] = raw;
    return `#${a}${a}${b}${b}${c}${c}`.toLowerCase();
  }
  return fallback;
}

export function hexToRgb(hex) {
  const clean = normalizeHexColor(hex, '#24145c').slice(1);
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToHex(r, g, b) {
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
  );
}

export function mixHex(hexA, hexB, weightA = 0.5) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, Number(weightA) || 0));
  return rgbToHex(
    a.r * w + b.r * (1 - w),
    a.g * w + b.g * (1 - w),
    a.b * w + b.b * (1 - w)
  );
}

export function relativeLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  const channel = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function getContrastText(hex, lightColor = '#ffffff', darkColor = '#0b0c10') {
  return relativeLuminance(hex) > 0.48 ? darkColor : lightColor;
}

export function findThemePreset(themeId, rowBgOrPrimary, accentColor) {
  if (themeId) {
    const byId = PRO_BROADCAST_THEMES.find((t) => t.id === themeId);
    if (byId) return byId;
  }
  const cleanAccent = accentColor ? normalizeHexColor(accentColor, '') : '';
  const cleanPrimary = rowBgOrPrimary ? normalizeHexColor(rowBgOrPrimary, '') : '';
  if (cleanAccent && cleanPrimary) {
    const match = PRO_BROADCAST_THEMES.find(
      (t) => t.accentColor === cleanAccent && t.primaryColor === cleanPrimary
    );
    if (match) return match;
  }
  return null;
}

/**
 * Resolves a complete, cohesive solid-color broadcast theme object from a
 * template (and optional direct themeColor overrides).
 */
export function resolveBroadcastTheme(template = null, directOverrides = null) {
  const rawTc = {
    ...(template?.layout_geometry?.themeColors || {}),
    ...(directOverrides || {}),
  };

  const primaryInput = rawTc.primaryColor || rawTc.rowBgColor || null;
  const byIdPreset = rawTc.themeId
    ? PRO_BROADCAST_THEMES.find((t) => t.id === rawTc.themeId) || null
    : null;
  const accentInput =
    rawTc.accentColor ||
    (byIdPreset ? byIdPreset.accentColor : template?.accent_color) ||
    null;
  const preset = byIdPreset || findThemePreset(rawTc.themeId, primaryInput, accentInput);
  const base = preset || PRO_BROADCAST_THEMES[0];

  const matchesPresetExactly = Boolean(
    preset &&
      (!primaryInput || normalizeHexColor(primaryInput, preset.primaryColor) === preset.primaryColor) &&
      (!accentInput || normalizeHexColor(accentInput, preset.accentColor) === preset.accentColor) &&
      (!rawTc.bgColor || normalizeHexColor(rawTc.bgColor, preset.bgColor) === preset.bgColor) &&
      (!rawTc.textColor || normalizeHexColor(rawTc.textColor, preset.textColor) === preset.textColor)
  );

  const primaryColor = normalizeHexColor(primaryInput || base.primaryColor, base.primaryColor);
  const accentColor = normalizeHexColor(accentInput || base.accentColor, base.accentColor);
  const textColor = normalizeHexColor(
    rawTc.textColor || (matchesPresetExactly ? base.textColor : getContrastText(primaryColor)),
    base.textColor
  );

  const secondaryColor = normalizeHexColor(
    rawTc.secondaryColor || (matchesPresetExactly ? base.secondaryColor : mixHex(primaryColor, '#05060a', 0.68)),
    base.secondaryColor
  );
  const bgColor = normalizeHexColor(
    rawTc.bgColor || (matchesPresetExactly ? base.bgColor : mixHex(primaryColor, '#05060a', 0.45)),
    base.bgColor
  );
  const panelColor = normalizeHexColor(
    rawTc.panelColor || (matchesPresetExactly ? base.panelColor : mixHex(primaryColor, '#090b10', 0.86)),
    base.panelColor
  );
  const panelAltColor = normalizeHexColor(
    rawTc.panelAltColor || (matchesPresetExactly ? base.panelAltColor : mixHex(primaryColor, '#07080d', 0.72)),
    base.panelAltColor
  );
  const borderColor = normalizeHexColor(
    rawTc.borderColor || (matchesPresetExactly ? base.borderColor : mixHex(accentColor, primaryColor, 0.34)),
    base.borderColor
  );
  const secondaryTextColor = normalizeHexColor(
    rawTc.secondaryTextColor || (matchesPresetExactly ? base.secondaryTextColor : mixHex(textColor, primaryColor, 0.74)),
    base.secondaryTextColor
  );
  const aliveBarColor = normalizeHexColor(
    rawTc.aliveBarColor || accentColor,
    accentColor
  );
  const crHighlightColor = normalizeHexColor(
    rawTc.crHighlightColor || base.crHighlightColor || '#facc15',
    '#facc15'
  );

  const borderRadius = Number.isFinite(Number(rawTc.borderRadius))
    ? Math.max(0, Math.min(12, Number(rawTc.borderRadius)))
    : base.borderRadius;
  const borderWidth = Number.isFinite(Number(rawTc.borderWidth))
    ? Math.max(1, Math.min(4, Number(rawTc.borderWidth)))
    : base.borderWidth;

  return {
    themeId: preset?.id || rawTc.themeId || 'custom',
    themeName: preset?.name || 'Custom Broadcast Theme',
    primaryColor,
    secondaryColor,
    accentColor,
    bgColor,
    panelColor,
    panelAltColor,
    rowBgColor: primaryColor,
    textColor,
    secondaryTextColor,
    accentTextColor: getContrastText(accentColor),
    borderColor,
    aliveBarColor,
    crHighlightColor,
    borderRadius,
    borderWidth,
    shapeStyle: rawTc.shapeStyle || base.shapeStyle || 'angular',
    fontFamily: rawTc.fontFamily || base.fontFamily || "'Rajdhani', 'Inter', sans-serif",
  };
}

/**
 * Generates solid-color CSS custom properties shared across OverlayRenderer,
 * OverallStandingsBoard, and PublicStandings.
 */
export function buildThemeCssVars(theme, { crColorOverride = null, crIntensity = 0.78 } = {}) {
  const crColor = normalizeHexColor(crColorOverride || theme.crHighlightColor || '#facc15', '#facc15');
  const crIntensityClamped = Number.isFinite(Number(crIntensity))
    ? Math.max(0.15, Math.min(1, Number(crIntensity)))
    : 0.78;

  const crRowBg = mixHex(crColor, theme.panelColor, 0.18 + crIntensityClamped * 0.16);
  const crCrestBg = mixHex(crColor, '#ffffff', 0.84);
  const crTagColor = mixHex(crColor, '#ffffff', 0.72);
  const rank1RowBg = mixHex(theme.accentColor, theme.panelColor, 0.16);
  const rank1CrestBg = mixHex(theme.accentColor, '#ffffff', 0.88);
  const mutedLine = mixHex(theme.textColor, theme.panelColor, 0.18);
  const chipBg = mixHex(theme.secondaryColor, theme.bgColor, 0.7);
  const elimBg = mixHex('#991b1b', theme.bgColor, 0.78);
  const elimStripBg = mixHex('#7f1d1d', theme.panelColor, 0.76);

  return {
    '--bt-primary': theme.primaryColor,
    '--bt-secondary': theme.secondaryColor,
    '--bt-accent': theme.accentColor,
    '--bt-accent-text': theme.accentTextColor,
    '--bt-bg': theme.bgColor,
    '--bt-panel': theme.panelColor,
    '--bt-panel-alt': theme.panelAltColor,
    '--bt-chip-bg': chipBg,
    '--bt-text': theme.textColor,
    '--bt-text-muted': theme.secondaryTextColor,
    '--bt-border': theme.borderColor,
    '--bt-border-subtle': mutedLine,
    '--bt-alive': theme.aliveBarColor,
    '--bt-rank1-bg': rank1RowBg,
    '--bt-rank1-crest': rank1CrestBg,
    '--bt-cr-bg': crRowBg,
    '--bt-cr-crest': crCrestBg,
    '--bt-cr-border': crColor,
    '--bt-cr-tag': crTagColor,
    '--bt-elim-bg': elimBg,
    '--bt-elim-strip-bg': elimStripBg,
    '--bt-radius': `${theme.borderRadius}px`,
    '--bt-border-width': `${theme.borderWidth}px`,
    '--bt-font-display': theme.fontFamily,
    // Legacy aliases preserved for backward CSS references
    '--ov-accent': theme.accentColor,
    '--ov-accent-text': theme.accentTextColor,
    '--ov-row-bg': theme.panelColor,
    '--ov-row-bg-dark': theme.panelAltColor,
    '--ov-row-badge-bg': theme.secondaryColor,
    '--ov-text': theme.textColor,
    '--ov-alive': theme.aliveBarColor,
    '--ov-border-accent': theme.accentColor,
    '--osb-accent': theme.accentColor,
    '--osb-accent-text': theme.accentTextColor,
    '--osb-row-bg': theme.panelColor,
    '--osb-row-bg-dark': theme.panelAltColor,
    '--osb-text': theme.textColor,
    '--pub-accent': theme.accentColor,
    '--pub-accent-text': theme.accentTextColor,
    '--pub-row-bg': theme.panelColor,
    '--pub-bg': theme.bgColor,
    '--pub-text': theme.textColor,
  };
}
