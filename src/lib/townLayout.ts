/**
 * 情景箱小鎮的擺放規則 (1:64, 80 × 40 公分): 放得下嗎、電車落到哪一條軌道、誰在誰前面。只有計算; 近看在 townNear.ts, 房間裡的在 storageRoom.ts。
 * 位置是底座上的公分, 從左後角算。圖是一公分 12 格, 所以擋不擋得住也照格子算。資料由 scripts/gacha/build_room.py 產生。
 */
import { nudges } from './roomLayout';

/** 一個方向: 佔地的寬深、佔地的角在圖的方塊裡第幾格、軌道中心在圖的第幾格 (null = 這個方向上不了軌道) */
interface Turn { fp: [number, number]; bo: [number, number]; rail: number | null }
interface Track { name: string; x0: number; x1: number; yc: number; first: number; top: number; buffers: string[]; crossings: [number, number][] }
type Spot = [string, number, number, number];   // id、x、y、方向
export interface TownData {
  turns: Record<string, (Turn | null)[]>;
  /** 13 件預設的位置; 街景 (不能動) */
  home: Spot[]; fixed: Spot[];
  tracks: Track[];
  /** 哪些地方是道床: 半公分一格, 一排 164 格 (含外圍一公分), 一段有一段沒有輪流的長度 */
  bed: number[];
}
type Flat = [number, number, number, number];   // x0、y0、x1、y1
export interface Model {
  id: string; x: number; y: number; k: number; kind: 'star' | 'person' | 'fixed';
  /** 圖的方塊角落在第幾格、在哪條軌道上、佔地 */
  X0: number; Y0: number; track: Track | null; box: Flat;
  run?: { x: number; target: number; dir: number; v: number; go: boolean } | null;
}

export const TOWN_W = 80, TOWN_D = 40, G = 12;
export const STEP = 1 / 6;             // 車在軌道上每一格 1/6 公分 = 近看的圖上 (2, 1) 像素
const O = 12, BUF = 1.5, GAP = .5;     // 圖外圍那一圈; 車止佔的長度; 兩台車之間留的距離
const COLS = 164, EPS = 1e-6;
const ceil6 = (v: number) => Math.ceil(v * 6 - 1e-7) / 6, floor6 = (v: number) => Math.floor(v * 6 + 1e-7) / 6;
const overlap = (a: Flat, b: Flat) => a[0] < b[2] - EPS && b[0] < a[2] - EPS && a[1] < b[3] - EPS && b[1] < a[3] - EPS;

/** 一個整個在另一個的後面 (沿 x 或沿 y) 就先畫 */
export function depthOrder<T extends { box: Flat }>(list: T[]) {
  const behind = (a: Flat, b: Flat) => a[2] <= b[0] + EPS || a[3] <= b[1] + EPS, far = (b: Flat) => b[0] + b[1] + b[2] + b[3];
  const todo = [...list].sort((a, b) => far(a.box) - far(b.box)), out: T[] = [];
  while (todo.length) {
    const at = Math.max(0, todo.findIndex(n => !todo.some(m => m !== n && behind(m.box, n.box) && !behind(n.box, m.box))));
    out.push(todo.splice(at, 1)[0]);
  }
  return out;
}

export class TownLayout {
  items: Model[] = [];
  readonly fixed: Model[];
  private bed: Uint8Array;
  constructor(readonly data: TownData) {
    this.bed = new Uint8Array(data.bed.reduce((a, b) => a + b, 0)); let at = 0; data.bed.forEach((n, i) => { this.bed.fill(i % 2, at, at += n); });
    this.fixed = data.fixed.map(s => this.make(s, s[0].startsWith('person') ? 'person' : 'fixed'));
  }
  has(id: string) { return this.data.home.some(h => h[0] === id); }
  turn(i: { id: string; k: number }) { return this.data.turns[i.id][i.k]!; }
  private make([id, x, y, k]: Spot, kind: Model['kind']): Model { return this.put({ id, x, y, k, kind, X0: 0, Y0: 0, track: null, box: [0, 0, 0, 0] }); }

  /** 照 x、y 算出圖在第幾格、佔哪裡 */
  put(i: Model) {
    const t = this.turn(i), [w, d] = t.fp, cy = i.y + d / 2;
    i.track = t.rail === null ? null : this.data.tracks.find(t => Math.abs(t.yc - cy) < 1 && i.x >= t.x0 - EPS && i.x + w <= t.x1 + EPS) ?? null;
    i.X0 = i.track ? O + 2 * Math.round(i.x * 6) - t.bo[0] : O + Math.round(i.x * G) - t.bo[0];
    i.Y0 = i.track ? i.track.first - t.rail! : O + Math.round(i.y * G) - t.bo[1];
    if ((i.X0 + i.Y0) & 1) i.X0++;
    const x = (i.X0 + t.bo[0] - O) / G, y = (i.Y0 + t.bo[1] - O) / G; i.box = [x, y, x + w, y + d];
    return i;
  }
  private onBed([x0, y0, x1, y1]: Flat) {
    for (let y = Math.max(0, Math.floor(y0 * 2 + 2 + EPS)); y < Math.min(84, y1 * 2 + 2 - EPS); y++) for (let x = Math.max(0, Math.floor(x0 * 2 + 2 + EPS)); x < Math.min(COLS, x1 * 2 + 2 - EPS); x++) if (this.bed[y * COLS + x]) return true;
    return false;
  }
  valid(i: Model) {
    const b = i.box; if (b[0] < -EPS || b[1] < -EPS || b[2] > TOWN_W + EPS || b[3] > TOWN_D + EPS || (!i.track && this.onBed(b))) return false;
    // 街景和人都不能壓到。車止: 軌道上能停的範圍已經把它算進去了
    if (this.fixed.some(o => !(i.track && o.track === i.track) && overlap(b, o.box))) return false;
    return !this.items.some(o => {   // 開著的車: 到站之前會經過的都算
      if (o === i) return false; const r = o.run, c = o.box;
      return overlap(b, r ? [Math.min(c[0], r.target) - GAP, c[1], Math.max(c[2], r.target + c[2] - c[0]) + GAP, c[3]] : c);
    });
  }

