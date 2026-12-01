import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure .env is loaded from server/.env
dotenv.config({ path: path.join(__dirname, '../.env') });

import { getPool, query, queryOne, execute } from '../db.js';

async function migrateAdmin() {
  console.log('--- Starting Admin Credentials Migration ---');
  
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD;

  if (!adminEmail || !adminPassword) {
    console.error('ERROR: ADMIN_EMAIL or ADMIN_PASSWORD is missing in server/.env');
    process.exit(1);
  }

  console.log(`Target Super Admin Email:    ${adminEmail}`);
  console.log(`Target Super Admin Password: ${'*'.repeat(adminPassword.length)} (${adminPassword.length} chars)`);

  const pool = await getPool();

  // Check existing users
  const allUsers = await query('SELECT id, name, email, role, is_active FROM users');
  console.log('Current users in DB:', allUsers);

  // Hash the target password
  const passwordHash = await bcrypt.hash(adminPassword, 12);

  // Check if a user with this email already exists
  const existingUser = await queryOne('SELECT id, name, email, role, password_hash FROM users WHERE email = ?', [adminEmail]);

  if (existingUser) {
    console.log(`User ${adminEmail} found with ID ${existingUser.id} and role '${existingUser.role}'. Updating credentials...`);
    
    await execute(
      `UPDATE users 
       SET role = 'super_admin',
           name = 'Super Admin',
           password_hash = ?,
           is_active = TRUE,
           access_start_date = NOW(),
           access_expires_at = '2099-12-31 23:59:59',
           token_version = token_version + 1
       WHERE id = ?`,
      [passwordHash, existingUser.id]
    );

    console.log(`SUCCESS: User ID ${existingUser.id} (${adminEmail}) updated to super_admin with active credentials!`);
  } else {
    console.log(`User ${adminEmail} does not exist in DB. Inserting new super_admin record...`);

    const result = await execute(
      `INSERT INTO users (name, email, mobile, password_hash, role, is_active, access_start_date, access_expires_at, token_version)
       VALUES ('Super Admin', ?, '+1234567890', ?, 'super_admin', TRUE, NOW(), '2099-12-31 23:59:59', 1)`,
      [adminEmail, passwordHash]
    );

    console.log(`SUCCESS: Created new super_admin account with ID ${result.insertId} for ${adminEmail}!`);
  }

  // Double check login verification simulation
  const verifiedUser = await queryOne('SELECT id, name, email, role, password_hash, is_active FROM users WHERE email = ?', [adminEmail]);
  const passwordMatches = await bcrypt.compare(adminPassword, verifiedUser.password_hash);
  
  console.log('--- Verification Summary ---');
  console.log('User ID:          ', verifiedUser.id);
  console.log('Email:            ', verifiedUser.email);
  console.log('Role:             ', verifiedUser.role);
  console.log('Is Active:        ', Boolean(verifiedUser.is_active));
  console.log('Password Verified:', passwordMatches ? 'YES (Valid)' : 'NO (Failed)');

  if (!passwordMatches) {
    console.error('FATAL: Password hash comparison failed.');
    process.exit(1);
  }

  console.log('\nMigration complete. You can now log in at /login with:');
  console.log(`Email:    ${adminEmail}`);
  console.log('Password: [REDACTED - use configured ADMIN_PASSWORD]');
  console.log('Role:     super_admin -> Redirects directly to /admin');

  process.exit(0);
}

migrateAdmin().catch((err) => {
  console.error('Migration failed with error:', err);
  process.exit(1);
});
