/** 小樓的縮圖裡, 那一間擺的小物 (roomThings.ts 帶著, 擺了東西的人才載) */
import { SHELF, TABLE, TOWN, TRAY, type Item } from './roomLayout';
import type { Floor, Small } from './roomTower';

/** 正面視角, 一公分是圖上兩個像素 (storageRoom.ts 的 corner)。g: 縮成四分之一的空房間 */
export function furnish(g: CanvasRenderingContext2D, d: Small, sheet: HTMLImageElement, L: Floor) {
  const [ax, ay] = d.at, [cx, cy] = d.crop, t = L.table, front = SHELF.y + SHELF.d;
  const top = (id: string, { x, y }: { x: number; y: number }): Item => ({ id, on: 'top', x, y, z: SHELF.h, k: 0 }), all = [...L.tray ? [top('tray', TRAY)] : [], ...L.town ? [top('town', TOWN)] : [], ...L.items.filter(i => i.on !== 'left')];   // 左牆從正面看不到
  // 後面的先畫: 站在別的東西上的, 跟著它站的那一件算前後
  const far = (i: Item) => { const y = i.y + (L.kinds[L.as(i)]?.size[i.k % 2 ? 0 : 1] ?? 0); return i.on === 'wall' ? [-1, 0, y] : i.on === 'floor' ? [y, 0, y] : i.on === 'table' ? [t!.y + L.kinds[TABLE].size[1], 1, y] : [front, i.on === 'tray' ? 2 : 1, y]; };
  const order = all.map(i => ({ i, f: far(i) })).sort((a, b) => a.f[0] - b.f[0] || a.f[1] - b.f[1] || a.f[2] - b.f[2]);
  const draw = ([w, h, px, py, sx, sy]: number[], x: number, y: number, z: number) => { const X = ax + x * 2, Y = ay + Math.floor(.4 * (y * 2 + 16) + .5) - Math.round(z * 2); g.drawImage(sheet, sx, sy, w, h, Math.round((X - cx) / d.q) - px, Math.round((Y - cy) / d.q) - py, w, h); };
  for (const { i } of order) {
    const cuts = d.things[L.as(i)] ?? d.things[i.id]; draw(cuts[i.k % cuts.length], i.x, i.y, i.z);
    if (i.id === 'town') for (const m of [...L.models ?? []].sort((a, b) => a.box[3] - b.box[3])) draw(d.models[m.id][m.k], TOWN.x + 1 + m.x, TOWN.y + 1 + m.y, SHELF.h + 2);   // 路面比櫃頂高 2 公分
  }
}
