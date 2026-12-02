import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';
import { defineConfig, type Plugin } from 'vite';
import dts from 'vite-plugin-dts';

/**
 * Vite's library mode never strips whitespace from `es` output (it keeps
 * `/*#__PURE__*\/` annotations for consumers' tree-shaking). The published
 * entry is side-effectful (it registers the custom element) so those
 * annotations buy nothing; minify the final chunk fully instead, which matters
 * for CDN / import-map consumers that load `dist/index.js` unbundled.
 */
function minifyEsLib(): Plugin {
  return {
    name: 'y11n:minify-es-lib',
    apply: 'build',
    async renderChunk(code, chunk) {
      const result = await transform(code, {
        minify: true,
        format: 'esm',
        target: 'es2022',
        sourcemap: true,
        sourcefile: chunk.fileName,
      });
      return { code: result.code, map: result.map };
    },
  };
}

export default defineConfig({
  plugins: [
    dts({
      include: ['src/index.ts', 'src/types.ts', 'src/core/**/*.ts', 'src/component/**/*.ts'],
      exclude: ['src/demo/**/*'],
      rollupTypes: true,
    }),
    minifyEsLib(),
  ],
  build: {
    lib: {
      entry: fileURLToPath(new URL('./src/index.ts', import.meta.url)),
      name: 'Y11nImageCompare',
      fileName: 'index',
      formats: ['es'],
    },
    // Vite's own esbuild renderChunk pass would re-print the chunk with
    // whitespace after ours; disable it and let minifyEsLib() own both
    // minification and the es2022 down-level.
    target: 'esnext',
    minify: false,
    sourcemap: true,
  },
});
