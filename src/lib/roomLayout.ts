/**
 * 收納房間的擺放規則: 每件東西能放在哪、擋不擋得住、怎麼滑、怎麼轉。只有計算, 不碰畫面 (畫面在 storageRoom.ts)。
 * 滑、轉、找空位只有布置才用得到, 在 roomMoves.ts。
 *
 * 單位是房間的公分: x 沿後牆往右、y 離後牆、z 往上。位置是佔位轉完之後的左後角, x、y 永遠是整公分。
 * 東西能放哪看它自己的 rest: 站著的 (floor / tabletop / flat) 放地上、矮桌、長邊櫃頂、長邊櫃八格; 靠牆的四種只沿著後牆移動, 不能轉。
 * 格子裡的一律靠前緣, 只能左右移: 放在裡面的話從正面看, 腳在暗處像浮著, 頭被上面的板子切掉。
 * 最長邊八公分以下的只放收藏盤 (長邊櫃頂上, 4 × 3 格): 格子裡任何地方都能放, 不超出格子、不疊在一起。
 */
export type Rest = 'floor' | 'tabletop' | 'flat' | 'wall' | 'hook' | 'hang' | 'lean';
export interface Kind { size: [number, number, number]; rest: Rest; hook?: number; tray?: Seat }
/** 收藏盤上原本的位置: 第幾格 (由左到右、由後到前 0–11)、離格子左後角多遠 (公分) */
export interface Seat { cell: number; dx: number; dy: number }
/** 1–8 是長邊櫃的格子 (下排 1–4、上排 5–8) */
export type Where = 'floor' | 'table' | 'top' | 'wall' | 'tray' | number;
/** u、v: 收藏盤上的位置 (從盤子的左後角算, 公分, 0.05 公分一格); x、y 是它在房間裡的, 半公分一格 */
export interface Item { id: string; on: Where; x: number; y: number; z: number; k: number; u?: number; v?: number }
export type Box = [number, number, number, number, number, number];

export const TABLE = 'one-room-03', TABLE_Z = 35;
export const ROOM_W = 360, ROOM_D = 270;
export const SHELF = { x: 187, y: 4, w: 165, d: 42, h: 68 };
/** 左緣、底; 每格寬 38.75、深 40.5 (前緣 y 46)、高 26.75 */
export const CELLS = Array.from({ length: 8 }, (_, i) => ({ x: 189 + (i % 4) * 40.75, z: i < 4 ? 10 : 38.75 }));
/** 收藏盤: 左後角、大小、絨布高出櫃頂多少; 格子的大小和間隔 */
export const TRAY = { x: 291, y: 11, w: 42.3, d: 28.6, h: 2.2, felt: .6, cols: 4, rows: 3, cw: 9.6, cd: 8.4, rim: 1.2, gap: .5 };
/** 情景箱: 底座的左後角、大小、連罩子多高 */
export const TOWN = { x: 205, y: 4, w: 82, d: 42, h: 29.5 };
/** 盤子上的一點在第幾格 (隔板算最近的那一格) */
export const cellAt = (x: number, y: number) => { const at = (v: number, size: number, n: number) => clamp(Math.floor((v - TRAY.rim + TRAY.gap / 2) / (size + TRAY.gap)), 0, n - 1); return at(x, TRAY.cw, TRAY.cols) + TRAY.cols * at(y, TRAY.cd, TRAY.rows); };
export const trayCell = (n: number) => ({ x: TRAY.rim + n % TRAY.cols * (TRAY.cw + TRAY.gap), y: TRAY.rim + Math.floor(n / TRAY.cols) * (TRAY.cd + TRAY.gap) });
export const TABLE_R = 38, EPS = 1e-6;
const CELL_W = 38.75, CELL_H = 26.75, RAIL = 188;
/** 貼牆的能掛的兩塊: 牆面、窗上的白牆 [x0, x1, z0, z1] */
const WALLS = [[10, 178, 20, 174], [190, 349, 190, 228]];

