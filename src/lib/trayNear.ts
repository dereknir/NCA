/**
 * 收藏盤近看: 24 像素 = 1 公分的斜角圖。點盤子旁邊回房間。觀賞: 點一下看出處。布置 (收納箱開著): 拖到別格就跟那一格的換, 拖到收納箱收起來。
 * 圖由 scripts/gacha/build_room.py 打包: 空盤子在五種光裡各一張, 每件帶著自己的影子遮罩, 透過遮罩露出盤子暗下來的樣子。
 */
import { TRAY, trayCell, type Item, type RoomLayout } from './roomLayout';
import { SLOP, Stage, around, blit, canvas, cutUp, load, sized, type Cut, type Pic } from './stage';
import { inFront } from './storageRoom';

interface Thing { v: string; at: Cut[][]; dx: number; dy: number; z: number }
interface Near { size: [number, number]; origin: [number, number]; margin: number; lift: number; g: number; vh: number; levels: string[]; walls: string; things: Record<string, Thing> }
interface Hooks {
  edit(): boolean;
  turn(it: Item, dk: number): number;
  overBox(x: number, y: number): boolean;
  ghost(id: string | null, x: number, y: number): void;
  open(id: string): void;
  close(): void;
  changed(it?: Item): void;
}
interface Press { pid: number; it: Item | null; sx: number; sy: number; cx: number; cy: number; dx: number; dy: number; tx: number; ty: number; mode: 'pending' | 'move' | 'pan' | 'idle'; cell: number | null; see?: string; beside: boolean }

const HEAD = 96;           // 盤子上緣再往上留的高度: 最高的打火機站在最後一排也畫得下
const NEAR = 10;
const LIFT = 8;            // 拿在手上的離開絨布幾個像素
const CLEAR = 'rgb(255 255 255 / .075)';   // 透明方塊後面提亮一階

export class TrayNear extends Stage {
  opened = false;
  private ctx: CanvasRenderingContext2D;
  private near: Near | null = null;
  private light: HTMLImageElement[] = []; private walls!: Pic;
  private tray = canvas();   // 盤子加上所有的影子
  private art = new Map<string, Pic[][]>(); private jobs = new Map<string, Promise<void>>();
  private fronts = new Map<string, HTMLCanvasElement>();
  private press: Press | null = null;
  private frame = 0; private sig = ''; private ready: Promise<void> | null = null;

  constructor(private layout: RoomLayout, vp: HTMLElement, cv: HTMLCanvasElement, private on: Hooks) {
    super(vp, cv, () => this.near ? [this.near.size[0], this.near.size[1] + HEAD] : null);
    this.ctx = cv.getContext('2d')!;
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
  private async load() {
    const r = await fetch('/gacha/room/tray/tray.json'); if (!r.ok) throw new Error(`tray.json ${r.status}`);
    const near = await r.json() as Near, [walls, ...levels] = await Promise.all([load(`/gacha/room/tray/walls.webp?v=${near.walls}`), ...near.levels.map((v, n) => load(`/gacha/room/tray/level${n}.webp?v=${v}`))]);
    this.light = levels; this.walls = { im: walls, sx: 0, sy: 0, w: walls.width, h: walls.height, ax: 0, ay: 0 };
    this.cv.width = near.size[0]; this.cv.height = near.size[1] + HEAD; this.tray = canvas(...near.size); this.near = near;
  }
  close() { this.opened = false; this.drop(); }
  async fetch(id: string) {
    await this.ready; let job = this.jobs.get(id);
    if (!job) {
      const t = this.near!.things[id];
      job = load(`/gacha/room/tray/${id}.webp?v=${t.v}`).then(im => { this.art.set(id, cutUp(im, t.at)); this.paint(); this.vp.dispatchEvent(new Event('zoom')); });   // 鍵盤的框等圖到了才量得到
      job.catch(() => setTimeout(() => { this.jobs.delete(id); this.paint(); }, 3000));
      this.jobs.set(id, job);
    }
    return job;
  }

  /* ---------- 公分和像素 ---------- */
  /** 這一件放在第 cell 格時, 佔位的角畫在哪裡 */
  private corner(id: string, cell: number): [number, number] {
    const { g, vh, margin, lift, origin, things } = this.near!, t = things[id], c = trayCell(cell);
    let X = Math.round((c.x + t.dx + margin) * g); const Y = Math.round((c.y + t.dy + margin) * g); X += (X + Y) % 2;
    return [X - Y + origin[0], (X + Y) / 2 - Math.round((TRAY.felt + t.z + lift) * vh) + origin[1] + HEAD];
  }
  /** 圖上的一點落在絨布上的哪裡 (從盤子的左後角算) */
  private plan(px: number, py: number, z = 0): [number, number] {
    const { g, vh, margin, lift, origin } = this.near!, u = (px - origin[0]) / 2, v = py - HEAD - origin[1] + (TRAY.felt + z + lift) * vh;
    return [(v + u) / g - margin, (v - u) / g - margin];
  }
  private cellAt(x: number, y: number, slack: number) {
    if (x < -slack || y < -slack || x > TRAY.w + slack || y > TRAY.d + slack) return null;
    const at = (v: number, size: number, n: number) => Math.max(0, Math.min(n - 1, Math.floor((v - TRAY.rim + TRAY.gap / 2) / (size + TRAY.gap))));
    return at(x, TRAY.cw, TRAY.cols) + TRAY.cols * at(y, TRAY.cd, TRAY.rows);
  }

  /* ---------- 畫 ---------- */
  paint() { if (this.opened && !this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw(); }); }

