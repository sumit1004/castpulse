import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import { query, queryOne, execute } from '../db.js';
import { authenticateToken, requireOrganizerOrAdmin } from '../middleware/auth.js';
import {
  templateUploadFields,
  previewBgUpload,
  verifyUploadedImages,
  handleUploadError,
  cleanupUploadedFiles,
  safeDeleteUpload,
} from '../middleware/upload.js';
import { parseBool, toPositiveInt, sanitizeAssetUrl, sanitizeHexColor } from '../utils/security.js';
import { logger } from '../utils/logger.js';
import { PRO_BROADCAST_THEMES } from '../utils/broadcastTheme.js';
import {
  DEFAULT_BACKGROUND_CONFIG,
  DEFAULT_GRAPHICS_TIMING,
  resolveServerGraphicsTiming,
  resolveServerBackgroundConfig,
} from '../utils/graphicsConfig.js';

const router = express.Router();

const VALID_GAME_PRESETS = new Set(['BGMI', 'Free Fire', 'ScarFall', 'Universal']);
const VALID_BG_CATEGORIES = new Set(['Free Fire', 'BGMI', 'ScarFall', 'Other']);
const VALID_LB_POS = new Set(['top-right', 'top-left', 'bottom-left', 'hidden']);
const VALID_TOP4_POS = new Set(['bottom-right', 'top-left', 'top-center', 'hidden']);
const VALID_SPONSOR_POS = new Set(['top-left', 'top-right', 'bottom-center', 'hidden']);
const VALID_ORG_POS = new Set(['top-left', 'top-right', 'bottom-right', 'hidden']);

const DEFAULT_THEME = PRO_BROADCAST_THEMES[0];

const DEFAULT_LAYOUT_GEOMETRY = {
  autoTop4Mode: true,
  themeColors: {
    themeId: DEFAULT_THEME.id,
    primaryColor: DEFAULT_THEME.primaryColor,
    secondaryColor: DEFAULT_THEME.secondaryColor,
    accentColor: DEFAULT_THEME.accentColor,
    bgColor: DEFAULT_THEME.bgColor,
    panelColor: DEFAULT_THEME.panelColor,
    rowBgColor: DEFAULT_THEME.primaryColor,
    textColor: DEFAULT_THEME.textColor,
    aliveBarColor: DEFAULT_THEME.aliveBarColor,
  },
  leaderboard: {
    visible: true,
    x: 1892,
    y: 185,
    anchor: 'top-right',
    width: 350,
    scale: 1.0,
    rowSize: 'standard',
    rowHeight: 32,
    rowSpacing: 4,
    fontSize: 15,
    logoSize: 22,
    playerIndicatorSize: 16,
    crownPosition: 'left',
    crownSize: 20,
    crownDistance: 8,
    crownColor: '#facc15',
    qualifiedHighlightColor: '#facc15',
    qualifiedHighlightIntensity: 0.78,
    animationDirection: 'auto',
  },
  matchRibbon: {
    visible: true,
    x: 1892,
    y: 1052,
    anchor: 'bottom-right',
    width: 260,
    height: 76,
    scale: 1.0,
    logoSize: 48,
    gameFontSize: 22,
    mapFontSize: 13,
    bgColor: null,
    bgOpacity: 0.94,
    textColor: null,
    accentColor: null,
    borderColor: null,
    padding: 12,
    gap: 12,
  },
  top4Box: {
    visible: false,
    x: 960,
    y: 20,
    anchor: 'top-center',
    scale: 1.0,
    showWinPercentage: true,
    pctFontSize: 16,
    pctColor: null,
    pctSpacing: 10,
  },
  tournamentPill: { visible: true, x: 28, y: 28, anchor: 'top-left', scale: 1.0 },
  telemetryBar: { visible: true, x: 1892, y: 24, anchor: 'top-right', scale: 1.0 },
  eliminationBanner: {
    visible: true,
    x: 960,
    y: 96,
    anchor: 'top-center',
    width: 680,
    scale: 1.0,
    photoWidth: 640,
    photoHeight: 260,
    stripHeight: 74,
    logoSize: 48,
    textSize: 22,
    durationMs: 4000,
  },
  newKillLeader: {
    visible: true,
    x: 960,
    y: 84,
    anchor: 'top-center',
    width: 440,
    height: 84,
    scale: 1.0,
    logoSize: 52,
    fontSize: 24,
    textColor: null,
    bgColor: null,
    bgOpacity: 1,
    accentColor: null,
    durationMs: 2500,
  },
  mapIntro: {
    enabled: true,
    bgColor: null,
    accentColor: null,
    durationMs: 8000,
    entranceStyle: 'cinematic-zoom',
    mapImageWidth: 1120,
    mapImageHeight: 720,
    mapImageX: 960,
    mapImageY: 465,
    mapNameX: 960,
    mapNameY: 915,
    mapNameFontSize: 78,
    mapNameColor: null,
    showMatchNumber: true,
    matchNumberFontSize: 26,
    matchNumberColor: null,
    showGameName: true,
    showLogo: true,
  },
  winnerStats: {
    enabled: true,
    x: 960,
    y: 540,
    anchor: 'center',
    width: 1480,
    scale: 1.0,
    showPhoto: true,
    photoWidth: 380,
    photoHeight: 240,
    showLogo: true,
    logoSize: 64,
    teamNameFontSize: 34,
    teamNameColor: null,
    killFontSize: 48,
    showPlacement: true,
    showPlacementPoints: true,
    showMatchPoints: true,
    bgColor: null,
    accentColor: null,
    durationMs: 12000,
  },
  backgroundConfig: { ...DEFAULT_BACKGROUND_CONFIG },
  graphicsTiming: { ...DEFAULT_GRAPHICS_TIMING },
};

