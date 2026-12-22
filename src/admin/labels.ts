/** Names of traffic sources and platforms, as the owner sees them. */
const SRC: Record<string, string> = { '': 'Без метки', app: 'Прямой вход', friend: 'Позвал друг', share: 'Кнопка «Поделиться»', story: 'Сторис', tiktok: 'TikTok', reels: 'Reels', shorts: 'Shorts', vk: 'VK Клипы', chats: 'Чаты', channel: 'Канал' };
const PLAT: Record<string, string> = { ios: 'iPhone', android: 'Android', android_x: 'Android', tdesktop: 'Компьютер', macos: 'Mac', web: 'Браузер', weba: 'Браузер', webk: 'Браузер' };
export const src = (s: string) => SRC[s] ?? s, plat = (s: string) => PLAT[s] ?? (s || 'неизвестно');
