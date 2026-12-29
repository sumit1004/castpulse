import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { getPool, query, execute } from '../db.js';
import { getUploadsRoot } from '../middleware/upload.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

function normalizeStoredUploadPath(raw) {
  if (!raw || typeof raw !== 'string') return { status: 'empty', next: null };
  const s = raw.trim();
  if (!s) return { status: 'empty', next: null };
  if (s.startsWith('blob:')) return { status: 'unrecoverable_blob', next: s };

  const localMatch = s.match(/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(\/uploads\/.+)$/i);
  if (localMatch) return { status: 'repaired', next: localMatch[1] };
  if (s.startsWith('uploads/')) return { status: 'repaired', next: `/${s}` };
  if (s.startsWith('/uploads/')) return { status: 'ok', next: s };
  return { status: 'external', next: s };
}

function fileExistsInUploads(relUrl) {
  if (!relUrl || !relUrl.startsWith('/uploads/')) return true;
  const sub = relUrl.replace(/^\/uploads\//, '').replace(/\//g, path.sep);
  return fs.existsSync(path.join(getUploadsRoot(), sub));
}

async function main() {
  const apply = process.argv.includes('--apply');
  console.log(`--- CASTPULSE MEDIA AUDIT (${apply ? 'APPLY' : 'DRY-RUN'}) ---`);
  console.log(`Uploads Root: ${getUploadsRoot()}`);

  const teams = await query('SELECT id, tournament_id, team_name, team_logo_url, team_image_url FROM match_teams');
  let repaired = 0;
  let missingFiles = 0;
  let unrecoverableBlobs = 0;

  for (const t of teams) {
    for (const col of ['team_logo_url', 'team_image_url']) {
      const val = t[col];
      if (!val) continue;
      const res = normalizeStoredUploadPath(val);
      if (res.status === 'unrecoverable_blob') {
        unrecoverableBlobs++;
        console.warn(`[BLOB] match_teams.id=${t.id} (${t.team_name}) ${col} has browser-only blob URL; re-upload required.`);
        continue;
      }
      if (res.status === 'repaired') {
        repaired++;
        console.log(`[REPAIR] match_teams.id=${t.id} ${col}: ${val} -> ${res.next}`);
        if (apply) {
          await execute(`UPDATE match_teams SET ${col} = ? WHERE id = ?`, [res.next, t.id]);
        }
      }
      if (res.next && !fileExistsInUploads(res.next)) {
        missingFiles++;
        console.warn(`[MISSING FILE] match_teams.id=${t.id} (${t.team_name}) ${col}: ${res.next} not found on disk.`);
      }
    }
  }

  const orgs = await query('SELECT id, org_name, logo_url FROM organizations WHERE logo_url IS NOT NULL');
  for (const o of orgs) {
    const res = normalizeStoredUploadPath(o.logo_url);
    if (res.status === 'repaired') {
      repaired++;
      console.log(`[REPAIR] organizations.id=${o.id} logo_url: ${o.logo_url} -> ${res.next}`);
      if (apply) {
        await execute('UPDATE organizations SET logo_url = ? WHERE id = ?', [res.next, o.id]);
      }
    }
    if (res.next && !fileExistsInUploads(res.next)) {
      missingFiles++;
      console.warn(`[MISSING FILE] organizations.id=${o.id} (${o.org_name}) logo_url: ${res.next} not found on disk.`);
    }
  }

  console.log(`Summary: repaired=${repaired}, missingFiles=${missingFiles}, unrecoverableBlobs=${unrecoverableBlobs}`);
  const pool = await getPool();
  await pool.end();
}

main().catch((err) => {
  console.error('Media audit failed:', err.message);
  process.exit(1);
});
