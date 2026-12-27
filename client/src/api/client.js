import axios from 'axios';
import { API_URL } from '../utils/config';

export const api = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: false,
});

// Public auth endpoints that must NEVER send an Authorization header
const PUBLIC_AUTH_ROUTES = [
  '/auth/login',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/auth/request-access',
];

api.interceptors.request.use((config) => {
  const isPublicAuth = PUBLIC_AUTH_ROUTES.some((route) => config.url && config.url.includes(route));
  const token = localStorage.getItem('token');

  // Only attach Bearer token for protected routes
  if (token && !isPublicAuth) {
    config.headers.Authorization = `Bearer ${token}`;
  } else if (isPublicAuth && config.headers) {
    delete config.headers.Authorization;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const code = error.response?.data?.code;

    // Clean up stale or invalid tokens on 401 Unauthorized or 403 Forbidden
    if (
      status === 401 ||
      status === 403 ||
      code === 'ACCESS_EXPIRED' ||
      code === 'ACCOUNT_DEACTIVATED' ||
      code === 'TOKEN_REVOKED' ||
      code === 'INVALID_TOKEN' ||
      code === 'TOKEN_EXPIRED'
    ) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');

      const publicPaths = ['/login', '/request-access', '/forgot-password', '/reset-password', '/standings', '/overlay'];
      const isPublic = publicPaths.some((p) => window.location.pathname.startsWith(p));
      if (!isPublic && window.location.pathname !== '/') {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export const authApi = {
  requestAccess: (data) => api.post('/auth/request-access', data),
  login: (data) => api.post('/auth/login', data),
  me: () => api.get('/auth/me'),
  forgotPassword: (data) => api.post('/auth/forgot-password', data),
  resetPassword: (data) => api.post('/auth/reset-password', data),
  changePassword: (data) => api.put('/auth/change-password', data),
};

export const adminApi = {
  getMetrics: () => api.get('/admin/metrics'),
  getRequests: () => api.get('/admin/requests'),
  grantAccess: (data) => api.post('/admin/grant-access', data),
  rejectRequest: (id, notes) => api.post(`/admin/requests/${id}/reject`, { notes }),
  getUsers: () => api.get('/admin/users'),
  revokeUser: (id) => api.post(`/admin/users/${id}/revoke`),
  extendUser: (id, data) => api.post(`/admin/users/${id}/extend`, data),
};

export const orgApi = {
  get: () => api.get('/org'),
  create: (formData) => api.post('/org', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  update: (formData) => api.patch('/org', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
};

export const templatesApi = {
  list: () => api.get('/templates'),
  get: (id) => api.get(`/templates/${id}`),
  create: (formData) => api.post('/templates', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  update: (id, formData) => api.put(`/templates/${id}`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  delete: (id) => api.delete(`/templates/${id}`),
  listPreviewBackgrounds: () => api.get('/templates/preview-backgrounds'),
  uploadPreviewBackgrounds: (formData, config = {}) =>
    api.post('/templates/preview-backgrounds', formData, {
      ...config,
      headers: { 'Content-Type': 'multipart/form-data', ...(config.headers || {}) },
    }),
  selectPreviewBackground: (selectedKey) =>
    api.patch('/templates/preview-backgrounds/select', { selectedKey }),
  deletePreviewBackground: (bgId) => api.delete(`/templates/preview-backgrounds/${bgId}`),
};

export const tournamentsApi = {
  list: () => api.get('/tournaments'),
  get: (id) => api.get(`/tournaments/${id}`),
  create: (formData, config = {}) => api.post('/tournaments', formData, {
    ...config,
    headers: { 'Content-Type': 'multipart/form-data', ...(config.headers || {}) },
  }),
  update: (id, formData, config = {}) => api.put(`/tournaments/${id}`, formData, {
    ...config,
    headers: { 'Content-Type': 'multipart/form-data', ...(config.headers || {}) },
  }),
  delete: (id) => api.delete(`/tournaments/${id}`),
  getControlData: (id) => api.get(`/tournaments/${id}/control`),
  nextMatch: (id, data) => api.post(`/tournaments/${id}/next-match`, data),
  getMatchResults: (id, matchNumber) => api.get(`/tournaments/${id}/match-results/${matchNumber}`),
  updateMatchResults: (id, matchNumber, data) => api.put(`/tournaments/${id}/match-results/${matchNumber}`, data),
  resetPoints: (id) => api.post(`/tournaments/${id}/reset-points`),
  reopen: (id) => api.post(`/tournaments/${id}/reopen`),
  toggleVictoryAnimation: (id, enabled) => api.patch(`/tournaments/${id}/victory-animation`, { enabled }),
  toggleKillLeader: (id, enabled) => api.patch(`/tournaments/${id}/kill-leader`, { enabled }),
  toggleMapIntro: (id, enabled) => api.patch(`/tournaments/${id}/map-intro`, { enabled }),
  toggleWinnerStats: (id, enabled) => api.patch(`/tournaments/${id}/winner-stats`, { enabled }),
  toggleTeamElimAnim: (id, enabled) => api.patch(`/tournaments/${id}/team-elim-anim`, { enabled }),
  getMapCatalog: () => api.get('/tournaments/maps/catalog'),
  togglePrediction: (id, enabled) => api.patch(`/tournaments/${id}/prediction`, { enabled }),
  toggleRespawn: (id, enabled) => api.patch(`/tournaments/${id}/respawn`, { enabled }),
  getPredictionStatus: (id) => api.get(`/tournaments/${id}/prediction/status`),
  trainPredictionModel: (id) => api.post(`/tournaments/${id}/prediction/train`),
  getHub: (id) => api.get(`/tournaments/${id}/hub`),
};

export const membersApi = {
  list: () => api.get('/members'),
  create: (data) => api.post('/members', data),
  update: (id, data) => api.put(`/members/${id}`, data),
  delete: (id) => api.delete(`/members/${id}`),
};

export const overlayApi = {
  get: (streamKey) => api.get(`/overlay/${streamKey}`),
};

export const publicApi = {
  getStandings: (streamKey) => api.get(`/public/standings/${streamKey}`),
};

export default api;