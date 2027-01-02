/**
 * 收納房間的畫面和操作 (/gacha/room/)。擺放規則在 roomLayout.ts, 圖和數字由 scripts/gacha/build_room.py 產生。
 * 這裡只有觀賞: 點一下看出處, 什麼都搬不動。收納箱打開是布置, 拿和放在 roomHand.ts (打開才載)。
 * 收藏盤和情景箱在這裡只是櫃頂上的家具: 點它、把小東西放上去都是打開近看 (trayNear.ts、townNear.ts)。箱子裡的模型畫在它現在的位置。
 *
 * 兩種視角 (iso 等角、front 正面) 共用同一份擺法。一公分是圖上兩個像素; 高度一公分等角 2.5、正面 2 個像素。
 * 影子不用算模型: 每件有一張「影子落在它站的那一面」的遮罩, 透過遮罩露出那一面在影子裡的樣子;
 * 落到更低或更高的面, 遮罩順著光平移; 落到後牆是同一張遮罩的斜投影。
 */
import { RoomLayout, SHELF, TABLE, TABLE_Z, TOWN, TRAY, cellAt, type Item, type Kind } from './roomLayout';
import type { Between } from './quarter';
import type { Hand } from './roomHand';
import { TOWN_W, TownLayout, depthOrder, type Model, type TownData } from './townLayout';
import { RoomDoor } from './roomDoor';
import { SLOP, Stage, blit, canvas, cutUp, load, loose, rim, sized, solid, type Cut, type Pic } from './stage';

export type View = 'iso' | 'front';
interface Sheet { v: string; at: [Cut[], Cut[], Cut[]] }
interface ViewData { size: [number, number]; at: [number, number]; v: string; dark: string; cells: string; faces: Cut[]; shelf: Cut; boxes: [number, number, number, number][] }
/** road: 路面離櫃頂幾個像素; ground: 每公分一格, 地面比路面高幾個像素 */
interface TownView { road: number; ground: string[] }
/** 櫃頂上能靠近看的 */
export type NearKind = 'tray' | 'town';
export interface RoomData { views: Record<View, ViewData>; town: TownData & { views: Record<View, TownView> }; things: Record<string, Kind & Record<View, Sheet>> }
interface Art { body: Pic[]; shadow: Pic[]; extra: Pic[] }
/** 影子落得到的一面: pic 是它在影子裡的樣子 (其他地方透明), 左上角在畫面的 (x, y); deep = 比牆面凹進去幾公分 */
interface Face { pic: Pic; x: number; y: number; deep?: number }
type Point = number[];   // x、y

// 光往下一公分, 影子在畫面上往右、往下幾個像素; 高度一公分幾個像素
// deep: 牆面往後凹一公分, 影子在畫面上再往右、往下幾個像素
export const LIGHT = { iso: { x: 2.374, y: 2.5, up: 2.5, deep: [4, 4.21] }, front: { x: 1.333, y: 1.6, up: 2, deep: [2.67, 3.2] } };
const BACK = 16;   // 正面視角: 後牆在深度的第幾格 (深度一格壓成 0.4 像素)

// 手感 (螢幕像素): 按住 HOLD 毫秒拿起來; 拿起來之後橫拖每 TURN 轉一格, 往回要多退 TURN_BACK
export const HOLD = 300, TURN = 36, TURN_BACK = 6;
export const LIFT = 8;   // 按住可以轉的時候抬起來多高
const NEAR = 12, NEAR_ON = 10;
const GRID = 6;    // 畫布的寬高補到這個數的倍數: 2 倍、3 倍的螢幕上才會是整數個點

