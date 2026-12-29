/**
 * Unified Media and Static Asset URL Resolver for CASTPULSE
 * Resolves relative /uploads/... paths, normalizes legacy localhost URLs,
 * rejects unsafe schemes/Windows paths, and avoids leaking browser-local blob URLs.
 */
import { API_ORIGIN } from './config';

function getMediaBase() {
  if (typeof window !== 'undefined') {
    const explicitApi = import.meta.env.VITE_API_URL;
    if (explicitApi && API_ORIGIN && API_ORIGIN !== window.location.origin) {
      return API_ORIGIN;
    }
    // Same-origin (or Vite dev proxy /uploads -> backend): relative root works on every host & OBS!
    return '';
  }
  return API_ORIGIN || '';
}

export function getMediaUrl(url, { allowBlob = true } = {}) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';

  // Block unsafe scripts & local filesystem paths
  if (/^(javascript|vbscript|file):/i.test(trimmed) || /^[a-zA-Z]:\\/.test(trimmed)) {
    return '';
  }

  if (trimmed.startsWith('blob:')) {
    return allowBlob ? trimmed : '';
  }

  if (trimmed.startsWith('data:image/')) {
    return trimmed;
  }

  // Normalize any legacy stored localhost / 127.0.0.1 upload URLs to the active media base
  const localUploadMatch = trimmed.match(/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(\/uploads\/.+)$/i);
  if (localUploadMatch) {
    return `${getMediaBase()}${localUploadMatch[1]}`;
  }

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }

  const normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  if (normalizedPath.startsWith('/uploads/')) {
    return `${getMediaBase()}${normalizedPath}`;
  }

  // Public static assets (e.g. /map/bgmi/erangel.webp) always resolve from current frontend origin
  return normalizedPath;
}

export const resolveAssetUrl = getMediaUrl;
export default getMediaUrl;
