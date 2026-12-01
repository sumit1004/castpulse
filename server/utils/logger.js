import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LOG_DIR = path.join(__dirname, '..', 'logs');
const SENSITIVE_KEYS = new Set([
  'password',
  'newpassword',
  'currentpassword',
  'password_hash',
  'token',
  'rawtoken',
  'tokenhash',
  'reset_token_hash',
  'reseturl',
  'authorization',
  'jwt_secret',
  'db_password',
  'resend_api_key',
  'admin_password',
  'secret',
]);

function redactValue(value, depth = 0) {
  if (depth > 5 || value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (value.startsWith('Bearer ')) return 'Bearer [REDACTED]';
    if (value.startsWith('re_') && value.length > 10) return 're_[REDACTED]';
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactValue(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

function writeLogLine(level, event, meta = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    event,
    ...redactValue(meta),
  };

  const serialized = JSON.stringify(entry);

  if (level === 'error') {
    console.error(serialized);
  } else if (level === 'warn') {
    console.warn(serialized);
  } else {
    console.log(serialized);
  }

  // Persist security/error events to rotating daily file when filesystem is writable
  if (level === 'security' || level === 'error') {
    try {
      if (!fs.existsSync(LOG_DIR)) {
        fs.mkdirSync(LOG_DIR, { recursive: true });
      }
      const dateStamp = entry.timestamp.slice(0, 10);
      const logFile = path.join(LOG_DIR, `security-${dateStamp}.log`);
      fs.appendFileSync(logFile, serialized + '\n', { encoding: 'utf8' });
    } catch {
      // Non-fatal if read-only container
    }
  }
}

export const logger = {
  info: (event, meta) => writeLogLine('info', event, meta),
  warn: (event, meta) => writeLogLine('warn', event, meta),
  error: (event, meta) => writeLogLine('error', event, meta),
  security: (event, meta) => writeLogLine('security', event, meta),
};

export default logger;
