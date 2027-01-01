/**
 * 收納房間的畫面和操作 (/gacha/room/)。擺放規則在 roomLayout.ts, 圖和數字由 scripts/gacha/build_room.py 產生。
 *
 * 兩種視角 (iso 等角、front 正面) 共用同一份擺法。一公分是圖上兩個像素; 高度一公分等角 2.5、正面 2 個像素。
 * 影子不用算模型: 每件有一張「影子落在它站的那一面」的遮罩, 透過遮罩露出那一面在影子裡的樣子;
 * 落到更低或更高的面, 遮罩順著光平移; 落到後牆是同一張遮罩的斜投影。
 */
import { CELLS, RoomLayout, SHELF, TABLE, TABLE_Z, type Item, type Kind, type Where } from './roomLayout';

export type View = 'iso' | 'front';
type Cut = [number, number, number, number];   // 寬、高、佔位的角在這一塊裡的 x、y
interface Sheet { v: string; at: [Cut[], Cut[], Cut[]] }
interface ViewData { size: [number, number]; at: [number, number]; v: string; dark: string; cells: string; faces: Cut[]; shelf: Cut; boxes: [number, number, number, number][] }
export interface RoomData { views: Record<View, ViewData>; things: Record<string, Kind & Record<View, Sheet>> }
/** 圖上的一塊: 從 im 的 (sx, sy) 切 w × h, (ax, ay) 對到佔位的角 */
interface Pic { im: HTMLImageElement; sx: number; sy: number; w: number; h: number; ax: number; ay: number; alpha?: Uint8ClampedArray; g?: CanvasRenderingContext2D }
interface Art { body: Pic[]; shadow: Pic[]; extra: Pic[] }
/** 影子落得到的一面: pic 是它在影子裡的樣子 (其他地方透明), 左上角在畫面的 (x, y); deep = 比牆面凹進去幾公分 */
interface Face { pic: Pic; x: number; y: number; deep?: number }

// 光往下一公分, 影子在畫面上往右、往下幾個像素; 高度一公分幾個像素
// deep: 牆面往後凹一公分, 影子在畫面上再往右、往下幾個像素
const LIGHT = { iso: { x: 2.374, y: 2.5, up: 2.5, deep: [4, 4.21] }, front: { x: 1.333, y: 1.6, up: 2, deep: [2.67, 3.2] } };
const BACK = 16;   // 正面視角: 後牆在深度的第幾格 (深度一格壓成 0.4 像素)

// 手感 (螢幕像素): 移動不到 SLOP 不算拖; 按住 HOLD 毫秒拿起來; 拿起來之後橫拖每 TURN 轉一格, 往回要多退 TURN_BACK
const SLOP = 4, HOLD = 300, TURN = 36, TURN_BACK = 6, LIFT = 4, NEAR = 12, NEAR_ON = 10;
const GRID = 6;    // 畫布的寬高補到這個數的倍數: 2 倍、3 倍的螢幕上才會是整數個點

interface Hooks {
  /** 螢幕上這一點是不是收納箱 */
  overBox(x: number, y: number): boolean;
  /** 手上的東西離開房間、還沒放下的時候跟著指標走的那張小圖; null = 收起來 */
  ghost(id: string | null, x: number, y: number): void;
  open(id: string): void;
  /** 擺法變了 (要存檔、重畫收納箱)。it = 剛放手的那一件 */
  changed(it?: Item): void;
}
interface Press {
  pid: number; type: string; it: Item | null; kids: Item[]; sx: number; sy: number; cx: number; cy: number;
  dx: number; dy: number; tx: number; ty: number; mode: 'pending' | 'move' | 'lift' | 'pan'; n: number; done: number; rx: number; timer: number;
  late?: boolean;   // 圖還沒載到就放手了: 載到再放下去
}

const load = (src: string) => { const i = new Image(); i.src = src; return i.decode().then(() => i); };
const canvas = () => { const c = document.createElement('canvas'); return c.getContext('2d')!; };
/** 跟這一塊一樣大的暫存畫布 */
const sized = (p: Pic) => { if (!p.g) { p.g = canvas(); p.g.canvas.width = p.w; p.g.canvas.height = p.h; p.g.imageSmoothingEnabled = false; } return p.g; };

