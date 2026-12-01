import mysql from 'mysql2/promise';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '.env') });

let pool;

export async function getPool() {
  if (pool) return pool;

  const config = {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'broadcast_saas',
    charset: 'utf8mb4',
    waitForConnections: true,
    connectionLimit: parseInt(process.env.DB_POOL_LIMIT || '10', 10),
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
  };

  // Validate identifier strictly to avoid SQL injection via DB_NAME env misconfig
  if (!/^[a-zA-Z0-9_]+$/.test(config.database)) {
    throw new Error('Invalid DB_NAME format. Only alphanumeric characters and underscores are permitted.');
  }

  // First try connecting directly to target DB (required on cPanel/MilesWeb where CREATE DATABASE privilege is restricted)
  try {
    pool = mysql.createPool(config);
    await pool.query('SELECT 1');
  } catch (err) {
    if (pool) {
      await pool.end().catch(() => {});
      pool = null;
    }

    if (err.code === 'ER_BAD_DB_ERROR') {
      const tempPool = mysql.createPool({
        ...config,
        database: undefined,
      });
      try {
        await tempPool.query(
          `CREATE DATABASE IF NOT EXISTS \`${config.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
        );
        await tempPool.end();
        pool = mysql.createPool(config);
      } catch (createErr) {
        console.error('Error creating database:', createErr.message);
        throw createErr;
      }
    } else {
      console.error('Database connection error:', err.message);
      throw err;
    }
  }

  // Initialize schema
  await initializeSchema();

  return pool;
}

async function initializeSchema() {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schema = fs.readFileSync(schemaPath, 'utf8');

  // Split by semicolon and execute each statement
  const statements = schema.split(';').filter(s => s.trim() !== '');

  for (const statement of statements) {
    try {
      await pool.query(statement);
    } catch (error) {
      // Ignore "already exists" errors
      if (!error.message.includes('already exists') && !error.message.includes('Duplicate')) {
        console.error('Schema init error:', error.message, 'Statement:', statement.substring(0, 100));
      }
    }
  }

  // Ensure templates table has all Phase 2 columns and updated ENUMs
  await migrateTemplatesTable(pool);

  // Ensure users & access_requests tables have all enterprise security columns
  await migrateUsersTable(pool);

  // Ensure team_members table exists for multi-operator production crew
  await migrateTeamMembersTable(pool);

  // Auto-seed Super Admin if not already present
  await seedSuperAdmin(pool);

  console.log('Database schema initialized successfully');
}

async function migrateTemplatesTable(pool) {
  try {
    const [cols] = await pool.query('SHOW COLUMNS FROM templates');
    const colNames = cols.map(c => c.Field);

    if (!colNames.includes('game_preset')) {
      await pool.query("ALTER TABLE templates ADD COLUMN game_preset ENUM('BGMI', 'Free Fire', 'Universal') DEFAULT 'Universal' AFTER template_name");
    }
    if (!colNames.includes('org_watermark_position')) {
      await pool.query("ALTER TABLE templates ADD COLUMN org_watermark_position ENUM('top-left', 'top-right', 'bottom-right', 'hidden') DEFAULT 'top-left' AFTER sponsor_position");
    }
    if (!colNames.includes('max_leaderboard_teams')) {
      await pool.query("ALTER TABLE templates ADD COLUMN max_leaderboard_teams INT DEFAULT 16 AFTER show_total_pts");
    }
    if (!colNames.includes('updated_at')) {
      await pool.query("ALTER TABLE templates ADD COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at");
    }
    if (!colNames.includes('layout_geometry_json')) {
      await pool.query("ALTER TABLE templates ADD COLUMN layout_geometry_json TEXT AFTER sponsor_logos_json");
    }
    if (!colNames.includes('extra_elements_json')) {
      await pool.query("ALTER TABLE templates ADD COLUMN extra_elements_json TEXT AFTER layout_geometry_json");
    }

    const [tCols] = await pool.query('SHOW COLUMNS FROM tournaments');
    const tColNames = tCols.map(c => c.Field);
    if (!tColNames.includes('current_match_number')) {
      await pool.query("ALTER TABLE tournaments ADD COLUMN current_match_number INT NOT NULL DEFAULT 1 AFTER stream_key");
    }
    if (!tColNames.includes('current_map_name')) {
      await pool.query("ALTER TABLE tournaments ADD COLUMN current_map_name VARCHAR(80) DEFAULT 'Erangel' AFTER current_match_number");
    }
    if (!tColNames.includes('match_label')) {
      await pool.query("ALTER TABLE tournaments ADD COLUMN match_label VARCHAR(80) DEFAULT 'GAME 1' AFTER current_map_name");
    }
    if (!tColNames.includes('stage_label')) {
      await pool.query("ALTER TABLE tournaments ADD COLUMN stage_label VARCHAR(80) DEFAULT 'GRAND FINALS' AFTER match_label");
    }

    // Update enum definitions and sizes
    await pool.query("ALTER TABLE templates MODIFY COLUMN template_name VARCHAR(120) NOT NULL");
    await pool.query("ALTER TABLE templates MODIFY COLUMN game_preset ENUM('BGMI', 'Free Fire MAX', 'Free Fire', 'Universal') DEFAULT 'Universal'");
    await pool.query("UPDATE templates SET game_preset = 'Free Fire' WHERE game_preset = 'Free Fire MAX'");
    await pool.query("ALTER TABLE templates MODIFY COLUMN game_preset ENUM('BGMI', 'Free Fire', 'Universal') DEFAULT 'Universal'");
    await pool.query("ALTER TABLE tournaments MODIFY COLUMN game_name ENUM('BGMI', 'Free Fire MAX', 'Free Fire') NOT NULL");
    await pool.query("UPDATE tournaments SET game_name = 'Free Fire' WHERE game_name = 'Free Fire MAX'");
    await pool.query("ALTER TABLE tournaments MODIFY COLUMN game_name ENUM('BGMI', 'Free Fire') NOT NULL");
    await pool.query("ALTER TABLE templates MODIFY COLUMN leaderboard_position ENUM('top-right', 'top-left', 'bottom-left', 'hidden') DEFAULT 'top-right'");
    await pool.query("ALTER TABLE templates MODIFY COLUMN top4_position ENUM('bottom-right', 'top-left', 'top-center', 'hidden') DEFAULT 'bottom-right'");
    await pool.query("ALTER TABLE templates MODIFY COLUMN sponsor_position ENUM('top-left', 'top-right', 'bottom-center', 'hidden') DEFAULT 'top-left'");
    await pool.query("ALTER TABLE templates MODIFY COLUMN accent_color VARCHAR(20) DEFAULT '#00f0ff'");
    console.log('Templates table schema verified and migrated');
  } catch (err) {
    console.error('Templates migration notice:', err.message);
  }
}

async function migrateUsersTable(pool) {
  try {
    // 1. Ensure access_requests table exists
    await pool.query(`
      CREATE TABLE IF NOT EXISTS access_requests (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        mobile VARCHAR(20) NOT NULL,
        email VARCHAR(150) NOT NULL,
        org_name VARCHAR(120) DEFAULT '',
        status ENUM('pending', 'approved', 'rejected') DEFAULT 'pending',
        admin_notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 2. Migrate users table columns
    const [cols] = await pool.query('SHOW COLUMNS FROM users');
    const colNames = cols.map(c => c.Field);

    if (!colNames.includes('mobile')) {
      await pool.query("ALTER TABLE users ADD COLUMN mobile VARCHAR(20) NOT NULL DEFAULT '' AFTER email");
    }
    if (!colNames.includes('role')) {
      await pool.query("ALTER TABLE users ADD COLUMN role ENUM('organizer', 'super_admin') DEFAULT 'organizer' AFTER password_hash");
    }
    if (!colNames.includes('is_active')) {
      await pool.query("ALTER TABLE users ADD COLUMN is_active BOOLEAN DEFAULT TRUE AFTER role");
    }
    if (!colNames.includes('access_start_date')) {
      await pool.query("ALTER TABLE users ADD COLUMN access_start_date DATETIME NULL AFTER is_active");
    }
    if (!colNames.includes('access_expires_at')) {
      await pool.query("ALTER TABLE users ADD COLUMN access_expires_at DATETIME NULL AFTER access_start_date");
    }
    if (!colNames.includes('token_version')) {
      await pool.query("ALTER TABLE users ADD COLUMN token_version INT DEFAULT 1 AFTER access_expires_at");
    }
    if (!colNames.includes('reset_token_hash')) {
      await pool.query("ALTER TABLE users ADD COLUMN reset_token_hash VARCHAR(255) NULL AFTER token_version");
    }
    if (!colNames.includes('reset_token_expires')) {
      await pool.query("ALTER TABLE users ADD COLUMN reset_token_expires DATETIME NULL AFTER reset_token_hash");
    }

    // Default existing users with null access dates to active lifetime
    await pool.query(`
      UPDATE users 
      SET access_start_date = COALESCE(access_start_date, created_at, NOW()),
          access_expires_at = COALESCE(access_expires_at, '2099-12-31 23:59:59'),
          is_active = COALESCE(is_active, TRUE),
          token_version = COALESCE(token_version, 1)
      WHERE access_start_date IS NULL OR access_expires_at IS NULL
    `);

    // Ensure query-pattern indexes exist safely
    try {
      const [reqIdx] = await pool.query("SHOW INDEX FROM access_requests WHERE Key_name = 'idx_access_requests_status'");
      if (reqIdx.length === 0) {
        await pool.query('CREATE INDEX idx_access_requests_status ON access_requests(status, created_at)');
      }
      const [userIdx] = await pool.query("SHOW INDEX FROM users WHERE Key_name = 'idx_users_role_active'");
      if (userIdx.length === 0) {
        await pool.query('CREATE INDEX idx_users_role_active ON users(role, is_active)');
      }
    } catch {}

    console.log('Users & access_requests tables verified and migrated');
  } catch (err) {
    console.error('Users migration notice:', err.message);
  }
}

async function migrateTeamMembersTable(pool) {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS team_members (
        id INT AUTO_INCREMENT PRIMARY KEY,
        owner_user_id INT NOT NULL,
        name VARCHAR(100) NOT NULL,
        email VARCHAR(150) NOT NULL UNIQUE,
        password_hash VARCHAR(255) NOT NULL,
        can_update_kills BOOLEAN DEFAULT TRUE,
        can_manage_players BOOLEAN DEFAULT TRUE,
        can_manage_overlay BOOLEAN DEFAULT FALSE,
        is_active BOOLEAN DEFAULT TRUE,
        token_version INT DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    console.log('team_members table verified and migrated');
  } catch (err) {
    console.error('team_members migration notice:', err.message);
  }
}

async function seedSuperAdmin(pool) {
  try {
    const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const adminPassword = (process.env.ADMIN_PASSWORD || '').trim();

    // Never auto-seed weak fallback admin credentials if env vars are absent
    if (!adminEmail || !adminPassword) {
      if (process.env.NODE_ENV === 'production') {
        console.warn('[SECURITY NOTICE] ADMIN_EMAIL or ADMIN_PASSWORD not set; skipping super_admin auto-seed.');
      }
      return;
    }

    if (process.env.NODE_ENV === 'production' && (adminPassword === 'Admin@123456' || adminPassword.length < 10)) {
      throw new Error('FATAL SECURITY ERROR: Weak or default ADMIN_PASSWORD cannot be used in production.');
    }

    const [existingUser] = await pool.query(
      "SELECT id, role, password_hash FROM users WHERE email = ? LIMIT 1",
      [adminEmail]
    );

    const passwordHash = await bcrypt.hash(adminPassword, 12);

    if (existingUser.length > 0) {
      const matches = await bcrypt.compare(adminPassword, existingUser[0].password_hash);
      if (!matches || existingUser[0].role !== 'super_admin') {
        await pool.query(
          `UPDATE users 
           SET role = 'super_admin', 
               password_hash = ?, 
               is_active = TRUE, 
               access_start_date = NOW(), 
               access_expires_at = '2099-12-31 23:59:59' 
           WHERE id = ?`,
          [passwordHash, existingUser[0].id]
        );
        console.log(`Synchronized super_admin credentials for: ${adminEmail}`);
      }
    } else {
      await pool.query(
        `INSERT INTO users (name, email, mobile, password_hash, role, is_active, access_start_date, access_expires_at, token_version) 
         VALUES ('Super Admin', ?, '+1234567890', ?, 'super_admin', TRUE, NOW(), '2099-12-31 23:59:59', 1)`,
        [adminEmail, passwordHash]
      );
      console.log(`Seeded new super_admin account: ${adminEmail}`);
    }
  } catch (err) {
    console.error('Super admin seeding notice:', err.message);
    if (process.env.NODE_ENV === 'production' && err.message.includes('FATAL SECURITY ERROR')) {
      throw err;
    }
  }
}

export async function query(sql, params) {
  const pool = await getPool();
  const [rows] = await pool.execute(sql, params);
  return rows;
}

export async function queryOne(sql, params) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

export async function execute(sql, params) {
  const pool = await getPool();
  const [result] = await pool.execute(sql, params);
  return result;
}

/**
 * Executes a multi-statement database workflow atomically inside a transaction.
 */
export async function withTransaction(callback) {
  const pool = await getPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const tx = {
      query: async (sql, params) => {
        const [rows] = await conn.execute(sql, params);
        return rows;
      },
      queryOne: async (sql, params) => {
        const [rows] = await conn.execute(sql, params);
        return rows[0] || null;
      },
      execute: async (sql, params) => {
        const [result] = await conn.execute(sql, params);
        return result;
      },
    };
    const result = await callback(tx);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}