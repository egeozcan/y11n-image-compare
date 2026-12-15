// Post-build checks of the published typings (run by `pnpm check` after `pnpm build`): each entry's
// declarations carry their global maps, the panel class lives only in `panel.d.ts`, and a consumer
// fixture type-checks against `dist/` through the package's own `exports`.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (file) => readFileSync(new URL(`../dist/${file}`, import.meta.url), 'utf8');
const failures = [];
const expectIn = (file, text, needle) => {
  if (!text.includes(needle)) failures.push(`${file} lacks ${needle}`);
};

const index = read('index.d.ts');
const panel = read('panel.d.ts');
expectIn('index.d.ts', index, "'y11n-image-compare': Y11nImageCompare");
expectIn('index.d.ts', index, "'y11n-regions-change': CustomEvent<RegionsChangeDetail>");
expectIn('index.d.ts', index, "'y11n-panel-warning': CustomEvent<PanelWarningDetail>");
expectIn('index.d.ts', index, "'y11n-diff-change': CustomEvent<DiffChangeDetail>");
expectIn('panel.d.ts', panel, 'declare class Y11nComparePanel');
expectIn('panel.d.ts', panel, "'y11n-compare-panel': Y11nComparePanel");
if (index.includes('declare class Y11nComparePanel')) failures.push('index.d.ts declares Y11nComparePanel');
if (panel.includes("'y11n-image-compare': Y11nImageCompare")) failures.push('panel.d.ts declares the comparison tag');

try {
  execFileSync(
    process.execPath,
    [fileURLToPath(new URL('../node_modules/typescript/bin/tsc', import.meta.url)), '-p', 'tests/types-consumer'],
    { cwd: root, stdio: 'pipe' },
  );
} catch (error) {
  failures.push(`consumer type fixture failed:\n${error.stdout?.toString() ?? ''}${error.stderr?.toString() ?? ''}`);
}

if (failures.length > 0) {
  console.error(`check-dist failed:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log('check-dist: typings OK (index.d.ts, panel.d.ts, consumer fixture)');
