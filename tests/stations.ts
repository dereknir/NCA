import { readFileSync } from 'node:fs';
import { groundOf } from '../src/lib/ground.mjs';

// 選單的每一站、房間裡點得到的東西、每一頁的地面: 都從網站自己的資料讀, 加一站不用回來改測試。
type Item = { name: string; href: string; planet: string; also?: Item[]; sub?: Item[] };
export interface Spot { k: string; sub: string; x: number; y: number; w: number; h: number; href?: string; act?: string }

export const bare = (path: string) => path.replace(/\/(index\.html)?$/, '') || '/';
export const ground = JSON.parse(readFileSync('src/data/ground.json', 'utf8'));
export const thingAt = (path: string) => groundOf(ground, path)?.thing as { id: string; printed?: boolean; act?: unknown } | undefined;

const nav = JSON.parse(readFileSync('src/data/site-nav.json', 'utf8')) as { groups: { name: string; items: Item[] }[] };
/** 選單上的星球, 一顆一頁; under = 底下還有的頁 */
export const STATIONS = nav.groups.flatMap(g => g.items.map(it => ({ name: it.name, href: it.href, under: [...(it.also ?? []), ...(it.sub ?? [])].map(p => ({ name: p.name, href: p.href })) })));

const { name, href } = (nav as unknown as { universe: Item }).universe;
/** 選單上每一頁叫什麼, 包括宇宙自己 */
export const NAMES = new Map([{ name, href }, ...STATIONS.flatMap(s => [s, ...s.under])].map(p => [bare(p.href), p.name]));

/** RoomScene.astro 的 SPOTS */
export const SPOTS: Spot[] = (() => {
  const list = readFileSync('src/components/RoomScene.astro', 'utf8').match(/const SPOTS: Spot\[\] = (\[[\s\S]*?\n\]);/)?.[1];
  if (!list) throw new Error('RoomScene.astro 裡找不到 SPOTS');
  return new Function(`return ${list}`)();
})();
/** 點了會帶著一起過去的那幾件 */
export const CARRIED = SPOTS.filter(s => s.href && thingAt(s.href)) as (Spot & { href: string })[];
