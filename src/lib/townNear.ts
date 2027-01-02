/**
 * 情景箱近看: 12 像素 = 1 公分的斜角圖。點箱子外面回房間。觀賞: 點一下看出處。
 * 布置 (收納箱開著): 點一下轉四分之一圈, 拖 = 移動 (影子是會落在哪裡, 放不下就沒有影子, 放手回原位), 按住再橫拖 = 一格一格轉。
 * 主線上的電車自己在兩端來回, 經過平交道之前等柵欄放到底。人和街景不能動。規則在 townLayout.ts, 圖由 scripts/gacha/build_room.py 打包。
 */
import './townMoves';
import { SLOP, Stage, blit, canvas, cutUp, load, loose, solid, type Cut, type Pic } from './stage';
import { HOLD, LIFT, TURN, TURN_BACK } from './storageRoom';
import { G, STEP, TOWN_D, TOWN_W, depthOrder, type Model, type TownLayout } from './townLayout';

interface Sheet { v: string; at: Cut[][] }
export interface Near { size: [number, number]; at: [number, number]; vh: number; back: string; shade: string; front: string; ground: number[]; angles: number[]; scenery: Sheet & { ids: string[] }; things: Record<string, Sheet> }
export interface Hooks { edit(): boolean; turn(it: Model, dk: number): number; open(id: string): void; close(): void; tug(): void; overBox(x: number, y: number): boolean; ghost(id: string | null, x: number, y: number): void; changed(it?: Model): void; save(it?: Model): void; ran(): void }
interface Press { pid: number; type: string; it: Model | null; from: { x: number; y: number; k: number }; sx: number; sy: number; cx: number; cy: number; dx: number; dy: number; z: number; tx: number; ty: number; mode: 'pending' | 'move' | 'lift' | 'pan' | 'turn' | 'idle'; n: number; done: number; rx: number; timer: number; see?: string; beside: boolean; fresh?: boolean }   // fresh: 剛從收納箱拿出來的

// 火車和平交道 (1:64, 真實時間)。公分、秒: 起步和減速是真車的 0.9、1.0 m/s² 的 1/64
const ACC = 1.4, BRK = 1.5, DT = 1 / 120, WARN = 1, CLEAR = .25;   // 警報燈先閃一秒; 車尾離開平交道這麼遠才算通過
const FIRST = 1500, STAY = 3000;   // 打開之後多久發車、到站停多久 (毫秒)
const NEAR = 10, OFF = 12;

export class TownNear extends Stage {
  opened = false;
  private ctx!: CanvasRenderingContext2D; private shadow = canvas();
  protected near: Near | null = null;
  private plate!: { back: HTMLImageElement; shade: HTMLImageElement; front: HTMLImageElement };
  protected ground!: Int8Array;
  private art = new Map<string, Pic[][]>(); private jobs = new Map<string, Promise<void>>();
  private stack: Model[] = [];
  protected press: Press | null = null;
  private frame = 0; private ride = 0; private timer = 0; private last = 0; private acc = 0; protected sig = '';
  protected gate = { angle: 0, t: 0, lamp: 'off' };
  protected still = matchMedia('(prefers-reduced-motion: reduce)');

  constructor(protected town: TownLayout, vp: HTMLElement, cv: HTMLCanvasElement, protected on: Hooks) {
    super(vp, cv, () => this.near?.size ?? null);
    vp.addEventListener('pointerdown', e => this.down(e));
    addEventListener('pointermove', e => this.move(e));
    addEventListener('pointerup', e => this.up(e)); addEventListener('pointercancel', e => this.up(e));
    const hold = (e: Event) => { if (this.press?.it && e.cancelable) e.preventDefault(); };
    addEventListener('touchmove', hold, { passive: false }); addEventListener('wheel', hold, { passive: false });
    vp.addEventListener('contextmenu', e => e.preventDefault());
    vp.addEventListener('pointermove', e => { if (!this.press && this.near) vp.classList.toggle('over', !!this.pick(...this.artXY(e.clientX, e.clientY), e.pointerType)); });
  }
  get items() { return this.town.items; }
  get holding() { return !!this.press?.it; }

