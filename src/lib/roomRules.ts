/**
 * 收納房間的擺放規則 (有小物、有存檔的人才載): 放不放得下、照存檔擺。滑、轉、找空位在 roomMoves.ts。
 * 掛回 RoomLayout 上, 叫法不變; 用到的檔要 import 這一份。
 */
import { CELLS, ROOM_D, ROOM_W, RoomLayout, SHELF, TABLE, TABLE_Z, TOWN, TRAY, axes, clamp, trayCell, walled, type Box, type Item, type Row, type Where } from './roomLayout';

declare module './roomLayout' {
  interface RoomLayout {
    hung(id: string): boolean;
    stands(id: string): boolean;
    areas(id: string, on: Where): number[][];
    takes(id: string, on: Where, k?: number): boolean;
    fits(i: Item): boolean;
    home(id: string, cell?: number): [number, number];
    seat(i: Item, u?: number, v?: number, ok?: (x: number, y: number) => boolean): boolean;
    spotOf(i: Item): [Where, number, number];
    put(i: Item, on: Where, x: number, v: number, reach: number, ok?: (i: Item) => boolean): boolean;
    lay(rows: Row[]): Row[];
    covered(kind: 'tray' | 'town', rows: Row[]): boolean;
  }
}

export const TABLE_R = 38, EPS = 1e-6;
const CELL_W = 38.75, CELL_H = 26.75;
/** 長押的上緣多高 */
export const RAIL = 188;
/** 牆上能掛的幾塊: 牆面、長押上面的白牆 [從, 到, z0, z1]。左牆的拉門前面、開關那根柱子不行 */
const WALLS = { wall: [[10, 178, 20, 174], [190, 349, 190, 228]], left: [[10, 166, 20, 174], [10, 166, 190, 228], [178, 266, 190, 228]] };

/** 深 d 的東西靠著格子前緣時的 y */
const front = (d: number) => Math.floor(SHELF.y + SHELF.d - d);
const fine = (n: number) => Math.round(n * 20) / 20;
export const hit = (a: Box, b: Box) => a[0] < b[3] - EPS && b[0] < a[3] - EPS && a[1] < b[4] - EPS && b[1] < a[4] - EPS && a[2] < b[5] - EPS && b[2] < a[5] - EPS;
/** 固定在櫃頂上的一件佔的地方 */
export const onTop = (o: typeof TOWN): Box => [o.x, o.y, SHELF.h, o.x + o.w, o.y + o.d, SHELF.h + o.h];

const NUDGE = new Map<number, [number, number][]>();
/** 半徑 r 公分以內的整數位移, 由近到遠 (找遠一點的空位時四公分一格) */
export function nudges(r: number) {
  const q = r > 40 ? 4 : 1;
  r = Math.floor(r / q) * q;
  let a = NUDGE.get(r);
  if (!a) {
    a = [];
    for (let dy = -r; dy <= r; dy += q) for (let dx = -r; dx <= r; dx += q) if (dx * dx + dy * dy <= r * r) a.push([dx, dy]);
    a.sort((p, q) => p[0] ** 2 + p[1] ** 2 - q[0] ** 2 - q[1] ** 2);
    NUDGE.set(r, a);
  }
  return a;
}

class Rules extends RoomLayout {
  /** 能掛牆的 */
  hung(id: string) { return !['floor', 'tabletop', 'flat'].includes(this.kinds[id].rest); }
  /** 能放下來的 */
  stands(id: string) { return !this.hung(id) || `${id}-stand` in this.kinds; }
  /** 那一面牆上能待的範圍 [從, 到, z0, z1] */
  areas(id: string, on: Where) {
    const [w, , h] = this.kinds[id].size, { rest, hook, was } = this.kinds[id], back = on === 'wall';
    if (rest === 'lean') return back ? [[0, SHELF.x, 0, h]] : [];
    let all = WALLS[on as 'wall'];
    if (rest !== 'wall') { const z = Math.round(RAIL - (hook ?? h) + (was?.[1] ?? 0)), [[a, b, low], ...rest] = all; all = [[a, b, Math.min(low, z), z + h], ...rest]; }   // 掛在長押下的最高到那裡; 珠簾太長, 就只有那個高度
    const fit = all.filter(a => w <= a[1] - a[0] && h <= a[3] - a[2] + EPS);
    return fit.length || !back ? fit : [[2, 186, RAIL - h, RAIL]];   // 整面的窗簾: 從長押掛下來
  }