const safeJsonParse = (str, fallback) => {
  if (!str) return fallback;
  if (typeof str !== 'string') return str;
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
};

const mergeLayoutGeometry = (parsed) => {
  const src = parsed && typeof parsed === 'object' ? parsed : {};
  const rawLb = src.leaderboard || {};
  const legacyRowHeight =
    rawLb.rowHeight !== undefined
      ? rawLb.rowHeight
      : rawLb.rowSize === 'compact'
      ? 26
      : rawLb.rowSize === 'large'
      ? 38
      : DEFAULT_LAYOUT_GEOMETRY.leaderboard.rowHeight;
  const resolvedKillLeader = src.newKillLeader
    ? { ...DEFAULT_LAYOUT_GEOMETRY.newKillLeader, ...src.newKillLeader }
    : src.killMilestone
      ? {
          ...DEFAULT_LAYOUT_GEOMETRY.newKillLeader,
          visible: src.killMilestone.visible !== undefined ? Boolean(src.killMilestone.visible) : true,
          x: src.killMilestone.x ?? DEFAULT_LAYOUT_GEOMETRY.newKillLeader.x,
          y: src.killMilestone.y ?? DEFAULT_LAYOUT_GEOMETRY.newKillLeader.y,
          anchor: src.killMilestone.anchor || DEFAULT_LAYOUT_GEOMETRY.newKillLeader.anchor,
          scale: src.killMilestone.scale ?? 1.0,
          logoSize: Math.min(96, Number(src.killMilestone.logoSize) || DEFAULT_LAYOUT_GEOMETRY.newKillLeader.logoSize),
          bgColor: src.killMilestone.bgColor || DEFAULT_LAYOUT_GEOMETRY.newKillLeader.bgColor,
          accentColor: src.killMilestone.accentColor || DEFAULT_LAYOUT_GEOMETRY.newKillLeader.accentColor,
        }
      : { ...DEFAULT_LAYOUT_GEOMETRY.newKillLeader };

  return {
    ...DEFAULT_LAYOUT_GEOMETRY,
    ...src,
    themeColors: {
      ...DEFAULT_LAYOUT_GEOMETRY.themeColors,
      ...(src.themeColors || {}),
    },
    leaderboard: {
      ...DEFAULT_LAYOUT_GEOMETRY.leaderboard,
      ...rawLb,
      rowHeight: legacyRowHeight,
    },
    matchRibbon: { ...DEFAULT_LAYOUT_GEOMETRY.matchRibbon, ...(src.matchRibbon || {}) },
    top4Box: { ...DEFAULT_LAYOUT_GEOMETRY.top4Box, ...(src.top4Box || {}) },
    tournamentPill: { ...DEFAULT_LAYOUT_GEOMETRY.tournamentPill, ...(src.tournamentPill || {}) },
    telemetryBar: { ...DEFAULT_LAYOUT_GEOMETRY.telemetryBar, ...(src.telemetryBar || {}) },
    eliminationBanner: { ...DEFAULT_LAYOUT_GEOMETRY.eliminationBanner, ...(src.eliminationBanner || {}) },
    newKillLeader: resolvedKillLeader,
    // Legacy templates saved before mapIntro/winnerStats default to disabled until explicitly configured
    mapIntro: {
      ...DEFAULT_LAYOUT_GEOMETRY.mapIntro,
      enabled: false,
      ...(src.mapIntro || {}),
    },
    winnerStats: {
      ...DEFAULT_LAYOUT_GEOMETRY.winnerStats,
      enabled: false,
      ...(src.winnerStats || {}),
    },
    teamLogoIntro: {
      enabled: true,
      durationMs: 5000,
      ...(src.teamLogoIntro || {}),
    },
    teamImageIntro: {
      enabled: true,
      pageDurationMs: 5000,
      ...(src.teamImageIntro || {}),
    },
    backgroundConfig: resolveServerBackgroundConfig(src),
    graphicsTiming: resolveServerGraphicsTiming(src),
  };
};

