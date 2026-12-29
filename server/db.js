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

  // Ensure CastPulse V2 columns (Champion Rush, team images, victory toggle) exist safely
  await migrateV2Features(pool);

  // Ensure CastPulse V2.2 preview backgrounds table & user preference exist safely
  await migrateV22Features(pool);

  // Ensure CastPulse live prediction & knocked-player tracking columns/tables exist safely
  await migrateV24Features(pool);

  // Ensure CastPulse V2.5 authoritative 3-state player lifecycle columns & event table exist safely
  await migrateV25PlayerLifecycle(pool);

  // Ensure CastPulse dynamic New Kill Leader tracking table & tournament toggle exist safely
  await migrateV30KillLeader(pool);

  // Ensure CastPulse Cinematic Match Presentation columns exist safely
  await migrateV31MatchPresentation(pool);

  // Ensure ScarFall game support ENUMs exist safely without altering existing rows
  await migrateScarFallGame(pool);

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

export async function migrateV2Features(targetPool = pool) {
  try {
    const [tCols] = await targetPool.query('SHOW COLUMNS FROM tournaments');
    const tColNames = tCols.map((c) => c.Field);

    if (!tColNames.includes('champion_rush_enabled')) {
      await targetPool.query(
        'ALTER TABLE tournaments ADD COLUMN champion_rush_enabled BOOLEAN NOT NULL DEFAULT FALSE AFTER status'
      );
    }
    if (!tColNames.includes('champion_rush_target')) {
      await targetPool.query(
        'ALTER TABLE tournaments ADD COLUMN champion_rush_target INT NULL AFTER champion_rush_enabled'
      );
    }
    if (!tColNames.includes('victory_animation_enabled')) {
      await targetPool.query(
        'ALTER TABLE tournaments ADD COLUMN victory_animation_enabled BOOLEAN NOT NULL DEFAULT TRUE AFTER champion_rush_target'
      );
    }
    if (!tColNames.includes('champion_team_id')) {
      await targetPool.query(
        'ALTER TABLE tournaments ADD COLUMN champion_team_id INT NULL AFTER victory_animation_enabled'
      );
    }
    if (!tColNames.includes('champion_match_number')) {
      await targetPool.query(
        'ALTER TABLE tournaments ADD COLUMN champion_match_number INT NULL AFTER champion_team_id'
      );
    }
    if (!tColNames.includes('completed_at')) {
      await targetPool.query(
        'ALTER TABLE tournaments ADD COLUMN completed_at DATETIME NULL AFTER champion_match_number'
      );
    }

    const [mtCols] = await targetPool.query('SHOW COLUMNS FROM match_teams');
    const mtColNames = mtCols.map((c) => c.Field);

    if (!mtColNames.includes('team_image_url')) {
      await targetPool.query(
        'ALTER TABLE match_teams ADD COLUMN team_image_url VARCHAR(500) NULL AFTER team_logo_url'
      );
    }
    if (!mtColNames.includes('champion_rush_qualified')) {
      await targetPool.query(
        'ALTER TABLE match_teams ADD COLUMN champion_rush_qualified BOOLEAN NOT NULL DEFAULT FALSE AFTER p4_alive'
      );
    }
    if (!mtColNames.includes('champion_rush_match')) {
      await targetPool.query(
        'ALTER TABLE match_teams ADD COLUMN champion_rush_match INT NULL AFTER champion_rush_qualified'
      );
    }
    if (!mtColNames.includes('champion_rush_qualified_at')) {
      await targetPool.query(
        'ALTER TABLE match_teams ADD COLUMN champion_rush_qualified_at DATETIME NULL AFTER champion_rush_match'
      );
    }

    try {
      const [champIdx] = await targetPool.query(
        "SHOW INDEX FROM tournaments WHERE Key_name = 'idx_tournaments_champion'"
      );
      if (champIdx.length === 0) {
        await targetPool.query('CREATE INDEX idx_tournaments_champion ON tournaments(champion_team_id)');
      }
      const [mrIdx] = await targetPool.query(
        "SHOW INDEX FROM match_results WHERE Key_name = 'idx_match_results_tourney_match'"
      );
      if (mrIdx.length === 0) {
        await targetPool.query(
          'CREATE INDEX idx_match_results_tourney_match ON match_results(tournament_id, match_number)'
        );
      }
    } catch {}

    console.log('CastPulse V2 schema verified and migrated');
  } catch (err) {
    console.error('CastPulse V2 migration notice:', err.message);
  }
}