interface Hooks {
  /** 收納箱開著, 而且布置的程式載好了 */
  edit(): boolean;
  /** 轉 dk 個四分之一圈 (轉不了的晃一下), 回傳真的轉了幾個 */
  turn(it: Item, dk: number): number;
  /** 螢幕上這一點是不是收納箱 */
  overBox(x: number, y: number): boolean;
  /** 手上的東西離開房間、還沒放下的時候跟著指標走的那張小圖; null = 收起來 */
  ghost(id: string | null, x: number, y: number): void;
  open(id: string): void;
  /** 左牆的拉門: 通到隔壁沒有、走過去 */
  next(): boolean;
  leave(): void;
  /** 觀賞的時候想拖這一件 */
  tug(): void;
  /** 打開近看 */
  near(kind: NearKind): void;
  /** 第一件街景模型放到情景箱上了 */
  moveIn(id: string, first: boolean): void;
  /** 擺法變了 (要存檔、重畫收納箱)。it = 剛放手的那一件 */
  changed(it?: Item): void;
}
/** 按著: near 是按在收藏盤、情景箱上, see 是按在哪一件上, door 是按在拉門上 */
interface Press { pid: number; sx: number; sy: number; tx: number; ty: number; mode: 'pending' | 'pan' | 'idle'; near?: NearKind; see?: string; door?: boolean }

export class StorageRoom extends Stage {
  readonly layout: RoomLayout; readonly town: TownLayout; readonly door = new RoomDoor(() => this.paint());
  view: View = 'iso';
  want: View | null = null;   // 最後選的視角 (圖可能還在載); null = 沒載到
  readonly taking = new Set<string>();   // 從收納箱拿出來了、圖還在載的
  // 接點: 另外載的程式接在這裡, 沒接就跟平常一樣
  hand: Hand | null = null;   // 布置 (roomHand.ts)
  held: Item | null = null; lifted: Item | null = null;   // 手上這一件; 抬起來的那一件
  between: Between | null = null;   // 單件轉的中間畫面 (沒接就用 quarter.ts 算的)
  before: (() => void) | null = null;   // 每次要畫之前: 窗外換成現在的天色 (plate)
  after: (() => void) | null = null;   // 每畫完一次: 晚上在 ctx 上改成夜裡的樣子 (flat()、stack)

  ctx: CanvasRenderingContext2D; bare = false;   // bare: 不畫影子 (晚上一直是)
  private art = new Map<string, Promise<Art>>(); private ready = new Map<string, Art>();
  readonly plate = new Map<View, { lit: HTMLImageElement | HTMLCanvasElement; floor: Face; walls: Face[]; top: Face; cells: Face[] }>();
  /** 由後往前畫了哪些: 圖、左上角在畫面的哪裡。it 是 null 又沒有 near 的是長邊櫃, of 是它本人 (收藏盤裡的也有); 有 cell 的只從那一格的開口看得到 */
  stack: { it: Item | null; of: Item; near?: NearKind; pic: Pic; x: number; y: number; cell?: Face }[] = [];
  private rims = new Map<string, HTMLCanvasElement>();
  glow: NearKind | null = null;   // 亮邊: 指著它、手上拿著收藏盤的東西
  private press: Press | null = null;
  private frame = 0;
  private still = { key: '', g: canvas() };   // 手上拿著東西、東西在原地跳的時候: 房間和其他東西落在地上、牆上的影子, 不用每一格重算
  calm = 0;   // 在原地跳到什麼時候 (roomFeel.ts)

