// Post-build checks of the published typings (run by `pnpm check` after `pnpm build`): each entry's
// declarations carry their global maps, the panel class lives only in `panel.d.ts`, and a consumer
// fixture type-checks against `dist/` through the package's own `exports` (bundler resolution) and
// through `types` / `typesVersions` (classic node10 resolution).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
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

const tsc = fileURLToPath(new URL('../node_modules/typescript/bin/tsc', import.meta.url));
const consumer = (project, label) => {
  try {
    execFileSync(process.execPath, [tsc, '-p', project], { cwd: root, stdio: 'pipe' });
  } catch (error) {
    failures.push(`consumer type fixture (${label}) failed:\n${error.stdout?.toString() ?? ''}${error.stderr?.toString() ?? ''}`);
  }
};
consumer('tests/types-consumer', 'bundler resolution, exports');

// moduleResolution "node" / "node10" ignores `exports`: the package is looked up in node_modules
// (a link to this package, removed afterwards) and `/panel` resolves through `typesVersions`
const modules = new URL('../tests/types-consumer/node_modules/', import.meta.url);
rmSync(modules, { recursive: true, force: true });
mkdirSync(modules);
try {
  symlinkSync(root, new URL('y11n-image-compare', modules), 'dir');
  consumer('tests/types-consumer/tsconfig.node10.json', 'node10 resolution, typesVersions');
} finally {
  rmSync(modules, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`check-dist failed:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log('check-dist: typings OK (index.d.ts, panel.d.ts, consumer fixture: bundler and node10)');
