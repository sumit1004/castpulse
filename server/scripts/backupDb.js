import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '../.env') });

const BACKUP_DIR = path.resolve(__dirname, '../backups');
const TABLES_IN_ORDER = [
  'users',
  'access_requests',
  'organizations',
  'templates',
  'tournaments',
  'match_teams',
  'match_results',
  'team_members',
];

function escapeSqlValue(conn, val) {
  if (val === null || val === undefined) return 'NULL';
  if (val instanceof Date) return conn.escape(val);
  if (typeof val === 'boolean') return val ? '1' : '0';
  return conn.escape(val);
}

async function createBackup() {
  if (!fs.existsSync(BACKUP_DIR)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
  }

  const dbName = process.env.DB_NAME || 'broadcast_saas';
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: dbName,
    multipleStatements: false,
  });

  try {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const outFile = path.join(BACKUP_DIR, `castpulse-backup-${timestamp}.sql`);

    const chunks = [];
    chunks.push('-- CASTPULSE MySQL Portable Backup');
    chunks.push(`-- Source Database: ${dbName}`);
    chunks.push(`-- Generated At: ${new Date().toISOString()}`);
    chunks.push('SET FOREIGN_KEY_CHECKS=0;\n');

    const rowCounts = {};

    for (const table of TABLES_IN_ORDER) {
      const [createRows] = await conn.query(`SHOW CREATE TABLE \`${table}\``);
      const createSql = createRows[0]['Create Table'];
      chunks.push(`DROP TABLE IF EXISTS \`${table}\`;`);
      chunks.push(`${createSql};\n`);

      const [rows] = await conn.query(`SELECT * FROM \`${table}\``);
      rowCounts[table] = rows.length;

      if (rows.length > 0) {
        const cols = Object.keys(rows[0]).map((c) => `\`${c}\``).join(', ');
        for (const row of rows) {
          const vals = Object.keys(row).map((k) => escapeSqlValue(conn, row[k])).join(', ');
          chunks.push(`INSERT INTO \`${table}\` (${cols}) VALUES (${vals});`);
        }
        chunks.push('');
      }
    }

    chunks.push('SET FOREIGN_KEY_CHECKS=1;\n');
    const fullSql = chunks.join('\n');
    fs.writeFileSync(outFile, fullSql, { encoding: 'utf8' });

    const sha256 = crypto.createHash('sha256').update(fullSql).digest('hex');
    fs.writeFileSync(`${outFile}.sha256`, `${sha256}  ${path.basename(outFile)}\n`, { encoding: 'utf8' });

    console.log(JSON.stringify({ status: 'backup_complete', file: outFile, sha256, rowCounts }, null, 2));
  } finally {
    await conn.end();
  }
}

async function restoreBackup(sqlFilePath, targetDb) {
  const absPath = path.resolve(sqlFilePath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`Backup file not found: ${absPath}`);
  }
  if (!/^[a-zA-Z0-9_]+$/.test(targetDb)) {
    throw new Error(`Invalid target database name: ${targetDb}`);
  }

  // Verify checksum if .sha256 sidecar exists
  const shaPath = `${absPath}.sha256`;
  const sqlContent = fs.readFileSync(absPath, 'utf8');
  if (fs.existsSync(shaPath)) {
    const expected = fs.readFileSync(shaPath, 'utf8').trim().split(/\s+/)[0];
    const actual = crypto.createHash('sha256').update(sqlContent).digest('hex');
    if (expected !== actual) {
      throw new Error(`Checksum mismatch! Expected ${expected}, got ${actual}`);
    }
  }

  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true,
  });

  try {
    await conn.query(
      `CREATE DATABASE IF NOT EXISTS \`${targetDb}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
    await conn.query(`USE \`${targetDb}\``);
    await conn.query(sqlContent);

    const restoredCounts = {};
    for (const table of TABLES_IN_ORDER) {
      const [cnt] = await conn.query(`SELECT COUNT(*) AS cnt FROM \`${table}\``);
      restoredCounts[table] = Number(cnt[0]?.cnt || 0);
    }

    console.log(JSON.stringify({ status: 'restore_complete', targetDb, restoredCounts }, null, 2));
  } finally {
    await conn.end();
  }
}

const args = process.argv.slice(2);
const restoreIdx = args.indexOf('--restore');
if (restoreIdx !== -1 && args[restoreIdx + 1]) {
  const targetIdx = args.indexOf('--target-db');
  const targetDb = targetIdx !== -1 && args[targetIdx + 1] ? args[targetIdx + 1] : process.env.DB_NAME || 'broadcast_saas';
  restoreBackup(args[restoreIdx + 1], targetDb).catch((err) => {
    console.error('Restore failed:', err.message);
    process.exit(1);
  });
} else {
  createBackup().catch((err) => {
    console.error('Backup failed:', err.message);
    process.exit(1);
  });
}