const formatTemplate = (template) => {
  if (!template) return null;
  return {
    ...template,
    show_rank: Boolean(template.show_rank),
    show_logo: Boolean(template.show_logo),
    show_alive_dots: Boolean(template.show_alive_dots),
    show_kills: Boolean(template.show_kills),
    show_total_pts: Boolean(template.show_total_pts),
    bg_opacity: Number(template.bg_opacity),
    max_leaderboard_teams: Number(template.max_leaderboard_teams) || 16,
    sponsor_logos: safeJsonParse(template.sponsor_logos_json, []),
    layout_geometry: mergeLayoutGeometry(safeJsonParse(template.layout_geometry_json, null)),
    extra_elements: safeJsonParse(template.extra_elements_json, []),
  };
};

function mergeExtraElements(rawElements, uploadedFiles) {
  let elements = safeJsonParse(rawElements, []);
  if (!Array.isArray(elements)) elements = [];

  if (uploadedFiles && uploadedFiles.length > 0) {
    let fileIdx = 0;
    elements = elements.map((el) => {
      if (el.pendingUpload && uploadedFiles[fileIdx]) {
        const file = uploadedFiles[fileIdx++];
        const { pendingUpload, ...rest } = el;
        return { ...rest, url: `/uploads/template_assets/${file.filename}` };
      }
      return el;
    });
    while (fileIdx < uploadedFiles.length) {
      const file = uploadedFiles[fileIdx++];
      elements.push({
        id: `img_${Date.now()}_${fileIdx}`,
        label: String(file.originalname || 'Graphic').replace(/\.[^/.]+$/, '').slice(0, 32),
        url: `/uploads/template_assets/${file.filename}`,
        x: 40,
        y: 900,
        width: 180,
        opacity: 1.0,
      });
    }
  }

  return elements
    .map((el) => {
      const safeUrl = sanitizeAssetUrl(el?.url);
      if (!safeUrl || String(safeUrl).startsWith('blob:')) return null;
      return {
        ...el,
        label: String(el?.label || 'Graphic').slice(0, 48),
        url: safeUrl,
      };
    })
    .filter(Boolean)
    .slice(0, 5);
}

function sanitizeSponsorLogos(rawExisting, uploadedFiles) {
  let sponsorLogos = safeJsonParse(rawExisting, []);
  if (!Array.isArray(sponsorLogos)) sponsorLogos = [];
  sponsorLogos = sponsorLogos.map((u) => sanitizeAssetUrl(u)).filter(Boolean);

  if (uploadedFiles && uploadedFiles.length > 0) {
    sponsorLogos = [
      ...sponsorLogos,
      ...uploadedFiles.map((f) => `/uploads/sponsor-logos/${f.filename}`),
    ];
  }
  return sponsorLogos.slice(0, 10);
}

// 1. GET /api/templates
router.get('/', authenticateToken, async (req, res) => {
  try {
    const ownerId = req.effectiveOrgOwnerId || req.user.id;
    const templates = await query(
      'SELECT * FROM templates WHERE user_id = ? ORDER BY created_at DESC',
      [ownerId]
    );
    res.json({ templates: templates.map(formatTemplate) });
  } catch (error) {
    logger.error('GET_TEMPLATES_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to fetch templates' });
  }
});

