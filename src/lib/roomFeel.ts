/**
 * 布置時看得出東西是鬆的 (收納箱打開才載): 能動的一圈細亮邊, 榻榻米上淡淡的格線; 打開的時候從箱子往外一件一件跳一下, 蓋上的時候一起落定。
 * 收藏盤、情景箱近看也一樣 (沒有格線)。不要動畫的人只有亮邊、格線和明暗。
 */
import { ROOM_D, ROOM_W, type Item } from './roomLayout';
import { canvas, loose, rim, type Pic, type Stage } from './stage';
import type { StorageRoom } from './storageRoom';

const EDGE = '#fffbe6', GRID = 30, MS = 600, HOP = 210, UP = 9, SHUT = 340, DROP = 180;   // 格線幾公分一條; 全部跳完、跳一下多久 (毫秒), 跳多高 (螢幕像素); 蓋子蓋到底的時候、落定多久
/** 要跳的一件: 平常的圖 (每一格再拿一次, 跳到一半可能轉了)、在螢幕的哪裡 */
export interface Loose { it: object; pic(): Pic | undefined; rect: { x: number; y: number; w: number; h: number } | null; with?: object }

const still = matchMedia('(prefers-reduced-motion: reduce)');
/** 圖高 n 個螢幕像素 */
const raised = (stage: Stage, p: Pic, n: number): Pic => ({ ...p, ay: p.ay + Math.round(n / stage.zoom.s) });

/** 從箱子 (bx, by) 往外, 近的先跳。with: 站在它上面, 跟著它一起跳 */
export function wake(stage: Stage, list: Loose[], bx: number, by: number) {
  if (still.matches) return;
  const v = stage.vp.getBoundingClientRect(), far = ({ rect: r }: Loose) => r ? Math.hypot(v.left + r.x + r.w / 2 - bx, v.top + r.y + r.h / 2 - by) : 0;
  const first = list.filter(o => !o.with).sort((a, b) => far(a) - far(b)), gap = Math.min(70, (MS - HOP) / Math.max(1, first.length - 1));
  for (const o of list) {
    const wait = gap * first.findIndex(f => f.it === (o.with ?? o.it)), all = wait + HOP, pic = o.pic(); if (!pic) continue;
    stage.play(o.it, all, t => raised(stage, o.pic() ?? pic, UP * Math.sin(Math.PI * Math.max(0, t * all - wait) / HOP)));
  }
}
/** 蓋子蓋到底, 一起輕輕落定一下 */
export function rest(stage: Stage, list: Loose[]) {
  if (still.matches) return;
  const all = SHUT + DROP; for (const o of list) { const pic = o.pic(); if (pic) stage.play(o.it, all, t => raised(stage, o.pic() ?? pic, UP / 2 * Math.sin(Math.PI * Math.max(0, t * all - SHUT) / DROP))); }
}

/** 亮邊和格線: 開、關 */
export function dress(room: StorageRoom, on: boolean) {
  const rims = new WeakMap<object, Map<string, HTMLCanvasElement>>(), grids = new Map<string, HTMLCanvasElement>(), thick = (s: number) => Math.max(1, Math.round(1.2 / s));
  loose.rim = on ? (g, p, x, y, s) => {
    const d = thick(s), key = [d, p.sx, p.sy, p.w, p.h].join(); let all = rims.get(p.im), cv = all?.get(key); if (!all) rims.set(p.im, all = new Map());   // 記在圖上: 跳的時候每一格都是同一圈
    if (!cv) all.set(key, cv = rim(p, d, EDGE)); g.drawImage(cv, x - d, y - d);
  } : null;
  loose.mat = on ? g => {
    const d = thick(room.zoom.s), key = room.view + d; let cv = grids.get(key);
    if (!cv) {
      const { pic, x, y } = room.floor, q = canvas(pic.w, pic.h), dot = (a: number, b: number) => { const [X, Y] = room.corner(a, b, 0); q.fillRect(X - x, Y - y, d, 1); }; q.fillStyle = '#fff';
      for (let a = GRID; a < ROOM_W; a += GRID) for (let b = 0; b <= ROOM_D; b += .5) dot(a, b);
      for (let b = GRID; b < ROOM_D; b += GRID) for (let a = 0; a <= ROOM_W; a += .5) dot(a, b);
      q.globalCompositeOperation = 'destination-in'; q.drawImage(pic.im, pic.sx, pic.sy, pic.w, pic.h, 0, 0, pic.w, pic.h); grids.set(key, cv = q.canvas);
    }
    g.globalAlpha = .3; g.drawImage(cv, room.floor.x, room.floor.y); g.globalAlpha = 1;
  } : null;
}
export const inRoom = (room: StorageRoom): Loose[] => room.layout.items.filter(i => i.on !== 'tray').map((i: Item) => ({ it: i, pic: () => room.body(i), rect: room.rect(i), with: i.on === 'table' ? room.layout.table : undefined }));
