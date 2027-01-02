/**
 * 收藏盤近看: 24 像素 = 1 公分的斜角圖。點盤子旁邊回房間。觀賞: 點一下看出處。布置 (收納箱開著): 拖到格子裡的任何地方, 拖到收納箱收起來。
 * 圖由 scripts/gacha/build_room.py 打包: 空盤子在五種光裡各一張, 每件帶著自己的影子, 照它站的地方落在絨布和隔板上, 透過影子露出盤子暗下來的樣子。
 */
import { TRAY, cellAt, trayCell, type Item, type RoomLayout } from './roomLayout';
import { SLOP, Stage, blit, canvas, cutUp, load, loose, sized, solid, type Cut, type Pic } from './stage';
import { inFront } from './roomThings';
import { depthOrder } from './townLayout';

/** 畫到的地方, 或左右和上面都被它圍住的洞 (戒指下面插在絨布裡, 是開的) */
const around = (p: Pic, x: number, y: number) => solid(p, x, y) || (x >= 0 && y >= 0 && x < p.w && y < p.h && [[1, 0], [-1, 0], [0, -1]].every(([dx, dy]) => { for (let i = x + dx, j = y + dy; i >= 0 && j >= 0 && i < p.w && j < p.h; i += dx, j += dy) if (solid(p, i, j)) return true; return false; }));

interface Thing { v: string; at: Cut[][] }
/** planes: 影子算的三個高度 (圖上幾個像素); ray: 高一個像素的地方, 影子在圖上偏多少; slope: 光線走一公分降多少; rim、div: 框和隔板比絨布高幾公分 (tray_web.py) */
export interface Near { size: [number, number]; origin: [number, number]; margin: [number, number]; lift: number; g: number; vh: number; planes: number[]; ray: [number, number]; slope: number; rim: number; div: number; levels: string[]; walls: string; things: Record<string, Thing> }
export interface Hooks {
  edit(): boolean;
  turn(it: Item, dk: number): number;
  overBox(x: number, y: number): boolean;
  ghost(id: string | null, x: number, y: number): void;
  open(id: string): void;
  close(): void;
  tug(): void;
  changed(it?: Item): void;
}
interface Press { pid: number; it: Item | null; sx: number; sy: number; cx: number; cy: number; dx: number; dy: number; tx: number; ty: number; mode: 'pending' | 'move' | 'pan' | 'turn' | 'idle'; at: [number, number] | null; see?: string; beside: boolean }

const HEAD = 96;           // 盤子上緣再往上留的高度: 最高的打火機站在最後一排也畫得下
const NEAR = 10;
const OUT = 24;            // 亮邊、跳起來會超出圖的範圍這麼多
const LIFT = 8;            // 拿在手上的離開絨布幾個像素
const CLEAR = 'rgb(255 255 255 / .075)';   // 透明方塊後面提亮一階

/** 這一塊的每個像素 */
const pixels = (p: Pic) => { const g = canvas(p.w, p.h); blit(g, p, 0, 0); return g.getImageData(0, 0, p.w, p.h).data; };

export class TrayNear extends Stage {
  opened = false;
  private ctx!: CanvasRenderingContext2D;
  protected near: Near | null = null;
  private light: HTMLImageElement[] = []; private walls!: Pic; private relief!: Uint8ClampedArray;   // 盤子的每一點多高
  private tray = canvas();   // 盤子加上所有的影子
  protected art = new Map<string, Pic[][]>(); private jobs = new Map<string, Promise<void>>();
  private looks = new Map<string, { key: string; body: Pic; front: Pic; clear: HTMLCanvasElement[]; cast: Pic[] }>();   // 每一件在它現在的位置上的樣子
  protected press: Press | null = null;
  private frame = 0; private sig = ''; protected ready: Promise<void> | null = null;

