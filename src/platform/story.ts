/** Turns a result into a 9:16 picture and opens the Telegram story editor with it. */
import { expire } from '../core/net.ts';
import { BOT, appLink, initData, openStory } from './telegram.ts';

export interface Card { top: string; big: string; ask: string; caption: string }
const W = 1080, H = 1920, API = '/api/stick/story';

function background(): Promise<HTMLImageElement> {
  return new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => fail(new Error('story background')); i.src = './story.jpg'; });
}

export async function drawCard(c: Card): Promise<Blob> {
  const bg = await background(), cv = document.createElement('canvas'), g = cv.getContext('2d')!;
  cv.width = W; cv.height = H;
  g.drawImage(bg, 0, 0, W, H);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  // Shrinks to fit, so any language and any number stays inside the frame.
  const text = (s: string, y: number, size: number, color: string, shadow = '') => {
    const font = (px: number) => `700 ${px}px "Balsamiq Sans", sans-serif`;
    g.font = font(size);
    const px = Math.min(size, (size * (W - 150)) / g.measureText(s).width);
    g.font = font(px);
    if (shadow) { g.fillStyle = shadow; g.fillText(s, W / 2, y + px * 0.055); }
    g.fillStyle = color; g.fillText(s, W / 2, y);
  };
  g.save(); g.translate(W / 2, 330); g.rotate(-0.05); g.translate(-W / 2, -330);
  text('Stick With It', 330, 142, '#58d4ff', '#1377c4');
  g.restore();
  text(c.top, 520, 66, '#eefafa');
  text(c.big, 715, 290, '#ffd257', '#b97a12');
  text(c.ask, 920, 74, '#ffffff');
  const tag = `@${BOT}`;
  g.font = '700 54px "Balsamiq Sans", sans-serif';
  const w = g.measureText(tag).width + 90;
  g.fillStyle = '#0f68c9'; g.beginPath(); g.roundRect((W - w) / 2, 1012, w, 112, 48); g.fill();
  g.fillStyle = '#2fbcff'; g.beginPath(); g.roundRect((W - w) / 2, 1002, w, 112, 48); g.fill();
  text(tag, 1060, 54, '#ffffff');
  return new Promise((ok, fail) => cv.toBlob((b) => (b ? ok(b) : fail(new Error('story encode'))), 'image/jpeg', 0.86));
}

export async function postStory(c: Card): Promise<void> {
  const r = await fetch(API, { method: 'POST', headers: { Authorization: `tma ${initData()}`, 'Content-Type': 'image/jpeg' }, body: await drawCard(c), signal: expire(20000) });
  if (!r.ok) throw new Error(`story upload ${r.status}`);
  const { id } = await r.json() as { id: string };
  openStory(`${location.origin}${API}/${id}.jpg`, `${c.caption}\n${appLink('story')}`);
}
