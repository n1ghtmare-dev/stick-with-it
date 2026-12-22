/** A friend's challenge that bursts onto the screen in the middle of anything. */
import { sound } from '../audio/audio.ts';
import { haptic } from '../platform/telegram.ts';
import type { Party } from './party.ts';

/** How long the phone keeps ringing. */
const RING = 25000;
export interface CallInfo {
  code: string; name: string; ru: boolean; face: string; note: string;
  /** Wins and losses against this friend. */
  score: [number, number] | null;
  accept(): void; decline(late: boolean): void;
}

export class CallCard {
  readonly box = document.createElement('div');
  actions = new Map<string, () => void>();
  /** Room code of the visible challenge. */
  open = '';
  private party: Party;
  private beat = 0; private end = 0;

  constructor(party: Party) { this.party = party; this.box.id = 'call'; this.box.hidden = true; }

  show(c: CallInfo) {
    this.hide();
    this.open = c.code;
    const t = (ru: string, en: string) => (c.ru ? ru : en);
    this.box.innerHTML = `<div class="slash"></div><div class="card" role="alertdialog" aria-labelledby="call-title">
      <div class="hero">${c.face}</div>
      <div class="flame" id="call-title"><b>${t('Вызов на дуэль!', 'Duel challenge!')}</b></div>
      <div class="name"></div><div class="duels"></div>
      <button class="btn big rematch lit go" data-a="yes"><span><em>${t('В бой!', 'Fight!')}</em></span><i style="animation-duration:${RING}ms"></i></button>
      <button class="btn no" data-a="no" style="box-shadow:none">${t('Не сейчас', 'Not now')}</button></div>`;
    this.box.querySelector('.name')!.textContent = c.name;
    const s = c.score, line = s && (s[0] > s[1] ? t(`Ты ведёшь ${s[0]}:${s[1]}`, `You lead ${s[0]}:${s[1]}`) : s[0] < s[1] ? t(`Счёт ${s[0]}:${s[1]}. Пора отыграться!`, `It is ${s[0]}:${s[1]}. Time for revenge!`) : t(`Счёт ${s[0]}:${s[1]}. Кто сильнее?`, `Tied ${s[0]}:${s[1]}. Who is better?`));
    this.box.querySelector('.duels')!.textContent = [line, c.note].filter(Boolean).join('\n') || t('Покажи, кто тут липкий', 'Show them who is sticky');
    this.actions = new Map([['yes', () => { sound.play('fire'); haptic('heavy'); c.accept(); }], ['no', () => c.decline(false)]]);
    this.box.hidden = false;
    this.light();
    sound.play('call'); haptic('heavy');
    setTimeout(() => { if (this.open === c.code) { sound.play('boom'); haptic('heavy'); } }, 260);
    let n = 0;
    this.beat = window.setInterval(() => { sound.play(++n % 4 ? 'heart' : 'call'); haptic(n % 4 ? 'medium' : 'heavy'); }, 1150);
    this.end = window.setTimeout(() => c.decline(true), RING);
  }
  /** (Re)lights the frame: changing the screen underneath puts all fire out. */
  light() { this.party.blaze(true, [() => this.box.querySelector('.flame'), () => this.box.querySelector('.go')]); }

  hide() {
    if (!this.open) return;
    this.open = '';
    clearInterval(this.beat); clearTimeout(this.end);
    this.party.blaze(false);
    this.box.hidden = true; this.box.innerHTML = ''; this.actions.clear();
  }
}