// Preview-Only Gameplay Background Library (strictly isolated from live OBS/public payloads)
router.get('/preview-backgrounds', authenticateToken, requireOrganizerOrAdmin, async (req, res) => {
  try {
    const backgrounds = await query(
      `SELECT id, game_category, label, image_url, created_at
       FROM template_preview_backgrounds
       WHERE user_id = ?
       ORDER BY created_at DESC`,
      [req.user.id]
    );
    const userRow = await queryOne('SELECT preview_bg_preference FROM users WHERE id = ?', [req.user.id]);
    res.json({
      backgrounds,
      selectedKey: userRow?.preview_bg_preference || 'blank',
    });
  } catch (error) {
    logger.error('GET_PREVIEW_BACKGROUNDS_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to load preview backgrounds' });
  }
});

router.post(
  '/preview-backgrounds',
  authenticateToken,
  requireOrganizerOrAdmin,
  previewBgUpload,
  verifyUploadedImages,
  async (req, res) => {
    try {
      const files = Array.isArray(req.files) ? req.files : [];
      if (files.length === 0) {
        return res.status(400).json({ error: 'Please select at least one valid PNG, JPG, JPEG, or WEBP image.' });
      }

      const rawCategory = String(req.body?.game_category || 'Free Fire').trim();
      const gameCategory = VALID_BG_CATEGORIES.has(rawCategory) ? rawCategory : 'Free Fire';

      const existingHashes = new Set(
        (
          await query(
            'SELECT file_hash FROM template_preview_backgrounds WHERE user_id = ? AND game_category = ? AND file_hash IS NOT NULL',
            [req.user.id, gameCategory]
          )
        ).map((r) => r.file_hash)
      );

      const uploaded = [];
      const skippedDuplicates = [];

      for (const file of files) {
        const imageUrl = `/uploads/preview-backgrounds/${file.filename}`;
        let fileHash = null;
        try {
          const buf = fs.readFileSync(file.path);
          fileHash = crypto.createHash('sha256').update(buf).digest('hex');
        } catch {
          fileHash = null;
        }

        if (fileHash && existingHashes.has(fileHash)) {
          safeDeleteUpload(imageUrl);
          skippedDuplicates.push(file.originalname);
          continue;
        }

        if (fileHash) existingHashes.add(fileHash);

        const cleanLabel = String(file.originalname || 'Gameplay Preview')
          .replace(/\.[^/.]+$/, '')
          .trim()
          .slice(0, 120) || 'Gameplay Preview';

        const result = await execute(
          `INSERT INTO template_preview_backgrounds (user_id, game_category, label, image_url, file_hash)
           VALUES (?, ?, ?, ?, ?)`,
          [req.user.id, gameCategory, cleanLabel, imageUrl, fileHash]
        );

        uploaded.push({
          id: result.insertId,
          game_category: gameCategory,
          label: cleanLabel,
          image_url: imageUrl,
        });
      }

      let selectedKey = null;
      if (uploaded.length > 0 && parseBool(req.body?.auto_select, true)) {
        selectedKey = `custom_${uploaded[0].id}`;
        await execute('UPDATE users SET preview_bg_preference = ? WHERE id = ?', [
          selectedKey,
          req.user.id,
        ]);
      }

      const backgrounds = await query(
        `SELECT id, game_category, label, image_url, created_at
         FROM template_preview_backgrounds
         WHERE user_id = ?
         ORDER BY created_at DESC`,
        [req.user.id]
      );

      const userRow = await queryOne('SELECT preview_bg_preference FROM users WHERE id = ?', [req.user.id]);

      res.status(201).json({
        uploaded,
        skippedDuplicates,
        backgrounds,
        selectedKey: selectedKey || userRow?.preview_bg_preference || 'blank',
      });
    } catch (error) {
      cleanupUploadedFiles(req);
      logger.error('UPLOAD_PREVIEW_BACKGROUNDS_ERROR', { message: error.message });
      res.status(500).json({ error: 'Failed to upload preview backgrounds' });
    }
  },
  handleUploadError
);