export class StorageRoom {
  readonly layout: RoomLayout;
  view: View = 'iso';
  want: View | null = null;   // 最後選的視角 (圖可能還在載); null = 沒載到
  readonly taking = new Set<string>();   // 從收納箱拿出來了、圖還在載的
  readonly zoom = { s: 1, tx: 0, ty: 0, fit: true };
  private ctx: CanvasRenderingContext2D;
  private art = new Map<string, Promise<Art>>(); private ready = new Map<string, Art>();
  private plate = new Map<View, { lit: HTMLImageElement; floor: Face; walls: Face[]; top: Face; cells: Face[] }>();
  private stack: { it: Item | null; pic: Pic; x: number; y: number; cell?: Face }[] = [];
  private press: Press | null = null;
  private lifted: Item | null = null;
  private frame = 0;
  private auto = true;   // 沒按過放大縮小: 房間跟著視窗的大小

  constructor(private data: RoomData, private vp: HTMLElement, private cv: HTMLCanvasElement, private on: Hooks) {
    this.layout = new RoomLayout(data.things);
    this.ctx = cv.getContext('2d')!;
    vp.addEventListener('pointerdown', e => this.down(e));
    addEventListener('pointermove', e => this.move(e));
    addEventListener('pointerup', e => this.up(e));
    addEventListener('pointercancel', e => this.up(e));
    const hold = (e: Event) => { if (this.press?.it && e.cancelable) e.preventDefault(); };   // 手上有東西時頁面不跟著捲
    addEventListener('wheel', hold, { passive: false }); addEventListener('touchmove', hold, { passive: false });
    vp.addEventListener('contextmenu', e => e.preventDefault());
    vp.addEventListener('pointermove', e => { if (!this.press && e.pointerType === 'mouse') vp.classList.toggle('over', !!this.topAt(...this.artXY(e.clientX, e.clientY).map(Math.floor) as [number, number])?.it); });
    new ResizeObserver(() => this.auto ? this.start() : this.place()).observe(vp);
  }

  /* ---------- 圖 ---------- */
  has(id: string) { return id in this.data.things; }

  /** 這一件在現在這個視角的圖 (載過的直接拿) */
  fetch(id: string, view = this.view) {
    const key = `${id}-${view}`;
    let job = this.art.get(key);
    if (!job) {
      const { v, at } = this.data.things[id][view];
      job = load(`/gacha/room/${key}.webp?v=${v}`).then(im => {
        let sy = 0;
        const [body, shadow, extra] = at.map(row => {
          let sx = 0;
          const out = row.map(([w, h, ax, ay]) => { const p = { im, sx, sy, w, h, ax, ay }; sx += w; return p; });
          sy += Math.max(0, ...row.map(c => c[1]));
          return out;
        });
        const a = { body, shadow, extra }; this.ready.set(key, a);
        if (view === this.view && this.layout.items.some(i => i.id === id)) this.paint();   // 比擺出來晚載到的
        return a;
      });
      job.catch(() => setTimeout(() => { this.art.delete(key); this.paint(); }, 3000));   // 載不到: 隔一下再試 (畫的時候發現還缺就會再抓)
      this.art.set(key, job);
    }
    return job;
  }
  private artOf(id: string) { return this.ready.get(`${id}-${this.view}`); }
  private body(i: Item) { const a = this.artOf(i.id); return a && a.body[i.k % a.body.length]; }