  constructor(protected layout: RoomLayout, vp: HTMLElement, cv: HTMLCanvasElement, protected on: Hooks) {
    super(vp, cv, () => this.near ? [this.near.size[0], this.near.size[1] + HEAD] : null);
    vp.addEventListener('pointerdown', e => this.down(e));
    addEventListener('pointermove', e => this.move(e));
    addEventListener('pointerup', e => this.up(e)); addEventListener('pointercancel', e => this.up(e));
    const hold = (e: Event) => { if (this.press?.it && e.cancelable) e.preventDefault(); };
    addEventListener('touchmove', hold, { passive: false }); addEventListener('wheel', hold, { passive: false });
    vp.addEventListener('contextmenu', e => e.preventDefault());
    vp.addEventListener('pointermove', e => { if (!this.press && this.near) vp.classList.toggle('over', !!this.pick(...this.artXY(e.clientX, e.clientY), e.pointerType)); });
  }

  get items() { return this.layout.items.filter(i => i.on === 'tray'); }
  get holding() { return !!this.press?.it; }

  /* ---------- 圖: 打開才載 ---------- */
  async open() {
    this.opened = true;
    await (this.ready ??= this.load().catch(e => { this.ready = null; throw e; })); if (!this.opened) return;
    await Promise.allSettled(this.items.map(i => this.fetch(i.id))); if (!this.opened) return;
    this.start(); this.draw();
  }
  protected async load() {
    const r = await fetch('/gacha/room/tray/tray.json'); if (!r.ok) throw new Error(`tray.json ${r.status}`); this.ctx = this.cv.getContext('2d')!;
    const near = await r.json() as Near, [walls, ...levels] = await Promise.all([load(`/gacha/room/tray/walls.webp?v=${near.walls}`), ...near.levels.map((v, n) => load(`/gacha/room/tray/level${n}.webp?v=${v}`))]);
    this.light = levels; this.walls = { im: walls, sx: 0, sy: 0, w: walls.width, h: walls.height, ax: 0, ay: 0 }; this.relief = pixels(this.walls);
    this.cv.width = near.size[0]; this.cv.height = near.size[1] + HEAD; this.tray = canvas(...near.size); this.near = near;
  }
  close() { this.opened = false; this.drop(); }
  protected forget() { this.jobs.clear(); }
  async fetch(id: string) {
    await this.ready; let job = this.jobs.get(id);
    if (!job) {
      job = this.art1(id).then(art => { this.art.set(id, art); this.paint(); this.vp.dispatchEvent(new Event('zoom')); });   // 鍵盤的框等圖到了才量得到
      job.catch(() => setTimeout(() => { this.jobs.delete(id); this.paint(); }, 3000));
      this.jobs.set(id, job);
    }
    return job;
  }

  protected async art1(id: string): Promise<Pic[][]> { const t = this.near!.things[id]; return cutUp(await load(`/gacha/room/tray/${id}.webp?v=${t.v}`), t.at); }

  /* ---------- 公分和像素 ---------- */
  /** 盤子上的一點 (公分) 在圖上的哪裡 */
  protected corner(u: number, v: number): [number, number] {
    const { g, vh, margin, lift, origin } = this.near!; let X = Math.round((u + margin[0]) * g); const Y = Math.round((v + margin[1]) * g); X += (X + Y) % 2;
    return [X - Y + origin[0], (X + Y) / 2 - Math.round((TRAY.felt + lift) * vh) + origin[1] + HEAD];
  }
  /** 圖上的一點落在絨布上的哪裡 (從盤子的左後角算) */
  protected plan(px: number, py: number): [number, number] {
    const { g, vh, margin, lift, origin } = this.near!, u = (px - origin[0]) / 2, v = py - HEAD - origin[1] + (TRAY.felt + lift) * vh;
    return [(v + u) / g - margin[0], (v - u) / g - margin[1]];
  }
  protected onTray(x: number, y: number, slack: number) { return x >= -slack && y >= -slack && x <= TRAY.w + slack && y <= TRAY.d + slack; }

