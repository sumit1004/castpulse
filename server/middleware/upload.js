import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { logger } from '../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_UPLOADS_ROOT = path.resolve(__dirname, '..', 'uploads');

export function getUploadsRoot() {
  const configured = (process.env.UPLOAD_DIR || '').trim();
  if (!configured) return DEFAULT_UPLOADS_ROOT;
  return path.isAbsolute(configured)
    ? path.resolve(configured)
    : path.resolve(__dirname, '..', configured);
}

const UPLOADS_ROOT = getUploadsRoot();
const ALLOWED_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_UPLOAD_BYTES = parseInt(process.env.MAX_FILE_SIZE || '', 10) || 3 * 1024 * 1024; // 3MB default

function ensureUploadDir(subfolder) {
  const targetDir = path.join(UPLOADS_ROOT, subfolder);
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }
  return targetDir;
}

function createStorage(subfolder, filePrefix = 'img-') {
  ensureUploadDir(subfolder);

  return multer.diskStorage({
    destination: (req, file, cb) => {
      cb(null, ensureUploadDir(subfolder));
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      if (!ALLOWED_EXTENSIONS.has(ext)) {
        return cb(new Error('Invalid file extension. Only PNG, JPG, JPEG, and WEBP are permitted.'));
      }
      const safeName = `${filePrefix}${crypto.randomUUID()}${ext}`;
      cb(null, safeName);
    },
  });
}

function imageFileFilter(req, file, cb) {
  const ext = path.extname(file.originalname).toLowerCase();
  const mime = (file.mimetype || '').toLowerCase();

  // Reject any dangerous, script, HTML, or SVG extensions anywhere in filename (double extension defense)
  if (/\.(svg|html|htm|js|mjs|cjs|php\d*|phtml|phar|sh|exe|bat|cmd|py|pl|cgi|asp|aspx|jsp)/i.test(file.originalname)) {
    return cb(new Error('Script and SVG uploads are strictly prohibited for security.'));
  }

  if (ALLOWED_EXTENSIONS.has(ext) && ALLOWED_MIME_TYPES.has(mime)) {
    cb(null, true);
  } else {
    cb(new Error('Invalid image format. Allowed formats: PNG, JPG, JPEG, WEBP.'));
  }
}

export function createUploader(subfolder, filePrefix = 'img-', maxFiles = 1) {
  return multer({
    storage: createStorage(subfolder, filePrefix),
    limits: {
      fileSize: MAX_UPLOAD_BYTES,
      files: maxFiles,
    },
    fileFilter: imageFileFilter,
  });
}

// Unified template uploader handling both sponsor_logos and extra_images
ensureUploadDir('sponsor-logos');
ensureUploadDir('template_assets');

export const templateUploadFields = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const folder = file.fieldname === 'extra_images' ? 'template_assets' : 'sponsor-logos';
      cb(null, ensureUploadDir(folder));
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      if (!ALLOWED_EXTENSIONS.has(ext)) {
        return cb(new Error('Invalid file extension. Only PNG, JPG, JPEG, and WEBP are permitted.'));
      }
      const prefix = file.fieldname === 'extra_images' ? 'asset-' : 'sponsor-';
      cb(null, `${prefix}${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 10,
  },
  fileFilter: imageFileFilter,
}).fields([
  { name: 'sponsor_logos', maxCount: 5 },
  { name: 'extra_images', maxCount: 5 },
]);

export const orgLogoUpload = createUploader('org-logos', 'org-', 1);
export const teamLogoUpload = createUploader('team-logos', 'team-', 64);
export const sponsorLogoUpload = createUploader('sponsor-logos', 'sponsor-', 32);
export const templateAssetUpload = createUploader('template_assets', 'asset-', 32);

ensureUploadDir('team-logos');
ensureUploadDir('team-images');
ensureUploadDir('preview-backgrounds');

const MAX_PREVIEW_BG_BYTES = parseInt(process.env.MAX_PREVIEW_BG_SIZE || '', 10) || 8 * 1024 * 1024; // 8MB for 1080p gameplay screenshots

export const previewBgUpload = multer({
  storage: createStorage('preview-backgrounds', 'bg-'),
  limits: {
    fileSize: MAX_PREVIEW_BG_BYTES,
    files: 20,
  },
  fileFilter: imageFileFilter,
}).array('backgrounds', 20);

export const tournamentAssetsUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const isTeamImage = /team_image/i.test(file.fieldname || '');
      cb(null, ensureUploadDir(isTeamImage ? 'team-images' : 'team-logos'));
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      if (!ALLOWED_EXTENSIONS.has(ext)) {
        return cb(new Error('Invalid file extension. Only PNG, JPG, JPEG, and WEBP are permitted.'));
      }
      const prefix = /team_image/i.test(file.fieldname || '') ? 'teamimg-' : 'team-';
      cb(null, `${prefix}${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 128,
  },
  fileFilter: imageFileFilter,
}).any();

