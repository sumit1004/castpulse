import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { createServer } from 'http';
import { Server } from 'socket.io';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

import authRoutes from './routes/auth.js';
import adminRoutes from './routes/admin.js';
import orgRoutes from './routes/org.js';
import templateRoutes from './routes/templates.js';
import tournamentRoutes from './routes/tournaments.js';
import overlayRoutes from './routes/overlay.js';
import publicRoutes from './routes/public.js';
import memberRoutes from './routes/members.js';
import { setupSocketHandlers } from './socket.js';
import { getPool } from './db.js';
import { apiLimiter } from './middleware/rateLimit.js';
import { getJwtSecret } from './utils/security.js';
import { logger } from './utils/logger.js';
import { verifySmtpConfiguration } from './utils/mailer.js';
import { getUploadsRoot } from './middleware/upload.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '.env') });

const isProd = process.env.NODE_ENV === 'production';

// Fail fast in production if JWT_SECRET is insecure or missing
getJwtSecret();

function buildAllowedOrigins() {
  const allowed = new Set();
  if (process.env.CLIENT_URL) {
    allowed.add(process.env.CLIENT_URL.trim().replace(/\/+$/, ''));
  }
  if (process.env.ALLOWED_ORIGINS) {
    process.env.ALLOWED_ORIGINS.split(',').forEach((o) => {
      const clean = o.trim().replace(/\/+$/, '');
      if (clean) allowed.add(clean);
    });
  }
  if (!isProd) {
    allowed.add('http://localhost:5173');
    allowed.add('http://127.0.0.1:5173');
    allowed.add('http://localhost:3001');
    allowed.add('http://127.0.0.1:3001');
  }
  return allowed;
}

const allowedOrigins = buildAllowedOrigins();

const corsOptions = {
  origin: (origin, callback) => {
    // Allow non-browser / OBS local tools (no Origin header)
    if (!origin) return callback(null, true);
    const normalized = origin.replace(/\/+$/, '');
    if (allowedOrigins.has(normalized)) {
      return callback(null, true);
    }
    if (!isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalized)) {
      return callback(null, true);
    }
    logger.security('CORS_BLOCKED_ORIGIN', { origin });
    return callback(new Error('Origin not allowed by CORS policy'), false);
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  credentials: true,
};

const app = express();
// Required on MilesWeb / cPanel Passenger / Apache / Nginx reverse proxies for accurate req.ip
app.set('trust proxy', 1);
app.disable('x-powered-by');

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: corsOptions,
  transports: ['polling', 'websocket'],
  allowEIO3: true,
});

// Build CSP directives tailored to CASTPULSE
const connectSources = ["'self'", 'ws:', 'wss:', 'https:'];
if (!isProd) {
  connectSources.push('http://localhost:3001', 'ws://localhost:3001');
}

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    crossOriginEmbedderPolicy: false,
    frameguard: { action: 'sameorigin' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts: isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:', ...(isProd ? [] : ['http://localhost:3001'])],
        connectSrc: connectSources,
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'self'"],
      },
    },
  })
);

app.use((req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  next();
});

// Middleware
app.use(cors(corsOptions));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// Static file serving for persistent uploads (dotfiles denied, cross-origin safe for OBS & browsers)
const uploadsRoot = getUploadsRoot();
if (!fs.existsSync(uploadsRoot)) {
  fs.mkdirSync(uploadsRoot, { recursive: true });
}
app.use(
  '/uploads',
  express.static(uploadsRoot, {
    dotfiles: 'deny',
    index: false,
    maxAge: isProd ? '7d' : 0,
    setHeaders: (res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', isProd ? 'public, max-age=604800' : 'no-cache');
    },
  })
);

// Private API No-Index Headers (applied to all /api endpoints including health)
app.use('/api', (req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
});

// Health check (intentionally before apiLimiter so uptime monitors never get 429)
app.get('/api/health', async (req, res) => {
  try {
    const pool = await getPool();
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'connected', timestamp: new Date().toISOString() });
  } catch {
    res.status(503).json({ status: 'degraded', db: 'disconnected', timestamp: new Date().toISOString() });
  }
});

