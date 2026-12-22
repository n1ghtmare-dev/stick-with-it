# Сервер дуэлей и бот

```text
игра ──HTTPS /api/stick/*──► бэкенд сайта (stick_proxy.py) ──► main.ts на 127.0.0.1:8017
                                                                  ▲
Telegram ◄──long polling──► agent.ts (любая машина) ──────────────┘
```

- `main.ts` держит комнаты, счёт и друзей. Вниз идут server-sent events, вверх короткие POST-пачки: прокси хостинга не умеет WebSocket.
- `agent.ts` ведёт бота. Он вынесен отдельно, потому что хостинг не достаёт до Telegram.
- `stick_proxy.py` — маршрут для FastAPI, `install_proxy.py` подключает его к `main.py` с резервной копией.
- Оба игрока считают один и тот же мир (`src/game/duel.ts`). Сервер сводит пары, пересылает прыжки и решает раунд по тику гибели, а не по скорости сети. Подпись `initData` проверяется на сервере.

## Переменные

| Имя | Где | Зачем |
|---|---|---|
| `BOT_TOKEN` | оба | проверка подписи игроков, работа бота |
| `AGENT_KEY` | оба | общий секрет сервера и агента |
| `PORT`, `DATA_DIR` | `main.ts` | порт и папка с базой `db.json` |
| `API` | `agent.ts` | адрес сервера, например `https://example.com/api/stick` |
| `ADMIN_CLAIM` | `agent.ts` | кто откроет `/start admin_<код>` первым, станет владельцем и получит `/admin` |
| `COVER`, `STATE` | `agent.ts` | картинка приветствия и файл состояния |

## Админка

О каждом новом игроке бот пишет владельцу. Очередь хранится вместе с базой: при обрыве связи сообщение придёт позже, а толпа новичков придёт одним сообщением.

`admin.html` открывается из бота командой `/admin`. Сервер отдаёт `/api/stick/admin` только владельцу: проверяет подпись Telegram и id. Расчёты лежат в `src/admin/stats.ts`, сбор данных в `store.ts`.

## Запуск

```bash
npm run server          # локально, vite сам проксирует /api/stick
npm run build:server    # server-dist/server.mjs и server-dist/agent.mjs без зависимостей
node --env-file=.env server-dist/agent.mjs
```
