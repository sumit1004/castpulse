import rateLimit from 'express-rate-limit';

// Strict limiter for login and password reset
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 20 : 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    code: 'RATE_LIMITED',
    error: 'Too many authentication attempts. Please try again after 15 minutes.',
  },
});

// Limiter for public Access Requests (max 3 requests per 60 minutes per IP)
export const requestAccessLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 3 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    code: 'RATE_LIMITED',
    error: 'Too many access requests from this IP. Please try again in an hour or contact support directly.',
  },
});

// General API limiter to mitigate automated abuse / scraping
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 600 : 2000,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    code: 'RATE_LIMITED',
    error: 'Too many API requests. Please slow down and try again shortly.',
  },
});
