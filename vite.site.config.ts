import { defineConfig } from 'vite';

// Builds the demo playground served by `vite dev` (index.html + src/demo) and the app-shell
// layout demo (layout.html) as a static site for GitHub Pages. The default vite.config.ts is
// library mode.
export default defineConfig({
  base: process.env.SITE_BASE ?? '/y11n-image-compare/',
  build: {
    outDir: 'site-dist',
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      input: { index: 'index.html', layout: 'layout.html' },
    },
  },
});
