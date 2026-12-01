import express from 'express';
import { queryOne, execute } from '../db.js';
import { authenticateToken, requireOrganizerOrAdmin } from '../middleware/auth.js';
import { orgLogoUpload, verifyUploadedImages, handleUploadError, safeDeleteUpload } from '../middleware/upload.js';
import { sanitizeHttpUrl } from '../utils/security.js';
import { logger } from '../utils/logger.js';

const router = express.Router();

// Get organization profile
router.get('/', authenticateToken, async (req, res) => {
  try {
    const ownerId = req.effectiveOrgOwnerId || req.user.id;
    const org = await queryOne(
      'SELECT * FROM organizations WHERE user_id = ?',
      [ownerId]
    );
    res.json({ org: org || null });
  } catch (error) {
    logger.error('GET_ORG_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to fetch organization' });
  }
});

// Create or update organization profile (Organizers & Admins only)
const handleSaveOrg = async (req, res) => {
  try {
    const { org_name, tagline, description, youtube_url, instagram_url, discord_url } = req.body;

    if (!org_name || !String(org_name).trim()) {
      return res.status(400).json({ error: 'Organization name is required' });
    }

    const cleanName = String(org_name).trim().slice(0, 120);
    const cleanTagline = String(tagline || '').trim().slice(0, 200);
    const cleanDesc = String(description || '').trim().slice(0, 1000);
    const cleanYt = sanitizeHttpUrl(youtube_url, 255);
    const cleanInsta = sanitizeHttpUrl(instagram_url, 255);
    const cleanDiscord = sanitizeHttpUrl(discord_url, 255);

    const logoUrl = req.file ? `/uploads/org-logos/${req.file.filename}` : null;

    const existingOrg = await queryOne('SELECT id, logo_url FROM organizations WHERE user_id = ?', [req.user.id]);

    if (existingOrg) {
      let sql =
        'UPDATE organizations SET org_name = ?, tagline = ?, description = ?, youtube_url = ?, instagram_url = ?, discord_url = ?';
      const params = [cleanName, cleanTagline, cleanDesc, cleanYt, cleanInsta, cleanDiscord];

      if (logoUrl) {
        sql += ', logo_url = ?';
        params.push(logoUrl);
      }

      sql += ' WHERE user_id = ?';
      params.push(req.user.id);

      await execute(sql, params);

      if (logoUrl && existingOrg.logo_url) {
        safeDeleteUpload(existingOrg.logo_url);
      }
    } else {
      await execute(
        `INSERT INTO organizations (user_id, org_name, tagline, description, logo_url, youtube_url, instagram_url, discord_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [req.user.id, cleanName, cleanTagline, cleanDesc, logoUrl, cleanYt, cleanInsta, cleanDiscord]
      );
    }

    const org = await queryOne('SELECT * FROM organizations WHERE user_id = ?', [req.user.id]);
    res.json({ org });
  } catch (error) {
    logger.error('SAVE_ORG_ERROR', { message: error.message });
    res.status(500).json({ error: 'Failed to save organization profile' });
  }
};

router.post(
  '/',
  authenticateToken,
  requireOrganizerOrAdmin,
  orgLogoUpload.single('logo'),
  verifyUploadedImages,
  handleSaveOrg,
  handleUploadError
);
router.patch(
  '/',
  authenticateToken,
  requireOrganizerOrAdmin,
  orgLogoUpload.single('logo'),
  verifyUploadedImages,
  handleSaveOrg,
  handleUploadError
);

export default router;
