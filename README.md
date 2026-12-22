<div align="center">

<img src="docs/cover.jpg" alt="Stick With It" width="100%" />

# Stick With It

**Липкая капля против гравитации. Тяни, отпускай, держись!**

[![Играть в Telegram](https://img.shields.io/badge/Играть-в_Telegram-2fbcff?style=for-the-badge&logo=telegram&logoColor=white)](https://t.me/stickswithit_bot)
[![Открыть в браузере](https://img.shields.io/badge/Открыть-в_браузере-f0824a?style=for-the-badge)](https://indigosmart.ru/stick/)

[![CI](https://github.com/n1ghtmare-dev/stick-with-it/actions/workflows/ci.yml/badge.svg)](https://github.com/n1ghtmare-dev/stick-with-it/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![Runtime deps](https://img.shields.io/badge/runtime_dependencies-0-3fae3a)
![Bundle](https://img.shields.io/badge/JS-~43_KB_gzip-ffd257)
![License](https://img.shields.io/badge/license-MIT-lightgrey)

<img src="docs/gameplay.gif" alt="Геймплей" width="320" />

</div>

## Что внутри

| Режим | |
|---|---|
| **30 уровней** | 5 миров по 6 уровней, у каждого свои механики. Три звезды: финиш, все капли, мало прыжков |
| **Свободный мир** | Бесконечный и общий для всех. Вверх космос, на восток джунгли, вниз фабрика, на запад ледник. Компас ведёт к кристаллам |
| **Подъём** | Бесконечная башня, снизу догоняет жижа. «Трасса дня» одинакова у всех игроков |

Ещё есть гардероб с 12 окрасами и 6 шапками, 14 достижений, ежедневный подарок, русский и английский языки.

<img src="docs/worlds.jpg" alt="Пять миров" width="100%" />

**Механики:** бочки с отдачей, реактивные бочки, шипы, пилы, лазеры, грибы-батуты, качели, осыпающиеся платформы, лёд, ветер, воздушные рывки, пушки, шестерни, порталы, планеты со своей гравитацией.

## Управление

Потяни в любом месте экрана и отпусти, как рогатку. Время при прицеливании замедляется. В настройках есть прямое управление: куда тянешь, туда и летишь. На компьютере `R` перезапускает уровень, `Esc` ставит паузу.

## Как это сделано

- **Физика с фиксированным шагом 120 Гц** и интерполяцией кадров. Она детерминирована и не знает о браузере, поэтому один и тот же код работает в игре, тестах и солвере.
- **Солвер уровней** ищет прохождение на настоящей физике. Он доказал, что все 30 уровней и каждая капля достижимы, и посчитал норму прыжков.
- **Собственный рендер на WebGL2**: один батч, статичные меши островов, трафарет для пятен краски, шейдерное небо. На слабых устройствах разрешение снижается само.
- **Капля** — кольцо из 36 пружин. Она сплющивается, вытягивается, моргает и пугается.
- **Звук целиком синтезируется** в Web Audio, включая музыку со своим настроением для каждого мира.
- **Прогресс** хранится локально и в Telegram CloudStorage, сохранения с разных устройств объединяются.

```text
src/
├─ game/       sim.ts (физика) · levels.ts · builder.ts (DSL уровней) · worldgen.ts · game.ts · store.ts
├─ render/     gl.ts · terrain.ts · blob.ts · fx.ts · atlas.ts
├─ audio/      синтезатор эффектов и музыки
├─ platform/   Telegram Mini Apps SDK
└─ ui/         меню и HUD
tools/solve.ts солвер уровней
art/           исходники графики
```

## Запуск

Нужен Node.js 24 или новее.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # тесты физики, генерации мира и сохранений
npm run solve      # проверить проходимость всех уровней
npm run build      # статическая сборка в dist/
```

### Свой уровень

```ts
L('Бочки', 'Barrel Hop', (b) => {
  b.start(-40, -30);
  b.isle(-60, 140, 400, 300);
  b.barrel(480, -40);
  b.isle(1100, -120, 420, 420, { patch: [['l', 0, 0.5, SPIKE]] });
  b.gem(480, -190, 700, -300, 900, -380);
  b.goal(1130, -420);
}),
```

Добавь его в `src/game/levels.ts` и запусти `npm run solve -- --write`: солвер проверит уровень и запишет норму прыжков.

### Свой бот

Сборка из `dist/` — обычная статика, её можно положить на любой HTTPS-хостинг. В [@BotFather](https://t.me/BotFather) укажи адрес в настройках Mini App, а имя бота поменяй в `src/platform/telegram.ts`.

## Благодарности

Графика создана с помощью GPT. Шрифт [Balsamiq Sans](https://fonts.google.com/specimen/Balsamiq+Sans) распространяется по лицензии OFL. Код доступен по лицензии [MIT](LICENSE).
