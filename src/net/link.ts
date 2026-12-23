/** Connection to the duel server: server-sent events down, small POST batches up, automatic recovery. */
import { expire } from '../core/net.ts';
import type { ClientMsg, ServerMsg } from './protocol.ts';

const BASE = '/api/stick', GAP = 45, MAX_FLYING = 4;
const RELAYED = new Set(['n', 'emo', 'dead']);

export class Link {
  onMessage: (m: ServerMsg) => void = () => {};
  onStatus: (online: boolean) => void = () => {};
  online = false;
  /** Room to return to after a reconnect. */
  room = '';
  private hello: () => ClientMsg;
  private sid = '';
  private es: EventSource | null = null;
  private queue: ClientMsg[] = [];
  private flying = 0;
  private strict = false;
  private sentAt = 0;
  private pace = 0;
  private urgent = false;
  private timer = 0;

  constructor(hello: () => ClientMsg) { this.hello = hello; }

  open() {
    if (this.es) return;
    this.sid = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    this.flying = 0; this.strict = false;
    this.connect();
  }
  private connect() {
    const es = (this.es = new EventSource(`${BASE}/events?sid=${this.sid}`));
    es.onopen = () => {
      // Repeated greetings are ignored by a living session and restore a lost one.
      this.queue = this.queue.filter((m) => m.t !== 'n' && m.t !== 'hi');
      this.queue.unshift(this.hello());
      this.status(true);
      this.kick();
    };
    es.onmessage = (e) => this.onMessage(JSON.parse(e.data) as ServerMsg);
    es.onerror = () => {
      if (this.es !== es) return;
      this.status(false);
      if (es.readyState === EventSource.CLOSED) { clearTimeout(this.timer); this.timer = window.setTimeout(() => { if (this.es === es) this.connect(); }, 1800); }
    };
  }
  private status(on: boolean) { if (on !== this.online) { this.online = on; this.onStatus(on); } }

  /** `now` skips the pacing: used for launches, where every millisecond is a smaller rewind. */
  send(m: ClientMsg, now = false) {
    if (!this.es) return;
    // Packets are cumulative: only the newest one is worth sending.
    if (m.t === 'n') this.queue = this.queue.filter((q) => q.t !== 'n');
    this.queue.push(m);
    this.urgent ||= now;
    if (this.online) this.kick();
  }
  /** Relayed messages may overlap in flight; everything that changes the room goes strictly one by one. */
  private kick() {
    if (!this.queue.length || !this.online || this.strict) return;
    const loose = this.queue.every((m) => RELAYED.has(m.t)), calm = loose && !this.urgent && this.queue.every((m) => m.t === 'n');
    if (this.flying >= (loose ? MAX_FLYING : 1)) return;
    const early = this.sentAt + GAP - performance.now();
    if (calm && early > 1) { this.pace ||= window.setTimeout(() => { this.pace = 0; this.kick(); }, early); return; }
    const batch = this.queue.splice(0, 20), sid = this.sid;
    this.flying++; this.strict = !loose; this.sentAt = performance.now(); this.urgent = false;
    let pause = 0;
    fetch(`${BASE}/send?sid=${sid}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(batch), signal: expire(loose ? 3000 : 6000) })
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); })
      .catch(() => { pause = 400; if (sid === this.sid) this.queue.unshift(...batch.filter((m) => m.t !== 'n')); })
      .finally(() => setTimeout(() => { if (sid !== this.sid) return; this.flying--; if (!loose) this.strict = false; this.kick(); }, pause));
  }
  /** The page is going away for good: tells the server at once, the rival should not wait for a silent phone. */
  bail() { if (this.es && this.sid) void fetch(`${BASE}/send?sid=${this.sid}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '[{"t":"leave"}]', keepalive: true }).catch(() => {}); }
  close() {
    clearTimeout(this.timer);
    this.es?.close();
    this.es = null; this.sid = ''; this.queue = []; this.room = '';
    this.online = false;
  }
}
