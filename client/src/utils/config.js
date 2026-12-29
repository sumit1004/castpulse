// Runtime Environment Configuration for CASTPULSE Frontend
// Uses same-origin in production (and when Vite proxies /api, /uploads, /socket.io in dev).

const isDev = import.meta.env.DEV;
const hasWindow = typeof window !== 'undefined';
const origin = hasWindow ? window.location.origin : '';
const isLocalDevHost =
  hasWindow &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

export const API_URL =
  import.meta.env.VITE_API_URL ||
  (isDev && isLocalDevHost ? 'http://localhost:3001/api' : `${origin}/api`);

export const SOCKET_URL =
  import.meta.env.VITE_SOCKET_URL ||
  (isDev && isLocalDevHost ? 'http://localhost:3001' : origin);

export const API_ORIGIN = API_URL.replace(/\/api\/?$/, '');
