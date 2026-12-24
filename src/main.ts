import './ui/style.css';
import { Game } from './game/game.ts';
import { loadSave, progress, save } from './game/store.ts';
import { initTelegram, reportVisit, startParam } from './platform/telegram.ts';
import { UI } from './ui/ui.ts';

async function start() {
  window.boot?.log('js');
  const screen = document.getElementById('boot')!, bar = screen.querySelector('i')!;
  const game = new Game(document.getElementById('game') as HTMLCanvasElement);
  await Promise.all([
    game.load((p) => { bar.style.width = `${Math.round(p * 100)}%`; }),
    initTelegram().then(loadSave),
  ]);
  const ui = new UI(game);
  reportVisit(progress(), true);
  // Newcomers land straight in the first level: the fastest way to explain the game is to play it.
  // An invitation wins over everything: somebody is waiting.
  const q = new URLSearchParams(location.search), room = q.get('room') ?? /^d_([A-Z0-9]{6})$/.exec(startParam())?.[1] ?? '', dare = q.get('dare') ?? /^c_([A-Z0-9]{8})$/.exec(startParam())?.[1] ?? '';
  if (room || q.has('duel')) { game.playMenu(); ui.duel(room); if (!room && q.get('duel') === 'find') ui.seek(); } else if (dare) { game.playMenu(); void ui.dare(dare); } else if (save.lv.length) { ui.menu(); if (q.has('gift')) ui.crew(); } else ui.level(0);
  const loop = (now: number) => { requestAnimationFrame(loop); game.frame(now); };
  requestAnimationFrame(loop);
  window.boot?.done();
  screen.classList.add('off');
  setTimeout(() => screen.remove(), 500);
  if (import.meta.env.DEV) Object.assign(window, { game, ui, save });
}

start().catch((e: unknown) => {
  console.error(e);
  const m = e instanceof Error ? e.message : String(e);
  window.boot?.fail(m, /WebGL2/.test(m) ? 'Нужен WebGL2: обнови Telegram или систему телефона. / Please update your browser.' : undefined);
});