  /** 拿在手上的那一件會落在哪一格; 那一格原本的那件會去哪裡。回傳現在看起來的樣子 */
  private shown() {
    const p = this.press, now = new Map(this.items.map(i => [i.id, i.cell!]));
    if (p?.it && p.mode === 'move' && p.cell !== null) {
      const was = this.layout.items.map(i => ({ ...i })), list = this.layout.items, it = { ...p.it };
      this.layout.items = list.map(i => i === p.it ? it : { ...i }); this.layout.seat(it, p.cell, true);
      for (const i of this.layout.items) if (i.on === 'tray') now.set(i.id, i.cell!);
      now.set(it.id, it.cell!); this.layout.items = list; list.forEach((i, n) => Object.assign(i, was[n]));
    }
    return now;
  }

  /** 盤子和影子: 擺法變了才重算。五張圖由亮到暗, 後畫的是比較暗的, 所以疊在一起取最暗的 */
  private ground(at: Map<string, number>, lit: number | null) {
    const sig = JSON.stringify([[...at], lit, [...at.keys()].map(i => this.art.has(i))]); if (sig === this.sig) return; this.sig = sig;
    const { tray, light: levels } = this; tray.clearRect(0, 0, tray.canvas.width, tray.canvas.height); tray.drawImage(levels[0], 0, 0);
    if (lit !== null) {   // 手上這件會落進去的那一格亮一階
      const c = trayCell(lit), { g, vh, margin, lift, origin } = this.near!, at = (x: number, y: number): [number, number] => { const X = (x + margin) * g, Y = (y + margin) * g; return [X - Y + origin[0], (X + Y) / 2 - (TRAY.felt + lift) * vh + origin[1]]; };
      tray.save(); tray.beginPath(); for (const [x, y] of [[0, 0], [TRAY.cw, 0], [TRAY.cw, TRAY.cd], [0, TRAY.cd]]) tray.lineTo(...at(c.x + x, c.y + y)); tray.clip(); tray.drawImage(levels[4], 0, 0); tray.restore();
    }
    for (let n = 1; n <= 4; n++) for (const [id, cell] of at) {
      const m = this.art.get(id)?.[1][n - 1]; if (!m || m.w < 2) continue;
      const [X, Y] = this.corner(id, cell), x = X - m.ax, y = Y - HEAD - m.ay, s = sized(m);
      blit(s, m, 0, 0); s.globalCompositeOperation = 'source-in'; s.drawImage(levels[n], -x, -y); tray.drawImage(s.canvas, x, y);
    }
  }

