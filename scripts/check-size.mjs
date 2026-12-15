// Bundle-size budget (run by `pnpm check` after `pnpm build`). Sizes are gzip level 9 via Node's
// zlib, the same function that measured the base.
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

/** `dist/index.js` built from the base commit in a throwaway worktree, measured by gzipSize() */
const BASE = { commit: '09814b0', indexGzip: 73_248 };
const INDEX_BUDGET = 8 * 1024;
const PANEL_BUDGET = 6 * 1024;

const dist = new URL('../dist/', import.meta.url);
const gzipSize = (buf) => gzipSync(buf, { level: 9 }).length;
const failures = [];

const js = readdirSync(dist).filter((f) => /\.m?js$/.test(f));
const extra = js.filter((f) => f !== 'index.js' && f !== 'panel.js');
if (extra.length > 0) failures.push(`unexpected JS files in dist/: ${extra.join(', ')}`);

const index = readFileSync(new URL('index.js', dist));
const panel = readFileSync(new URL('panel.js', dist));
const indexGzip = gzipSize(index);
const panelGzip = gzipSize(panel);
const growth = indexGzip - BASE.indexGzip;
if (growth > INDEX_BUDGET) {
  failures.push(`index.js grew ${growth} bytes gzip over ${BASE.commit} (budget ${INDEX_BUDGET})`);
}
if (panelGzip > PANEL_BUDGET) failures.push(`panel.js is ${panelGzip} bytes gzip (budget ${PANEL_BUDGET})`);
// The panel talks to the comparison only through the protocol: it never loads code at runtime
const panelText = panel.toString('utf8');
if (/(^|[;}\s])import\s*[\s{*'"(]|\bimport\(/.test(panelText)) failures.push('panel.js contains a runtime import');

console.log(
  `check-size: index.js ${indexGzip} B gzip (+${growth} over ${BASE.commit}, budget +${INDEX_BUDGET}); ` +
    `panel.js ${panelGzip} B gzip (budget ${PANEL_BUDGET})`,
);
if (failures.length > 0) {
  console.error(`check-size failed:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