/**
 * Checks binary magic bytes (file signature) for PNG, JPEG, or WEBP.
 */
function hasValidImageSignature(filePath, ext) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, buf, 0, 16, 0);
    if (bytesRead < 4) return false;

    if (ext === '.png') {
      // PNG: 89 50 4E 47 0D 0A 1A 0A
      return (
        bytesRead >= 8 &&
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47 &&
        buf[4] === 0x0d &&
        buf[5] === 0x0a &&
        buf[6] === 0x1a &&
        buf[7] === 0x0a
      );
    }

    if (ext === '.jpg' || ext === '.jpeg') {
      // JPEG: FF D8 FF
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    }

    if (ext === '.webp') {
      // WEBP: "RIFF" (52 49 46 46) .... "WEBP" (57 45 42 50)
      return (
        bytesRead >= 12 &&
        buf[0] === 0x52 &&
        buf[1] === 0x49 &&
        buf[2] === 0x46 &&
        buf[3] === 0x46 &&
        buf[8] === 0x57 &&
        buf[9] === 0x45 &&
        buf[10] === 0x42 &&
        buf[11] === 0x50
      );
    }

    return false;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
  }
}

function collectUploadedFiles(req) {
  const files = [];
  if (req.file) files.push(req.file);
  if (Array.isArray(req.files)) {
    files.push(...req.files);
  } else if (req.files && typeof req.files === 'object') {
    for (const arr of Object.values(req.files)) {
      if (Array.isArray(arr)) files.push(...arr);
    }
  }
  return files;
}

export function cleanupUploadedFiles(req) {
  const files = collectUploadedFiles(req);
  for (const f of files) {
    if (f?.path) {
      try {
        fs.unlinkSync(f.path);
      } catch {}
    }
  }
}

/**
 * Post-Multer middleware enforcing real magic-byte binary image verification.
 * Deletes spoofed/malicious files immediately and rejects with 400.
 */
export function verifyUploadedImages(req, res, next) {
  const files = collectUploadedFiles(req);
  if (files.length === 0) return next();

  for (const file of files) {
    const ext = path.extname(file.filename || file.originalname).toLowerCase();
    if (!hasValidImageSignature(file.path, ext)) {
      cleanupUploadedFiles(req);
      logger.security('UPLOAD_REJECTED_MAGIC_BYTES', {
        userId: req.user?.id || null,
        ip: req.ip,
        filename: file.originalname,
        mimetype: file.mimetype,
      });
      return res.status(400).json({
        code: 'INVALID_FILE_SIGNATURE',
        error: 'Uploaded file content does not match a valid PNG, JPEG, or WEBP image signature.',
      });
    }
  }

  return next();
}

/**
 * Standardized Multer/Upload Error Handler
 */
export function handleUploadError(err, req, res, next) {
  if (!err) return next();
  cleanupUploadedFiles(req);

  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({
        code: 'FILE_TOO_LARGE',
        error: `Image exceeds the maximum allowed size (${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))}MB).`,
      });
    }
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({
        code: 'UPLOAD_LIMIT_EXCEEDED',
        error: 'Too many files or invalid upload field name.',
      });
    }
    return res.status(400).json({ code: 'UPLOAD_ERROR', error: 'File upload rejected.' });
  }

  logger.security('UPLOAD_REJECTED', {
    userId: req.user?.id || null,
    ip: req.ip,
    reason: err.message,
  });

  return res.status(400).json({
    code: 'INVALID_UPLOAD',
    error: err.message || 'Invalid uploaded file.',
  });
}

/**
 * Safely deletes a previously stored local /uploads/... file without path traversal risk.
 */
export function safeDeleteUpload(relUrl) {
  if (!relUrl || typeof relUrl !== 'string') return false;
  if (!relUrl.startsWith('/uploads/')) return false;

  const uploadsRoot = getUploadsRoot();
  const relativeSub = relUrl.replace(/^\/uploads\//, '').replace(/\//g, path.sep);
  const resolved = path.resolve(uploadsRoot, relativeSub);
  if (!resolved.startsWith(uploadsRoot + path.sep)) {
    return false;
  }
  if (path.basename(resolved).startsWith('.')) {
    return false;
  }

  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
      return true;
    }
  } catch {}
  return false;
}
