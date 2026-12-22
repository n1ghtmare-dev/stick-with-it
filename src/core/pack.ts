/** All pictures in one file: a single request survives bad mobile networks far better than thirty. */
import { expire } from './net.ts';

declare const __PACK__: string;
const urls: Record<string, string> = {};

async function download(onProgress: (p: number) => void): Promise<Uint8Array<ArrayBuffer>> {
  const r = await fetch(__PACK__, { signal: expire(45000) });
  if (!r.ok) throw new Error(`pack ${r.status}`);
  const total = Number(r.headers.get('content-length')) || 0;
  if (!r.body || !total || r.headers.get('content-encoding')) { const all = new Uint8Array(await r.arrayBuffer()); onProgress(1); return all; }
  const out = new Uint8Array(total), reader = r.body.getReader();
  let at = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out.set(value, at); at += value.length; onProgress(at / total);
  }
  if (at !== total) throw new Error('pack is cut short');
  return out;
}

export async function loadPack(onProgress: (p: number) => void): Promise<void> {
  let data: Uint8Array<ArrayBuffer> | null = null;
  for (let i = 0; !data; i++) {
    try { data = await download(onProgress); } catch (e) { if (i >= 3) throw e; await new Promise((r) => setTimeout(r, 600 * (i + 1))); }
  }
  // Layout: u32 header length, JSON { name: [offset, length] }, then the files.
  const head = new DataView(data.buffer).getUint32(0, true), base = 4 + head;
  const index = JSON.parse(new TextDecoder().decode(data.subarray(4, base))) as Record<string, [number, number]>;
  for (const [name, [at, len]] of Object.entries(index)) urls[name] = URL.createObjectURL(new Blob([data.slice(base + at, base + at + len)], { type: 'image/webp' }));
}

/** URL of a packed picture, ready for img tags and CSS. */
export const art = (name: string) => urls[name];