  /* ---------- 圖: 打開才載 ---------- */
  async open() {
    this.opened = true;
    if (!this.near) await this.load();
    await Promise.allSettled(this.items.map(i => this.fetch(i.id)));
    if (!this.opened) return;
    this.sig = ''; this.start(); this.draw(); this.wait(FIRST); this.kick();
  }
  protected async load() {
      const r = await fetch('/gacha/room/town/town.json'); if (!r.ok) throw new Error(`town.json ${r.status}`);
      const n = await r.json() as Near; this.ctx = this.cv.getContext('2d')!; const pic = (name: 'back' | 'shade' | 'front') => load(`/gacha/room/town/${name}.webp?v=${n[name]}`);
      const [back, shade, front, scenery] = await Promise.all([pic('back'), pic('shade'), pic('front'), load(`/gacha/room/town/scenery.webp?v=${n.scenery.v}`)]);
      cutUp(scenery, n.scenery.at).forEach((row, i) => { this.art.set(n.scenery.ids[i], [row.slice(0, 4), row.slice(4)]); });
      [this.cv.width, this.cv.height] = n.size; this.shadow = canvas(...n.size); this.plate = { back, shade, front }; this.level(n); this.near = n;
  }
  /** 每半公分一格, 路面、草地、山丘多高 */
  protected level(n: Near) { this.ground = new Int8Array(n.ground.reduce((a, v, i) => i % 2 ? a + v : a, 0)); let at = 0; for (let i = 0; i < n.ground.length; i += 2) this.ground.fill(n.ground[i], at, at += n.ground[i + 1]); this.gate.angle = n.angles.at(-1)!; }
  close() {
    const it = this.press?.mode === 'pending' ? null : this.press?.it; this.opened = false; this.letGo(); clearTimeout(this.timer); cancelAnimationFrame(this.ride); this.timer = this.ride = 0;
    this.on.save(it ?? undefined); for (const i of this.items) i.run = null;
  }
  fetch(id: string) {
    let job = this.jobs.get(id);
    if (!job) {
      const t = this.near!.things[id];
      job = load(`/gacha/room/town/${id}.webp?v=${t.v}`).then(im => { this.art.set(id, cutUp(im, t.at)); this.paint(); });
      job.catch(() => setTimeout(() => { this.jobs.delete(id); this.paint(); }, 3000));
      this.jobs.set(id, job);
    }
    return job;
  }

  /* ---------- 公分和像素 ---------- */
  /** 站的那一面比路面高幾個像素 */
  protected height(i: Model) {
    if (i.track) return i.track.top;
    const [x0, y0, x1, y1] = i.box, at = (v: number, n: number) => Math.max(0, Math.min(n - 1, Math.floor(v + 2)));
    return this.ground[at(y0 + y1, 84) * 164 + at(x0 + x1, 164)];
  }
  private corner(i: Model): [number, number] { const [ax, ay] = this.near!.at; return [i.X0 - i.Y0 + ax, Math.floor((i.X0 + i.Y0) / 2) - this.height(i) + ay]; }
  /** 圖上的一點是高 z 的那一面的哪裡 (公分) */
  protected plan(px: number, py: number, z: number): [number, number] { const [ax, ay] = this.near!.at, a = px - ax, b = 2 * (py - ay + z); return [((a + b) / 2 - OFF) / G, ((b - a) / 2 - OFF) / G]; }
  private at(x: number, y: number, z: number): [number, number] { const [ax, ay] = this.near!.at, X = OFF + x * G, Y = OFF + y * G; return [X - Y + ax, (X + Y) / 2 - z * this.near!.vh + ay]; }

  /** 這一刻是哪一個樣子: 柵欄抬到哪裡、燈亮哪一邊 */
  protected look(i: Model) {
    const g = this.gate, up = this.near!.angles; return i.id.startsWith('crossing-gate') ? `crossing-gate-${String(up[Math.round(g.angle / up[1])]).padStart(2, '0')}` : i.id.startsWith('crossing-signal') ? `crossing-signal-${g.lamp}` : i.id;
  }
  pics(i: Model) { return this.art.get(this.look(i))?.map(row => row[i.k]); }