  /** 換視角。載圖的時候又選了另一個就不換, 回傳 false。小物的圖少了幾張就先少畫那幾件, 房間自己的圖載不到才算失敗 */
  async show(view: View) {
    this.want = view;
    const d = this.data.views[view], [W, H] = d.size, url = (t: string, v: string) => load(`/gacha/room/room-${view}${t}.webp?v=${v}`);
    const plate = this.plate.get(view) ? null : Promise.all([url('', d.v), url('-dark', d.dark), url('-cells', d.cells)]);
    const things = Promise.allSettled(this.layout.items.map(i => this.fetch(i.id, view)));
    const [got] = await Promise.all([plate, this.fetch(SHELF_ID, view)]).catch(e => { if (this.want === view) this.want = this.plate.size ? this.view : null; throw e; });
    await things;
    if (this.want !== view) return false;
    this.view = view;
    if (got) {
      const [lit, dark, cells] = got, [w, h, ax, ay] = d.shelf, [X, Y] = this.corner(SHELF.x, SHELF.y, 0);
      const pic = (im: HTMLImageElement, sx: number, sy: number, w: number, h: number): Pic => ({ im, sx, sy, w, h, ax: 0, ay: 0 });
      let sy = 0, sx = w;
      const [floor, ...walls] = d.faces.map(([w, h, x, y], n): Face => { const f = { pic: pic(dark, 0, sy, w, h), x, y, deep: [0, 0, 4, 2][n] }; sy += h; return f; });
      this.plate.set(view, {
        lit, floor, walls,
        top: { pic: pic(cells, 0, 0, w, h), x: X - ax, y: Y - ay },
        cells: d.boxes.map(([x, y, bw, bh]) => { const f = { pic: pic(cells, sx, 0, bw, bh), x: X - ax + x, y: Y - ay + y }; sx += bw; return f; }),
      });
    }
    this.cv.width = Math.ceil(W / GRID) * GRID; this.cv.height = Math.ceil(H / GRID) * GRID;
    this.ctx.beginPath(); this.ctx.rect(0, 0, W, H); this.ctx.clip();
    this.start(); this.draw();   // 當場就畫: 沒畫之前點不到東西
    return true;
  }

  /* ---------- 房間的公分和圖上的像素互換 ---------- */
  private corner(x: number, y: number, z: number): [number, number] {
    const [ax, ay] = this.data.views[this.view].at, i = x * 2, j = y * 2, { up } = LIGHT[this.view], k = Math.round((z + 8) * up) - 8 * up;
    return this.view === 'iso' ? [ax + i - j, ay + Math.floor((i + j) / 2) - k] : [ax + i, ay + Math.floor(.4 * (j + BACK) + .5) - k];
  }
  /** 圖上的一點落在高 z 公分的那一面的哪裡 */
  private ground(px: number, py: number, z: number): [number, number] {
    const [ax, ay] = this.data.views[this.view].at, u = (px - ax) / 2, v = py - ay + z * LIGHT[this.view].up;
    return this.view === 'iso' ? [(v + u) / 2, (v - u) / 2] : [u, (v / .4 - BACK) / 2];
  }

  /** 佔位的角畫在 (X, Y) 的話, 這件東西是在哪一面的哪裡 */
  private aim(i: Item, X: number, Y: number): [Where, number, number] {
    const iso = this.view === 'iso', [ax, ay] = this.data.views[this.view].at;
    if (this.layout.hung(i.id)) return ['wall', (X - ax) / 2, (ay + (iso ? (X - ax) / 2 : 6) - Y) / LIGHT[this.view].up];
    const [w, d] = this.layout.dims(i.id, i.k), px = X + (iso ? w - d : w), py = Y + (iso ? (w + d) / 2 : .4 * d);   // 佔位的中心
    const t = this.layout.table, at = (on: Where, z: number): [Where, number, number] => { const [x, y] = this.ground(px, py, z); return [on, x - w / 2, y - d / 2]; };
    const over = (on: Where, z: number, inside: (x: number, y: number) => boolean) => this.layout.takes(i.id, on, i.k) && inside(...this.ground(px, py, z));
    if (t && over('table', TABLE_Z, (x, y) => Math.hypot(x - t.x - 40, y - t.y - 40) <= 40)) return at('table', TABLE_Z);
    if (over('top', SHELF.h, (x, y) => x >= SHELF.x && x <= SHELF.x + SHELF.w && y >= SHELF.y - 2 && y <= SHELF.y + SHELF.d)) return at('top', SHELF.h);
    const n = this.plate.get(this.view)!.cells.findIndex(c => this.alpha(c.pic, Math.floor(px) - c.x, Math.floor(py) - c.y));
    if (n >= 0 && this.layout.takes(i.id, n + 1, i.k)) return at(n + 1, CELLS[n].z);
    return at('floor', 0);
  }

