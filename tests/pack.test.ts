import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { attempt, type Part } from '../src/core/pack.ts';

const FILE = Uint8Array.from({ length: 200_000 }, (_, i) => (i * 7 + (i >> 8)) & 255);

/** Serves FILE, but every connection goes silent or breaks after `limit` bytes. */
async function rough(limit: number, how: 'silent' | 'break', ranges = true) {
  let hits = 0;
  const s = createServer((q, r) => {
    hits++;
    const from = ranges ? Number(/bytes=(\d+)-/.exec(q.headers.range ?? '')?.[1] ?? 0) : 0;
    r.writeHead(from ? 206 : 200, { 'content-length': FILE.length - from, ...(from ? { 'content-range': `bytes ${from}-${FILE.length - 1}/${FILE.length}` } : {}) });
    const end = Math.min(FILE.length, from + limit);
    r.write(FILE.subarray(from, end), () => { if (end === FILE.length) r.end(); else if (how === 'break') setTimeout(() => r.destroy(), 30); });
  });
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${(s.address() as AddressInfo).port}/`, hits: () => hits, close: () => { s.closeAllConnections(); s.close(); } };
}
async function insist(url: string, tries: number) {
  const part: Part = { data: null, at: 0 };
  for (let i = 0; i < tries; i++) { try { return await attempt(url, part, 250, () => {}); } catch { /* next one */ } }
  return null;
}

for (const how of ['silent', 'break'] as const) {
  test(`the pack is completed piece by piece when every connection goes ${how}`, async () => {
    const s = await rough(45_000, how);
    try { assert.deepEqual(await insist(s.url, 12), FILE); assert.equal(s.hits(), 5); } finally { s.close(); }
  });
}

test('a server without ranges makes the download start over, not mix pieces', async () => {
  const s = await rough(FILE.length, 'silent', false);
  try {
    const part: Part = { data: new Uint8Array(FILE.length).fill(9), at: 1000 };
    assert.deepEqual(await attempt(s.url, part, 1000, () => {}), FILE);
  } finally { s.close(); }
});
