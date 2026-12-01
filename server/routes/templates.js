import express from 'express';
import { query, queryOne, execute } from '../db.js';
import { authenticateToken, requireOrganizerOrAdmin } from '../middleware/auth.js';
import {
  templateUploadFields,
  verifyUploadedImages,
  handleUploadError,
  safeDeleteUpload,
} from '../middleware/upload.js';
import { parseBool, toPositiveInt, sanitizeAssetUrl, sanitizeHexColor } from '../utils/security.js';
import { logger } from '../utils/logger.js';

const router = express.Router();

const VALID_GAME_PRESETS = new Set(['BGMI', 'Free Fire', 'Universal']);
const VALID_LB_POS = new Set(['top-right', 'top-left', 'bottom-left', 'hidden']);
const VALID_TOP4_POS = new Set(['bottom-right', 'top-left', 'top-center', 'hidden']);
const VALID_SPONSOR_POS = new Set(['top-left', 'top-right', 'bottom-center', 'hidden']);
const VALID_ORG_POS = new Set(['top-left', 'top-right', 'bottom-right', 'hidden']);

const DEFAULT_LAYOUT_GEOMETRY = {
  autoTop4Mode: true,
  leaderboard: { visible: true, x: 1542, y: 185, width: 350, scale: 1.0, rowSize: 'standard' },
  matchRibbon: { visible: true, x: 1660, y: 935, scale: 1.0 },
  top4Box: { visible: false, x: 960, y: 20, scale: 1.0 },
  tournamentPill: { visible: true, x: 28, y: 28, scale: 1.0 },
  telemetryBar: { visible: true, x: 1640, y: 24, scale: 1.0 },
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
    layout_geometry: safeJsonParse(template.layout_geometry_json, DEFAULT_LAYOUT_GEOMETRY),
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
