// Runtime Environment Configuration for CASTPULSE Frontend
// Automatically uses same-origin in production unless explicit VITE_API_URL / VITE_SOCKET_URL is set.

const isDev = import.meta.env.DEV;
const origin = typeof window !== 'undefined' ? window.location.origin : '';

export const API_URL =
  import.meta.env.VITE_API_URL ||
  (isDev ? 'http://localhost:3001/api' : `${origin}/api`);

export const SOCKET_URL =
  import.meta.env.VITE_SOCKET_URL ||
  (isDev ? 'http://localhost:3001' : origin);

export const API_ORIGIN = API_URL.replace(/\/api\/?$/, '');
