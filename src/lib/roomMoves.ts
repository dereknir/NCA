/**
 * 收納房間的擺放規則, 開頁用不到的那一半 (碰到房間才載): 被擋住就滑過去、直接放到隔壁、轉四分之一圈、替拿出來的東西找空位。
 * 掛回 RoomLayout 上, 叫法跟其他規則一樣; 用到的檔要 import 這一份。
 */
import { CELLS, ROOM_D, RoomLayout, SHELF, type Box, type Item, type Where } from './roomLayout';
import { EPS, TABLE_R, hit, nudges } from './roomThings';

declare module './roomLayout' {
  interface RoomLayout {
    slide(i: Item, tx: number, tv: number): void;
    hop(i: Item, x: number, v: number): boolean;
    spin(i: Item, dk: number): number;
    turn(i: Item, dk: number): boolean;
    spotOf(i: Item): [Where, number, number];
    raise(kind: 'tray' | 'town'): void;
    hidden(i: Item, by: Item[]): number;
    spot(i: Item): boolean;
  }
}

/** 從 p 往鏡頭的方向 d 看過去, 有沒有被這一件擋到 */
const blocks = (p: number[], d: number[], b: Box) => {
  let near = 0, far = Infinity;
  for (let n = 0; n < 3; n++) { if (d[n]) { near = Math.max(near, (b[n] - p[n]) / d[n]); far = Math.min(far, (b[n + 3] - p[n]) / d[n]); } else if (p[n] <= b[n] || p[n] >= b[n + 3]) return false; }
  return far > near + EPS;
};
const EYES = [[1, 1, .8], [0, 1, .4]];   // 鏡頭的方向: 斜角、正面
/** 兩種視角裡, a 最多有幾成被 by 那幾件擋住 (用方塊估的) */
const cover = ([x0, y0, z0, x1, y1, z1]: Box, by: Box[]) => {
  const at = [1 / 6, 1 / 2, 5 / 6].flatMap(u => [1 / 8, 3 / 8, 5 / 8, 7 / 8].map(w => [x0 + (x1 - x0) * u, (y0 + y1) / 2, z0 + (z1 - z0) * w]));
  return Math.max(...EYES.map(d => at.filter(p => by.some(b => blocks(p, d, b))).length / at.length));
};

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

  /** 存檔裡的寫法: 哪一面、第二和第三個數字 */
  spotOf(i: Item): [Where, number, number] { return i.on === 'tray' ? [i.on, i.u!, i.v!] : [i.on, i.x, i.on === 'wall' ? i.z : i.y]; }

  /** 把收藏盤 (情景箱) 擺上櫃頂, 擋到的挪到最近的空位 */
  raise(kind: 'tray' | 'town') {
    this[kind] = true; const moved = this.items.filter(i => i.on === 'top' && !this.fits(i)); this.remove(...moved);
    for (const i of moved) if (this.put(i, 'top', i.x, i.y, 90) || this.spot(i)) this.add(i);
  }

  hidden(i: Item, by: Item[]) { return cover(this.box(i), by.map(o => this.box(o))); }
  /** 這個位置有多糟: 自己被擋住、擋住別件和長邊櫃, 各讓 free 成 */
  private cost(i: Item, free = .4) {
    const b = this.box(i), rest = this.items.filter(o => o !== i && o.on !== 'tray').map(o => this.box(o)), over = (n: number) => Math.max(0, n - free);
    return [...rest, [SHELF.x, SHELF.y, 0, SHELF.x + SHELF.w, SHELF.y + SHELF.d, SHELF.h] as Box].reduce((n, o) => n + over(cover(o, [b])), 2 * over(cover(b, rest)));
  }
  /** 地上的跟別件隔 cm 公分 */
  private apart(i: Item, cm: number) { const [x0, y0, , x1, y1] = this.box(i); return i.on !== 'floor' || !this.items.some(o => o !== i && o.on === 'floor' && hit([x0 - cm, y0 - cm, 0, x1 + cm, y1 + cm, ROOM_D], this.box(o))); }
  /** 替它找一個空位 (從收納箱點出來的、鍵盤拿出來的): 小的先上矮桌, 再來長邊櫃頂、格子, 大的在地上, 高的靠後牆。先找看得到、不擋到別件的, 沒有就選擋得最少的 */
  spot(i: Item) {
    const [w, d, h] = this.dims(i.id, i.k);
    if (this.kinds[i.id].tray) return this.seat(i);
    if (this.hung(i.id)) return this.put(i, 'wall', 94 - w / 2, 110 - h / 2, 200);
    const t = this.table, small = this.kinds[i.id].rest !== 'floor' && Math.max(w, d, h) <= 40;
    const find = (ok: (i: Item) => boolean) => {
      const cells = () => CELLS.some((c, n) => this.put(i, n + 1, c.x, 0, 38, ok)), floor = () => h > 70 ? this.put(i, 'floor', 94 - w / 2, 0, 260, ok) : this.put(i, 'floor', 150 - w / 2, 165 - d / 2, 260, ok);
      if (small && t && this.put(i, 'table', t.x + 40 - w / 2, t.y + 40 - d / 2, TABLE_R, ok)) return true;
      if (small && this.put(i, 'top', 270 - w / 2, 25 - d / 2, 90, ok)) return true;
      return small ? cells() || floor() : floor() || cells();
    };
    let least = Infinity, best: Item | null = null;
    if (find(i => this.apart(i, 25) && !this.cost(i, .1)) || find(i => this.apart(i, 8) && !this.cost(i)) || find(i => { const c = this.cost(i); if (c < least) { least = c; best = { ...i }; } return !c; })) return true;
    if (best) Object.assign(i, best);
    return !!best;
  }
}
for (const [name, it] of Object.entries(Object.getOwnPropertyDescriptors(Moves.prototype))) if (name !== 'constructor') Object.defineProperty(RoomLayout.prototype, name, it);