  /* ---------- 畫 ---------- */
  paint() { if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw(); }); }

  private blit(g: CanvasRenderingContext2D, p: Pic, x: number, y: number) { g.drawImage(p.im, p.sx, p.sy, p.w, p.h, x, y, p.w, p.h); }

  /** 透過遮罩露出這一面在影子裡的樣子 */
  private cast(f: Face, masks: (g: CanvasRenderingContext2D) => void) {
    const g = sized(f.pic);
    g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, f.pic.w, f.pic.h);
    g.translate(-f.x, -f.y); masks(g);
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-in'; this.blit(g, f.pic, 0, 0);
    this.ctx.drawImage(g.canvas, f.x, f.y);
  }
  /** 這件的影子落在高 z 公分的那一面 */
  private shade(g: CanvasRenderingContext2D, i: Item, z: number) {
    const a = this.artOf(i.id), m = a?.shadow[i.k % a.shadow.length]; if (!m) return;
    const [X, Y] = this.corner(i.x, i.y, i.z), l = LIGHT[this.view];
    this.blit(g, m, X - m.ax + Math.round((i.z - z) * l.x), Y - m.ay + Math.round((i.z - z) * l.y));
  }
  /** 這件的影子落在後牆: 牆上高 h 的一點, 順著光走到這件站的那個高度, 那裡在遮罩裡就是影子 (所以是遮罩的斜投影) */
  private shadeWall(g: CanvasRenderingContext2D, i: Item) {
    const a = this.artOf(i.id), m = a?.shadow[i.k % a.shadow.length]; if (!m) return;
    const l = LIGHT[this.view], iso = this.view === 'iso', [ax, ay] = this.data.views[this.view].at, c = l.x / l.up, e = l.y / l.up;
    const s = iso ? .5 : 0, b = iso ? ay - ax / 2 : ay + 6, [X, Y] = this.corner(i.x, i.y, i.z);
    // 牆上的像素 (x, y) → 遮罩那一面的 (A x + C y + E, B x + D y + F); 都算在像素的中心
    const A = 1 + c * s, B = e * s, C = -c, D = 1 - e, E = c * b - l.x * i.z, F = e * b - l.y * i.z;
    const t = g.getTransform();
    g.transform(...inverse(A, B, C, D, E + .5 - (A + C) / 2, F + .5 - (B + D) / 2)); this.blit(g, m, X - m.ax, Y - m.ay); g.setTransform(t);
  }

  private order(items: Item[]) {
    const iso = this.view === 'iso', list = [SHELF_ITEM, ...items], B = list.map(i => i === SHELF_ITEM ? SHELF_BOX : this.layout.box(i));
    const sits = (a: Item, b: Item) => b === SHELF_ITEM ? a.on === 'top' || typeof a.on === 'number' : b.id === TABLE && a.on === 'table';   // a 站在 b 上
    const behind = (n: number, m: number) => {
      if (sits(list[n], list[m])) return false; if (sits(list[m], list[n])) return true;
      const p = B[n], q = B[m]; return (iso && p[3] <= q[0] + 1e-6) || p[4] <= q[1] + 1e-6 || p[5] <= q[2] + 1e-6;
    };
    const far = (n: number) => (iso ? B[n][0] + B[n][3] : 0) + B[n][1] + B[n][4] + B[n][2] + B[n][5];
    const todo = list.map((_, n) => n).sort((a, b) => far(a) - far(b)), out: Item[] = [];
    while (todo.length) {
      const at = Math.max(0, todo.findIndex(n => !todo.some(m => m !== n && behind(m, n) && !behind(n, m))));
      out.push(list[todo.splice(at, 1)[0]]);
    }
    return out;
  }

  draw() {
    const P = this.plate.get(this.view); if (!P) return;
    const { ctx } = this, items = this.layout.items.filter(i => this.body(i)), free = items.filter(i => i.on !== 'wall' && typeof i.on !== 'number');
    const top = (i: Item) => i.z + this.layout.dims(i.id, i.k)[2];
    for (const i of this.layout.items) if (!this.artOf(i.id)) this.fetch(i.id).catch(() => {});
    ctx.imageSmoothingEnabled = false; ctx.clearRect(0, 0, this.cv.width, this.cv.height); ctx.drawImage(P.lit, 0, 0);
    this.cast(P.floor, g => { for (const i of [SHELF_ITEM, ...items.filter(i => typeof i.on !== 'number')]) this.shade(g, i, 0); });
    // 影子往後牆退的距離不到高度的六成: 離牆遠的不用算
    const near = [SHELF_ITEM, ...free].filter(i => i.y < (i.z + this.layout.kinds[i.id].size[2]) * .6), [ex, ey] = LIGHT[this.view].deep;
    for (const f of P.walls) this.cast(f, g => {
      g.translate(Math.round(f.deep! * ex), Math.round(f.deep! * ey));
      for (const i of near) this.shadeWall(g, i);
      for (const i of items) { const m = i.on === 'wall' && this.artOf(i.id)!.extra[0]; if (m) { const [X, Y] = this.corner(i.x, 0, i.z); this.blit(g, m, X - m.ax, Y - m.ay); } }
    });
    const up = Math.min(10, Math.max(2, Math.round(LIFT / this.zoom.s)));
    this.stack = [];
    for (const i of this.order(items)) {
      const p = this.body(i)!, [X, Y] = this.corner(i.x, i.y, i.z), raised = this.lifted && (i === this.lifted || (this.lifted.id === TABLE && i.on === 'table')) ? up : 0;
      const cell = typeof i.on === 'number' && i !== SHELF_ITEM ? P.cells[i.on - 1] : undefined, e = { it: i === SHELF_ITEM ? null : i, pic: p, x: X - p.ax, y: Y - p.ay - raised, cell };
      if (cell) {   // 格子裡的只從開口看得到
        const g = sized(cell.pic); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, cell.pic.w, cell.pic.h);
        this.blit(g, p, e.x - cell.x, e.y - cell.y); g.globalCompositeOperation = 'destination-in'; this.blit(g, cell.pic, 0, 0);
        ctx.drawImage(g.canvas, cell.x, cell.y);
      } else this.blit(ctx, p, e.x, e.y);
      this.stack.push(e);
      if (i === SHELF_ITEM) {
        this.cast(P.top, g => { for (const o of free) if (top(o) > SHELF.h) this.shade(g, o, SHELF.h); });
        P.cells.forEach((c, n) => { const own = items.filter(o => o.on === n + 1); if (own.length) this.cast(c, g => { for (const o of own) this.shade(g, o, o.z); }); });
      } else if (i.id === TABLE) {
        const f = this.artOf(TABLE)!.extra[i.k];
        this.cast({ pic: f, x: X - f.ax, y: Y - f.ay - raised }, g => { g.translate(0, -raised); for (const o of free) if (o !== i && top(o) > TABLE_Z) this.shade(g, o, TABLE_Z); });
      }
    }
  }

  /* ---------- 點到哪一件 ---------- */
  private alpha(p: Pic, x: number, y: number) {
    if (x < 0 || y < 0 || x >= p.w || y >= p.h) return false;
    if (!p.alpha) {
      const g = canvas(); g.canvas.width = p.w; g.canvas.height = p.h; this.blit(g, p, 0, 0);
      const d = g.getImageData(0, 0, p.w, p.h).data; p.alpha = new Uint8ClampedArray(p.w * p.h).map((_, n) => d[n * 4 + 3]);
    }
    return p.alpha[y * p.w + x] > 0;
  }
  private topAt(x: number, y: number) {
    for (let n = this.stack.length - 1; n >= 0; n--) { const e = this.stack[n]; if (this.alpha(e.pic, x - e.x, y - e.y) && (!e.cell || this.alpha(e.cell.pic, x - e.cell.x, y - e.cell.y))) return e; }
    return null;
  }
  private around(x: number, y: number, css: number, want: (i: Item) => boolean) {
    const R = Math.max(1, Math.ceil(css / this.zoom.s)); let best: Item | null = null, bd = R * R + 1;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const d = dx * dx + dy * dy; if (d >= bd) continue;
      const e = this.topAt(x + dx, y + dy); if (e?.it && want(e.it)) { best = e.it; bd = d; }
    }
    return best;
  }
  /** 手指比較粗: 沒直接點到時取附近最近的一件; 落在桌子上而旁邊有桌上的東西, 取那一件 */
  private pick(x: number, y: number, type: string) {
    const it = this.topAt(x, y)?.it;
    if (type === 'mouse') return it ?? null;
    if (it) return (type === 'touch' && it.id === TABLE && this.around(x, y, NEAR_ON, o => o.on === 'table')) || it;
    return this.around(x, y, NEAR, () => true);
  }

  /* ---------- 大小: 圖上一個像素是整數個螢幕點時最銳利; 全景可以不是整數 ---------- */
  private fitScale() { const [W, H] = this.data.views[this.view].size; return Math.min(this.vp.clientWidth / W, this.vp.clientHeight / H); }
  private levels() { const d = devicePixelRatio || 1; return Array.from({ length: 12 }, (_, n) => (n + 1) / d).filter(s => s >= .2 && s <= 4); }
  private place() {
    if (!this.plate.size) return;
    const [W, H] = this.data.views[this.view].size, z = this.zoom, d = devicePixelRatio || 1, vw = this.vp.clientWidth, vh = this.vp.clientHeight;
    if (z.fit) z.s = this.fitScale();
    const fix = (t: number, room: number, size: number) => Math.round((size <= room ? (room - size) / 2 : Math.min(0, Math.max(room - size, t))) * d) / d;
    z.tx = fix(z.tx, vw, W * z.s); z.ty = fix(z.ty, vh, H * z.s);
    this.cv.style.width = `${this.cv.width * z.s}px`; this.cv.style.height = `${this.cv.height * z.s}px`;
    this.cv.style.transform = `translate(${z.tx}px, ${z.ty}px)`;
    this.cv.classList.toggle('smooth', Math.abs(z.s * d - Math.round(z.s * d)) > 1e-3);
    this.vp.dispatchEvent(new Event('zoom'));
  }
  private scale(s: number, fit = false) {
    const z = this.zoom, cx = (this.vp.clientWidth / 2 - z.tx) / z.s, cy = (this.vp.clientHeight / 2 - z.ty) / z.s;
    z.fit = fit; z.s = fit ? this.fitScale() : s;
    z.tx = this.vp.clientWidth / 2 - cx * z.s; z.ty = this.vp.clientHeight / 2 - cy * z.s; this.place();
  }
  /** 一開始整間放進畫面; 有差不多大的整數倍就用它 */
  private start() {
    this.zoom.fit = true; this.place();
    if (!this.plate.size) return;
    this.auto = true;
    const f = this.fitScale(), s = this.levels().filter(s => s <= f && s >= f * .8).pop(); if (s) this.scale(s);
  }
  get next() { return this.levels().find(s => s > this.zoom.s + 1e-6); }
  get prev() { const f = this.fitScale(); return this.zoom.fit || this.zoom.s <= f * 1.02 ? undefined : this.levels().filter(s => s < this.zoom.s - 1e-6 && s > f).pop() ?? 0; }
  zoomIn() { const s = this.next; if (s) { this.auto = false; this.scale(s); } }
  zoomOut() { const s = this.prev; if (s) this.scale(s); else if (s === 0) this.start(); }
  /** 放大之後, 把房間移到看得到這一件的地方 (鍵盤) */
  reveal(it: Item) {
    const r = this.rect(it), z = this.zoom; if (!r) return;
    const near = (t: number, a: number, n: number, room: number) => a < 8 ? t + 8 - a : a + n > room - 8 ? t + room - 8 - a - n : t;
    z.tx = near(z.tx, r.x, r.w, this.vp.clientWidth); z.ty = near(z.ty, r.y, r.h, this.vp.clientHeight); this.place();
  }

  /* ---------- 指標: 按著拖 = 移動; 按住不動 = 拿起來, 再橫拖 = 一格一格轉; 點一下 = 看它的出處 ---------- */
  private artXY(x: number, y: number): [number, number] { const r = this.cv.getBoundingClientRect(); return [(x - r.left) / this.zoom.s, (y - r.top) / this.zoom.s]; }

  private down(e: PointerEvent) {
    if (this.press || e.button > 0) return;
    const [x, y] = this.artXY(e.clientX, e.clientY), it = this.pick(Math.floor(x), Math.floor(y), e.pointerType);
    const p = this.grab(e, it);
    if (it) {
      const [X, Y] = this.corner(it.x, it.y, it.z); p.dx = X - x; p.dy = Y - y;
      if (!this.layout.hung(it.id)) p.timer = window.setTimeout(() => { if (this.press === p && p.mode === 'pending') { p.mode = 'lift'; p.rx = p.cx; this.lifted = it; this.vp.classList.add('holding'); this.paint(); } }, HOLD);
    }
    e.preventDefault();
  }
  private grab(e: PointerEvent, it: Item | null) {
    return this.press = { pid: e.pointerId, type: e.pointerType, it, kids: [], sx: e.clientX, sy: e.clientY, cx: e.clientX, cy: e.clientY, dx: 0, dy: 0, tx: this.zoom.tx, ty: this.zoom.ty, mode: 'pending', n: 0, done: 0, rx: 0, timer: 0 } as Press;
  }
  /** 從收納箱拖出來: 圖的中心跟著指標, 進了房間就是平常的移動 */
  async takeOut(id: string, e: PointerEvent) {
    if (this.taking.has(id) || this.layout.items.some(i => i.id === id)) return;
    const it: Item = { id, on: 'floor', x: 0, y: 0, z: 0, k: 0 }, p = this.grab(e, it);
    p.mode = 'move'; this.on.ghost(id, e.clientX, e.clientY);
    this.taking.add(id);
    try { do await this.fetch(id); while (!this.artOf(id)); }   // 載的時候換了視角: 再載那一張
    catch { this.taking.delete(id); if (this.press === p) this.press = null; this.vp.classList.remove('holding'); this.on.ghost(null, 0, 0); this.on.changed(); return; }
    this.taking.delete(id);
    const b = this.body(it)!; p.dx = b.ax - b.w / 2; p.dy = b.ay - b.h / 2;
    if (this.press === p || p.late) this.drag(p);
    if (p.late) { this.on.ghost(null, 0, 0); this.on.changed(it); }
  }
  /** 不用拖的拿法 (點一下、鍵盤): 放在找得到的空位 */
  async putOut(id: string) {
    if (this.taking.has(id) || this.layout.items.some(i => i.id === id)) return null;
    this.taking.add(id);
    try { await this.fetch(id); } catch { return null; } finally { this.taking.delete(id); }
    const it: Item = { id, on: 'floor', x: 0, y: 0, z: 0, k: 0 };
    if (!this.layout.spot(it)) return null;
    this.layout.add(it); this.paint(); this.on.changed(it); return it;
  }
  /** 換到另一面上的空位 (鍵盤) */
  toFace(it: Item, on: Where) {
    const t = this.layout.table, [x, y] = on === 'table' && t ? [t.x + 30, t.y + 30] : on === 'top' ? [250, 15] : typeof on === 'number' ? [CELLS[on - 1].x, 0] : [150, 165];
    return this.layout.put(it, on, x, y, on === 'floor' ? 200 : on === 'top' ? 90 : 36);
  }
  putAway(it: Item) { this.layout.remove(it, ...this.layout.kids(it)); this.paint(); this.on.changed(); }

  private drag(p: Press) {
    const it = p.it!, L = this.layout, inside = L.items.includes(it);
    if (this.on.overBox(p.cx, p.cy)) {
      if (inside) { p.kids = L.kids(it).map(o => ({ ...o, x: o.x - it.x, y: o.y - it.y })); L.remove(it, ...L.kids(it)); this.paint(); }
      this.on.ghost(it.id, p.cx, p.cy); return;
    }
    if (!this.artOf(it.id)) { this.on.ghost(it.id, p.cx, p.cy); return; }
    const [x, y] = this.artXY(p.cx, p.cy), [on, tx, tv] = this.aim(it, x + p.dx, y + p.dy), [w, d] = L.dims(it.id, it.k);
    if (!inside) {
      if (!L.put(it, on, tx, tv, Math.max(w, d) / 2)) { this.on.ghost(it.id, p.cx, p.cy); return; }
      L.add(it); for (const o of p.kids) { o.x += it.x; o.y += it.y; if (L.put(o, 'table', o.x, o.y, 6)) L.add(o); }
      p.kids = []; this.on.ghost(null, 0, 0);
    } else if (on === it.on) L.hop(it, tx, tv) || L.slide(it, Math.round(tx), Math.round(tv));
    else L.put(it, on, tx, tv, 8);
    this.paint();
  }
  private move(e: PointerEvent) {
    const p = this.press; if (!p || e.pointerId !== p.pid) return;
    if (e.pointerType === 'mouse' && !e.buttons) { this.up(e); return; }   // 放開的那一下沒有送到
    p.cx = e.clientX; p.cy = e.clientY;
    if (p.mode === 'pending') {
      if (Math.hypot(p.cx - p.sx, p.cy - p.sy) < SLOP) return;
      clearTimeout(p.timer); p.mode = p.it ? 'move' : 'pan'; this.vp.classList.add(p.it ? 'holding' : 'panning');
    }
    if (p.mode === 'pan') { this.zoom.tx = p.tx + p.cx - p.sx; this.zoom.ty = p.ty + p.cy - p.sy; this.place(); }
    else if (p.mode === 'move') this.drag(p);
    else {
      // 離開 0 要滿一格才轉, 往回多退一點才轉回來: 停在邊界上不會抖
      const u = (p.cx - p.rx) / TURN, back = TURN_BACK / TURN;
      for (;;) { if (u >= (p.n >= 0 ? p.n + 1 : p.n + back)) p.n++; else if (u <= (p.n <= 0 ? p.n - 1 : p.n - back)) p.n--; else break; }
      while (p.done !== p.n) { const s = Math.sign(p.n - p.done); if (!this.layout.turn(p.it!, -s)) break; p.done += s; }   // 往右拖, 靠鏡頭那一側跟著手往右
      this.paint();
    }
  }
  private up(e: PointerEvent) {
    const p = this.press; if (!p || e.pointerId !== p.pid) return;
    this.press = null; this.lifted = null; clearTimeout(p.timer); this.vp.classList.remove('holding', 'panning'); this.on.ghost(null, 0, 0);
    if (!p.it) return;
    p.late = !this.artOf(p.it.id);
    if (p.mode === 'pending') { if (e.type === 'pointerup') this.on.open(p.it.id); return; }
    this.paint(); this.on.changed(p.it);
  }
  get holding() { return !!this.press?.it; }
  /** 這一件畫在螢幕的哪裡 (鍵盤的框、測試用) */
  rect(it: Item) {
    const p = this.body(it); if (!p) return null;
    const [X, Y] = this.corner(it.x, it.y, it.z), s = this.zoom.s;
    return { x: this.zoom.tx + (X - p.ax) * s, y: this.zoom.ty + (Y - p.ay) * s, w: p.w * s, h: p.h * s };
  }
}

const SHELF_ID = 'sideboard';
const SHELF_ITEM: Item = { id: SHELF_ID, on: 'floor', x: SHELF.x, y: SHELF.y, z: 0, k: 0 };
const SHELF_BOX = [SHELF.x, SHELF.y, 0, SHELF.x + SHELF.w, SHELF.y + SHELF.d, SHELF.h];

function inverse(a: number, b: number, c: number, d: number, e: number, f: number): [number, number, number, number, number, number] {
  const q = a * d - b * c;
  return [d / q, -b / q, -c / q, a / q, (c * f - d * e) / q, (b * e - a * f) / q];
}