router.patch('/preview-backgrounds/select', authenticateToken, requireOrganizerOrAdmin, async (req, res) => {
  try {
    const rawKey = String(req.body?.selectedKey || 'blank').trim().slice(0, 120);
    const builtinAllowed = new Set(['blank', 'builtin-ff', 'builtin-bgmi']);

    let finalKey = 'blank';
    if (builtinAllowed.has(rawKey)) {
      finalKey = rawKey;
    } else if (/^custom_\d+$/.test(rawKey)) {
      const bgId = parseInt(rawKey.replace('custom_', ''), 10);
      const owned = await queryOne(
        'SELECT id FROM template_preview_backgrounds WHERE id = ? AND user_id = ?',
        [bgId, req.user.id]
      );
      if (!owned) {
        return res.status(404).json({ error: 'Preview background not found' });
      }
      finalKey = rawKey;
    } else {
      return res.status(400).json({ error: 'Invalid preview background key' });
    }

    await execute('UPDATE users SET preview_bg_preference = ? WHERE id = ?', [finalKey, req.user.id]);
    res.json({ success: true, selectedKey: finalKey });
  } catch (error) {
    logger.error('SELECT_PREVIEW_BACKGROUND_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to save selected preview background' });
  }
});

router.delete('/preview-backgrounds/:bgId', authenticateToken, requireOrganizerOrAdmin, async (req, res) => {
  try {
    const bgId = toPositiveInt(req.params.bgId);
    if (!bgId) return res.status(400).json({ error: 'Invalid background ID' });

    const existing = await queryOne(
      'SELECT * FROM template_preview_backgrounds WHERE id = ? AND user_id = ?',
      [bgId, req.user.id]
    );
    if (!existing) {
      return res.status(404).json({ error: 'Preview background not found' });
    }

    await execute('DELETE FROM template_preview_backgrounds WHERE id = ? AND user_id = ?', [
      bgId,
      req.user.id,
    ]);
    safeDeleteUpload(existing.image_url);

    const remaining = await query(
      `SELECT id, game_category, label, image_url, created_at
       FROM template_preview_backgrounds
       WHERE user_id = ?
       ORDER BY created_at DESC`,
      [req.user.id]
    );

    const userRow = await queryOne('SELECT preview_bg_preference FROM users WHERE id = ?', [req.user.id]);
    let nextSelected = userRow?.preview_bg_preference || 'blank';
    if (nextSelected === `custom_${bgId}`) {
      nextSelected = remaining.length > 0 ? `custom_${remaining[0].id}` : 'blank';
      await execute('UPDATE users SET preview_bg_preference = ? WHERE id = ?', [
        nextSelected,
        req.user.id,
      ]);
    }

    res.json({
      success: true,
      backgrounds: remaining,
      selectedKey: nextSelected,
    });
  } catch (error) {
    logger.error('DELETE_PREVIEW_BACKGROUND_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to delete preview background' });
  }
});

// 2. GET /api/templates/:id
router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid template ID' });

    const ownerId = req.effectiveOrgOwnerId || req.user.id;
    const template = await queryOne(
      'SELECT * FROM templates WHERE id = ? AND user_id = ?',
      [id, ownerId]
    );

    if (!template) {
      return res.status(404).json({ error: 'Template not found' });
    }

    res.json({ template: formatTemplate(template) });
  } catch (error) {
    logger.error('GET_TEMPLATE_BY_ID_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to fetch template' });
  }
});