  constructor(readonly data: RoomData, vp: HTMLElement, cv: HTMLCanvasElement, readonly on: Hooks) {
    super(vp, cv, () => this.plate.size ? this.data.views[this.view].size : null);
    this.layout = new RoomLayout(data.things);
    this.town = new TownLayout(data.town);
    this.ctx = cv.getContext('2d')!;
    vp.addEventListener('pointerdown', e => this.down(e));
    addEventListener('pointermove', e => this.move(e));
    addEventListener('pointerup', e => this.up(e));
    addEventListener('pointercancel', e => this.up(e));
    const hold = (e: Event) => { if (this.holding && e.cancelable) e.preventDefault(); };   // 手上有東西時頁面不跟著捲
    addEventListener('wheel', hold, { passive: false }); addEventListener('touchmove', hold, { passive: false });
    vp.addEventListener('contextmenu', e => e.preventDefault());
    vp.addEventListener('pointermove', e => { if (!this.press && !this.holding && e.pointerType === 'mouse') { const at = this.artXY(e.clientX, e.clientY).map(Math.floor) as [number, number], t = this.topAt(...at), door = !t && this.atDoor(...at); vp.classList.toggle('over', !!t?.it); vp.classList.toggle('on-tray', !!t?.near || door); this.light(t?.near ?? null); this.ajar(door); } });
    vp.addEventListener('pointerleave', () => { if (!this.press && !this.holding) { this.light(null); this.ajar(false); } });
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
        const [body, shadow, extra] = cutUp(im, at);
        const a = { body, shadow, extra }; this.ready.set(key, a);
        if (view === this.view && (id === TRAY_ID || id === TOWN_ID || this.layout.items.some(i => i.id === id))) this.paint();   // 比擺出來晚載到的
        return a;
      });
      job.catch(() => setTimeout(() => { this.art.delete(key); this.paint(); }, 3000));   // 載不到: 隔一下再試 (畫的時候發現還缺就會再抓)
      this.art.set(key, job);
    }
    return job;
  }
  /** 固定在櫃頂上的 */
  private get fixtures() { return [...this.layout.tray ? [TRAY_ITEM] : [], ...this.layout.town ? [TOWN_ITEM] : []]; }
  artOf(id: string) { return this.ready.get(`${id}-${this.view}`); }
  get floor() { return this.plate.get(this.view)!.floor; }
  get cells() { return this.plate.get(this.view)!.cells; }
  body(i: Item) { const a = this.artOf(i.id); return a && a.body[i.k % a.body.length]; }

  /** wait: 圖都載好了還要等的。換視角。載圖的時候又選了另一個就不換, 回傳 false。小物的圖少了幾張就先少畫那幾件, 房間自己的圖載不到才算失敗 */
  async show(view: View, wait?: Promise<unknown>) {
    this.want = view;
    const d = this.data.views[view], [W, H] = d.size, url = (t: string, v: string) => load(`/gacha/room/room-${view}${t}.webp?v=${v}`);
    const plate = this.plate.get(view) ? null : Promise.all([url('', d.v), url('-dark', d.dark), url('-cells', d.cells)]);
    const things = Promise.allSettled([...this.fixtures, ...this.layout.items].map(i => i.id).map(id => this.fetch(id, view)));
    const [got] = await Promise.all([plate, this.fetch(SHELF_ID, view)]).catch(e => { if (this.want === view) this.want = this.plate.size ? this.view : null; throw e; });
    await things; await wait;
    if (this.want !== view) return false;
    this.view = view;
    if (got) {
      const [lit, dark, cells] = got, [w, h, ax, ay] = d.shelf, [X, Y] = this.corner(SHELF.x, SHELF.y, 0);
      const pic = (im: HTMLImageElement, sx: number, sy: number, w: number, h: number): Pic => ({ im, sx, sy, w, h, ax: 0, ay: 0 });
      let sy = 0, sx = w; if (view === 'iso') this.door.cut(lit, d.at);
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
  corner(x: number, y: number, z: number): [number, number] {
    const [ax, ay] = this.data.views[this.view].at, i = x * 2, j = y * 2, { up } = LIGHT[this.view], k = Math.round((z + 8) * up) - 8 * up;
    return this.view === 'iso' ? [ax + i - j, ay + Math.floor((i + j) / 2) - k] : [ax + i, ay + Math.floor(.4 * (j + BACK) + .5) - k];
  }
  /** 圖上的一點落在高 z 公分的那一面的哪裡 */
  ground(px: number, py: number, z: number): [number, number] {
    const [ax, ay] = this.data.views[this.view].at, u = (px - ax) / 2, v = py - ay + z * LIGHT[this.view].up;
    return this.view === 'iso' ? [(v + u) / 2, (v - u) / 2] : [u, (v / .4 - BACK) / 2];
  }

  /* ---------- 畫 ---------- */
  paint() { if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw(); }); }

  /** 透過遮罩露出這一面在影子裡的樣子。at: 影子只在包住這幾點的範圍裡, 只算那一塊 */
  private cast(f: Face, masks: (g: CanvasRenderingContext2D) => void, at: Point[] = [[-1e5, -1e5], [1e5, 1e5]]) {
    const span = (n: number, o: number, most: number) => { const v = at.map(p => p[n] - o), clip = (q: number) => Math.max(0, Math.min(most, Math.round(q))), from = clip(Math.min(...v) - 2); return [from, clip(Math.max(...v) + 2) - from]; };
    const [x, w] = span(0, f.x, f.pic.w), [y, h] = span(1, f.y, f.pic.h);
    if (this.bare || !at.length || w <= 0 || h <= 0) return;
    const g = f.pic.g ??= canvas(f.pic.w, f.pic.h); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.clearRect(x, y, w, h);
    g.translate(-f.x, -f.y); masks(g);
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-in'; blit(g, f.pic, 0, 0); g.restore();
    this.ctx.drawImage(g.canvas, x, y, w, h, f.x + x, f.y + y, w, h);
  }
  /** 地板和後牆上的影子。part: 只有手上的這幾件, 其他的已經畫好了 */
  private under(P: { floor: Face; walls: Face[] }, items: Item[], part = false) {
    const low = items.filter(i => i.on !== 'tray' && typeof i.on !== 'number'), cast = (f: Face, at: () => Point[], masks: (g: CanvasRenderingContext2D) => void) => this.cast(f, masks, part ? at() : undefined);
    const mask = (i: Item) => { const a = this.artOf(i.id)!; return a.shadow[i.k % a.shadow.length]; }, l = LIGHT[this.view];
    const corners = (m: Pic & { ax: number; ay: number }, [X, Y]: Point, dx: number, dy: number): Point[] => [[0, 0], [m.w, 0], [0, m.h], [m.w, m.h]].map(([u, v]) => [X - m.ax + u + dx, Y - m.ay + v + dy]);
    cast(P.floor, () => low.filter(mask).flatMap(i => corners(mask(i), this.corner(i.x, i.y, i.z), i.z * l.x, i.z * l.y)), g => { for (const i of low) this.shade(g, i, 0); });
    // 影子往後牆退的距離不到高度的六成: 離牆遠的不用算
    const near = low.filter(i => i.on !== 'wall' && i.y < (i.z + this.layout.kinds[i.id].size[2]) * .6), hung = low.filter(i => i.on === 'wall' && this.artOf(i.id)!.extra[0]), [ex, ey] = l.deep;
    for (const f of P.walls) {
      const dx = Math.round(f.deep! * ex), dy = Math.round(f.deep! * ey);
      cast(f, () => [...near.filter(mask).flatMap(i => { const t = this.onWall(i); return corners(mask(i), this.corner(i.x, i.y, i.z), 0, 0).map(([u, v]) => [t[0] * u + t[2] * v + t[4] + dx, t[1] * u + t[3] * v + t[5] + dy]); }),
        ...hung.flatMap(i => corners(this.artOf(i.id)!.extra[0], this.corner(i.x, 0, i.z), dx, dy))], g => {
        g.translate(dx, dy);
        for (const i of near) this.shadeWall(g, i);
        for (const i of hung) { const m = this.artOf(i.id)!.extra[0], [X, Y] = this.corner(i.x, 0, i.z); blit(g, m, X - m.ax, Y - m.ay); }
      });
    }
  }
  /** 這件的影子落在高 z 公分的那一面 */
  private shade(g: CanvasRenderingContext2D, i: Item, z: number) {
    const a = this.artOf(i.id), m = a?.shadow[i.k % a.shadow.length]; if (!m) return;
    const [X, Y] = this.corner(i.x, i.y, i.z), [dx, dy] = this.away(i); this.spill(g, m, X + dx, Y + dy, i.z - z);
  }
  /** 影子的遮罩: 佔位的角在 (X, Y), 影子落在低 dz 公分的那一面 */
  private spill(g: CanvasRenderingContext2D, m: Pic, X: number, Y: number, dz: number) { const l = LIGHT[this.view]; blit(g, m, X - m.ax + Math.round(dz * l.x), Y - m.ay + Math.round(dz * l.y)); }
  /** 這件的影子落在後牆: 牆上高 h 的一點, 順著光走到這件站的那個高度, 那裡在遮罩裡就是影子 (所以是遮罩的斜投影) */
  private shadeWall(g: CanvasRenderingContext2D, i: Item) {
    const a = this.artOf(i.id), m = a?.shadow[i.k % a.shadow.length]; if (!m) return;
    const [X, Y] = this.corner(i.x, i.y, i.z), t = g.getTransform(); g.transform(...this.onWall(i)); blit(g, m, X - m.ax, Y - m.ay); g.setTransform(t);
  }
  /** 遮罩那一面的像素 → 後牆上的像素 */
  private onWall(i: Item) {
    const l = LIGHT[this.view], iso = this.view === 'iso', [ax, ay] = this.data.views[this.view].at, c = l.x / l.up, e = l.y / l.up;
    const s = iso ? .5 : 0, b = iso ? ay - ax / 2 : ay + 6;
    // 牆上的像素 (x, y) → 遮罩那一面的 (A x + C y + E, B x + D y + F); 都算在像素的中心
    const A = 1 + c * s, B = e * s, C = -c, D = 1 - e, E = c * b - l.x * i.z, F = e * b - l.y * i.z;
    return inverse(A, B, C, D, E + .5 - (A + C) / 2, F + .5 - (B + D) / 2);
  }

  private order(items: Item[]) {
    const iso = this.view === 'iso', list = [SHELF_ITEM, ...items], B = list.map(i => i === SHELF_ITEM ? SHELF_BOX : this.layout.box(i));
    const sits = (a: Item, b: Item) => b === SHELF_ITEM ? a.on === 'top' || typeof a.on === 'number' : b.id === TABLE ? a.on === 'table' : b === TRAY_ITEM && a.on === 'tray';   // a 站在 b 上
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

  draw() { if (this.plate.has(this.view)) { this.before?.(); this.compose(); this.after?.(); } }
  /** 同一個畫面, 沒有影子 */
  flat() { const { ctx, cv, bare } = this, g = canvas(cv.width, cv.height); this.ctx = g; this.bare = true; this.compose(); this.ctx = ctx; this.bare = bare; return g.canvas; }
  private compose() {
    const P = this.plate.get(this.view)!;
    const { ctx } = this, items = [...this.fixtures, ...this.layout.items].filter(i => this.body(i)), free = items.filter(i => i.on !== 'wall' && i.on !== 'tray' && typeof i.on !== 'number');
    const top = (i: Item) => i.z + this.layout.dims(i.id, i.k)[2];
    for (const id of [...this.fixtures, ...this.layout.items].map(i => i.id)) if (!this.artOf(id)) this.fetch(id).catch(() => {});
    ctx.imageSmoothingEnabled = false; ctx.clearRect(0, 0, this.cv.width, this.cv.height);
    const { held } = this, hand = held ? items.filter(i => i === held || (held.id === TABLE && i.on === 'table')) : [], rest = [SHELF_ITEM, ...items.filter(i => !hand.includes(i))];
    const key = (held || performance.now() < this.calm) && !this.bare ? this.view + this.door.now + !!loose.mat + rest.map(i => [i.id, i.on, i.x, i.y, i.z, i.k]).join() : '', { still } = this;
    if (key && key === still.key) ctx.drawImage(still.g.canvas, 0, 0);
    else {
      ctx.drawImage(P.lit, 0, 0); if (this.view === 'iso' && this.door.draw(ctx)) this.paint(); if (!this.bare) loose.mat?.(ctx); this.under(P, rest); still.key = key;
      if (key) { still.g.canvas.width = this.cv.width; still.g.canvas.height = this.cv.height; still.g.drawImage(this.cv, 0, 0); }
    }
    if (hand.length) this.under(P, hand, true);
    const up = Math.min(16, Math.max(2, Math.round(LIFT / this.zoom.s)));
    const town = items.includes(TOWN_ITEM) ? this.models() : [];
    this.stack = [];
    for (const i of this.order(items)) {
      const p = this.now(i, this.body(i)!), [X, Y] = this.corner(i.x, i.y, i.z), raised = this.lifted && (i === this.lifted || (this.lifted.id === TABLE && i.on === 'table')) ? up : 0;
      const near: NearKind | undefined = i === TOWN_ITEM ? 'town' : i === TRAY_ITEM || i.on === 'tray' ? 'tray' : undefined;
      const cell = typeof i.on === 'number' && i !== SHELF_ITEM ? P.cells[i.on - 1] : undefined, e = { it: i === SHELF_ITEM || near ? null : i, of: i, near, pic: p, x: X - p.ax, y: Y - p.ay - raised, cell };
      if (cell) {   // 格子裡的只從開口看得到
        const g = sized(cell.pic);
        if (!this.bare) loose.rim?.(g, p, e.x - cell.x, e.y - cell.y, this.zoom.s);
        blit(g, p, e.x - cell.x, e.y - cell.y); g.globalCompositeOperation = 'destination-in'; blit(g, cell.pic, 0, 0);
        ctx.drawImage(g.canvas, cell.x, cell.y);
      } else { if (near && this.glow === near && i.on !== 'tray') this.edge(p, e.x, e.y); if (e.it && !this.bare) loose.rim?.(ctx, p, e.x, e.y, this.zoom.s); if (i !== TOWN_ITEM) blit(ctx, p, e.x, e.y); }
      if (i.on === 'tray') this.rim(i, p, e.x, e.y);
      this.stack.push(e);
      if (i === SHELF_ITEM) {
        this.cast(P.top, g => { for (const o of free) if (top(o) > SHELF.h) this.shade(g, o, SHELF.h); for (const m of town) this.spill(g, m.art[1], m.X, m.Y, m.z - SHELF.h); });
        P.cells.forEach((c, n) => { const own = items.filter(o => o.on === n + 1); if (own.length) this.cast(c, g => { for (const o of own) this.shade(g, o, o.z); }); });
      } else if (i === TOWN_ITEM) this.drawTown(town, X, Y, free.filter(o => o !== i));
      else if (i === TRAY_ITEM) {
        const z = SHELF.h + TRAY.felt, f = this.artOf(TRAY_ID)!.extra[0];
        this.cast({ pic: f, x: X - f.ax, y: Y - f.ay }, g => { for (const o of items) if (o.on === 'tray' || (free.includes(o) && o !== i && top(o) > z)) this.shade(g, o, z); });
      } else if (i.id === TABLE) {
        const f = this.artOf(TABLE)!.extra[i.k];
        this.cast({ pic: f, x: X - f.ax, y: Y - f.ay - raised }, g => { g.translate(0, -raised); for (const o of free) if (o !== i && top(o) > TABLE_Z) this.shade(g, o, TABLE_Z); });
      }
    }
  }

  /** 情景箱裡的模型: 圖和影子、角在畫面的哪裡、站在多高 */
  models() {
    const extra = this.artOf(TOWN_ID)!.extra, { road, ground } = this.data.town.views[this.view], first = 3 + this.town.fixed.length;
    return this.town.items.map(m => {
      const n = first + this.data.town.home.findIndex(h => h[0] === m.id) * 8 + m.k, [x0, y0, x1, y1] = m.box, at = (v: number, n: number) => Math.max(0, Math.min(n - 1, Math.floor(v / 2)));
      let i = Math.round((TOWN.x + 1 + m.x) * 2); const j = Math.round((TOWN.y + 1 + m.y) * 2); i += (i + j) % 2;
      const z = SHELF.h + (road + +ground[at(y0 + y1, ground.length)][at(x0 + x1, TOWN_W)]) / LIGHT[this.view].up, [X, Y] = this.corner(i / 2, j / 2, z);
      return { box: m.box, art: [extra[n], extra[n + 4]], X, Y, z };
    });
  }
  /** 情景箱: 底座和街景、影子、罩子的邊, 再照前後順序畫模型; 擋在模型前面的街景再畫一次 */
  private drawTown(town: ReturnType<StorageRoom['models']>, X: number, Y: number, others: Item[]) {
    const { ctx } = this, [lit, dark, glass, ...rest] = this.artOf(TOWN_ID)!.extra, z = SHELF.h + this.data.town.views[this.view].road / LIGHT[this.view].up;
    blit(ctx, lit, X - lit.ax, Y - lit.ay);
    this.cast({ pic: dark, x: X - dark.ax, y: Y - dark.ay }, g => { for (const m of town) this.spill(g, m.art[1], m.X, m.Y, 0); for (const o of others) if (o.z + this.layout.dims(o.id, o.k)[2] > z) this.shade(g, o, z); });
    blit(ctx, glass, X - glass.ax, Y - glass.ay);
    for (const m of depthOrder([...town, ...this.town.fixed.map((f: Model, n) => ({ box: f.box, art: [rest[n]], X, Y }))])) blit(ctx, m.art[0], m.X - m.art[0].ax, m.Y - m.art[0].ay);
  }

  /** 收藏盤的隔板和框擋在格子裡的東西前面 */
  private rim(i: Item, p: Pic, x: number, y: number) {
    const a = this.artOf(TRAY_ID); if (!a) return;
    const cell = cellAt(i.u!, i.v!), key = `${this.view}-${cell}`, [X, Y] = this.corner(TRAY.x, TRAY.y, SHELF.h), lit = a.body[0], m = a.extra[1]; let c = this.rims.get(key);
    if (!c) { const g = inFront(m, cell); g.globalCompositeOperation = 'source-in'; blit(g, lit, m.ax - lit.ax, m.ay - lit.ay); this.rims.set(key, c = g.canvas); }
    const g = sized(p); blit(g, p, 0, 0); g.globalCompositeOperation = 'source-in'; g.drawImage(c, X - m.ax - x, Y - m.ay - y); this.ctx.drawImage(g.canvas, x, y);
  }
  /** 指著收藏盤、情景箱的時候, 一圈亮邊。手上拿著要放進去的: 粗一點, 顏色跟它在收納箱裡的框同一種 (木頭、玻璃), 亮一些才看得到 */
  edge(p: Pic, x: number, y: number, g = this.ctx) {
    const held = this.holding && this.glow, d = Math.max(1, Math.round((held ? 3 : 1.6) / this.zoom.s)); g.drawImage(rim(p, d, held ? { tray: '#b0602c', town: '#e6f4fb' }[held] : '#e8c94a'), x - d, y - d);
  }
  light(on: NearKind | null) { if (this.glow !== on) { this.glow = on; this.paint(); } }

  /* ---------- 點到哪一件 ---------- */
  private atDoor(x: number, y: number) { return this.view === 'iso' && this.on.next() && this.door.has(x, y); }
  private ajar(on: boolean) { if (this.door.slide(on ? 1 : 0)) this.paint(); }
  topAt(x: number, y: number) {
    for (let n = this.stack.length - 1; n >= 0; n--) { const e = this.stack[n]; if (solid(e.pic, x - e.x, y - e.y) && (!e.cell || solid(e.cell.pic, x - e.cell.x, y - e.cell.y))) return e; }
    return null;
  }
  private around(x: number, y: number, css: number, want: (i: Item | null, near?: NearKind) => boolean) {
    const R = Math.max(1, Math.ceil(css / this.zoom.s)); let best: { it: Item | null; near?: NearKind } | null = null, bd = R * R + 1;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const d = dx * dx + dy * dy; if (d >= bd) continue;
      const e = this.topAt(x + dx, y + dy); if (e && want(e.it, e.near)) { best = e; bd = d; }
    }
    return best;
  }
  /** 手指比較粗: 沒直接點到時取附近最近的一件; 落在桌子上而旁邊有桌上的東西, 取那一件 */
  private pick(x: number, y: number, type: string) {
    const top = this.topAt(x, y);
    if (type === 'mouse' || top?.near) return top;
    if (top?.it) return (type === 'touch' && top.it.id === TABLE && this.around(x, y, NEAR_ON, o => o?.on === 'table')) || top;
    return this.atDoor(x, y) ? null : this.around(x, y, NEAR, (o, near) => !!o || !!near);
  }

  /* ---------- 指標: 點一下看它的出處 (收藏盤、情景箱是靠近看); 放大之後按著拖是移畫面。布置的時候按在東西上, 交給 hand ---------- */
  private down(e: PointerEvent) {
    if (e.pointerType === 'touch' && !e.isPrimary) { this.press = null; this.ajar(false); this.vp.classList.remove('panning'); this.hand?.cancel(); return; }
    if (this.press || this.holding || e.button > 0) return;
    const [x, y] = this.artXY(e.clientX, e.clientY), hit = this.pick(Math.floor(x), Math.floor(y), e.pointerType), { tx, ty } = this.zoom;
    if (hit?.it && this.hand && this.on.edit()) { this.ajar(false); this.hand.take(e, hit.it, x, y); }
    else { const door = !hit && this.atDoor(x, y); if (door) this.ajar(true); this.press = { pid: e.pointerId, sx: e.clientX, sy: e.clientY, tx, ty, mode: 'pending', near: hit?.near, see: hit?.it?.id, door }; }
    e.preventDefault();
  }
  private move(e: PointerEvent) {
    const p = this.press; if (!p || e.pointerId !== p.pid) return;
    if (e.pointerType === 'mouse' && !e.buttons) { this.up(e); return; }   // 放開的那一下沒有送到
    const dx = e.clientX - p.sx, dy = e.clientY - p.sy;
    if (p.mode === 'pending' && Math.hypot(dx, dy) >= SLOP) { p.mode = this.zoomed ? 'pan' : 'idle'; if (p.door) this.ajar(false); if (this.zoomed) this.vp.classList.add('panning'); else if (p.see && this.drags(e, p)) this.on.tug(); }
    if (p.mode === 'pan') { this.zoom.tx = p.tx + dx; this.zoom.ty = p.ty + dy; this.place(); }
  }
  private up(e: PointerEvent) {
    const p = this.press; if (!p || e.pointerId !== p.pid) return;
    this.press = null; this.vp.classList.remove('panning'); this.light(null);
    if (p.door) this.ajar(false);
    if (p.mode === 'pending' && e.type === 'pointerup') if (p.near) this.on.near(p.near); else if (p.see) this.on.open(p.see); else if (p.door) { this.door.slide(2); this.paint(); this.on.leave(); }
  }
  get holding() { return !!this.hand?.holding; }
  /** 這一件畫在螢幕的哪裡 (鍵盤的框、測試用) */
  rect(it: Item) {
    const p = this.body(it); if (!p) return null;
    const [X, Y] = this.corner(it.x, it.y, it.z); return this.onScreen(X - p.ax, Y - p.ay, p.w, p.h);
  }
  nearRect(kind: NearKind) { return this.rect(kind === 'tray' ? TRAY_ITEM : TOWN_ITEM); }
  reveal(it: Item) { this.reach(this.rect(it)); }
}

