/** Connection to the duel server: server-sent events down, ordered POST batches up, automatic recovery. */
import type { ClientMsg, ServerMsg } from './protocol.ts';

const BASE = '/api/stick', GAP = 55;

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
  private busy = false;
  private timer = 0;

  constructor(hello: () => ClientMsg) { this.hello = hello; }

  open() {
    if (this.es) return;
    this.sid = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    this.connect();
  }
  private connect() {
    const es = (this.es = new EventSource(`${BASE}/events?sid=${this.sid}`));
    es.onopen = () => {
      // Repeated greetings are ignored by a living session and restore a lost one.
      this.queue = this.queue.filter((m) => m.t !== 'p' && m.t !== 'hi');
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
    // Only the freshest position matters.
    if (m.t === 'p') this.queue = this.queue.filter((q) => q.t !== 'p');
    this.queue.push(m);
    if (this.online) this.kick();
  }
  private kick() {
    if (this.busy || !this.queue.length || !this.online) return;
    this.busy = true;
    const batch = this.queue.splice(0, 20), positions = batch.every((m) => m.t === 'p'), sid = this.sid;
    fetch(`${BASE}/send?sid=${sid}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(batch), signal: AbortSignal.timeout(6000) })
      .then((r) => { if (!r.ok && !positions) throw new Error(String(r.status)); })
      .catch(() => { if (!positions && sid === this.sid) this.queue.unshift(...batch.filter((m) => m.t !== 'p')); return new Promise((r) => setTimeout(r, 500)); })
      .finally(() => { setTimeout(() => { this.busy = false; this.kick(); }, positions ? GAP : 0); });
  }
  close() {
    clearTimeout(this.timer);
    this.es?.close();
    this.es = null; this.queue = []; this.room = '';
    this.online = false;
  }
}