// 3. POST /api/templates
router.post(
  '/',
  authenticateToken,
  requireOrganizerOrAdmin,
  templateUploadFields,
  verifyUploadedImages,
  async (req, res) => {
    try {
      const {
        template_name,
        game_preset = 'Universal',
        leaderboard_position = 'top-right',
        top4_position = 'bottom-right',
        sponsor_position = 'top-left',
        org_watermark_position = 'top-left',
        show_rank = 'true',
        show_logo = 'true',
        show_alive_dots = 'true',
        show_kills = 'true',
        show_total_pts = 'true',
        max_leaderboard_teams = 16,
        accent_color = '#ffd000',
        bg_opacity = '0.90',
        existing_sponsor_logos = '[]',
        layout_geometry_json,
        extra_elements_json = '[]',
      } = req.body;

      if (!template_name || !String(template_name).trim()) {
        return res.status(400).json({ error: 'Template name is required' });
      }

      const trimmedName = String(template_name).trim().slice(0, 120);
      const validPreset = VALID_GAME_PRESETS.has(game_preset) ? game_preset : 'Universal';
      const validLbPos = VALID_LB_POS.has(leaderboard_position) ? leaderboard_position : 'top-right';
      const validTop4Pos = VALID_TOP4_POS.has(top4_position) ? top4_position : 'bottom-right';
      const validSponsorPos = VALID_SPONSOR_POS.has(sponsor_position) ? sponsor_position : 'top-left';
      const validOrgPos = VALID_ORG_POS.has(org_watermark_position) ? org_watermark_position : 'top-left';
      const maxTeams = Math.min(64, Math.max(1, parseInt(max_leaderboard_teams, 10) || 16));
      const parsedOpacity = parseFloat(bg_opacity);
      const safeOpacity = Number.isFinite(parsedOpacity) ? Math.min(1, Math.max(0, parsedOpacity)) : 0.9;
      const safeAccent = sanitizeHexColor(accent_color, '#ffd000');

      const sponsorLogos = sanitizeSponsorLogos(existing_sponsor_logos, req.files?.sponsor_logos);
      const layoutGeometry = safeJsonParse(layout_geometry_json, DEFAULT_LAYOUT_GEOMETRY);
      const extraElements = mergeExtraElements(extra_elements_json, req.files?.extra_images || []);

      const result = await execute(
        `INSERT INTO templates (
          user_id, template_name, game_preset, leaderboard_position, top4_position,
          sponsor_position, org_watermark_position, show_rank, show_logo, show_alive_dots,
          show_kills, show_total_pts, max_leaderboard_teams, accent_color, bg_opacity,
          sponsor_logos_json, layout_geometry_json, extra_elements_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          req.user.id,
          trimmedName,
          validPreset,
          validLbPos,
          validTop4Pos,
          validSponsorPos,
          validOrgPos,
          parseBool(show_rank, true),
          parseBool(show_logo, true),
          parseBool(show_alive_dots, true),
          parseBool(show_kills, true),
          parseBool(show_total_pts, true),
          maxTeams,
          safeAccent,
          safeOpacity,
          JSON.stringify(sponsorLogos),
          JSON.stringify(layoutGeometry),
          JSON.stringify(extraElements),
        ]
      );

      const newTemplate = await queryOne('SELECT * FROM templates WHERE id = ?', [result.insertId]);
      res.status(201).json({
        message: 'Template created successfully',
        template: formatTemplate(newTemplate),
      });
    } catch (error) {
      logger.error('CREATE_TEMPLATE_ERROR', { message: error.message });
      res.status(500).json({ error: 'Failed to create template' });
    }
  },
  handleUploadError
);

// 4. PUT /api/templates/:id
router.put(
  '/:id',
  authenticateToken,
  requireOrganizerOrAdmin,
  templateUploadFields,
  verifyUploadedImages,
  async (req, res) => {
    try {
      const id = toPositiveInt(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid template ID' });

      const existing = await queryOne(
        'SELECT * FROM templates WHERE id = ? AND user_id = ?',
        [id, req.user.id]
      );

      if (!existing) {
        return res.status(404).json({ error: 'Template not found' });
      }

      const {
        template_name = existing.template_name,
        game_preset = existing.game_preset,
        leaderboard_position = existing.leaderboard_position,
        top4_position = existing.top4_position,
        sponsor_position = existing.sponsor_position,
        org_watermark_position = existing.org_watermark_position,
        show_rank = existing.show_rank,
        show_logo = existing.show_logo,
        show_alive_dots = existing.show_alive_dots,
        show_kills = existing.show_kills,
        show_total_pts = existing.show_total_pts,
        max_leaderboard_teams = existing.max_leaderboard_teams,
        accent_color = existing.accent_color,
        bg_opacity = existing.bg_opacity,
        existing_sponsor_logos,
        layout_geometry_json,
        extra_elements_json,
      } = req.body;

      const trimmedName = String(template_name || existing.template_name).trim().slice(0, 120);
      if (!trimmedName) {
        return res.status(400).json({ error: 'Template name cannot be empty' });
      }

      const validPreset = VALID_GAME_PRESETS.has(game_preset) ? game_preset : existing.game_preset;
      const validLbPos = VALID_LB_POS.has(leaderboard_position) ? leaderboard_position : existing.leaderboard_position;
      const validTop4Pos = VALID_TOP4_POS.has(top4_position) ? top4_position : existing.top4_position;
      const validSponsorPos = VALID_SPONSOR_POS.has(sponsor_position) ? sponsor_position : existing.sponsor_position;
      const validOrgPos = VALID_ORG_POS.has(org_watermark_position) ? org_watermark_position : existing.org_watermark_position;
      const maxTeams = Math.min(64, Math.max(1, parseInt(max_leaderboard_teams, 10) || 16));
      const parsedOpacity = parseFloat(bg_opacity);
      const safeOpacity = Number.isFinite(parsedOpacity) ? Math.min(1, Math.max(0, parsedOpacity)) : 0.9;
      const safeAccent = sanitizeHexColor(accent_color, existing.accent_color || '#ffd000');

      const sponsorLogos = sanitizeSponsorLogos(
        existing_sponsor_logos !== undefined ? existing_sponsor_logos : existing.sponsor_logos_json,
        req.files?.sponsor_logos
      );

      const layoutGeometry =
        layout_geometry_json !== undefined
          ? safeJsonParse(layout_geometry_json, DEFAULT_LAYOUT_GEOMETRY)
          : safeJsonParse(existing.layout_geometry_json, DEFAULT_LAYOUT_GEOMETRY);

      const extraElements =
        extra_elements_json !== undefined
          ? mergeExtraElements(extra_elements_json, req.files?.extra_images || [])
          : safeJsonParse(existing.extra_elements_json, []);

      await execute(
        `UPDATE templates SET
          template_name = ?,
          game_preset = ?,
          leaderboard_position = ?,
          top4_position = ?,
          sponsor_position = ?,
          org_watermark_position = ?,
          show_rank = ?,
          show_logo = ?,
          show_alive_dots = ?,
          show_kills = ?,
          show_total_pts = ?,
          max_leaderboard_teams = ?,
          accent_color = ?,
          bg_opacity = ?,
          sponsor_logos_json = ?,
          layout_geometry_json = ?,
          extra_elements_json = ?
        WHERE id = ? AND user_id = ?`,
        [
          trimmedName,
          validPreset,
          validLbPos,
          validTop4Pos,
          validSponsorPos,
          validOrgPos,
          parseBool(show_rank, true),
          parseBool(show_logo, true),
          parseBool(show_alive_dots, true),
          parseBool(show_kills, true),
          parseBool(show_total_pts, true),
          maxTeams,
          safeAccent,
          safeOpacity,
          JSON.stringify(sponsorLogos),
          JSON.stringify(layoutGeometry),
          JSON.stringify(extraElements),
          id,
          req.user.id,
        ]
      );

      const updated = await queryOne('SELECT * FROM templates WHERE id = ?', [id]);
      res.json({
        message: 'Template updated successfully',
        template: formatTemplate(updated),
      });
    } catch (error) {
      logger.error('UPDATE_TEMPLATE_ERROR', { message: error.message });
      res.status(500).json({ error: 'Failed to update template' });
    }
  },
  handleUploadError
);

// 5. DELETE /api/templates/:id
router.delete('/:id', authenticateToken, requireOrganizerOrAdmin, async (req, res) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid template ID' });

    const existing = await queryOne(
      'SELECT sponsor_logos_json, extra_elements_json FROM templates WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );
    if (!existing) {
      return res.status(404).json({ error: 'Template not found' });
    }

    const result = await execute('DELETE FROM templates WHERE id = ? AND user_id = ?', [
      id,
      req.user.id,
    ]);

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Template not found' });
    }

    // Clean up orphaned local uploaded assets
    const sponsorLogos = safeJsonParse(existing.sponsor_logos_json, []);
    if (Array.isArray(sponsorLogos)) {
      sponsorLogos.forEach((url) => safeDeleteUpload(url));
    }
    const extraElems = safeJsonParse(existing.extra_elements_json, []);
    if (Array.isArray(extraElems)) {
      extraElems.forEach((el) => safeDeleteUpload(el?.url));
    }

    res.json({ success: true, message: 'Template deleted successfully' });
  } catch (error) {
    logger.error('DELETE_TEMPLATE_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to delete template' });
  }
});

export default router;
