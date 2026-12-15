import { transform } from 'esbuild';
import type { BuildOptions, Plugin } from 'vite';

/**
 * Vite's library mode never strips whitespace from `es` output (it keeps
 * `/*#__PURE__*\/` annotations for consumers' tree-shaking). The published
 * entries are side-effectful (they register custom elements) so those
 * annotations buy nothing; minify the final chunk fully instead, which matters
 * for CDN / import-map consumers that load `dist/*.js` unbundled.
 */
export function minifyEsLib(): Plugin {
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

/**
 * Build options shared by the library entries (`index` and `panel`). They are built separately, so
 * neither bundle imports the other and no shared chunk exists.
 */
export function libBuildOptions(entry: string, name: string, fileName: string): BuildOptions {
  return {
    lib: {
      // Keyed by the output name: the declaration rollup names its file after the key
      entry: { [fileName]: entry },
      name,
      fileName,
      formats: ['es'],
    },
    // Vite's own esbuild renderChunk pass would re-print the chunk with
    // whitespace after ours; disable it and let minifyEsLib() own both
    // minification and the es2022 down-level.
    target: 'esnext',
    minify: false,
    sourcemap: true,
  };
}