  /** 這件東西 (不管現在有沒有別的東西) 放不放得進那一面 */
  takes(id: string, on: Where, k = 0) {
    if (this.kinds[id].tray || on === 'tray') return !!this.kinds[id].tray && on === 'tray' && this.tray;
    if (walled(on)) return this.hung(id) && !!this.areas(id, on).length;
    if (!this.stands(id)) return false;
    const [w, d, h] = this.dims(this.as({ id, on }), k);
    if (on === 'floor') return true;
    if (id === TABLE || (this.hung(id) && h > 120)) return false;   // 高的架子 (燈籠、衣服) 只站地上
    if (on === 'table') return !!this.table && Math.hypot(w, d) <= 2 * TABLE_R;
    return on === 'top' ? w <= SHELF.w && d <= SHELF.d : w <= CELL_W - .5 && d <= 40 && h <= CELL_H;
  }

  fits(i: Item) {
    const b = this.box(i), [x0, y0, z0, x1, y1, z1] = b;
    const within = (l: number, r: number, n: number, f: number) => x0 >= l - EPS && x1 <= r + EPS && y0 >= n - EPS && y1 <= f + EPS;
    if (!this.takes(i.id, i.on, i.k)) return false;
    if (i.on === 'tray') return this.seat({ ...i }, i.u, i.v, (x, y) => x === i.u && y === i.v);
    if (walled(i.on)) { const [u0, u1] = i.on === 'wall' ? [x0, x1] : [y0, y1]; if (!this.areas(i.id, i.on).some(a => u0 >= a[0] - EPS && u1 <= a[1] + EPS && z0 >= a[2] - EPS && z1 <= a[3] + EPS)) return false; }
    else if (i.on === 'floor') { if (!within(0, ROOM_W, 0, ROOM_D) || hit(b, [SHELF.x, SHELF.y, 0, SHELF.x + SHELF.w, SHELF.y + SHELF.d, SHELF.h])) return false; }
    else if (i.on === 'top') { if (!within(SHELF.x, SHELF.x + SHELF.w, SHELF.y, SHELF.y + SHELF.d) || (this.tray && hit(b, onTop(TRAY))) || (this.town && hit(b, onTop(TOWN)))) return false; }
    else if (i.on === 'table') {
      const t = this.table!;
      if ([x0, x1].some(x => [y0, y1].some(y => Math.hypot(x - t.x - 40, y - t.y - 40) > TABLE_R + EPS))) return false;
    } else { const c = CELLS[i.on - 1]; if (!within(c.x, c.x + CELL_W, front(y1 - y0), front(0))) return false; }
    return this.items.every(o => o === i || !hit(b, this.box(o)));
  }

  /** 它在收藏盤上原本的位置, 或第 cell 格裡同一個地方 */
  home(id: string, cell = this.kinds[id].tray!.cell): [number, number] { const { dx, dy } = this.kinds[id].tray!, c = trayCell(cell); return [fine(c.x + dx), fine(c.y + dy)]; }
  /**
   * 放到收藏盤上的 (u, v) (沒有說就是原本的位置)。放不下就放最近放得下的地方; 都沒有就不動, 回傳 false。ok: 還要合的條件
   * 最近的空位一定貼著什麼 (格子的邊、別件的邊), 不然就是正對著要去的地方, 所以只要試這幾條線的交點。
   */
  seat(i: Item, u = this.home(i.id)[0], v = this.home(i.id)[1], ok = (_x: number, _y: number) => true) {
    if (!this.takes(i.id, 'tray')) return false;
    const [w, d] = this.kinds[i.id].size, by = this.items.filter(o => o.id !== i.id && o.on === 'tray').map(o => { const [a, b] = this.kinds[o.id].size; return [o.u! - w, o.v! - d, o.u! + a, o.v! + b]; });
    let far = Infinity, at: [number, number] | undefined;
    for (let n = 0; n < TRAY.cols * TRAY.rows; n++) {
      const c = trayCell(n), line = (to: number, lo: number, hi: number, a: number) => hi < lo - EPS ? [] : [clamp(to, lo, hi), ...by.flatMap(b => [b[a], b[a + 2]])].map(fine).filter(x => x > lo - EPS && x < hi + EPS);
      for (const x of line(u, c.x, c.x + TRAY.cw - w, 0)) for (const y of line(v, c.y, c.y + TRAY.cd - d, 1)) {
        const r = Math.hypot(x - u, y - v);
        if (r < far - EPS && ok(x, y) && !by.some(b => x > b[0] + EPS && x < b[2] - EPS && y > b[1] + EPS && y < b[3] - EPS)) { far = r; at = [x, y]; }
      }
    }
    if (!at) return false;
    // 房間裡的圖: 半公分一格, 而且 x + y 是整數 (斜角的圖是照這個算的)
    const [p, q] = at.map(n => n * 2); let x = Math.round(p), y = Math.round(q);
    if ((x + y) % 2) { if (Math.abs(p - x) >= Math.abs(q - y)) x += p >= x ? 1 : -1; else y += q >= y ? 1 : -1; }
    Object.assign(i, { on: 'tray', u: at[0], v: at[1], x: TRAY.x + x / 2, y: TRAY.y + y / 2, z: SHELF.h + TRAY.felt, k: 0 }); return true;
  }
  /** 存檔裡的寫法: 哪一面、第二和第三個數字 */
  spotOf(i: Item): [Where, number, number] { const [a, b] = axes(i.on); return i.on === 'tray' ? [i.on, i.u!, i.v!] : [i.on, i[a], i[b]]; }

