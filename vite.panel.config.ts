import { appendFileSync, existsSync, readFileSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import dts from 'vite-plugin-dts';
import { libBuildOptions, minifyEsLib } from './vite.lib-shared';

const dist = (file: string) => fileURLToPath(new URL(`./dist/${file}`, import.meta.url));
const MAIN_TYPES = dist('index.d.ts');
const PARKED_MAIN_TYPES = dist('index.d.ts.building-panel');
const PANEL_TYPES = dist('panel.d.ts');

/**
 * vite-plugin-dts rolls a single-entry build's declarations up into the package's `types` file
 * (`dist/index.d.ts`, the main entry's). Park the main entry's file while the panel's are rolled up,
 * then rename the result to `panel.d.ts` and put the main one back.
 */
function parkMainTypes(): Plugin {
  const restore = () => {
    if (existsSync(PARKED_MAIN_TYPES)) renameSync(PARKED_MAIN_TYPES, MAIN_TYPES);
  };
  return {
    name: 'y11n:park-main-types',
    apply: 'build',
    buildStart() {
      if (existsSync(MAIN_TYPES)) renameSync(MAIN_TYPES, PARKED_MAIN_TYPES);
    },
    // Also on a failed build: never leave the main entry without its declarations
    closeBundle: restore,
    buildEnd(error) {
      if (error) restore();
    },
  };
}

/**
 * The `y11n-image-compare/panel` entry, built after the main one (`emptyOutDir: false` keeps
 * `dist/index.*`). A separate build, not a second entry of the main one, so no chunk is shared:
 * the two bundles have only the `Symbol.for` protocol keys in common.
 */
export default defineConfig({
  plugins: [
    parkMainTypes(),
    dts({
      include: [
        'src/panel.ts',
        'src/component/y11n-compare-panel.ts',
        'src/component/panel-protocol.ts',
        'src/component/panel-boot-css.ts',
      ],
      rollupTypes: true,
      afterBuild: () => {
        if (existsSync(MAIN_TYPES)) renameSync(MAIN_TYPES, PANEL_TYPES);
        if (existsSync(PARKED_MAIN_TYPES)) renameSync(PARKED_MAIN_TYPES, MAIN_TYPES);
        // The rollup drops `declare global` blocks: put the tag name map back
        if (readFileSync(PANEL_TYPES, 'utf8').includes("'y11n-compare-panel'")) return;
        appendFileSync(
          PANEL_TYPES,
          `
declare global {
  interface HTMLElementTagNameMap {
    'y11n-compare-panel': Y11nComparePanel;
  }
}
`,
        );
      },
    }),
    minifyEsLib(),
  ],
  build: {
    ...libBuildOptions(fileURLToPath(new URL('./src/panel.ts', import.meta.url)), 'Y11nComparePanel', 'panel'),
    emptyOutDir: false,
  },
});
