/** Thin, fully optional wrapper over the Telegram Mini Apps SDK: the game also runs in a plain browser. */
import { within } from '../core/net.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global { interface Window { Telegram?: { WebApp?: any; WebView?: any } } }

export const BOT = 'stickswithit_bot';
const inside = /tgWebApp/.test(location.hash + location.search);
let app: any = null;

/** Starts our own copy of the SDK, and only inside Telegram: telegram.org itself may be unreachable. The build puts the copy right into the page. */
export async function initTelegram(): Promise<void> {
  if (!inside) return;
  await within(new Promise<void>((ok) => {
    const s = document.createElement('script'), here = document.getElementById('tg')?.textContent;
    s.onload = s.onerror = () => ok();
    if (here) s.text = here; else s.src = './tg.js';
    document.head.append(s);
    if (here) ok();
  }), 9000);
  app = window.Telegram?.WebApp ?? null;
  if (!app) return;
  const safe = (f: () => void) => { try { f(); } catch { /* unsupported by this client version */ } };
  safe(() => app.ready());
  safe(() => app.expand());
  safe(() => app.setHeaderColor('#112c36'));
  safe(() => app.setBackgroundColor('#112c36'));
  safe(() => app.setBottomBarColor?.('#112c36'));
  if (app.isVersionAtLeast('7.7')) safe(() => app.disableVerticalSwipes());
  if (app.isVersionAtLeast('8.0') && /android|ios/.test(app.platform)) safe(() => app.requestFullscreen());
}

export const inTelegram = () => !!app;
export const userLang = (): string => app?.initDataUnsafe?.user?.language_code ?? navigator.language ?? 'en';

let vibrate = true;
export const setHaptics = (on: boolean) => { vibrate = on; };
export function haptic(kind: 'light' | 'medium' | 'heavy' | 'soft' | 'rigid' | 'select' | 'success' | 'error') {
  if (!vibrate) return;
  const h = app?.HapticFeedback;
  if (!h) return;
  if (kind === 'select') h.selectionChanged();
  else if (kind === 'success' || kind === 'error') h.notificationOccurred(kind);
  else h.impactOccurred(kind);
}

let onBack: (() => void) | null = null;
export function setBack(fn: (() => void) | null) {
  const b = app?.BackButton;
  onBack = fn;
  if (!b) return;
  if (!setBack.bound) { setBack.bound = true; b.onClick(() => onBack?.()); }
  if (fn) b.show(); else b.hide();
}
setBack.bound = false;

/** Asks before closing only while a run is in progress. */
export function guardClose(on: boolean) {
  try { if (on) app?.enableClosingConfirmation(); else app?.disableClosingConfirmation(); } catch { /* old client */ }
}

/** Signed launch data: the server uses it to recognise the player. */
export const initData = (): string => app?.initData ?? '';
export const startParam = (): string => app?.initDataUnsafe?.start_param ?? '';

/** Opens the game directly, without the bot chat in between. */
export const appLink = (start: string) => `https://t.me/${BOT}?startapp=${start}`;

