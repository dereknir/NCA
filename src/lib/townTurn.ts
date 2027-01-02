/**
 * 情景箱近看, 整個箱子轉得動: 一打開是正面 (馬路朝著人), 按住空的地方 (觀賞時哪裡都行) 往旁邊拖就轉, 放手停到最近的一個。
 * 只換怎麼畫、點到哪一件、螢幕上的一點是箱子的哪裡; 擺放、電車、指標都是 townNear.ts 的, 位置還是箱子自己的公分。
 */
import { canvas, loose, type Pic } from './stage';
import { LIFT } from './storageRoom';
import { G, TOWN_D, TOWN_W, type Model, type TownLayout } from './townLayout';
import { TownNear, type Hooks, type Near } from './townNear';
import { Dial, unzip, type Put, type Turner, type XY } from './turner';
import { glass, keys, sharp, type Box } from './turnKit';

const SPIN = 260, NUL: Pic = { im: canvas().canvas, sx: 0, sy: 0, w: 1, h: 1, ax: 0, ay: 0 };   // 轉四分之一圈多久 (毫秒, roomEdit.ts 的)
interface Floor { floor: number; pad: number[]; glass: Box; files: Record<string, string> }

export class TownTurn extends TownNear {
  readonly dial = new Dial(() => Math.hypot(...this.turner.plan.box) / Math.SQRT2 * this.zoom.s, () => this.paint());
  protected get wide() { return this.turner.plan.size; }
  private get info() { return this.turner.plan as unknown as Floor; }
  private got = new Map<string, Promise<void>>(); private loaded: Promise<void> | null = null;
  private spins = new Map<Model, { k: number; n: number; from: XY; at: number }>(); private sways = new Map<object, { at: number; ms: number }>();
  private last2 = ''; private drawn: CSSNumberish | null = null; private faced = 315;   // 上一張畫的是哪個角度: 變了, 按鈕的框要跟著走