  /* ---------- 畫 ---------- */
  paint() { if (!this.opened || !this.near) return; this.sig = ''; if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw(); }); if (!this.timer) this.wait(STAY); this.kick(); }

  draw() {
    if (!this.near || !this.opened) return;
    const all = [...this.items, ...this.town.fixed], g = this.gate, held = this.press?.it && this.press.mode !== 'pending' && this.items.includes(this.press.it) ? this.press.it : null, lands = !!held && this.town.valid(held);
    const sig = this.items.map(i => `${i.X0} ${i.Y0} ${i.k}`).join() + Math.round(g.angle / this.near.angles[1]) + g.lamp; if (sig === this.sig) return; this.sig = sig;
    const { ctx, shadow } = this, { back, shade, front } = this.plate;
    for (const i of this.items) if (!this.art.has(i.id)) this.fetch(i.id).catch(() => {});
    ctx.imageSmoothingEnabled = false; ctx.clearRect(0, 0, this.cv.width, this.cv.height); ctx.drawImage(back, 0, 0);
    shadow.globalCompositeOperation = 'source-over'; shadow.clearRect(0, 0, this.cv.width, this.cv.height);
    for (const i of all) { const m = i === held && !lands ? null : this.pics(i)?.[1]; if (m) { const [X, Y] = this.corner(i), o = i.track ? 4 : 0; blit(shadow, m, X - m.ax + o, Y - m.ay + o); } }   // 軌道上的車離地 4 格: 影子順著光往右下移
    if (held && lands) this.foot(shadow, held, '#000');
    shadow.globalCompositeOperation = 'source-in'; shadow.drawImage(shade, 0, 0); ctx.drawImage(shadow.canvas, 0, 0); if (held && lands) this.foot(ctx, held, 'rgb(6 8 22 / .45)');   // 柏油路本來就深: 落點再深一階
    this.stack = depthOrder(all); if (held && !lands) this.stack = [...this.stack.filter(i => i !== held), held];
    const up = Math.round((this.press?.mode === 'move' ? LIFT * 1.5 : LIFT) / this.zoom.s);
    for (const i of this.stack) { let p = this.pics(i)?.[0]; if (p) { const [X, Y] = this.corner(i); p = this.now(i, p); const x = X - p.ax, y = Y - p.ay - (i === held ? up : 0); if (i.kind === 'star') loose.rim?.(ctx, p, x, y, this.zoom.s); blit(ctx, p, x, y); } }
    ctx.drawImage(front, 0, 0);
  }
  /** 手上這一件會落在哪裡: 佔地的形狀也算影子, 一列一列填 */
  private foot(g: CanvasRenderingContext2D, i: Model, fill: string) {
    const [ax, ay] = this.near!.at, [x0, y0, x1, y1] = i.box.map(v => OFF + Math.round(v * G)), top = ay - this.height(i); g.fillStyle = fill;
    for (let y = Math.ceil((x0 + y0) / 2); y < (x1 + y1) / 2; y++) { const a = Math.max(x0, 2 * y - y1), b = Math.min(x1, 2 * y - y0); if (b > a) g.fillRect(ax + 2 * (a - y), top + y, 2 * (b - a), 1); }
  }

  /* ---------- 火車和平交道 ---------- */
  private crosses(i: Model, a: number, b: number) { const w = i.box[2] - i.box[0], lo = Math.min(a, b), hi = Math.max(a, b) + w; return !!i.track?.crossings.some(c => lo < c[1] + CLEAR && hi > c[0] - CLEAR); }
  private demand() { return this.items.some(i => this.crosses(i, i.run?.x ?? i.x, i.run?.target ?? i.x)); }
  private wait(ms: number) { clearTimeout(this.timer); this.timer = window.setTimeout(() => { this.timer = 0; this.depart(); }, ms); }
  /** 主線上的車發車, 往遠的那一頭。一次一台, 輪流 */
  private depart() {
    if (!this.opened) return;
    if (this.still.matches || this.press?.it || this.items.some(i => i.run)) { this.wait(STAY); return; }
    for (const i of this.items) {
      if (i.track?.name !== 'main') continue;
      const [lo, hi] = this.town.limits(i), target = hi - i.x >= i.x - lo ? hi : lo; if (Math.abs(target - i.x) < STEP - 1e-6) continue;
      i.run = { x: i.x, target, dir: Math.sign(target - i.x), v: 0, go: false }; this.town.items = [...this.items.filter(o => o !== i), i]; this.kick(); return;
    }
  }
  private step() {
    const g = this.gate, up = this.near!.angles.at(-1)!, rate = up / 4;   // 柵欄四秒放到底
    if (this.demand()) { g.t += DT; g.lamp = Math.floor(g.t / .5) % 2 ? 'right' : 'left'; if (g.t >= WARN) g.angle = Math.max(0, g.angle - rate * DT); }
    else { g.t = 0; g.lamp = 'off'; g.angle = Math.min(up, g.angle + rate * DT); }
    for (const i of this.items) {
      const r = i.run; if (!r) continue;
      if (!r.go) { if (this.crosses(i, r.x, r.target) && g.angle > 0) continue; r.go = true; }
      const left = Math.abs(r.target - r.x);
      if (r.v * r.v >= 2 * BRK * left - 1e-9) r.v = Math.max(0, r.v - (left > 1e-9 ? r.v * r.v / (2 * left) : BRK) * DT); else r.v += ACC * DT;
      const d = r.v * DT;
      if (d >= left - 1e-6 || (left < STEP / 4 && r.v < .2)) { i.x = r.target; i.run = null; this.town.put(i); this.on.save(i); this.wait(STAY); }
      else { r.x += r.dir * d; i.x = Math.round(r.x * 6) / 6; this.town.put(i); }
    }
  }
  private kick() {
    if (this.ride || !this.opened || !this.near) return;
    const g = this.gate, up = this.near.angles.at(-1)!;
    if (this.still.matches) {   // 不要動畫的: 柵欄直接到位, 燈不閃; 開到一半的直接到站
      for (const i of this.items) if (i.run) { i.x = i.run.target; i.run = null; this.town.put(i); this.on.save(i); this.wait(STAY); }
      const on = this.demand(); g.angle = on ? 0 : up; g.lamp = on ? 'left' : 'off'; return;
    }
    const busy = () => this.items.some(i => i.run) || g.angle < up || g.lamp !== 'off' || this.demand(); if (!busy()) return;
    const frame = (now: number) => {
      if (this.still.matches) { this.ride = 0; this.kick(); this.draw(); this.on.ran(); return; }
      this.acc += Math.min(.1, (now - this.last) / 1000); this.last = now;
      while (this.acc >= DT) { this.step(); this.acc -= DT; }
      this.draw(); this.on.ran(); this.ride = this.opened && busy() ? requestAnimationFrame(frame) : 0;   // 畫完才放開: 畫的時候也會叫 kick, 先放開就會一張排兩張
    };
    this.last = performance.now(); this.acc = 0; this.ride = requestAnimationFrame(frame);
  }

  /* ---------- 指標 ---------- */
  protected top(x: number, y: number) {
    for (let n = this.stack.length - 1; n >= 0; n--) { const i = this.stack[n], p = this.pics(i)?.[0]; if (p) { const [X, Y] = this.corner(i); if (solid(p, x - X + p.ax, y - Y + p.ay)) return i; } }
    return null;
  }
  /** 手指比較粗: 沒直接點到時取附近最近的一件 */
  protected pick(px: number, py: number, type: string): Model | null {
    const x = Math.floor(px), y = Math.floor(py), hit = this.top(x, y); if (hit?.kind === 'star') return hit;
    const r = (type === 'mouse' ? 3 : NEAR) / this.zoom.s;
    for (let d = 2; d <= r; d += 2) for (let a = 0; a < 16; a++) { const o = this.top(Math.round(x + d * Math.cos(a * Math.PI / 8)), Math.round(y + d * Math.sin(a * Math.PI / 8))); if (o?.kind === 'star') return o; }
    return null;
  }
  /** 點在箱子外面 */
  protected outside(x: number, y: number) {
    const a = 1, h = 27.7, p = new Path2D(), edge: [number, number, number][] = [[-a, -a, h], [TOWN_W + a, -a, h], [TOWN_W + a, -a, -1.8], [TOWN_W + a, TOWN_D + a, -1.8], [-a, TOWN_D + a, -1.8], [-a, TOWN_D + a, h]]; for (const q of edge) p.lineTo(...this.at(...q));
    return !this.ctx.isPointInPath(p, x, y);
  }
  /** 第二根手指碰到: 放回原位, 讓瀏覽器放大 */
  private cancel() { this.up({ type: 'pointercancel', pointerId: this.press!.pid } as PointerEvent); }
  /** 點到的是上一次畫的那一件; 別的分頁剛改過、還沒重畫的話, 要拿現在的 */
  private down(e: PointerEvent) {
    if (e.pointerType === 'touch' && !e.isPrimary) { if (this.press) this.cancel(); return; }
    if (this.press || e.button > 0 || !this.near) return;
    const [x, y] = this.artXY(e.clientX, e.clientY), busy = !!this.dial?.busy, hit = busy ? null : this.pick(x, y, e.pointerType), it = this.on.edit() && this.items.find(i => i.id === hit?.id) || null, z = it ? this.height(it) : 0, [gx, gy] = this.plan(x, y, z);
    const p: Press = this.press = { pid: e.pointerId, type: e.pointerType, it, from: it ? { x: it.x, y: it.y, k: it.k } : { x: 0, y: 0, k: 0 }, sx: e.clientX, sy: e.clientY, cx: e.clientX, cy: e.clientY, dx: (it?.x ?? 0) - gx, dy: (it?.y ?? 0) - gy, z, tx: this.zoom.tx, ty: this.zoom.ty, mode: 'pending', n: 0, done: 0, rx: 0, timer: 0, see: hit?.id, beside: !busy && !hit && this.outside(x, y) };
    if (it) p.timer = window.setTimeout(() => { if (this.press === p && p.mode === 'pending') { p.mode = 'lift'; p.rx = p.cx; this.grab(p); this.paint(); } }, HOLD);
    e.preventDefault();
  }
  /** 從收納箱拖出來: 進了箱子才算, 在外面只有小圖跟著 */
  takeOut(id: string, e: PointerEvent) {
    const it = this.town.spare(id), [w, d] = this.town.turn(it).fp;
    this.press = { pid: e.pointerId, type: e.pointerType, it, from: { x: it.x, y: it.y, k: it.k }, sx: e.clientX, sy: e.clientY, cx: e.clientX, cy: e.clientY, dx: -w / 2, dy: -d / 2, z: 0, tx: 0, ty: 0, mode: 'move', n: 0, done: 0, rx: 0, timer: 0, beside: false, fresh: true };
    this.vp.classList.add('holding'); this.carry(this.press);
  }
  /** 手上這一件跟著指標。在收納箱上面 (剛拿出來的: 還沒進箱子) 就先離開小鎮, 變成小圖 */
  private carry(p: Press) {
    const it = p.it!, at = this.near ? this.artXY(p.cx, p.cy) : null, out = this.on.overBox(p.cx, p.cy) || !at || !!p.fresh && this.outside(...at), inside = this.items.includes(it);
    if (out && inside) this.town.items = this.items.filter(o => o !== it); else if (!out && !inside) this.town.items = [...this.items, it];
    if (!out) { const [gx, gy] = this.plan(...at!, p.z); this.town.move(it, gx + p.dx, gy + p.dy); }
    this.on.ghost(out || !this.pics(it) ? it.id : null, p.cx, p.cy);
  }
  /** 拿到手上: 開著的車停下來 */
  private grab(p: Press) {
    const i = p.it!, [gx, gy] = this.plan(...this.artXY(p.sx, p.sy), p.z); i.run = null; p.from = { x: i.x, y: i.y, k: i.k };
    p.dx = i.x - gx; p.dy = i.y - gy; this.vp.classList.add('holding');
  }
  private move(e: PointerEvent) {
    const p = this.press; if (!p || e.pointerId !== p.pid) return;
    if (e.pointerType === 'mouse' && !e.buttons) { this.up(e); return; }
    p.cx = e.clientX; p.cy = e.clientY;
    if (p.mode === 'pending') {
      if (Math.hypot(p.cx - p.sx, p.cy - p.sy) < SLOP) return;
      clearTimeout(p.timer); p.mode = p.it ? 'move' : this.zoomed ? 'pan' : this.dial && this.drags(e, p) ? 'turn' : 'idle'; if (p.it) this.grab(p); else if (p.mode !== 'idle') this.vp.classList.add('panning'); else if (!this.dial && p.see && this.drags(e, p)) this.on.tug(); if (p.mode === 'turn') this.dial!.grab(p.cx);
    }
    if (p.mode === 'idle') return;
    if (p.mode === 'turn') { this.dial!.drag(p.cx); return; }
    if (p.mode === 'pan') { this.zoom.tx = p.tx + p.cx - p.sx; this.zoom.ty = p.ty + p.cy - p.sy; this.place(); return; }
    if (p.mode === 'move') this.carry(p);
    else {
      const u = (p.cx - p.rx) / TURN, back = TURN_BACK / TURN;
      for (;;) { if (u >= (p.n >= 0 ? p.n + 1 : p.n + back)) p.n++; else if (u <= (p.n <= 0 ? p.n - 1 : p.n - back)) p.n--; else break; }
      while (p.done !== p.n) { const s = Math.sign(p.n - p.done); this.on.turn(p.it!, -s); p.done += s; }
    }
    this.paint();
  }
  private up(e: PointerEvent) {
    const p = this.press; if (!p || e.pointerId !== p.pid) return;
    if (p.mode === 'turn') this.dial!.drop(e.type !== 'pointerup');
    if (this.tapped(p)) { this.letGo(); this.paint(); if (e.type === 'pointerup') { if (p.it) this.on.turn(p.it, 1); else if (p.see) this.on.open(p.see); else if (p.beside) this.on.close(); } return; }
    if (e.type !== 'pointerup' && p.it) this.back(p);
    this.letGo(); if (p.it) { this.wait(FIRST); this.paint(); this.on.changed(p.it); }
  }
  /** 放回原位; 剛從收納箱拿出來的回收納箱 */
  private back(p: Press) { const it = p.it!, rest = this.items.filter(o => o !== it); Object.assign(it, p.from); this.town.put(it); this.town.items = p.fresh ? rest : [...rest, it]; }
  private letGo() {
    const p = this.press; if (!p) return;
    clearTimeout(p.timer); this.press = null; this.vp.classList.remove('holding', 'panning'); this.on.ghost(null, 0, 0);
    if (p.it && p.mode !== 'pending' && this.items.includes(p.it) && !this.town.valid(p.it) && !(p.fresh && (this.town.find(p.it) || this.town.valid(this.town.put(Object.assign(p.it, p.from)))))) this.back(p);   // 剛從收納箱拿出來的: 放不下就落到最近的空位, 沒有就看預設的位置
  }
  /** 鍵盤: 往一個方向移一格, 擋住就跳過去 */
  nudge(i: Model, dx: number, dy: number) {
    i.run = null; const was = { ...i };
    for (let n = 1; n <= 80; n++) if (this.town.move(i, was.x + dx * n, was.y + dy * n) && (i.X0 !== was.X0 || i.Y0 !== was.Y0)) { this.wait(FIRST); this.paint(); return; }
    Object.assign(i, was);
  }
  rotate(i: Model, dk: number) { i.run = null; const n = this.town.rotate(i, dk); this.wait(FIRST); this.paint(); return n; }

  /** 這一件畫在視窗的哪裡 (鍵盤的框、測試用) */
  rect(i: Model) { const p = this.near && this.pics(i)?.[0]; if (!p) return null; const [X, Y] = this.corner(i); return this.onScreen(X - p.ax, Y - p.ay, p.w, p.h); }
}