const SHELF_ID = 'sideboard';
const SHELF_ITEM: Item = { id: SHELF_ID, on: 'floor', x: SHELF.x, y: SHELF.y, z: 0, k: 0 };
const SHELF_BOX = [SHELF.x, SHELF.y, 0, SHELF.x + SHELF.w, SHELF.y + SHELF.d, SHELF.h];

const TRAY_ID = 'tray', TRAY_ITEM: Item = { id: TRAY_ID, on: 'top', x: TRAY.x, y: TRAY.y, z: SHELF.h, k: 0 };
const TOWN_ID = 'town', TOWN_ITEM: Item = { id: TOWN_ID, on: 'top', x: TOWN.x, y: TOWN.y, z: SHELF.h, k: 0 };

/** 收藏盤的隔板裡, 擋在第 cell 格前面的那些 (號碼 = 1 + 欄 * 8 + 列, 見 tray_web.py), 畫在跟 m 一樣大的畫布上 */
export function inFront(m: Pic, cell: number) {
  const g = canvas(m.w, m.h); blit(g, m, 0, 0);
  const d = g.getImageData(0, 0, m.w, m.h), c = cell % TRAY.cols, r = Math.floor(cell / TRAY.cols);
  for (let n = 0; n < d.data.length; n += 4) { const v = d.data[n] - 1; d.data[n + 3] = v >= 0 && (v >> 3 > c || (v & 7) > r) ? 255 : 0; }
  g.putImageData(d, 0, 0); return g;
}

function inverse(a: number, b: number, c: number, d: number, e: number, f: number): [number, number, number, number, number, number] {
  const q = a * d - b * c;
  return [d / q, -b / q, -c / q, a / q, (c * f - d * e) / q, (b * e - a * f) / q];
}