  /* ---------- 畫 ---------- */
  paint() { if (this.opened && !this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw(); }); }

  /** 現在看起來的擺法: 拿在手上的那一件在它會落下的地方 */
  protected shown() {
    const p = this.press; if (!p?.it || p.mode !== 'move') return this.items;
    const it = { ...p.it }, rest = this.items.filter(i => i !== p.it); return p.at && this.layout.seat(it, ...p.at) ? [...rest, it] : rest;
  }

  /** 這一件站在這裡的樣子: 隔板的影子落在它身上、它的影子落在絨布和隔板上、隔板擋在它前面 */
  private look(i: Item) {
    const key = `${i.u} ${i.v}`, old = this.looks.get(i.id); if (old?.key === key) return old;
    const [[body], [soft], [dim, gap, ...clear]] = this.art.get(i.id)!, [X, Y] = this.corner(i.u!, i.v!), cell = cellAt(i.u!, i.v!), front = (m: Pic, more = 0) => inFront({ ...this.walls, sx: X - m.ax - more, sy: Y - m.ay - HEAD - more, w: m.w + 2 * more, h: m.h + 2 * more }, cell).canvas;
    const now = { key, body: this.dimmed(i, cell, body, dim, gap), cast: this.cast(soft, X, Y - HEAD), front: { im: front(body, OUT), sx: 0, sy: 0, w: body.w + 2 * OUT, h: body.h + 2 * OUT, ax: body.ax + OUT, ay: body.ay + OUT }, clear: clear.map(m => front(m)) };
    this.looks.set(i.id, now); return now;
  }
  /** 光從左前方來: 光線經過左邊、前面那片隔板的地方比隔板低, 就照不到 */
  private dimmed(i: Item, cell: number, b: Pic, dim: Pic, gap: Pic): Pic {
    if (dim.w < 2) return b;
    const { slope, rim, div } = this.near!, c = trayCell(cell), [, d] = this.layout.kinds[i.id].size, row = Math.floor(cell / TRAY.cols);
    const left = ((cell % TRAY.cols ? div : rim) - (i.u! - c.x) * slope) * 100, front = ((row < TRAY.rows - 1 ? div : rim) - (c.y + TRAY.cd - i.v! - d) * slope) * 100; if (left <= 0 && front <= 0) return b;
    const g = canvas(dim.w, dim.h), at = pixels(gap), px = (blit(g, dim, 0, 0), g.getImageData(0, 0, dim.w, dim.h));
    for (let n = 0; n < at.length; n += 4) if (!at[n + 3] || (at[n] >= left && at[n + 1] >= front)) px.data[n + 3] = 0;
    g.putImageData(px, 0, 0); const o = canvas(b.w, b.h); blit(o, b, 0, 0); o.drawImage(g.canvas, b.ax - dim.ax, b.ay - dim.ay);
    return { im: o.canvas, sx: 0, sy: 0, w: b.w, h: b.h, ax: b.ax, ay: b.ay };
  }
  /** 影子: 盤子的每一點照它的高度, 找最近的那一層, 差的高度順著光線偏過去。四種深淺各一張, 角在 (X, Y) */
  private cast(s: Pic, X: number, Y: number): Pic[] {
    const { planes, ray, size: [W, H] } = this.near!, from = pixels(s), pad = 24, w = s.w + 2 * pad, h = s.h + 2 * pad, x0 = X - s.ax - pad, y0 = Y - s.ay - pad, out = Array.from({ length: 4 }, () => new ImageData(w, h));
    for (let y = Math.max(0, -y0); y < h && y0 + y < H; y++) for (let x = Math.max(0, -x0); x < w && x0 + x < W; x++) {
      const up = this.relief[((y0 + y) * W + x0 + x) * 4 + 1]; if (!up) continue;
      const z = up - 64, k = z > (planes[1] + planes[2]) / 2 ? 2 : z > planes[1] / 2 ? 1 : 0, sx = x - pad + Math.round((z - planes[k]) * ray[0]), sy = y - pad + Math.round((z - planes[k]) * ray[1]);
      const l = sx < 0 || sy < 0 || sx >= s.w || sy >= s.h ? 0 : from[(sy * s.w + sx) * 4 + k]; if (l) out[l - 1].data[(y * w + x) * 4 + 3] = 255;
    }
    return out.map(d => { const g = canvas(w, h); g.putImageData(d, 0, 0); return { im: g.canvas, sx: 0, sy: 0, w, h, ax: X - x0, ay: Y - y0 }; });
  }

  /** 盤子和影子: 擺法變了才重算。五張圖由亮到暗, 後畫的是比較暗的, 所以疊在一起取最暗的 */
  private ground(list: Item[], lit: Item | null) {
    const sig = JSON.stringify([list.map(i => [i.id, i.u, i.v, this.art.has(i.id)]), !!lit]); if (sig === this.sig) return; this.sig = sig;
    const { tray, light: levels } = this; tray.clearRect(0, 0, tray.canvas.width, tray.canvas.height); tray.drawImage(levels[0], 0, 0);
    if (lit) {   // 手上這件會落進去的那一格亮一階
      const c = trayCell(cellAt(lit.u!, lit.v!)), { g, vh, margin, lift, origin } = this.near!, at = (x: number, y: number): [number, number] => { const X = (x + margin[0]) * g, Y = (y + margin[1]) * g; return [X - Y + origin[0], (X + Y) / 2 - (TRAY.felt + lift) * vh + origin[1]]; };
      tray.save(); tray.beginPath(); for (const [x, y] of [[0, 0], [TRAY.cw, 0], [TRAY.cw, TRAY.cd], [0, TRAY.cd]]) tray.lineTo(...at(c.x + x, c.y + y)); tray.clip(); tray.drawImage(levels[4], 0, 0); tray.restore();
    }
    const cast = list.filter(i => this.art.has(i.id)).map(i => ({ m: this.look(i).cast, at: this.corner(i.u!, i.v!) }));
    for (let n = 1; n <= 4; n++) for (const { m: all, at: [X, Y] } of cast) {
      const m = all[n - 1], x = X - m.ax, y = Y - HEAD - m.ay, s = sized(m);
      blit(s, m, 0, 0); s.globalCompositeOperation = 'source-in'; s.drawImage(levels[n], -x, -y); tray.drawImage(s.canvas, x, y);
    }
  }

  /** 擋在它前面的隔板: 蓋住剛才畫的 (body), 亮邊、跳起來的時候也算 */
  private front(m: Pic, x: number, y: number, body: (g: CanvasRenderingContext2D, x: number, y: number) => void) {
    const g = sized(m); body(g, x, y); g.globalCompositeOperation = 'source-in'; blit(g, m, 0, 0); g.drawImage(this.tray.canvas, -x, HEAD - y); this.ctx.drawImage(g.canvas, x, y);
  }

  draw() {
    if (!this.near) return;
    const { ctx } = this, p = this.press, held = p?.it && p.mode === 'move' ? p.it : null, list = this.shown();
    for (const i of this.items) if (!this.art.has(i.id)) this.fetch(i.id).catch(() => {});
    this.ground(list, held && list.find(i => i.id === held.id) || null);
    ctx.imageSmoothingEnabled = false; ctx.clearRect(0, 0, this.cv.width, this.cv.height); ctx.drawImage(this.tray.canvas, 0, HEAD);
    const put = (i: Item, X: number, Y: number, here: boolean) => {
      const a = this.art.get(i.id); if (!a) return;
      const l = here ? this.look(i) : null, b = l?.body ?? a[0][0];
      a[2].slice(2).forEach((m, n) => {   // 透明方塊: 看得到後面, 亮一兩階
        if (m.w < 2) return;
        const g = sized(m); blit(g, m, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = CLEAR; g.fillRect(0, 0, m.w, m.h); if (l) { g.globalCompositeOperation = 'destination-out'; g.drawImage(l.clear[n], 0, 0); }
        for (let k = 0; k <= n; k++) ctx.drawImage(g.canvas, X - m.ax, Y - m.ay);
      });
      const w = this.now(i, b), body = (g: CanvasRenderingContext2D, x: number, y: number) => { loose.rim?.(g, w, X - w.ax - x, Y - w.ay - y, this.zoom.s); blit(g, w, X - w.ax - x, Y - w.ay - y); };
      body(ctx, 0, 0); if (l) this.front(l.front, X - l.front.ax, Y - l.front.ay, body);
    };
    for (const { i } of depthOrder(list.filter(i => i.id !== held?.id).map(i => { const [w, d] = this.layout.kinds[i.id].size; return { i, box: [i.u!, i.v!, i.u! + w, i.v! + d] as [number, number, number, number] }; }))) put(i, ...this.corner(i.u!, i.v!), true);
    if (held && !this.on.overBox(p!.cx, p!.cy)) { const [x, y] = this.artXY(p!.cx, p!.cy); put(held, Math.round(x + p!.dx), Math.round(y + p!.dy) - LIFT, false); }
  }

  /* ---------- 指標 ---------- */
  /** 點到哪一件: 先看圖 (戒指中間的洞也算), 再看那一格 (小的東西不用點得很準) */
  protected pick(px: number, py: number, type: string): Item | null {
    const list = this.items.filter(i => this.art.has(i.id)).sort((a, b) => b.u! + b.v! - a.u! - a.v!), x = Math.floor(px), y = Math.floor(py);
    const hit = list.find(i => this.touch(i, x, y)); if (hit) return hit;
    const at = this.plan(px, py), cell = this.onTray(...at, 0) ? cellAt(...at) : null, far = (i: Item) => { const r = this.box(i); return Math.hypot(Math.max(r.x - px, px - r.x - r.w, 0), Math.max(r.y - py, py - r.y - r.h, 0)); };
    const near = list.filter(i => cellAt(i.u!, i.v!) === cell).sort((a, b) => far(a) - far(b))[0];
    return near && (far(near) < 24 || far(near) * this.zoom.s < (type === 'mouse' ? 4 : NEAR)) ? near : null;
  }
  protected touch(i: Item, x: number, y: number) { const b = this.art.get(i.id)![0][0], [X, Y] = this.corner(i.u!, i.v!); return around(b, x - X + b.ax, y - Y + b.ay); }
  body(id: string) { return this.art.get(id)?.[0][0]; }
  protected box(i: Item) { const b = this.art.get(i.id)![0][0], [X, Y] = this.corner(i.u!, i.v!); return { x: X - b.ax, y: Y - b.ay, w: b.w, h: b.h }; }

  /** 第二根手指碰到: 放回原位, 讓瀏覽器放大 */
  private cancel() { const it = this.press!.it; this.drop(); this.paint(); if (it) this.on.changed(it); }
  private down(e: PointerEvent) {
    if (e.pointerType === 'touch' && !e.isPrimary) { if (this.press) this.cancel(); return; }
    if (this.press || e.button > 0 || !this.near) return;
    const [x, y] = this.artXY(e.clientX, e.clientY), busy = !!this.dial?.busy, hit = busy ? null : this.pick(x, y, e.pointerType), it = this.on.edit() && this.items.find(i => i.id === hit?.id) || null, p = this.grab(e, it); p.see = hit?.id;
    if (it) { const [X, Y] = this.corner(it.u!, it.v!); p.dx = X - x; p.dy = Y - y; p.at = [it.u!, it.v!]; }
    else p.beside = !busy && !hit && !this.onTray(...this.plan(x, y), .3);
    e.preventDefault();
  }
  private grab(e: PointerEvent, it: Item | null): Press {
    return this.press = { pid: e.pointerId, it, sx: e.clientX, sy: e.clientY, cx: e.clientX, cy: e.clientY, dx: 0, dy: 0, tx: this.zoom.tx, ty: this.zoom.ty, mode: 'pending', at: null, beside: false };
  }
  /** 從收納箱拖出來 */
  takeOut(id: string, e: PointerEvent) {
    const p = this.grab(e, { id, on: 'tray', x: 0, y: 0, z: 0, k: 0 }); p.mode = 'move'; this.vp.classList.add('holding');
    const hold = () => { if (this.art.has(id)) [p.dx, p.dy] = this.middle(id); if (this.press === p) this.drag(p); };
    hold(); this.fetch(id).then(hold, () => {});
  }
  /** 從收納箱拿出來的: 角離它的中間幾個像素 */
  protected middle(id: string) { const b = this.art.get(id)![0][0]; return [b.ax - b.w / 2, b.ay - b.h / 2]; }
  private drag(p: Press) {
    const it = p.it!; if (!this.near) { this.on.ghost(it.id, p.cx, p.cy); return; }   // 還在載: 先只有小圖跟著
    const [w, d] = this.layout.kinds[it.id].size, out = this.on.overBox(p.cx, p.cy), [x, y] = this.artXY(p.cx, p.cy), at = this.plan(x + p.dx, y + p.dy);
    p.at = !out && this.onTray(at[0] + w / 2, at[1] + d / 2, 3) ? at : null;
    this.on.ghost(out || !this.art.has(it.id) ? it.id : null, p.cx, p.cy); this.paint();
  }
  private move(e: PointerEvent) {
    const p = this.press; if (!p || e.pointerId !== p.pid) return;
    if (e.pointerType === 'mouse' && !e.buttons) { this.up(e); return; }
    p.cx = e.clientX; p.cy = e.clientY;
    if (p.mode === 'pending') {
      if (Math.hypot(p.cx - p.sx, p.cy - p.sy) < SLOP) return;
      p.mode = p.it ? 'move' : this.zoomed ? 'pan' : this.dial && this.drags(e, p) ? 'turn' : 'idle'; if (p.mode !== 'idle') this.vp.classList.add(p.it ? 'holding' : 'panning'); else if (!this.dial && p.see && this.drags(e, p)) this.on.tug(); if (p.mode === 'turn') this.dial!.grab(p.cx);
    }
    if (p.mode === 'idle') return;
    if (p.mode === 'turn') { this.dial!.drag(p.cx); return; }
    if (p.mode === 'pan') { this.zoom.tx = p.tx + p.cx - p.sx; this.zoom.ty = p.ty + p.cy - p.sy; this.place(); } else this.drag(p);
  }
  private up(e: PointerEvent) {
    const p = this.press; if (!p || e.pointerId !== p.pid) return;
    this.drop(); if (p.mode === 'turn') this.dial!.drop(e.type !== 'pointerup');
    if (p.mode === 'pending') { if (e.type === 'pointerup') { if (p.it) this.on.turn(p.it, 1); else if (p.see) this.on.open(p.see); else if (p.beside) this.on.close(); } return; }
    if (!p.it) return;
    const inside = this.layout.items.includes(p.it);
    if (this.on.overBox(p.cx, p.cy)) { if (inside) this.layout.remove(p.it); }
    else if (p.at && e.type === 'pointerup' && this.layout.seat(p.it, ...p.at) && !inside) this.layout.add(p.it);
    this.paint(); this.on.changed(p.it);
  }
  private drop() { if (this.press) { this.press = null; this.vp.classList.remove('holding', 'panning'); this.on.ghost(null, 0, 0); } }

  /** 這一件畫在視窗的哪裡 (鍵盤的框、測試用) */
  rect(it: Item) { if (!this.near || !this.art.has(it.id)) return null; const b = this.box(it); return this.onScreen(b.x, b.y, b.w, b.h); }
}
