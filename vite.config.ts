import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';

/** Joins sprites/*.webp and the fonts into one file, see src/core/pack.ts for the layout. */
function pack(): Buffer {
  const index: Record<string, [number, number]> = {}, files: Buffer[] = [];
  let at = 0;
  const add = (name: string, file: string) => { const b = readFileSync(file); index[name] = [at, b.length]; files.push(b); at += b.length; };
  for (const f of readdirSync('sprites').filter((n) => n.endsWith('.webp')).sort()) add(f.slice(0, -5), `sprites/${f}`);
  for (const f of ['lat', 'cyr']) add(`font:${f}`, `public/fonts/balsamiq-${f}.woff2`);
  const head = Buffer.from(JSON.stringify(index)), len = Buffer.alloc(4);
  len.writeUInt32LE(head.length);
  return Buffer.concat([len, head, ...files]);
}
const version = createHash('sha256').update(pack()).digest('hex').slice(0, 10);

const lean: Plugin = {
  name: 'lean-boot',
  configureServer(s) { s.middlewares.use((q, r, next) => { if (q.url?.startsWith('/pack.bin')) r.end(pack()); else next(); }); },
  generateBundle() { this.emitFile({ type: 'asset', fileName: 'pack.bin', source: pack() }); },
  // Styles and code go right into the page: a phone on a bad network gets the game in two requests, the page and the pack.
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
      if (!ctx.bundle || !ctx.path.endsWith('index.html')) return html;
      const safe = (js: string) => js.replaceAll('</script', '<\\/script').replaceAll('<!--', '<\\!--');
      const tag = /\s*<script type="module"[^>]*src="\.\/(assets\/[^"]+)"[^>]*><\/script>/, name = tag.exec(html)?.[1], chunk = name && ctx.bundle[name];
      if (!chunk || chunk.type !== 'chunk' || chunk.imports.length) throw new Error('lean-boot: the game must be a single chunk');
      delete ctx.bundle[name];
      // After the loading screen, so that it shows before the code arrives.
      return html.replace(tag, '').replace('</body>', () => `  <script type="text/plain" id="tg">${safe(readFileSync('public/tg.js', 'utf8'))}</script>\n  <script type="module">${safe(chunk.code)}</script>\n</body>`);
    },
  },
};

// Relative base: the same build works on /stick/, on a subdomain and on GitHub Pages.
export default defineConfig({
  base: './',
  plugins: [lean],
  define: { __PACK__: JSON.stringify({ url: `./pack.bin?v=${version}`, hash: version }) },
  server: { proxy: { '/api/stick': 'http://127.0.0.1:8017' } },
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 700, modulePreload: false, rollupOptions: { input: { game: 'index.html', admin: 'admin.html' } } },
});
