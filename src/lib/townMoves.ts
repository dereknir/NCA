/** 情景箱的擺法規則, 靠近看才用得到的 (townNear.ts 用): 車開到哪裡要停、轉方向。掛回 TownLayout 上, 叫法跟其他規則一樣 */
import { nudges } from './roomLayout';
import { EPS, GAP, TownLayout, ceil6, floor6, type Model } from './townLayout';

declare module './townLayout' {
  interface TownLayout { limits(i: Model): [number, number]; rotate(i: Model, dk: number): number }
}

class Moves extends TownLayout {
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
