// Regenerates tests/unit/fixtures/base-css-rules.json: the style rules of COMPONENT_CSS at the base
// commit of the flexible-layout work, which the CSS gating test compares the current sheet against.
// Usage: node scripts/css-rules-fixture.mjs   (Node 22.18+ for TypeScript type stripping)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseCssRules } from '../tests/unit/helpers/css-rules.ts';

const BASE = '09814b0';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = execFileSync('git', ['show', `${BASE}:src/component/styles.ts`], { cwd: root, encoding: 'utf8' });
const dir = mkdtempSync(join(tmpdir(), 'y11n-css-'));
try {
  const file = join(dir, 'styles.ts');
  writeFileSync(file, source);
  const { COMPONENT_CSS } = await import(pathToFileURL(file).href);
  const out = join(root, 'tests/unit/fixtures/base-css-rules.json');
  writeFileSync(out, `${JSON.stringify({ commit: BASE, rules: parseCssRules(COMPONENT_CSS) }, null, 1)}\n`);
  console.log(`wrote ${out}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
