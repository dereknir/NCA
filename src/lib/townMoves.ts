/** 情景箱的擺法規則, 布置、靠近看才用得到的 (roomEdit.ts、townNear.ts 用): 車開到哪裡要停、轉方向、從收納箱放進來。掛回 TownLayout 上, 叫法跟其他規則一樣 */
import { nudges } from './roomLayout';
import { EPS, GAP, TOWN_D, TOWN_W, TownLayout, ceil6, floor6, overlap, type Model } from './townLayout';

declare module './townLayout' {
  interface TownLayout { limits(i: Model): [number, number]; rotate(i: Model, dk: number): number; spare(id: string): Model; join(i: Model): boolean }
}

class Moves extends TownLayout {
  /** 不在箱子裡的一件, 站在預設的位置 */
  spare(id: string) { return this.make(this.data.home.find(h => h[0] === id)!, 'star'); }
  /** 放進來: 原地、最近的空位, 都沒有就挪開擋到的。回傳放不放得下 */
  join(i: Model) { if (this.valid(i) || this.find(i)) { this.items.push(i); return true; } return this.squeeze(i); }
  /** 大的沒有空位了: 挑擋到最少的地方放, 擋到的挪到最近的空位, 其他的不動 */
  private squeeze(i: Model) {
    const all = this.items, size = (o: Model) => (o.box[2] - o.box[0]) * (o.box[3] - o.box[1]), tries = new Map<string, { x: number; y: number; k: number; hit: Model[]; cost: number }>();
    this.items = [];
    for (const k of [0, 1, 2, 3]) {
      if (!this.data.turns[i.id][k]) continue; i.k = k; const [w, d] = this.turn(i).fp;
      for (let y = 0; y <= TOWN_D - d; y += 2) for (let x = 0; x <= TOWN_W - w; x += 2) {
        if (!this.move(i, x, y)) continue;
        const hit = all.filter(o => overlap(i.box, o.box)), key = k % 2 + hit.map(o => o.id).join(), cost = hit.reduce((n, o) => n + 40 + size(o), 0);
        if (!tries.has(key)) tries.set(key, { x, y, k, hit, cost });
      }
    }
    for (const t of [...tries.values()].sort((a, b) => a.cost - b.cost).slice(0, 60)) {
      i.k = t.k; this.items = all.filter(o => !t.hit.includes(o)); this.move(i, t.x, t.y); this.items.push(i);
      for (const o of t.hit) o.run = null; const was = t.hit.map(o => ({ ...o })); if ([...t.hit].sort((a, b) => size(b) - size(a)).every(o => this.find(o) && this.items.push(o))) return true;
      t.hit.forEach((o, n) => Object.assign(o, was[n]));
    }
    this.items = all; return false;
  }
  /** 這台車往左往右最遠開到哪 (別台車前面留一點) */
  limits(i: Model): [number, number] {
    const w = i.box[2] - i.box[0]; let [lo, hi] = this.range(i.track!, w);
    for (const o of this.items) {
      if (o === i || o.track !== i.track) continue;
      if (o.box[2] <= i.box[0] + EPS) lo = Math.max(lo, ceil6(o.box[2] + GAP)); else if (o.box[0] >= i.box[2] - EPS) hi = Math.min(hi, floor6(o.box[0] - GAP - w));
    }
    return [lo, hi];
  }
  /** 轉四分之一圈 (在軌道上是掉頭), 放不下就挪到旁邊, 那個方向都不行就轉半圈。回傳轉了幾個四分之一圈, 0 = 轉不了 */
  rotate(i: Model, dk: number) {
    const was = { ...i }, a = this.turn(i).fp, cx = i.x + a[0] / 2, cy = i.y + a[1] / 2;
    for (const n of i.track ? [2 * dk] : [dk, 2 * dk]) {
      i.k = (was.k + n + 4) % 4; const b = this.turn(i).fp;
      for (const [dx, dy] of nudges(Math.max(...b) / 2)) if (this.move(i, cx - b[0] / 2 + dx, cy - b[1] / 2 + dy)) return n;
      Object.assign(i, was);
    }
    return 0;
  }
}
for (const [name, it] of Object.entries(Object.getOwnPropertyDescriptors(Moves.prototype))) if (name !== 'constructor') Object.defineProperty(TownLayout.prototype, name, it);