/** 深 d 的東西靠著格子前緣時的 y */
const front = (d: number) => Math.floor(SHELF.y + SHELF.d - d);
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n)), fine = (n: number) => Math.round(n * 20) / 20;
export const hit = (a: Box, b: Box) => a[0] < b[3] - EPS && b[0] < a[3] - EPS && a[1] < b[4] - EPS && b[1] < a[4] - EPS && a[2] < b[5] - EPS && b[2] < a[5] - EPS;
/** 固定在櫃頂上的一件佔的地方 */
const onTop = (o: typeof TOWN): Box => [o.x, o.y, SHELF.h, o.x + o.w, o.y + o.d, SHELF.h + o.h];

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

export type Row = [string, Where, number, number, number];

export class RoomLayout {
  items: Item[] = [];
  tray = false;   // 櫃頂有沒有收藏盤 (有盤子的東西才有)
  town = false;   // 櫃頂有沒有情景箱 (有小鎮的模型才有)
  constructor(readonly kinds: Record<string, Kind>) {}

  get table() { return this.items.find(i => i.id === TABLE); }
  hung(id: string) { return !['floor', 'tabletop', 'flat'].includes(this.kinds[id].rest); }
  /** 轉了 k 次之後的寬、深、高 */
  dims(id: string, k: number): [number, number, number] { const [w, d, h] = this.kinds[id].size; return k % 2 ? [d, w, h] : [w, d, h]; }
  box(i: Item): Box { const [w, d, h] = this.dims(i.id, i.k); return [i.x, i.y, i.z, i.x + w, i.y + d, i.z + h]; }
  /** 放在桌上的東西跟著桌子走 */
  kids(i: Item) { return i.id === TABLE ? this.items.filter(o => o.on === 'table') : []; }

  /** 靠牆的能待的範圍 [x0, x1, z0, z1] */
  areas(id: string) {
    const [w, , h] = this.kinds[id].size, { rest, hook } = this.kinds[id];
    if (rest === 'lean') return [[0, SHELF.x, 0, h]];
    if (rest !== 'wall') return [[10, 178, RAIL - (hook ?? h), RAIL - (hook ?? h) + h]];
    const fit = WALLS.filter(a => w <= a[1] - a[0] && h <= a[3] - a[2]);
    return fit.length ? fit : [[2, 186, RAIL - h, RAIL]];   // 整面的窗簾: 從長押掛下來
  }

  /** 這件東西 (不管現在有沒有別的東西) 放不放得進那一面 */
  takes(id: string, on: Where, k = 0) {
    if (this.kinds[id].tray || on === 'tray') return !!this.kinds[id].tray && on === 'tray' && this.tray;
    if (this.hung(id)) return on === 'wall';
    const [w, d, h] = this.dims(id, k);
    if (on === 'floor') return true;
    if (id === TABLE || on === 'wall') return false;
    if (on === 'table') return !!this.table && Math.hypot(w, d) <= 2 * TABLE_R;
    return on === 'top' ? w <= SHELF.w && d <= SHELF.d : w <= CELL_W - .5 && d <= 40 && h <= CELL_H;
  }

