import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';

/** Joins sprites/*.webp into one file, see src/core/pack.ts for the layout. */
function pack(): Buffer {
  const index: Record<string, [number, number]> = {}, files: Buffer[] = [];
  let at = 0;
  for (const f of readdirSync('sprites').filter((n) => n.endsWith('.webp')).sort()) {
    const b = readFileSync(`sprites/${f}`);
    index[f.slice(0, -5)] = [at, b.length]; files.push(b); at += b.length;
  }
  const head = Buffer.from(JSON.stringify(index)), len = Buffer.alloc(4);
  len.writeUInt32LE(head.length);
  return Buffer.concat([len, head, ...files]);
}
const version = createHash('sha256').update(pack()).digest('hex').slice(0, 10);

const lean: Plugin = {
  name: 'lean-boot',
  configureServer(s) { s.middlewares.use((q, r, next) => { if (q.url?.startsWith('/pack.bin')) r.end(pack()); else next(); }); },
  generateBundle() { this.emitFile({ type: 'asset', fileName: 'pack.bin', source: pack() }); },
  // Styles go right into the page: the first paint must not wait for another request.
  transformIndexHtml: {
    order: 'post',
    handler(html, ctx) {
      for (const [name, a] of Object.entries(ctx.bundle ?? {})) {
        // Each page takes only the styles it links to.
        if (!name.endsWith('.css') || a.type !== 'asset' || !html.includes(name)) continue;
        const css = String(a.source).replaceAll('../fonts/', './fonts/');
        html = html.replace(/\s*<link rel="stylesheet"[^>]*>/, () => `\n  <style>${css}</style>`);
        delete ctx.bundle![name];
      }
      return html;
    },
  },
};

// Relative base: the same build works on /stick/, on a subdomain and on GitHub Pages.
export default defineConfig({
  base: './',
  plugins: [lean],
  define: { __PACK__: JSON.stringify(`./pack.bin?v=${version}`) },
  server: { proxy: { '/api/stick': 'http://127.0.0.1:8017' } },
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 700, modulePreload: false, rollupOptions: { input: { game: 'index.html', admin: 'admin.html' } } },
});
