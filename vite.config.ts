import { defineConfig } from 'vite';

// Relative base: the same build works on /stick/, on a subdomain and on GitHub Pages.
export default defineConfig({
  base: './',
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 700 },
});