  /** 擋在它前面的隔板 (三件珠寶: 底座前半) */
  private front(id: string, cell: number, p: Pic, x: number, y: number) {
    const own = this.art.get(id)![2][0], key = `${id} ${cell}`; let c = this.fronts.get(key);
    if (!c) {
      if (own.w > 1) { const g = canvas(p.w, p.h), [X, Y] = this.corner(id, cell); blit(g, own, X - own.ax - x, Y - own.ay - y); c = g.canvas; }
      else c = inFront({ ...this.walls, sx: x, sy: y - HEAD, w: p.w, h: p.h }, cell).canvas;
      this.fronts.set(key, c);
    }
    const g = sized(p); blit(g, p, 0, 0); g.globalCompositeOperation = 'source-in'; g.drawImage(c, 0, 0); g.drawImage(this.tray.canvas, -x, HEAD - y); this.ctx.drawImage(g.canvas, x, y);
  }

  draw() {
    if (!this.near) return;
    const { ctx } = this, p = this.press, held = p?.it && p.mode === 'move' ? p.it : null, at = this.shown(), mid = ([id, cell]: [string, number]) => { const [w, d] = this.layout.kinds[id].size, c = trayCell(cell), t = this.near!.things[id]; return c.x + t.dx + w / 2 + c.y + t.dy + d / 2; };
    for (const i of this.items) if (!this.art.has(i.id)) this.fetch(i.id).catch(() => {});
    if (held && p!.cell === null) at.delete(held.id);
    this.ground(at, held ? at.get(held.id) ?? null : null);
    ctx.imageSmoothingEnabled = false; ctx.clearRect(0, 0, this.cv.width, this.cv.height); ctx.drawImage(this.tray.canvas, 0, HEAD);
    const put = (id: string, X: number, Y: number, cell: number | null) => {
      const a = this.art.get(id); if (!a) return;
      const b = a[0][0], x = X - b.ax, y = Y - b.ay;
      a[2].slice(1).forEach((m, n) => {   // 透明方塊: 看得到後面, 亮一兩階
        if (m.w < 2) return;
        const g = sized(m); blit(g, m, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = CLEAR; g.fillRect(0, 0, m.w, m.h);
        for (let k = 0; k <= n; k++) ctx.drawImage(g.canvas, X - m.ax, Y - m.ay);
      });
      const w = this.now(this.items.find(i => i.id === id) ?? b, b); blit(ctx, w, X - w.ax, Y - w.ay); if (cell !== null) this.front(id, cell, b, x, y);
    };
    for (const [id, cell] of [...at].sort((a, b) => mid(a) - mid(b))) if (id !== held?.id) put(id, ...this.corner(id, cell), cell);
    if (held && !this.on.overBox(p!.cx, p!.cy)) { const [x, y] = this.artXY(p!.cx, p!.cy); put(held.id, Math.round(x + p!.dx), Math.round(y + p!.dy) - LIFT, null); }
  }

  /* ---------- 指標 ---------- */
  /** 點到哪一件: 先看圖 (戒指中間的洞也算), 再看那一格 (小的東西不用點得很準) */
  private pick(px: number, py: number, type: string) {
    const list = this.items.filter(i => this.art.has(i.id)).sort((a, b) => b.x + b.y - a.x - a.y), x = Math.floor(px), y = Math.floor(py);
    const hit = list.find(i => { const b = this.art.get(i.id)![0][0], [X, Y] = this.corner(i.id, i.cell!); return around(b, x - X + b.ax, y - Y + b.ay); }); if (hit) return hit;
    const cell = this.cellAt(...this.plan(px, py), 0), far = (i: Item) => { const r = this.box(i); return Math.hypot(Math.max(r.x - px, px - r.x - r.w, 0), Math.max(r.y - py, py - r.y - r.h, 0)); };
    const near = list.filter(i => i.cell === cell).sort((a, b) => far(a) - far(b))[0];
    return near && (far(near) < 24 || far(near) * this.zoom.s < (type === 'mouse' ? 4 : NEAR)) ? near : null;
  }
  body(id: string) { return this.art.get(id)?.[0][0]; }
  private box(i: Item) { const b = this.art.get(i.id)![0][0], [X, Y] = this.corner(i.id, i.cell!); return { x: X - b.ax, y: Y - b.ay, w: b.w, h: b.h }; }

  /** 第二根手指碰到: 放回原位, 讓瀏覽器放大 */
  private cancel() { const it = this.press!.it; this.drop(); this.paint(); if (it) this.on.changed(it); }
  private down(e: PointerEvent) {
    if (e.pointerType === 'touch' && !e.isPrimary) { if (this.press) this.cancel(); return; }
    if (this.press || e.button > 0 || !this.near) return;
    const [x, y] = this.artXY(e.clientX, e.clientY), hit = this.pick(x, y, e.pointerType), it = this.on.edit() ? hit : null, p = this.grab(e, it); p.see = hit?.id;
    if (it) { const [X, Y] = this.corner(it.id, it.cell!); p.dx = X - x; p.dy = Y - y; p.cell = it.cell!; }
    else p.beside = !hit && this.cellAt(...this.plan(x, y), .3) === null;
    e.preventDefault();
  }
  private grab(e: PointerEvent, it: Item | null): Press {
    return this.press = { pid: e.pointerId, it, sx: e.clientX, sy: e.clientY, cx: e.clientX, cy: e.clientY, dx: 0, dy: 0, tx: this.zoom.tx, ty: this.zoom.ty, mode: 'pending', cell: null, beside: false };
  }
  /** 從收納箱拖出來 */
  takeOut(id: string, e: PointerEvent) {
    const p = this.grab(e, { id, on: 'tray', x: 0, y: 0, z: 0, k: 0 }); p.mode = 'move'; this.vp.classList.add('holding');
    const hold = () => { const a = this.art.get(id); if (a) { const b = a[0][0]; p.dx = b.ax - b.w / 2; p.dy = b.ay - b.h / 2; } if (this.press === p) this.drag(p); };
    hold(); this.fetch(id).then(hold, () => {});
  }
  private drag(p: Press) {
    const it = p.it!; if (!this.near) { this.on.ghost(it.id, p.cx, p.cy); return; }   // 還在載: 先只有小圖跟著
    const t = this.near.things[it.id], [w, d] = this.layout.kinds[it.id].size, out = this.on.overBox(p.cx, p.cy);
    const [x, y] = this.artXY(p.cx, p.cy), [gx, gy] = this.plan(x + p.dx, y + p.dy, t.z);
    p.cell = out ? null : this.cellAt(gx + w / 2, gy + d / 2, 3);
    this.on.ghost(out || !this.art.has(it.id) ? it.id : null, p.cx, p.cy); this.paint();
  }
  private move(e: PointerEvent) {
    const p = this.press; if (!p || e.pointerId !== p.pid) return;
    if (e.pointerType === 'mouse' && !e.buttons) { this.up(e); return; }
    p.cx = e.clientX; p.cy = e.clientY;
    if (p.mode === 'pending') {
      if (Math.hypot(p.cx - p.sx, p.cy - p.sy) < SLOP) return;
      p.mode = p.it ? 'move' : this.zoomed ? 'pan' : 'idle'; if (p.mode !== 'idle') this.vp.classList.add(p.it ? 'holding' : 'panning');
    }
    if (p.mode === 'idle') return;
    if (p.mode === 'pan') { this.zoom.tx = p.tx + p.cx - p.sx; this.zoom.ty = p.ty + p.cy - p.sy; this.place(); } else this.drag(p);
  }
  private up(e: PointerEvent) {
    const p = this.press; if (!p || e.pointerId !== p.pid) return;
    this.drop();
    if (p.mode === 'pending') { if (e.type === 'pointerup') { if (p.it) this.on.turn(p.it, 1); else if (p.see) this.on.open(p.see); else if (p.beside) this.on.close(); } return; }
    if (!p.it) return;
    const inside = this.layout.items.includes(p.it);
    if (this.on.overBox(p.cx, p.cy)) { if (inside) this.layout.remove(p.it); }
    else if (p.cell !== null && e.type === 'pointerup' && this.layout.seat(p.it, p.cell, true) && !inside) this.layout.add(p.it);
    this.paint(); this.on.changed(p.it);
  }
  private drop() { if (this.press) { this.press = null; this.vp.classList.remove('holding', 'panning'); this.on.ghost(null, 0, 0); } }

  /** 這一件畫在視窗的哪裡 (鍵盤的框、測試用) */
  rect(it: Item) { if (!this.near || !this.art.has(it.id)) return null; const b = this.box(it); return this.onScreen(b.x, b.y, b.w, b.h); }
}
