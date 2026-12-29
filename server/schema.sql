-- Broadcast SaaS Database Schema
-- MySQL/PostgreSQL compatible schema

-- Users table
CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    mobile VARCHAR(20) NOT NULL DEFAULT '',
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('organizer', 'super_admin') DEFAULT 'organizer',
    is_active BOOLEAN DEFAULT TRUE,
    access_start_date DATETIME NULL,
    access_expires_at DATETIME NULL,
    token_version INT DEFAULT 1,
    reset_token_hash VARCHAR(255) NULL,
    reset_token_expires DATETIME NULL,
    preview_bg_preference VARCHAR(120) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Access Requests table
CREATE TABLE IF NOT EXISTS access_requests (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    mobile VARCHAR(20) NOT NULL,
    email VARCHAR(150) NOT NULL,
    org_name VARCHAR(120) DEFAULT '',
    status ENUM('pending', 'approved', 'rejected') DEFAULT 'pending',
    admin_notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Organizations table
CREATE TABLE IF NOT EXISTS organizations (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL UNIQUE,
    org_name VARCHAR(255) NOT NULL,
    tagline VARCHAR(500),
    description TEXT,
    logo_url VARCHAR(500),
    youtube_url VARCHAR(500),
    instagram_url VARCHAR(500),
    discord_url VARCHAR(500),
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Templates table
CREATE TABLE IF NOT EXISTS templates (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    template_name VARCHAR(120) NOT NULL,
    game_preset ENUM('BGMI', 'Free Fire', 'ScarFall', 'Universal') DEFAULT 'Universal',
    leaderboard_position ENUM('top-right', 'top-left', 'bottom-left', 'hidden') DEFAULT 'top-right',
    top4_position ENUM('bottom-right', 'top-left', 'top-center', 'hidden') DEFAULT 'bottom-right',
    sponsor_position ENUM('top-left', 'top-right', 'bottom-center', 'hidden') DEFAULT 'top-left',
    org_watermark_position ENUM('top-left', 'top-right', 'bottom-right', 'hidden') DEFAULT 'top-left',
    show_rank BOOLEAN DEFAULT TRUE,
    show_logo BOOLEAN DEFAULT TRUE,
    show_alive_dots BOOLEAN DEFAULT TRUE,
    show_kills BOOLEAN DEFAULT TRUE,
    show_total_pts BOOLEAN DEFAULT TRUE,
    max_leaderboard_teams INT DEFAULT 16,
    accent_color VARCHAR(20) DEFAULT '#ffd000',
    bg_opacity DECIMAL(3,2) DEFAULT 0.90,
    sponsor_logos_json TEXT,
    layout_geometry_json TEXT,
    extra_elements_json TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Tournaments table
CREATE TABLE IF NOT EXISTS tournaments (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    template_id INT,
    tournament_name VARCHAR(255) NOT NULL,
    game_name ENUM('BGMI', 'Free Fire', 'ScarFall') NOT NULL,
    total_teams INT NOT NULL DEFAULT 16,
    kill_point_value INT NOT NULL DEFAULT 1,
    placement_points_json TEXT NOT NULL,
    stream_key VARCHAR(64) NOT NULL UNIQUE,
    current_match_number INT NOT NULL DEFAULT 1,
    current_map_name VARCHAR(80) DEFAULT 'Erangel',
    match_label VARCHAR(80) DEFAULT 'GAME 1',
    stage_label VARCHAR(80) DEFAULT 'GRAND FINALS',
    status ENUM('upcoming', 'live', 'completed') DEFAULT 'upcoming',
    champion_rush_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    champion_rush_target INT NULL,
    victory_animation_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    prediction_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    respawn_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    champion_team_id INT NULL,
    champion_match_number INT NULL,
    completed_at DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (template_id) REFERENCES templates(id) ON DELETE SET NULL
);

-- Match Teams table
CREATE TABLE IF NOT EXISTS match_teams (
    id INT AUTO_INCREMENT PRIMARY KEY,
    tournament_id INT NOT NULL,
    slot_number INT NOT NULL,
    team_name VARCHAR(255) NOT NULL,
    team_tag VARCHAR(4) NOT NULL,
    team_logo_url VARCHAR(500),
    team_image_url VARCHAR(500) NULL,
    kills INT DEFAULT 0,
    placement_rank INT NULL,
    is_eliminated BOOLEAN DEFAULT FALSE,
    version INT NOT NULL DEFAULT 1,
    p1_alive BOOLEAN DEFAULT TRUE,
    p2_alive BOOLEAN DEFAULT TRUE,
    p3_alive BOOLEAN DEFAULT TRUE,
    p4_alive BOOLEAN DEFAULT TRUE,
    p1_knocked BOOLEAN NOT NULL DEFAULT FALSE,
    p2_knocked BOOLEAN NOT NULL DEFAULT FALSE,
    p3_knocked BOOLEAN NOT NULL DEFAULT FALSE,
    p4_knocked BOOLEAN NOT NULL DEFAULT FALSE,
    p1_status ENUM('ALIVE', 'KNOCKED', 'ELIMINATED') NOT NULL DEFAULT 'ALIVE',
    p2_status ENUM('ALIVE', 'KNOCKED', 'ELIMINATED') NOT NULL DEFAULT 'ALIVE',
    p3_status ENUM('ALIVE', 'KNOCKED', 'ELIMINATED') NOT NULL DEFAULT 'ALIVE',
    p4_status ENUM('ALIVE', 'KNOCKED', 'ELIMINATED') NOT NULL DEFAULT 'ALIVE',
    champion_rush_qualified BOOLEAN NOT NULL DEFAULT FALSE,
    champion_rush_match INT NULL,
    champion_rush_qualified_at DATETIME NULL,
    FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
    UNIQUE KEY unique_slot (tournament_id, slot_number)
);

-- Match Results table (Per-match verified scoring history)
CREATE TABLE IF NOT EXISTS match_results (
    id INT AUTO_INCREMENT PRIMARY KEY,
    tournament_id INT NOT NULL,
    match_number INT NOT NULL,
    map_name VARCHAR(80) DEFAULT '',
    team_id INT NOT NULL,
    kills INT DEFAULT 0,
    placement_rank INT DEFAULT 0,
    placement_points INT DEFAULT 0,
    kill_points INT DEFAULT 0,
    total_match_points INT DEFAULT 0,
    UNIQUE KEY unique_match_team (tournament_id, match_number, team_id),
    FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
    FOREIGN KEY (team_id) REFERENCES match_teams(id) ON DELETE CASCADE
);

-- Team Members / Production Crew table (Multi-Operator Crew System)
CREATE TABLE IF NOT EXISTS team_members (
    id INT AUTO_INCREMENT PRIMARY KEY,
    owner_user_id INT NOT NULL,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    can_update_kills BOOLEAN DEFAULT TRUE,
    can_manage_players BOOLEAN DEFAULT TRUE,
    can_manage_overlay BOOLEAN DEFAULT FALSE,
    assigned_slot_start INT NULL,
    assigned_slot_end INT NULL,
    enforce_slot_lock BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    token_version INT DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS template_preview_backgrounds (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    game_category ENUM('Free Fire', 'BGMI', 'ScarFall', 'Other') NOT NULL DEFAULT 'Free Fire',
    label VARCHAR(120) NOT NULL,
    image_url VARCHAR(500) NOT NULL,
    file_hash VARCHAR(64) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Prediction Late-Game Snapshots (Training & Calibration Data)
CREATE TABLE IF NOT EXISTS prediction_snapshots (
    id INT AUTO_INCREMENT PRIMARY KEY,
    tournament_id INT NOT NULL,
    match_number INT NOT NULL,
    game_name ENUM('BGMI', 'Free Fire', 'ScarFall') NOT NULL,
    match_state_version INT NOT NULL DEFAULT 1,
    surviving_count INT NOT NULL,
    features_json LONGTEXT NOT NULL,
    predicted_probs_json TEXT NOT NULL,
    prediction_mode ENUM('estimated', 'calibrated') DEFAULT 'estimated',
    verified_winner_team_id INT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE
);

-- Trained Prediction Models (Mode B per game when calibrated & validated)
CREATE TABLE IF NOT EXISTS prediction_models (
    id INT AUTO_INCREMENT PRIMARY KEY,
    game_name ENUM('BGMI', 'Free Fire', 'ScarFall') NOT NULL UNIQUE,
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
);

-- Indexes for performance
CREATE INDEX idx_tournaments_user ON tournaments(user_id);
CREATE INDEX idx_tournaments_stream_key ON tournaments(stream_key);
CREATE INDEX idx_match_teams_tournament ON match_teams(tournament_id);
CREATE INDEX idx_templates_user ON templates(user_id);
CREATE INDEX idx_preview_bg_user ON template_preview_backgrounds(user_id, game_category);
CREATE INDEX idx_pred_snap_tourney_match ON prediction_snapshots(tournament_id, match_number);
CREATE INDEX idx_pred_snap_game_winner ON prediction_snapshots(game_name, verified_winner_team_id);
CREATE INDEX idx_team_members_owner ON team_members(owner_user_id);
CREATE INDEX idx_team_members_email ON team_members(email);
CREATE INDEX idx_access_requests_status ON access_requests(status, created_at);
CREATE INDEX idx_users_role_active ON users(role, is_active);