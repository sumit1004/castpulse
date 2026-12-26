import crypto from 'crypto';

export const JWT_ISSUER = 'castpulse-api';
export const JWT_AUDIENCE = 'castpulse-studio';

const INSECURE_DEFAULTS = new Set([
  'default-secret',
  'your-super-secret-jwt-key-change-in-production',
  'broadcast_saas_super_secret_jwt_key_change_in_prod',
  'replace_with_strong_random_jwt_secret_key',
  'changeme',
  'secret',
]);

let cachedDevSecret = null;

/**
 * Returns the validated JWT signing secret.
 * In production, enforces a strong non-default secret (>= 32 chars).
 */
export function getJwtSecret() {
  const envSecret = (process.env.JWT_SECRET || '').trim();
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd) {
    if (!envSecret || envSecret.length < 32 || INSECURE_DEFAULTS.has(envSecret)) {
      throw new Error(
        'FATAL SECURITY ERROR: JWT_SECRET must be configured in production with a strong random secret of at least 32 characters.'
      );
    }
    return envSecret;
  }

  if (envSecret && !INSECURE_DEFAULTS.has(envSecret)) {
    return envSecret;
  }

  if (!cachedDevSecret) {
    // Ephemeral process secret if developer forgot .env, never hardcoded literal in source
    cachedDevSecret = envSecret || crypto.randomBytes(32).toString('hex');
  }
  return cachedDevSecret;
}

/**
 * Safely parses boolean inputs (prevents Boolean("false") === true pitfall).
 */
export function parseBool(val, defaultVal = false) {
  if (val === undefined || val === null) return defaultVal;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val === 1;
  if (typeof val === 'string') {
    const clean = val.trim().toLowerCase();
    if (clean === 'true' || clean === '1' || clean === 'yes') return true;
    if (clean === 'false' || clean === '0' || clean === 'no') return false;
  }
  return defaultVal;
}

/**
 * Parses and validates positive integers (e.g. route :id params).
 */
export function toPositiveInt(val) {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

/**
 * Escapes HTML special characters to prevent HTML injection in emails.
 */
export function escapeHtml(str) {
  if (str === undefined || str === null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Validates URLs stored in DB for links (http/https only, blocks javascript:/data:).
 */
export function sanitizeHttpUrl(url, maxLen = 255) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim().slice(0, maxLen);
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString().slice(0, maxLen);
    }
  } catch {
    return '';
  }
  return '';
}

/**
 * Validates uploaded asset/logo URLs stored in template JSON (relative /uploads/... or https:// only).
 */
export function sanitizeAssetUrl(url) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/uploads/') && !trimmed.includes('..') && !trimmed.includes('\\')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || (process.env.NODE_ENV !== 'production' && parsed.protocol === 'http:')) {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

/**
 * Validates hex color codes cleanly.
 */
export function sanitizeHexColor(val, fallback = '#ffd000') {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(trimmed) ? trimmed : fallback;
}