  fits(i: Item) {
    const b = this.box(i), [x0, y0, z0, x1, y1, z1] = b;
    const within = (l: number, r: number, n: number, f: number) => x0 >= l - EPS && x1 <= r + EPS && y0 >= n - EPS && y1 <= f + EPS;
    if (!this.takes(i.id, i.on, i.k)) return false;
    if (i.on === 'tray') return this.seat({ ...i }, i.u, i.v, (x, y) => x === i.u && y === i.v);
    if (i.on === 'wall') { if (!this.areas(i.id).some(a => x0 >= a[0] - EPS && x1 <= a[1] + EPS && z0 >= a[2] - EPS && z1 <= a[3] + EPS)) return false; }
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
  spotOf(i: Item): [Where, number, number] { return i.on === 'tray' ? [i.on, i.u!, i.v!] : [i.on, i.x, i.on === 'wall' ? i.z : i.y]; }

  /** 放到某一面上最靠近 (x, v) 的空位, 最多挪 reach 公分。放不下就不動, 回傳 false。ok: 還要合的條件 (附近的逐格試, 遠的 12 公分試一格) */
  put(i: Item, on: Where, x: number, v: number, reach: number, ok?: (i: Item) => boolean) {
    if (on === 'tray') return this.seat(i, x, v);
    if (!this.takes(i.id, on, i.k)) return false;
    const was = { ...i }, [w, d, h] = this.dims(i.id, i.k);
    i.on = on; i.y = 0;
    i.z = on === 'table' ? TABLE_Z : on === 'top' ? SHELF.h : typeof on === 'number' ? CELLS[on - 1].z : 0;
    let lo = [0, 0], hi = [ROOM_W - w, ROOM_D - d];
    if (on === 'wall') {
      const near = this.areas(i.id).map(a => [a[0], a[2], a[1] - w, a[3] - h])
        .sort((a, b) => Math.hypot(x - clamp(x, a[0], a[2]), v - clamp(v, a[1], a[3])) - Math.hypot(x - clamp(x, b[0], b[2]), v - clamp(v, b[1], b[3])))[0];
      lo = [near[0], near[1]]; hi = [near[2], near[3]];
    } else if (on === 'top') { lo = [SHELF.x, SHELF.y]; hi = [SHELF.x + SHELF.w - w, SHELF.y + SHELF.d - d]; }
    else if (typeof on === 'number') { const c = CELLS[on - 1]; lo = [Math.ceil(c.x), front(d)]; hi = [c.x + CELL_W - w, front(d)]; }
    // 高度固定的 (掛在長押下的、靠牆腳的) 不取整
    const px = clamp(Math.round(x), lo[0], Math.floor(hi[0])), pv = hi[1] - lo[1] < 1 ? lo[1] : clamp(Math.round(v), lo[1], Math.floor(hi[1]));
    let tried = 0;
    for (const [dx, dv] of nudges(reach)) {
      if (tried > 120 && (dx % 12 || dv % 12)) continue;
      i.x = px + dx; if (on === 'wall') i.z = pv + dv; else i.y = pv + dv;
      if (!this.fits(i)) continue;
      if (!ok || ok(i)) return true;
      tried++;
    }
    Object.assign(i, was);
    return false;
  }

  /** 照存檔擺 [id, 面, x, y (牆上是 z), k]。先放還能在原位的, 再放要挪的 (櫃頂後來多了收藏盤、情景箱), 才不會占掉別件的位置。回傳放不下的 */
  lay(rows: Row[]) {
    const left = (todo: Row[], place: (i: Item, r: Row) => boolean) => todo.filter(r => { const i: Item = { id: r[0], on: r[1], x: r[2], y: 0, z: 0, k: r[4] }, ok = place(i, r); if (ok) this.add(i); return !ok; });
    // 收藏盤以前存的是第幾格 (第三個數字是 0); 新的第三個數字至少是框的寬度
    const tray = (i: Item, [id, on, x, v]: Row) => on !== 'tray' ? this.seat(i) : this.seat(i, ...(v ? [x, v] as const : this.home(id, x >= 0 && x < TRAY.cols * TRAY.rows ? Math.floor(x) : undefined)));
    const moved = left(rows, (i, r) => this.kinds[r[0]].tray ? r[1] === 'tray' && tray(i, r) : this.put(i, r[1], r[2], r[3], 0));
    return left(moved, (i, r) => { const [id, on, x, v] = r; return this.kinds[id].tray ? tray(i, r) : this.put(i, on, x, v, on === 'top' ? 90 : 3) || (on === 'top' && this.spot(i)); });
  }

  /** 存檔裡擺在櫃頂的, 有沒有占到收藏盤 (情景箱) 的位置 */
  covered(kind: 'tray' | 'town', rows: Row[]) { return rows.some(([id, on, x, y, k]) => on === 'top' && hit(this.box({ id, on, x, y, z: SHELF.h, k }), onTop(kind === 'tray' ? TRAY : TOWN))); }
  /** 把收藏盤 (情景箱) 擺上櫃頂, 擋到的挪到最近的空位 */
  raise(kind: 'tray' | 'town') {
    this[kind] = true; const moved = this.items.filter(i => i.on === 'top' && !this.fits(i)); this.remove(...moved);
    for (const i of moved) if (this.put(i, 'top', i.x, i.y, 90) || this.spot(i)) this.add(i);
  }

  add(i: Item) { this.items = [...this.items, i]; }
  remove(...gone: Item[]) { this.items = this.items.filter(o => !gone.includes(o)); }
}