  constructor(town: TownLayout, vp: HTMLElement, cv: HTMLCanvasElement, on: Hooks, private turner: Turner) {
    super(town, vp, cv, on); this.pad = this.info.pad; turner.lines = glass(turner.plan, this.info.glass); keys(this, vp);
    cv.addEventListener('webglcontextlost', e => e.preventDefault()); cv.addEventListener('webglcontextrestored', () => { turner.start(); this.got.clear(); this.loaded = null; if (this.opened) void this.open().catch(() => {}); });
  }
  /* ---------- 格子: 打開才載 ---------- */
  async open() { this.dial.reset(); this.last2 = ''; await super.open(); if (this.opened && !this.warmed) { this.warmed = true; setTimeout(() => this.warm(), 320); } }
  private warmed = false;
  /** 轉著的、停在斜角的先各畫一次: 顯示卡第一次用到才編, 不先編, 第一下拖會卡住 */
  private warm() { const d = this.dial; if (!this.opened || d.busy || this.turner.lost) return; for (const a of [d.angle + 5, d.angle + 45, d.angle]) this.turner.draw(a, this.puts, a === d.angle ? 1 : 2); this.last2 = ''; this.paint(); }
  /** 底座先載好才換過來; 載不到就用原本的圖 (turn.ts) */
  async ready() { await this.load(); return this; }
  protected async load() {
    await (this.loaded ??= (async () => {
      const r = await fetch('/gacha/room/town/town.json'); if (!r.ok) throw new Error(`town.json ${r.status}`); const n = await r.json() as Near, f = this.info.files;
      const [, im] = await Promise.all([this.part('_base'), fetch(`/gacha/room/town/turn/shadows.png?v=${f.shadows}`).then(r => r.blob()).then(b => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))]);
      this.turner.shadows(im); this.level(n); this.near = { ...n, size: [this.turner.plan.size[0] - 2 * this.pad[0], this.turner.plan.size[1]] };
    })().catch(e => { this.loaded = null; throw e; }));
  }
  private part(id: string) { return fetch(`/gacha/room/town/turn/${id}.json?v=${this.info.files[id]}`).then(async r => { if (!r.ok) throw new Error(`${id} ${r.status}`); this.turner.add(await unzip(r)); }); }
  fetch(id: string) {
    let job = this.got.get(id);
    if (!job) { job = this.part(id).then(() => { this.paint(); this.vp.dispatchEvent(new Event('zoom')); }); job.catch(() => setTimeout(() => { this.got.delete(id); this.paint(); }, 3000)); this.got.set(id, job); }
    return job;
  }
  pics(i: Model) { return this.turner.has(this.look(i)) ? [NUL, NUL] : undefined; }

  /* ---------- 公分和像素 ---------- */
  protected plan(px: number, py: number, z: number): [number, number] { const e = this.info.glass.edge, [x, y] = this.turner.ground(px, py, z); return [(x - e) / G, (y - e) / G]; }
  protected outside(x: number, y: number) {
    const e = this.info.glass.edge, q = [0, 1, 2, 3, 4, 5, 6, 7].map(n => this.turner.at(e + (n & 1 ? TOWN_W + 1 : -1) * G, e + (n & 2 ? TOWN_D + 1 : -1) * G, (n & 4 ? 27.7 : -1.8) * this.near!.vh));
    return q.some(a => q.every(b => { const c = q.map(p => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])); return a === b || !(Math.min(...c) > -1e-6 || Math.max(...c) < 1e-6) || Math.sign((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) !== Math.sign(c.find(v => Math.abs(v) > 1e-6) ?? 1); }));
  }
  way(d: number[] | undefined) { return sharp(d, this.dial.side); }

  /* ---------- 畫 ---------- */
  private put(i: Model): Put { return { id: this.look(i), o: [i.X0, i.Y0, this.height(i)], k: i.k, star: i.kind === 'star', rail: !!i.track }; }
  private list(): { all: Put[]; who: (Model | null)[]; busy: boolean } {
    const now = performance.now(), held = this.press?.it && ['move', 'lift'].includes(this.press.mode) ? this.press.it : null, lands = !!held && this.town.valid(held), all: Put[] = [{ id: '_ground', o: [0, 0, this.info.floor], k: 0 }], who: (Model | null)[] = [null]; let busy = this.dial.busy;
    for (const i of [...this.items, ...this.town.fixed]) {
      const p = this.put(i), a = this.act(i); if (!this.turner.has(p.id)) { if (i.kind === 'star') this.fetch(i.id).catch(() => {}); continue; }
      if (a) { const q = a.pic(a.t); p.hop = [-q.ax, -q.ay]; busy = true; }
      if (i === held) { p.hop = [0, -Math.round((this.press!.mode === 'move' ? LIFT * 1.5 : LIFT) / this.zoom.s)]; if (!lands) p.top = p.noShadow = true; }
      const s = this.spins.get(i), w = this.sways.get(i), [w0, d0] = this.turner.size(p.id), mid = (): XY => i.k & 1 ? [i.X0 + d0 / 2, i.Y0 + w0 / 2] : [i.X0 + w0 / 2, i.Y0 + d0 / 2];
      if (s) { const u = (now - s.at) / (SPIN * Math.sqrt(Math.abs(s.n))), t = u * u * (3 - 2 * u), to = mid(); if (u < 1) { p.k = s.k; p.spin = { a: s.n * 90 * t, c: [s.from[0] + (to[0] - s.from[0]) * t, s.from[1] + (to[1] - s.from[1]) * t], up: 0 }; busy = true; } else this.spins.delete(i); }
      else if (w) { const u = (now - w.at) / w.ms; if (u < 1) { p.spin = { a: 6 * Math.sin(u * Math.PI * 4) * (1 - u), c: mid(), up: 0 }; busy = true; } else this.sways.delete(i); }
      all.push(p); who.push(i);
    }
    return { all, who, busy };
  }
  private who: (Model | null)[] = []; private puts: Put[] = [];
  draw() {
    if (!this.near || !this.opened) return; const at = document.timeline.currentTime; if (this.dial.busy && at !== null && at === this.drawn) { this.paint(); return; }   // 電車在跑的時候轉: 兩邊都會叫, 一張只畫一次
    this.drawn = at; this.dial.step(performance.now());
    const { all, who, busy } = this.list(), rim = loose.rim ? Math.max(1, Math.round(1.2 / this.zoom.s)) : 0, held = this.press?.it && this.press.mode !== 'pending' ? this.press.it : null, foot = held && this.town.valid(held) ? held.box.map(v => this.info.glass.edge + Math.round(v * G)) : null;
    const sig = JSON.stringify([this.dial.angle, all, rim, foot, this.zoom.s]); const S = this.dial.fine(this.zoom.s);
    if (sig !== this.last2) { this.last2 = sig; this.who = who; this.puts = all; this.turner.draw(this.dial.angle, all, S, { rim, foot }); if (this.dial.angle !== this.faced) { this.faced = this.dial.angle; this.vp.dispatchEvent(new Event('zoom')); } }
    if (busy) this.paint();
  }
  play(it: object, ms: number, pic: (t: number) => Pic, go?: (t: number) => number[]) { if (this.spins.has(it as Model)) this.paint(); else super.play(it, ms, pic, go); }
  sway(it: object, ms: number) { this.sways.set(it, { at: performance.now(), ms }); this.paint(); }
  rotate(i: Model, dk: number) {
    const k = i.k, [w, d] = this.turner.has(this.look(i)) ? this.turner.size(this.look(i)) : [0, 0], from: XY = k & 1 ? [i.X0 + d / 2, i.Y0 + w / 2] : [i.X0 + w / 2, i.Y0 + d / 2], n = super.rotate(i, dk);
    if (n && w && !this.still.matches) this.spins.set(i, { k, n, from, at: performance.now() }); return n;
  }

  /* ---------- 點到哪一件: 照剛才畫的那一張 ---------- */
  protected pick(px: number, py: number, type: string) {
    const r = (type === 'mouse' ? 3 : 10) / this.zoom.s, p = this.turner.pick(px, py, 0, () => true), hit = p && this.who[this.puts.indexOf(p)]; if (hit?.kind === 'star') return hit;
    const q = this.turner.pick(px, py, r, p => !!p.star); return q ? this.who[this.puts.indexOf(q)] : null;
  }
  rect(i: Model) { if (!this.near || !this.turner.has(this.look(i))) return null; const r = this.turner.rect(this.put(i)); return this.onScreen(r.x, r.y, r.w, r.h); }
}