  /** 放到某一面上最靠近 (x, v) 的空位 (左牆的 x 是 y), 最多挪 reach 公分。放不下就不動, 回傳 false。ok: 還要合的條件 (附近的逐格試, 遠的 12 公分試一格) */
  put(i: Item, on: Where, x: number, v: number, reach: number, ok?: (i: Item) => boolean) {
    if (on === 'tray') return this.seat(i, x, v);
    if (!this.takes(i.id, on, i.k)) return false;
    const was = { ...i }, [a, b] = axes(on), hang = walled(on); i.on = on; i.x = i.y = 0; if (hang) i.k = on === 'left' ? 3 : 0;
    const [w, d, h] = this.dims(this.as(i), i.k);
    i.z = on === 'table' ? TABLE_Z : on === 'top' ? SHELF.h : typeof on === 'number' ? CELLS[on - 1].z : 0;
    let lo = [0, 0], hi = [ROOM_W - w, ROOM_D - d];
    if (hang) {
      const near = this.areas(i.id, on).map(a => [a[0], a[2], a[1] - (on === 'left' ? d : w), a[3] - h])
        .sort((a, b) => Math.hypot(x - clamp(x, a[0], a[2]), v - clamp(v, a[1], a[3])) - Math.hypot(x - clamp(x, b[0], b[2]), v - clamp(v, b[1], b[3])))[0];
      lo = [near[0], near[1]]; hi = [near[2], near[3]];
    } else if (on === 'top') { lo = [SHELF.x, SHELF.y]; hi = [SHELF.x + SHELF.w - w, SHELF.y + SHELF.d - d]; }
    else if (typeof on === 'number') { const c = CELLS[on - 1]; lo = [Math.ceil(c.x), front(d)]; hi = [c.x + CELL_W - w, front(d)]; }
    // 高度固定的 (整面的窗簾、靠牆腳的) 不取整
    const px = clamp(Math.round(x), lo[0], Math.floor(hi[0] + EPS)), pv = hi[1] - lo[1] < 1 ? lo[1] : clamp(Math.round(v), lo[1], Math.floor(hi[1] + EPS));
    let tried = 0;
    for (const [dx, dv] of nudges(reach)) {
      if (tried > 120 && (dx % 12 || dv % 12)) continue;
      i[a] = px + dx; i[b] = pv + dv;
      if (!this.fits(i)) continue;
      if (!ok || ok(i)) return true;
      tried++;
    }
    Object.assign(i, was);
    return false;
  }

  /** 照存檔擺 [id, 面, x, y (後牆 x, z; 左牆 y, z), k]。先放還能在原位的, 再放要挪的 (櫃頂後來多了收藏盤、情景箱), 才不會占掉別件的位置。回傳放不下的 */
  lay(rows: Row[]) {
    const left = (todo: Row[], place: (i: Item, r: Row) => boolean) => todo.filter(r => { const i: Item = { id: r[0], on: r[1], x: r[2], y: 0, z: 0, k: r[4] }, ok = place(i, r); if (ok) this.add(i); return !ok; });
    // 收藏盤以前存的是第幾格 (第三個數字是 0); 新的第三個數字至少是框的寬度
    const tray = (i: Item, [id, on, x, v]: Row) => on !== 'tray' ? this.seat(i) : this.seat(i, ...(v ? [x, v] as const : this.home(id, x >= 0 && x < TRAY.cols * TRAY.rows ? Math.floor(x) : undefined)));
    const moved = left(rows, (i, r) => this.kinds[r[0]].tray ? r[1] === 'tray' && tray(i, r) : this.put(i, r[1], r[2], r[3], 0));
    return left(moved, (i, r) => { const [id, on, x, v] = r; return this.kinds[id].tray ? tray(i, r) : this.put(i, on, x, v, on === 'top' || this.kinds[id].was ? 90 : 3) || (on === 'top' && (this.spot?.(i) ?? !(this.short = true))); });
  }

  /** 存檔裡擺在櫃頂的, 有沒有占到收藏盤 (情景箱) 的位置 */
  covered(kind: 'tray' | 'town', rows: Row[]) { return rows.some(([id, on, x, y, k]) => on === 'top' && hit(this.box({ id, on, x, y, z: SHELF.h, k }), onTop(kind === 'tray' ? TRAY : TOWN))); }
}
for (const [name, it] of Object.entries(Object.getOwnPropertyDescriptors(Rules.prototype))) if (name !== 'constructor') Object.defineProperty(RoomLayout.prototype, name, it);
