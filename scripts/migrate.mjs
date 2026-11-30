import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { neon } from '@neondatabase/serverless';

const envLocal = path.join(process.cwd(), '.env.local');
if (fs.existsSync(envLocal)) dotenv.config({ path: envLocal });
else dotenv.config();

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}

const sql = neon(url);

/**
 * Splits a PostgreSQL script into executable statements while preserving $$ dollar-quoted blocks
 * and single-quoted strings.
 */
function splitSqlStatements(script) {
  const statements = [];
  let current = '';
  let inSingleQuote = false;
  let inDollarQuote = false;
  let inLineComment = false;

  for (let i = 0; i < script.length; i++) {
    const ch = script[i];
    const next = script[i + 1];

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        current += ch;
      }
      continue;
    }

    if (!inSingleQuote && !inDollarQuote && ch === '-' && next === '-') {
      inLineComment = true;
      i++;
      continue;
    }

    if (!inSingleQuote && ch === '$' && next === '$') {
      inDollarQuote = !inDollarQuote;
      current += '$$';
      i++;
      continue;
    }

    if (!inDollarQuote && ch === "'") {
      inSingleQuote = !inSingleQuote;
      current += ch;
      continue;
    }

    if (!inSingleQuote && !inDollarQuote && ch === ';') {
      const trimmed = current.trim();
      if (trimmed.length > 0) {
        statements.push(trimmed);
      }
      current = '';
      continue;
    }

    current += ch;
  }

  const tail = current.trim();
  if (tail.length > 0) {
    statements.push(tail);
  }
  return statements;
}

async function runSqlFile(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const statements = splitSqlStatements(content);
  console.log(`Applying ${path.relative(process.cwd(), filePath)} (${statements.length} statements)...`);
  for (const stmt of statements) {
    await sql.query(stmt);
  }
}

async function main() {
  const baseSchema = path.join(process.cwd(), 'src', 'data', 'schema.sql');
  if (fs.existsSync(baseSchema)) {
    await runSqlFile(baseSchema);
  }

  const migrationsDir = path.join(process.cwd(), 'drizzle');
  if (fs.existsSync(migrationsDir)) {
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of files) {
      await runSqlFile(path.join(migrationsDir, file));
    }
  }

  console.log('Migrations applied successfully.');
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
