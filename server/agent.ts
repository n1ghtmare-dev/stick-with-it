/** Runs the Telegram bot on any machine that can reach Telegram and links it to the duel server. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { Bot } from './bot.ts';
import type { Stats } from './bot.ts';
import type { NewsMsg } from './news.ts';

const env = process.env, api = env.API ?? 'https://indigosmart.ru/api/stick', stateFile = env.STATE ?? './agent.json';
const headers = { Authorization: `Bearer ${env.AGENT_KEY}`, 'Content-Type': 'application/json' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let admin: string = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')).admin : '';

async function post(m: object, tries = 1): Promise<unknown> {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(`${api}/agent`, { method: 'POST', headers, body: JSON.stringify(m), signal: AbortSignal.timeout(8000) });
      if (r.ok) return await r.json();
    } catch { /* server restarts are normal, try again */ }
    if (i < tries - 1) await sleep(5000 * (i + 1));
  }
  return null;
}

const bot = new Bot(env.BOT_TOKEN!, {
  touch: (id, name, lang, src, start) => void post({ op: 'touch', id, name, lang, src, start }, 6),
  stats: () => post({ op: 'stats' }, 2) as Promise<Stats | null>,
  admin: () => admin,
  forget: async (id) => !!await post({ op: 'forget', id }, 3),
  setAdmin: (id) => { admin = id; writeFileSync(stateFile, JSON.stringify({ admin })); void post({ op: 'admin', id }, 6); },
}, env.ADMIN_CLAIM ?? '');

interface Call { n: number; news?: NewsMsg; note?: 'pal' | 'accepted' | 'ref' | 'seek'; to: string; from: string; code: string; waiting: boolean; ru: boolean }
async function link() {
  for (;;) {
    try {
      const stop = new AbortController();
      let idle = setTimeout(() => stop.abort(), 20000);
      const r = await fetch(`${api}/agent?accepted=1`, { headers, signal: stop.signal });
      if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
      console.log('linked');
      let buf = '';
      for await (const chunk of r.body.pipeThrough(new TextDecoderStream())) {
        clearTimeout(idle); idle = setTimeout(() => stop.abort(), 20000);
        buf += chunk;
        for (let i = buf.indexOf('\n\n'); i >= 0; i = buf.indexOf('\n\n')) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 2);
          if (!line.startsWith('data: ')) continue;
          const c = JSON.parse(line.slice(6)) as Call;
          if (c.news) void bot.news(c.news).then((ok) => { console.log(ok ? 'news sent' : 'news postponed', new Date().toISOString().slice(0, 16)); return post({ op: 'ack', n: c.n, ok }, 3); });
          else if (c.note) void bot.note(c.note, c.to, c.from, c.ru).then((ok) => post({ op: 'ack', n: c.n, ok }, 3));
          else void bot.challenge(c.to, c.from, c.code, c.waiting, c.ru).then((ok) => post({ op: 'ack', n: c.n, ok }));
        }
      }
      clearTimeout(idle);
    } catch (e) { console.error('link:', (e as Error).message); }
    await sleep(3000);
  }
}

// The game server learns the owner from here, so the dashboard opens for one Telegram account only.
if (admin) void post({ op: 'admin', id: admin }, 6);
void link();
void bot.start();
