import dotenv from 'dotenv';
import { verifySmtpConfiguration, getPublicAppUrl } from '../utils/mailer.js';

dotenv.config();

async function main() {
  console.log('--- CASTPULSE SMTP VERIFICATION ---');
  console.log(`APP_URL: ${getPublicAppUrl()}`);
  const result = await verifySmtpConfiguration();
  if (!result.ok) {
    console.error(`[FAIL] ${result.errorType}: ${result.message}`);
    process.exit(1);
  }
  console.log(`[PASS] SMTP verified (${result.host}:${result.port}, secure=${result.secure}, from=${result.from})`);
  process.exit(0);
}

main();