  /** 軌道上能停的範圍 (車身後端的 x) */
  private range(t: Track, w: number): [number, number] { return [ceil6(t.x0 + (t.buffers.includes('x0') ? BUF : 0)), floor6(t.x1 - (t.buffers.includes('x1') ? BUF : 0) - w)]; }
  /** 這台車往左往右最遠開到哪 (別台車前面留一點) */
  limits(i: Model) {
    const w = i.box[2] - i.box[0]; let [lo, hi] = this.range(i.track!, w);
    for (const o of this.items) {
      if (o === i || o.track !== i.track) continue;
      if (o.box[2] <= i.box[0] + EPS) lo = Math.max(lo, ceil6(o.box[2] + GAP)); else if (o.box[0] >= i.box[2] - EPS) hi = Math.min(hi, floor6(o.box[0] - GAP - w));
    }
    return [lo, hi];
  }
  /** 放到 (x, y): 電車在軌道附近就落到軌道上, 其他半公分一格。回傳放不放得下 */
  move(i: Model, x: number, y: number) {
    const t = this.turn(i), [w, d] = t.fp, cy = y + d / 2;
    const near = t.rail === null ? [] : this.data.tracks.map(t => ({ t, far: Math.abs(t.yc - cy), at: this.range(t, w) })).filter(o => o.far < 2.4 && o.at[0] <= o.at[1] + EPS).sort((a, b) => a.far - b.far);
    if (near[0]) { const { t, at } = near[0]; i.x = Math.min(at[1], Math.max(at[0], Math.round(x * 6) / 6)); i.y = t.yc - d / 2; }
    else { i.x = Math.min(TOWN_W - w, Math.max(0, Math.round(x * 2) / 2)); i.y = Math.min(TOWN_D - d, Math.max(0, Math.round(y * 2) / 2)); }
    return this.valid(this.put(i));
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

  /** 有哪幾件就擺哪幾件: 存過的照存的, 其他的在預設的位置, 被占了就找最近的空位, 沒有空位就挪開擋到的那幾件 */
  fill(own: Set<string>, saved: unknown[]) {
    this.items = [];
    const rows = saved.filter((r): r is Spot => Array.isArray(r) && own.has(r[0]) && this.has(r[0]) && Number.isFinite(r[1]) && Number.isFinite(r[2]) && [0, 1, 2, 3].includes(r[3]) && !!this.data.turns[r[0]][r[3]]);
    for (const r of rows) { const i = this.make(r, 'star'); if (!this.items.some(o => o.id === i.id) && this.valid(i)) this.items.push(i); }
    const rest = this.data.home.filter(h => own.has(h[0]) && !this.items.some(o => o.id === h[0]));
    for (const h of rest.map(h => rows.find(r => r[0] === h[0]) ?? h)) { const i = this.make(h, 'star'); if (this.valid(i) || this.find(i)) this.items.push(i); else if (!this.squeeze(i)) { if (rows.length) this.fill(own, []); return; } }
  }
  /** 離現在最近的空位 */
  private find(i: Model) {
    const k = i.k, { x: x0, y: y0 } = i, far = (p: number[]) => Math.hypot(p[0] - x0, p[1] - y0);
    for (let n = 0; n < 4; n++) {
      i.k = (k + n) % 4; if (!this.data.turns[i.id][i.k]) continue;
      const [w, d] = this.turn(i).fp, at: number[][] = []; for (let y = 0; y <= TOWN_D - d; y++) for (let x = 0; x <= TOWN_W - w; x++) at.push([x, y]);
      if (at.sort((a, b) => far(a) - far(b)).some(([x, y]) => this.move(i, x, y))) return true;
    }
    return false;
  }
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
      const was = t.hit.map(o => ({ ...o })); if ([...t.hit].sort((a, b) => size(b) - size(a)).every(o => this.find(o) && this.items.push(o))) return true;
      t.hit.forEach((o, n) => Object.assign(o, was[n]));
    }
    this.items = all; return false;
  }
  /** 照存檔重擺之後, 這一件 (剛放手的、正在開的) 還是照這一頁的; 放不下就照存檔的 */
  keep(m: Model) {
    const was = this.items; if (!was.some(o => o.id === m.id)) return;
    this.items = was.map(o => o.id === m.id ? m : o); if (this.items.some(o => !this.valid(o))) this.items = was;
  }
}
