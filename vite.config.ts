import { defineConfig } from 'vite';

// Relative base: the same build works on /stick/, on a subdomain and on GitHub Pages.
export default defineConfig({
  base: './',
  server: { proxy: { '/api/stick': 'http://127.0.0.1:8017' } },
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 700 },
});
