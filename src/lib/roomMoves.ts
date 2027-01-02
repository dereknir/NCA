/**
 * 收納房間的擺放規則, 布置才用得到的那一半 (打開箱子才載): 被擋住就滑過去、直接放到隔壁、轉四分之一圈。
 * 掛回 RoomLayout 上, 叫法跟其他規則一樣; 用到的檔要 import 這一份。
 */
import { RoomLayout, type Item } from './roomLayout';
import { nudges } from './roomRules';

declare module './roomLayout' {
  interface RoomLayout {
    slide(i: Item, tx: number, tv: number): void;
    hop(i: Item, x: number, v: number): boolean;
    spin(i: Item, dk: number): number;
    turn(i: Item, dk: number): boolean;
  }
}

class Moves extends RoomLayout {
  /** 走一步; 桌上的東西一起走, 有一件過不去就都不動 */
  private step(i: Item, dx: number, dv: number) {
    const all = [i, ...this.kids(i)], v = i.on === 'wall' ? 'z' : 'y';
    for (const o of all) { o.x += dx; o[v] += dv; }
    if (all.every(o => this.fits(o))) return true;
    for (const o of all) { o.x -= dx; o[v] -= dv; }
    return false;
  }

  /** 在同一面上往 (tx, tv) 走, 一公分一公分走, 被擋住就沿著還能走的方向滑 (目的地放不下時用的)。tv 在牆上是 z, 其他是 y */
  slide(i: Item, tx: number, tv: number) {
    if (i.on === 'tray') return;
    const v = i.on === 'wall' ? 'z' : 'y', x0 = i.x, v0 = i[v], n = Math.max(Math.abs(tx - x0), Math.abs(tv - v0));
    const go = (gx: number, gv: number) => {
      const sx = Math.sign(gx - i.x), sv = Math.sign(gv - i[v]);
      return (sx && sv && this.step(i, sx, sv)) || (sx && this.step(i, sx, 0)) || (sv && this.step(i, 0, sv)) || false;
    };
    for (let s = 1; s <= n; s++) {
      const gx = x0 + Math.round((tx - x0) * s / n), gv = v0 + Math.round((tv - v0) * s / n);
      for (let g = 0; g < 3 && (i.x !== gx || i[v] !== gv) && go(gx, gv); g++);
    }
    for (let g = 0; g < 800 && (i.x !== tx || i[v] !== tv) && go(tx, tv); g++);
  }

  /** 在同一面上直接放到 (x, v) 旁邊三公分以內的空位 (中間隔著東西也過得去), 桌上的一起。放不下就不動, 回傳 false */
  hop(i: Item, x: number, v: number) {
    const kids = this.kids(i), was = [i, ...kids].map(o => ({ ...o }));
    this.items = this.items.filter(o => !kids.includes(o));
    const ok = this.put(i, i.on, x, v, 3);
    this.items = [...this.items, ...kids];
    for (const o of kids) { o.x += i.x - was[0].x; o.y += i.y - was[0].y; }
    if (ok && kids.every(o => this.fits(o))) return true;
    [i, ...kids].forEach((o, n) => Object.assign(o, was[n]));
    return false;
  }

  /** 轉四分之一圈; 那個方向放不下就轉半圈。回傳轉了幾個四分之一圈, 0 = 轉不了 */
  spin(i: Item, dk: number) { return [dk, 2 * dk].find(n => this.turn(i, n)) ?? 0; }
  /** 轉 dk 個四分之一圈 (1 從上面看是順時針), 以佔位的中心為軸; 放不下就挪到最近放得下的地方, 還是不行就完全不動 */
  turn(i: Item, dk: number) {
    if (this.hung(i.id) || i.on === 'tray') return false;
    const half = (id: string, k: number) => this.dims(id, k).slice(0, 2).map(n => Math.round(n / 2));
    const kids = this.kids(i), all = [i, ...kids], was = all.map(o => ({ ...o }));
    const h1 = half(i.id, i.k), px = i.x + h1[0], py = i.y + h1[1], k2 = (i.k + dk + 4) % 4, h2 = half(i.id, k2);
    const rel = kids.map(o => {
      const h = half(o.id, o.k), k = (o.k + dk + 4) % 4, n = half(o.id, k); let vx = o.x + h[0] - px, vy = o.y + h[1] - py;
      for (let q = (dk + 4) % 4; q--;) [vx, vy] = [-vy, vx];
      return { o, k, dx: vx - n[0], dy: vy - n[1] };
    });
    this.items = this.items.filter(o => !kids.includes(o));
    for (const [nx, ny] of nudges(Math.max(...this.dims(i.id, k2).slice(0, 2)) / 2)) {
      i.k = k2; i.x = px - h2[0] + nx; i.y = py - h2[1] + ny;
      if (!this.fits(i)) continue;
      const on = this.items;
      // 桌上的逐件放回去, 取整之後超出桌面的往旁邊挪一點
      if (rel.every(q => { q.o.k = q.k; const ok = this.put(q.o, 'table', i.x + h2[0] + q.dx, i.y + h2[1] + q.dy, 6); if (ok) this.items = [...this.items, q.o]; return ok; })) return true;
      this.items = on;
    }
    all.forEach((o, n) => Object.assign(o, was[n])); this.items = [...this.items, ...kids];
    return false;
  }
}
for (const [name, it] of Object.entries(Object.getOwnPropertyDescriptors(Moves.prototype))) if (name !== 'constructor') Object.defineProperty(RoomLayout.prototype, name, it);