/** Set after the player erased everything: nothing may be written again in this session. */
let forgotten = false;
/** Erases the server record, then the cloud copy. Resolves to false when the server did not confirm. */
export async function forgetMe(): Promise<boolean> {
  if (initData()) {
    try {
      const r = await fetch('/api/stick/forget', { method: 'POST', headers: { Authorization: `tma ${initData()}` } });
      if (!r.ok) return false;
    } catch { return false; }
  }
  forgotten = true;
  const c = cloud();
  if (c) await within(new Promise<void>((ok) => c.removeItems(['n', 's0', 's1', 's2', 's3', 's4', 's5'], () => ok())), 4000);
  return true;
}
export const closeApp = () => { if (app) app.close(); else location.reload(); };
/** Opens a page of the game site over the app. */
export function openPage(file: string) {
  const url = new URL(file, location.href.split(/[?#]/)[0]).href;
  if (app?.openLink) app.openLink(url); else window.open(url, '_blank', 'noopener');
}

/** Lets the server count the visit and its source, even if the player never opens a duel. */
export function reportVisit(pr: number[], open = false) {
  if (initData() && !forgotten) fetch('/api/stick/visit', { method: 'POST', keepalive: true, headers: { Authorization: `tma ${initData()}` }, body: JSON.stringify({ plat: String(app?.platform ?? ''), open, pr }) }).catch(() => {});
}

export const canStory = () => !!app?.isVersionAtLeast?.('7.8') && /android|ios/.test(app.platform);
export function openStory(url: string, text: string) {
  // Only Premium accounts may attach a tappable link.
  const premium = !!app.initDataUnsafe?.user?.is_premium;
  app.shareToStory(url, { text: text.slice(0, 200), ...(premium ? { widget_link: { url: appLink('story'), name: 'Stick With It' } } : {}) });
}

/** People who came by a direct link never pressed Start, so the bot needs permission to deliver challenges. Asked once. */
export function askToWrite() {
  try {
    if (!app?.isVersionAtLeast('6.9') || !app.initDataUnsafe?.user || app.initDataUnsafe.user.allows_write_to_pm || localStorage.getItem('stick-write')) return;
    localStorage.setItem('stick-write', '1');
    app.requestWriteAccess();
  } catch { /* storage or method unavailable */ }
}

/** Icon on the home screen: 'added', 'missed', 'unknown' (iPhones never tell) or '' where there is no such thing. */
export const homeStatus = (): Promise<string> => new Promise((ok) => {
  if (!app?.isVersionAtLeast?.('8.0') || !/android|ios/.test(app.platform)) { ok(''); return; }
  setTimeout(() => ok(''), 2500);
  try { app.checkHomeScreenStatus((s: string) => ok(s === 'unsupported' ? '' : s)); } catch { ok(''); }
});
/** Asks the phone for the icon. `done` comes only from phones that can tell, `fail` from those that cannot place icons. */
let homeDone = () => {}, homeFail = () => {};
export function addHome(done: () => void, fail: () => void) {
  if (!addHome.bound) {
    addHome.bound = true;
    app.onEvent('homeScreenAdded', () => homeDone());
    // The kit has no event of its own for a refusal.
    window.Telegram?.WebView?.onEvent?.('home_screen_failed', () => homeFail());
  }
  homeDone = done; homeFail = fail;
  try { app.addToHomeScreen(); } catch { fail(); }
}
addHome.bound = false;

/** Personal code: every link shared from the game brings its owner a present for the friend. */
let ref = '';
export const setRef = (code: string) => { ref = code; };
export function share(text: string, url = appLink(ref ? `r_${ref}` : 'share')) {
  const link = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
  if (app) app.openTelegramLink(link);
  else window.open(link, '_blank', 'noopener');
}

/* CloudStorage: values are limited to 4096 characters, so the save is split into parts. */
const PART = 3800;
const cloud = () => (app?.isVersionAtLeast?.('6.9') ? app.CloudStorage : null);
export function cloudLoad(): Promise<string | null> {
  const c = cloud();
  if (!c) return Promise.resolve(null);
  return new Promise((ok) => {
    const timer = setTimeout(() => ok(null), 2500);
    c.getItems(['n', 's0', 's1', 's2', 's3', 's4', 's5'], (err: unknown, v: Record<string, string>) => {
      clearTimeout(timer);
      const n = err || !v ? 0 : Number(v.n || 0);
      ok(n ? Array.from({ length: n }, (_, i) => v['s' + i] ?? '').join('') : null);
    });
  });
}
export function cloudSave(s: string) {
  const c = cloud();
  if (!c || s.length > PART * 6) return;
  const n = Math.ceil(s.length / PART);
  for (let i = 0; i < n; i++) c.setItem('s' + i, s.slice(i * PART, (i + 1) * PART));
  c.setItem('n', String(n));
}
