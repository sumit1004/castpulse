/**
 * Unified Media and Static Asset URL Resolver for CASTPULSE
 * Safely resolves relative paths, absolute uploads, blob/data URLs, and safe http/https URLs.
 */
import { API_ORIGIN } from './config';

export function getMediaUrl(url) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';

  // Block unsafe javascript:/vbscript: schemes
  if (/^(javascript|vbscript):/i.test(trimmed)) {
    return '';
  }

  // Already a full external or local client-generated preview URL
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('data:image/')
  ) {
    return trimmed;
  }

  // Prepend backend origin if relative path
  const separator = trimmed.startsWith('/') ? '' : '/';
  return `${API_ORIGIN}${separator}${trimmed}`;
}

export const resolveAssetUrl = getMediaUrl;
export default getMediaUrl;
