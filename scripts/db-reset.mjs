import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { neon } from '@neondatabase/serverless';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to reset database in production.');
  process.exit(1);
}

const envLocal = path.join(process.cwd(), '.env.local');
if (fs.existsSync(envLocal)) dotenv.config({ path: envLocal });
else dotenv.config();

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}

const sql = neon(url);

async function main() {
  await sql.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  console.log('Public schema reset. Run `npm run db:migrate` to reapply schema.');
}

main().catch((err) => {
  console.error('DB reset failed:', err);
  process.exit(1);
});
