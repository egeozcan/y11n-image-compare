import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import dts from 'vite-plugin-dts';

export default defineConfig({
  plugins: [
    dts({
      include: ['src/index.ts', 'src/types.ts', 'src/core/**/*.ts', 'src/component/**/*.ts'],
      exclude: ['src/demo/**/*'],
      rollupTypes: true,
    }),
  ],
  build: {
    lib: {
      entry: fileURLToPath(new URL('./src/index.ts', import.meta.url)),
      name: 'Y11nImageCompare',
      fileName: 'index',
      formats: ['es'],
    },
    target: 'es2022',
    sourcemap: true,
  },
});
