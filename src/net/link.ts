/** Connection to the duel server: server-sent events down, small POST batches up, automatic recovery. */
import type { ClientMsg, ServerMsg } from './protocol.ts';

const BASE = '/api/stick', GAP = 45, MAX_FLYING = 4;
const RELAYED = new Set(['m', 'hit', 'ink', 'emo', 'dead']);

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
      this.queue = this.queue.filter((m) => m.t !== 'm' && m.t !== 'hi');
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

  send(m: ClientMsg) {
    if (!this.es) return;
    const last = this.queue[this.queue.length - 1];
    // Motion waiting for its turn is merged, so a slow network costs delay but not detail.
    if (m.t === 'm' && last?.t === 'm' && last.r === m.r) { last.s.push(...m.s); if (last.s.length > 30) last.s.splice(0, last.s.length - 30); }
    else this.queue.push(m);
    if (this.online) this.kick();
  }
  /** Relayed messages may overlap in flight; everything that changes the room goes strictly one by one. */
  private kick() {
    if (!this.queue.length || !this.online || this.strict) return;
    const loose = this.queue.every((m) => RELAYED.has(m.t)), motion = loose && this.queue.every((m) => m.t === 'm');
    if (this.flying >= (loose ? MAX_FLYING : 1)) return;
    const early = this.sentAt + GAP - performance.now();
    if (motion && early > 1) { this.pace ||= window.setTimeout(() => { this.pace = 0; this.kick(); }, early); return; }
    const batch = this.queue.splice(0, 20), sid = this.sid;
    this.flying++; this.strict = !loose; this.sentAt = performance.now();
    let pause = 0;
    fetch(`${BASE}/send?sid=${sid}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(batch), signal: AbortSignal.timeout(loose ? 3000 : 6000) })
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); })
      .catch(() => { pause = 400; if (sid === this.sid) this.queue.unshift(...batch.filter((m) => m.t !== 'm' && m.t !== 'hit')); })
      .finally(() => setTimeout(() => { if (sid !== this.sid) return; this.flying--; if (!loose) this.strict = false; this.kick(); }, pause));
  }
  close() {
    clearTimeout(this.timer);
    this.es?.close();
    this.es = null; this.sid = ''; this.queue = []; this.room = '';
    this.online = false;
  }
}
