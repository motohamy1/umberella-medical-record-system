import fs from 'node:fs';
import path from 'node:path';

const SRC_DIR = path.join(process.cwd(), 'src');

const FORBIDDEN_PATTERNS = [
  { pattern: /localhost:8400\/live\.js/, label: 'Dev live.js script must not be in src/' },
  { pattern: /store\.json/, label: 'Local .data/store.json persistence is forbidden' },
  { pattern: /ocr_sessions\.json/, label: 'Local .data/ocr_sessions.json persistence is forbidden' },
  { pattern: /['"]clinic-obgyn['"]/, label: 'Hardcoded clinic-obgyn ID is forbidden in app code' },
  { pattern: /['"]track-pregnancy['"]/, label: 'Hardcoded track-pregnancy ID is forbidden in app code' },
  { pattern: /['"]\/patient(?:\/|['"])/, label: 'Patient portal routes are removed in v2' },
];

function walk(dir, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath, results);
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

const files = walk(SRC_DIR);
const violations = [];

for (const file of files) {
  const rel = path.relative(process.cwd(), file).replace(/\\/g, '/');
  const content = fs.readFileSync(file, 'utf8');
  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.pattern.test(content)) {
      violations.push(`${rel}: ${rule.label}`);
    }
  }
}

if (violations.length > 0) {
  console.error('Guard check failed:');
  for (const v of violations) console.error(`  - ${v}`);
  process.exit(1);
}

console.log(`Guards passed (${files.length} source files checked).`);
