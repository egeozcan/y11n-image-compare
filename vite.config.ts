import { appendFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import dts from 'vite-plugin-dts';
import { libBuildOptions, minifyEsLib } from './vite.lib-shared';

export default defineConfig({
  plugins: [
    dts({
      include: ['src/index.ts', 'src/types.ts', 'src/core/**/*.ts', 'src/component/**/*.ts'],
      exclude: ['src/demo/**/*'],
      rollupTypes: true,
      // The rollup drops `declare global` blocks: put the element and event maps back, so a
      // consumer's `document.createElement('y11n-image-compare')` and typed listeners work
      afterBuild: () => {
        const out = fileURLToPath(new URL('./dist/index.d.ts', import.meta.url));
        if (readFileSync(out, 'utf8').includes("'y11n-regions-change'")) return;
        appendFileSync(
          out,
          `
declare global {
  interface HTMLElementTagNameMap {
    'y11n-image-compare': Y11nImageCompare;
  }
  interface HTMLElementEventMap {
    'y11n-diff-change': CustomEvent<DiffChangeDetail>;
    'y11n-selection-change': CustomEvent<SelectionChangeDetail>;
    'y11n-regions-change': CustomEvent<RegionsChangeDetail>;
    'y11n-panel-warning': CustomEvent<PanelWarningDetail>;
  }
}
`,
        );
      },
    }),
    minifyEsLib(),
  ],
  build: libBuildOptions(fileURLToPath(new URL('./src/index.ts', import.meta.url)), 'Y11nImageCompare', 'index'),
});