// API Rate Limiter
app.use('/api', apiLimiter);

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/org', orgRoutes);
app.use('/api/templates', templateRoutes);
app.use('/api/tournaments', tournamentRoutes);
app.use('/api/overlay', overlayRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/members', memberRoutes);

// Optional Unified Production Client Serving (MilesWeb single-app Node.js deployment)
const clientDistDir = path.resolve(__dirname, '..', 'client', 'dist');
const clientIndexPath = path.join(clientDistDir, 'index.html');
const KNOWN_NOINDEX_PREFIXES = /^\/(login|request-access|register|forgot-password|reset-password|standings|overlay|dashboard|control|admin)(\/|$)/i;
const STATIC_ASSET_EXT_RE = /\.(png|jpe?g|webp|gif|svg|ico|css|js|mjs|map|json|xml|txt|woff2?|ttf|eot)$/i;

if (process.env.SERVE_CLIENT !== 'false' && fs.existsSync(clientIndexPath)) {
  app.use(
    express.static(clientDistDir, {
      dotfiles: 'deny',
      maxAge: isProd ? '30d' : 0,
      index: false,
    })
  );

  app.get('/obs-guide', (req, res) => {
    res.redirect(301, '/guides/obs-setup');
  });

  // Exclude /api, /uploads, /socket.io from frontend serving
  app.get(/^\/(?!api\/|uploads\/|socket\.io\/).*/, (req, res) => {
    const cleanPath = req.path === '/' ? '/' : req.path.replace(/\/+$/, '');

    // Never serve HTML for missing static assets
    if (STATIC_ASSET_EXT_RE.test(cleanPath)) {
      return res.status(404).type('text/plain').send('Not found');
    }

    // Serve pre-rendered HTML for indexable SEO routes
    if (cleanPath === '/') {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      return res.sendFile(clientIndexPath);
    }

    const prerenderedPath = path.join(clientDistDir, cleanPath.replace(/^\/+/, ''), 'index.html');
    if (fs.existsSync(prerenderedPath)) {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      return res.sendFile(prerenderedPath);
    }

    // Known app/private/utility routes get HTTP 200 + strict noindex
    if (KNOWN_NOINDEX_PREFIXES.test(cleanPath)) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      return res.sendFile(clientIndexPath);
    }

    // Unknown routes return proper HTTP 404 + noindex
    res.status(404);
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    return res.sendFile(clientIndexPath);
  });
}

// Setup Socket.io handlers
setupSocketHandlers(io);

// Error handling middleware (handles malformed JSON and avoids leaking internals)
app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return res.status(400).json({ error: 'Malformed JSON request payload' });
  }
  if (err?.message === 'Origin not allowed by CORS policy') {
    return res.status(403).json({ error: 'Cross-origin request rejected' });
  }
  logger.error('UNHANDLED_SERVER_ERROR', { path: req.originalUrl, message: err?.message });
  res.status(500).json({ error: 'Internal server error' });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

const PORT = process.env.PORT || 3001;

// Initialize database and start server
async function startServer() {
  try {
    await getPool();
    console.log('Database connected');

    httpServer.listen(PORT, '0.0.0.0', () => {
      console.log(`Server running on port ${PORT} (${isProd ? 'production' : 'development'})`);
      console.log('WebSocket server ready');
      verifySmtpConfiguration()
        .then((smtpRes) => {
          if (smtpRes.ok) {
            console.log(`SMTP ready (${smtpRes.host}:${smtpRes.port}, from=${smtpRes.from})`);
          } else {
            console.warn(`[SMTP WARNING] ${smtpRes.errorType}: ${smtpRes.message}`);
          }
        })
        .catch(() => {});
    });
  } catch (error) {
    console.error('Failed to start server:', error.message);
    process.exit(1);
  }
}

startServer();

export { io };
