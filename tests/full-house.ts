import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/** 每一件都有的人 */
export const EVERY: string[] = JSON.parse(readFileSync('public/gacha/objects.json', 'utf8')).objects.map((o: { id: string }) => o.id);
/** 三間擺滿的房間: 樂器多的、過日子的、怪東西多的 */
export const ROOMS: unknown[][][] = JSON.parse(readFileSync('tests/fixtures/rooms.json', 'utf8'));
/** 每一件都有, 前三間是上面那三間 (一件只在一間, 前面的先) */
export const fullHouse = (page: Page) => page.addInitScript(([ids, rooms]) => {
  if (localStorage.getItem('nishina-gacha-objects')) return;
  localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: Object.fromEntries((ids as string[]).map(i => [i, 1])), coins: 0, stock: 3, day: '2027-01-01' }));
  const seen = new Set<unknown>(), [first, ...rest] = (rooms as unknown[][][]).map(items => { const mine = items.filter(r => !(seen.has(r[0]) || (seen.has('one-room-03') && r[1] === 'table'))); for (const r of mine) seen.add(r[0]); return { v: 1, items: mine }; });
  localStorage.setItem('nishina-storage-room', JSON.stringify(first)); localStorage.setItem('nishina-storage-tower', JSON.stringify({ v: 1, at: 0, rooms: [null, ...rest] }));
}, [EVERY, ROOMS] as const);
