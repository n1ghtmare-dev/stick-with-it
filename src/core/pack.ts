/**
 * All pictures and fonts in one file, fetched so that a mobile network may drop at any moment:
 * a stalled download is cut and goes on from the same byte over a new connection, for as long as the page is open.
 * The finished file stays on the phone, so later launches do not download it at all.
 */
import { within } from './net.ts';

declare const __PACK__: { url: string; hash: string };
const urls: Record<string, string> = {};
type Bytes = Uint8Array<ArrayBuffer>;

/* ───────────── copy on the phone ───────────── */

const wait = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function shelf(mode: IDBTransactionMode) {
  const open = indexedDB.open('stick-pack', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('files');
  return (await wait(open)).transaction('files', mode).objectStore('files');
}
async function kept(): Promise<Bytes | undefined> {
  // Storage may be forbidden, and some iOS versions never answer: the network is always there as plan B.
  try {
    const b = await within(shelf('readonly').then((s) => wait<ArrayBuffer | undefined>(s.get(__PACK__.hash))), 1200);
    return b && new Uint8Array(b);
  } catch { return undefined; }
}
async function keep(data: Bytes) {
  try { const s = await shelf('readwrite'); s.clear(); s.put(data.buffer, __PACK__.hash); } catch { /* private mode or no space */ }
}

/* ───────────── download ───────────── */

/** The part received so far; survives failed attempts. */
export interface Part { data: Bytes | null; at: number }

/** One attempt: continues `part` from where it stopped. Throws when the stream ends early or stays silent for `patience` ms. */
export async function attempt(url: string, part: Part, patience: number, onProgress: (p: number) => void, cancel: AbortController = new AbortController()): Promise<Bytes> {
  let timer = 0;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => cancel.abort(), patience) as unknown as number; };
  alive();
  try {
    const r = await fetch(url, { signal: cancel.signal, cache: 'no-store', headers: part.at ? { Range: `bytes=${part.at}-` } : {} });
    if (!r.ok) throw new Error(`pack ${r.status}`);
    const range = r.status === 206 ? /bytes (\d+)-\d+\/(\d+)/.exec(r.headers.get('content-range') ?? '') : null;
    const total = range ? Number(range[2]) : r.headers.get('content-encoding') ? 0 : Number(r.headers.get('content-length')) || 0;
    if (!r.body || !total) { const all = new Uint8Array(await r.arrayBuffer()); onProgress(1); return all; }
    if (!part.data || part.data.length !== total || Number(range?.[1] ?? 0) !== part.at) {
      // A server without ranges starts over; a different size means another file.
      if (range) { part.data = null; part.at = 0; throw new Error('pack has changed'); }
      part.data = new Uint8Array(total); part.at = 0;
    }
    for (const reader = r.body.getReader(); ;) {
      const { done, value } = await reader.read();
      if (done) break;
      alive();
      part.data.set(value, part.at); part.at += value.length; onProgress(part.at / total);
    }
    if (part.at !== total) throw new Error('pack is cut short');
    return part.data;
  } finally { clearTimeout(timer); }
}

async function genuine(data: Bytes): Promise<boolean> {
  if (!import.meta.env.PROD || !globalThis.crypto?.subtle) return true;
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return [...sum].map((b) => b.toString(16).padStart(2, '0')).join('').startsWith(__PACK__.hash);
}

async function download(onProgress: (p: number) => void): Promise<Bytes> {
  const part: Part = { data: null, at: 0 };
  let cancel = new AbortController(), wake = () => {};
  // The button, the network coming back and the return to the app all mean "try right now".
  const kick = () => { cancel.abort(); wake(); };
  const seen = () => { if (!document.hidden) wake(); };
  if (window.boot) window.boot.retry = kick;
  addEventListener('online', kick); document.addEventListener('visibilitychange', seen);
  try {
    // `dry` counts attempts in a row that brought nothing: only then is it worth waiting longer.
    for (let i = 0, dry = 0; ; i++) {
      const had = part.at;
      window.boot?.log(`pack try ${i + 1}`);
      try {
        cancel = new AbortController();
        const data = await attempt(__PACK__.url, part, Math.min(3500 + dry * 2500, 16000), (p) => { window.boot?.alive(); onProgress(p); }, cancel);
        if (await genuine(data)) return data;
        part.data = null; part.at = 0;
      } catch (e) { console.warn('pack', part.at, e); }
      dry = part.at > had ? 0 : dry + 1;
      await new Promise<void>((ok) => { wake = ok; setTimeout(ok, Math.min(150 + dry * 500, 4000)); });
    }
  } finally { if (window.boot) window.boot.retry = undefined; removeEventListener('online', kick); document.removeEventListener('visibilitychange', seen); }
}

/* ───────────── contents ───────────── */

export async function loadPack(onProgress: (p: number) => void): Promise<void> {
  let data = await kept();
  if (!data || !(await genuine(data))) { data = await download(onProgress); void keep(data); }
  onProgress(1);
  // Layout: u32 header length, JSON { name: [offset, length] }, then the files.
  const head = new DataView(data.buffer).getUint32(0, true), base = 4 + head;
  const index = JSON.parse(new TextDecoder().decode(data.subarray(4, base))) as Record<string, [number, number]>;
  const fonts: Promise<unknown>[] = [];
  for (const [name, [at, len]] of Object.entries(index)) {
    const file = data.slice(base + at, base + at + len);
    if (!name.startsWith('font:')) { urls[name] = URL.createObjectURL(new Blob([file], { type: 'image/webp' })); continue; }
    const face = new FontFace('Balsamiq Sans', file.buffer, { weight: '700', ...(name === 'font:cyr' ? { unicodeRange: 'U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116' } : {}) });
    document.fonts.add(face); fonts.push(face.load());
  }
  // A missing font is a blemish, a frozen loading screen is a lost player.
  await within(Promise.all(fonts).catch(() => {}), 1500);
}

/** URL of a packed picture, ready for img tags and CSS. */
export const art = (name: string) => urls[name];
