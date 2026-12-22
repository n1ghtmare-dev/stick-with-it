import './ui/style.css';
import { Game } from './game/game.ts';
import { loadSave, save } from './game/store.ts';
import { initTelegram, reportVisit, startParam } from './platform/telegram.ts';
import { UI } from './ui/ui.ts';

async function boot() {
  const screen = document.getElementById('boot')!, bar = screen.querySelector('i')!;
  const game = new Game(document.getElementById('game') as HTMLCanvasElement);
  await Promise.all([
    game.load((p) => { bar.style.width = `${Math.round(p * 100)}%`; }),
    initTelegram().then(loadSave),
    document.fonts.load('700 40px "Balsamiq Sans"', 'Aя'),
  ]);
  const ui = new UI(game);
  reportVisit();
  // Newcomers land straight in the first level: the fastest way to explain the game is to play it.
  // An invitation wins over everything: somebody is waiting.
  const q = new URLSearchParams(location.search), room = q.get('room') ?? /^d_([A-Z0-9]{6})$/.exec(startParam())?.[1] ?? '';
  if (room || q.has('duel')) { game.playMenu(); ui.duel(room); } else if (save.lv.length) ui.menu(); else ui.level(0);
  const loop = (now: number) => { requestAnimationFrame(loop); game.frame(now); };
  requestAnimationFrame(loop);
  screen.classList.add('off');
  setTimeout(() => screen.remove(), 500);
  if (import.meta.env.DEV) Object.assign(window, { game, ui, save });
}

boot().catch((e: unknown) => {
  console.error(e);
  const b = document.getElementById('boot');
  if (b) b.textContent = 'WebGL2 недоступен. Обнови Telegram или браузер. / Please update your browser.';
});