export async function migrateV22Features(targetPool = pool) {
  try {
    const [uCols] = await targetPool.query('SHOW COLUMNS FROM users');
    const uColNames = uCols.map((c) => c.Field);
    if (!uColNames.includes('preview_bg_preference')) {
      await targetPool.query(
        'ALTER TABLE users ADD COLUMN preview_bg_preference VARCHAR(120) NULL AFTER reset_token_expires'
      );
    }

    await targetPool.query(`
      CREATE TABLE IF NOT EXISTS template_preview_backgrounds (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        game_category ENUM('Free Fire', 'BGMI', 'Other') NOT NULL DEFAULT 'Free Fire',
        label VARCHAR(120) NOT NULL,
        image_url VARCHAR(500) NOT NULL,
        file_hash VARCHAR(64) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    try {
      const [bgIdx] = await targetPool.query(
        "SHOW INDEX FROM template_preview_backgrounds WHERE Key_name = 'idx_preview_bg_user'"
      );
      if (bgIdx.length === 0) {
        await targetPool.query(
          'CREATE INDEX idx_preview_bg_user ON template_preview_backgrounds(user_id, game_category)'
        );
      }
    } catch {}

    console.log('CastPulse V2.2 schema verified and migrated');
  } catch (err) {
    console.error('CastPulse V2.2 migration notice:', err.message);
  }
}

export async function migrateV24Features(targetPool = pool) {
  try {
    const [tCols] = await targetPool.query('SHOW COLUMNS FROM tournaments');
    const tColNames = tCols.map((c) => c.Field);
    if (!tColNames.includes('prediction_enabled')) {
      await targetPool.query(
        'ALTER TABLE tournaments ADD COLUMN prediction_enabled BOOLEAN NOT NULL DEFAULT TRUE AFTER victory_animation_enabled'
      );
    }

    const [mtCols] = await targetPool.query('SHOW COLUMNS FROM match_teams');
    const mtColNames = mtCols.map((c) => c.Field);
    if (!mtColNames.includes('p1_knocked')) {
      await targetPool.query(
        'ALTER TABLE match_teams ADD COLUMN p1_knocked BOOLEAN NOT NULL DEFAULT FALSE AFTER p4_alive'
      );
    }
    if (!mtColNames.includes('p2_knocked')) {
      await targetPool.query(
        'ALTER TABLE match_teams ADD COLUMN p2_knocked BOOLEAN NOT NULL DEFAULT FALSE AFTER p1_knocked'
      );
    }
    if (!mtColNames.includes('p3_knocked')) {
      await targetPool.query(
        'ALTER TABLE match_teams ADD COLUMN p3_knocked BOOLEAN NOT NULL DEFAULT FALSE AFTER p2_knocked'
      );
    }
    if (!mtColNames.includes('p4_knocked')) {
      await targetPool.query(
        'ALTER TABLE match_teams ADD COLUMN p4_knocked BOOLEAN NOT NULL DEFAULT FALSE AFTER p3_knocked'
      );
    }

    await targetPool.query(`
      CREATE TABLE IF NOT EXISTS prediction_snapshots (
        id INT AUTO_INCREMENT PRIMARY KEY,
        tournament_id INT NOT NULL,
        match_number INT NOT NULL,
        game_name ENUM('BGMI', 'Free Fire') NOT NULL,
        match_state_version INT NOT NULL DEFAULT 1,
        surviving_count INT NOT NULL,
        features_json LONGTEXT NOT NULL,
        predicted_probs_json TEXT NOT NULL,
        prediction_mode ENUM('estimated', 'calibrated') DEFAULT 'estimated',
        verified_winner_team_id INT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE
      )
    `);

    await targetPool.query(`
      CREATE TABLE IF NOT EXISTS prediction_models (
        id INT AUTO_INCREMENT PRIMARY KEY,
        game_name ENUM('BGMI', 'Free Fire') NOT NULL UNIQUE,
        weights_json TEXT NOT NULL,
        temperature DECIMAL(6,4) DEFAULT 1.0000,
        sample_count INT NOT NULL DEFAULT 0,
        match_count INT NOT NULL DEFAULT 0,
        log_loss DECIMAL(8,5) NULL,
        brier_score DECIMAL(8,5) NULL,
        baseline_log_loss DECIMAL(8,5) NULL,
        baseline_brier_score DECIMAL(8,5) NULL,
        is_active BOOLEAN NOT NULL DEFAULT FALSE,
        trained_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);

    try {
      const [idx1] = await targetPool.query(
        "SHOW INDEX FROM prediction_snapshots WHERE Key_name = 'idx_pred_snap_tourney_match'"
      );
      if (idx1.length === 0) {
        await targetPool.query(
          'CREATE INDEX idx_pred_snap_tourney_match ON prediction_snapshots(tournament_id, match_number)'
        );
      }
      const [idx2] = await targetPool.query(
        "SHOW INDEX FROM prediction_snapshots WHERE Key_name = 'idx_pred_snap_game_winner'"
      );
      if (idx2.length === 0) {
        await targetPool.query(
          'CREATE INDEX idx_pred_snap_game_winner ON prediction_snapshots(game_name, verified_winner_team_id)'
        );
      }
    } catch {}

    console.log('CastPulse live prediction & V2.4 schema verified and migrated');
  } catch (err) {
    console.error('CastPulse V2.4 migration notice:', err.message);
  }
}

export async function migrateV25PlayerLifecycle(targetPool = pool) {
  try {
    const [tCols] = await targetPool.query('SHOW COLUMNS FROM tournaments');
    const tColNames = tCols.map((c) => c.Field);
    if (!tColNames.includes('respawn_enabled')) {
      await targetPool.query(
        'ALTER TABLE tournaments ADD COLUMN respawn_enabled BOOLEAN NOT NULL DEFAULT TRUE AFTER prediction_enabled'
      );
    }

    const [mtCols] = await targetPool.query('SHOW COLUMNS FROM match_teams');
    const mtColNames = mtCols.map((c) => c.Field);
    let backfilledStatus = false;

    for (let i = 1; i <= 4; i++) {
      const col = `p${i}_status`;
      if (!mtColNames.includes(col)) {
        const afterCol = i === 1 ? 'p4_knocked' : `p${i - 1}_status`;
        await targetPool.query(
          `ALTER TABLE match_teams ADD COLUMN ${col} ENUM('ALIVE', 'KNOCKED', 'ELIMINATED') NOT NULL DEFAULT 'ALIVE' AFTER ${afterCol}`
        );
        backfilledStatus = true;
      }
    }

    if (!mtColNames.includes('pre_elim_statuses')) {
      await targetPool.query(
        `ALTER TABLE match_teams ADD COLUMN pre_elim_statuses VARCHAR(80) DEFAULT NULL AFTER p4_status`
      );
    }

    if (backfilledStatus) {
      await targetPool.query(`
        UPDATE match_teams
        SET
          p1_status = CASE WHEN is_eliminated = TRUE OR p1_alive = FALSE THEN 'ELIMINATED' WHEN p1_knocked = TRUE THEN 'KNOCKED' ELSE 'ALIVE' END,
          p2_status = CASE WHEN is_eliminated = TRUE OR p2_alive = FALSE THEN 'ELIMINATED' WHEN p2_knocked = TRUE THEN 'KNOCKED' ELSE 'ALIVE' END,
          p3_status = CASE WHEN is_eliminated = TRUE OR p3_alive = FALSE THEN 'ELIMINATED' WHEN p3_knocked = TRUE THEN 'KNOCKED' ELSE 'ALIVE' END,
          p4_status = CASE WHEN is_eliminated = TRUE OR p4_alive = FALSE THEN 'ELIMINATED' WHEN p4_knocked = TRUE THEN 'KNOCKED' ELSE 'ALIVE' END
      `);
    }

    await targetPool.query(`
      CREATE TABLE IF NOT EXISTS player_lifecycle_events (
        id INT AUTO_INCREMENT PRIMARY KEY,
        tournament_id INT NOT NULL,
        match_number INT NOT NULL,
        team_id INT NOT NULL,
        player_index TINYINT NOT NULL,
        action_type ENUM('KNOCK', 'REVIVE', 'ELIMINATE', 'RESPAWN', 'CORRECTION') NOT NULL,
        from_status ENUM('ALIVE', 'KNOCKED', 'ELIMINATED') NOT NULL,
        to_status ENUM('ALIVE', 'KNOCKED', 'ELIMINATED') NOT NULL,
        is_correction BOOLEAN NOT NULL DEFAULT FALSE,
        actor_user_id INT NULL,
        actor_name VARCHAR(100) NULL,
        client_event_id VARCHAR(80) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
        FOREIGN KEY (team_id) REFERENCES match_teams(id) ON DELETE CASCADE
      )
    `);

    // Ensure CastPulse V2.6 multi-operator slot assignments, entity versioning & actor audit columns exist safely
    if (!mtColNames.includes('version')) {
      await targetPool.query(
        'ALTER TABLE match_teams ADD COLUMN version INT NOT NULL DEFAULT 1 AFTER is_eliminated'
      );
    }

    const [pleCols] = await targetPool.query('SHOW COLUMNS FROM player_lifecycle_events');
    const pleColNames = pleCols.map((c) => c.Field);
    if (!pleColNames.includes('actor_name')) {
      await targetPool.query(
        'ALTER TABLE player_lifecycle_events ADD COLUMN actor_name VARCHAR(100) NULL AFTER actor_user_id'
      );
    }

    const [tmCols] = await targetPool.query('SHOW COLUMNS FROM team_members');
    const tmColNames = tmCols.map((c) => c.Field);
    if (!tmColNames.includes('assigned_slot_start')) {
      await targetPool.query(
        'ALTER TABLE team_members ADD COLUMN assigned_slot_start INT NULL AFTER can_manage_overlay'
      );
    }
    if (!tmColNames.includes('assigned_slot_end')) {
      await targetPool.query(
        'ALTER TABLE team_members ADD COLUMN assigned_slot_end INT NULL AFTER assigned_slot_start'
      );
    }
    if (!tmColNames.includes('enforce_slot_lock')) {
      await targetPool.query(
        'ALTER TABLE team_members ADD COLUMN enforce_slot_lock BOOLEAN NOT NULL DEFAULT FALSE AFTER assigned_slot_end'
      );
    }

    try {
      const [evIdx] = await targetPool.query(
        "SHOW INDEX FROM player_lifecycle_events WHERE Key_name = 'idx_ple_tourney_match_team'"
      );
      if (evIdx.length === 0) {
        await targetPool.query(
          'CREATE INDEX idx_ple_tourney_match_team ON player_lifecycle_events(tournament_id, match_number, team_id)'
        );
      }
    } catch {}

    console.log('CastPulse V2.5 player lifecycle schema verified and migrated');
  } catch (err) {
    console.error('CastPulse V2.5 migration notice:', err.message);
  }
}

export async function migrateV30KillLeader(targetPool = pool) {
  try {
    const [tCols] = await targetPool.query('SHOW COLUMNS FROM tournaments');
    const tColNames = tCols.map((c) => c.Field);
    if (!tColNames.includes('kill_leader_enabled')) {
      const afterCol = tColNames.includes('kill_milestone_enabled')
        ? 'kill_milestone_enabled'
        : 'victory_animation_enabled';
      await targetPool.query(
        `ALTER TABLE tournaments ADD COLUMN kill_leader_enabled BOOLEAN NOT NULL DEFAULT TRUE AFTER ${afterCol}`
      );
      if (tColNames.includes('kill_milestone_enabled')) {
        await targetPool.query(
          'UPDATE tournaments SET kill_leader_enabled = kill_milestone_enabled'
        );
      }
    }

    if (tColNames.includes('kill_milestone_enabled')) {
      await targetPool.query('ALTER TABLE tournaments DROP COLUMN kill_milestone_enabled');
    }

    await targetPool.query('DROP TABLE IF EXISTS match_kill_milestones');

    await targetPool.query(`
      CREATE TABLE IF NOT EXISTS match_kill_leader_state (
        id INT AUTO_INCREMENT PRIMARY KEY,
        tournament_id INT NOT NULL,
        match_number INT NOT NULL,
        match_generation INT NOT NULL DEFAULT 1,
        leader_team_id INT NULL,
        highest_kills INT NOT NULL DEFAULT 0,
        event_seq INT NOT NULL DEFAULT 0,
        last_event_id VARCHAR(80) NULL,
        state_version INT NOT NULL DEFAULT 1,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_mkls_tourney_match (tournament_id, match_number),
        FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
        FOREIGN KEY (leader_team_id) REFERENCES match_teams(id) ON DELETE SET NULL
      )
    `);
  } catch (err) {
    console.error('CastPulse kill leader migration notice:', err.message);
  }
}

export async function migrateV31MatchPresentation(targetPool = pool) {
  try {
    const [tCols] = await targetPool.query('SHOW COLUMNS FROM tournaments');
    const tColNames = tCols.map((c) => c.Field);
    if (!tColNames.includes('map_intro_enabled')) {
      await targetPool.query(
        'ALTER TABLE tournaments ADD COLUMN map_intro_enabled BOOLEAN NULL DEFAULT NULL AFTER kill_leader_enabled'
      );
    }
    if (!tColNames.includes('winner_stats_enabled')) {
      await targetPool.query(
        'ALTER TABLE tournaments ADD COLUMN winner_stats_enabled BOOLEAN NULL DEFAULT NULL AFTER map_intro_enabled'
      );
    }
    if (!tColNames.includes('team_elim_anim_enabled')) {
      await targetPool.query(
        'ALTER TABLE tournaments ADD COLUMN team_elim_anim_enabled BOOLEAN NULL DEFAULT NULL AFTER winner_stats_enabled'
      );
    }
  } catch (err) {
    console.error('CastPulse match presentation migration notice:', err.message);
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

export async function migrateScarFallGame(targetPool = pool) {
  if (!targetPool) return;
  try {
    const alters = [
      `ALTER TABLE tournaments MODIFY COLUMN game_name ENUM('BGMI', 'Free Fire', 'ScarFall') NOT NULL`,
      `ALTER TABLE templates MODIFY COLUMN game_preset ENUM('BGMI', 'Free Fire', 'ScarFall', 'Universal') DEFAULT 'Universal'`,
      `ALTER TABLE template_preview_backgrounds MODIFY COLUMN game_category ENUM('Free Fire', 'BGMI', 'ScarFall', 'Other') NOT NULL DEFAULT 'Free Fire'`,
      `ALTER TABLE prediction_snapshots MODIFY COLUMN game_name ENUM('BGMI', 'Free Fire', 'ScarFall') NOT NULL`,
      `ALTER TABLE prediction_models MODIFY COLUMN game_name ENUM('BGMI', 'Free Fire', 'ScarFall') NOT NULL`,
    ];
    for (const sql of alters) {
      await targetPool.query(sql).catch(() => {});
    }
  } catch (err) {
    console.warn('ScarFall migration notice:', err.message);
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