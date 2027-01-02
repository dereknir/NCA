/**
 * 收藏盤近看, 整個盤子轉得動: 一打開是正對著的四欄三列, 按住空的地方 (觀賞時哪裡都行) 往旁邊拖就轉, 放手停到最近的一個。
 * 只換怎麼畫、點到哪一件、螢幕上的一點是盤子的哪裡; 擺放和指標都是 trayNear.ts 的, 位置還是盤子自己的公分。影子即時算, 每一件放到哪裡都對。
 */
import { TRAY, cellAt, trayCell, type Item, type RoomLayout } from './roomLayout';
import { canvas, loose, type Pic } from './stage';
import { TrayNear, type Hooks, type Near } from './trayNear';
import { Dial, unzip, type Put, type Turner } from './turner';
import { keys, sharp } from './turnKit';

const LIFT = 8, NUL: Pic = { im: canvas().canvas, sx: 0, sy: 0, w: 1, h: 1, ax: 0, ay: 0 };
/** turn: 每一件平常朝哪個方向、離絨布幾公分 */
interface Info { pad: number[]; turn: Record<string, [number, number]>; files: Record<string, string> }

export class TrayTurn extends TrayNear {
  readonly dial = new Dial(() => Math.hypot(...this.turner.plan.box) / Math.SQRT2 * this.zoom.s, () => this.paint());
  protected get wide() { return this.turner.plan.size; }
  private get info() { return this.turner.plan as unknown as Info; }
  private sways = new Map<object, { at: number; ms: number }>(); private puts: Put[] = []; private who: (Item | null)[] = []; private last2 = ''; private faced = 315;   // 上一張畫的是哪個角度: 變了, 按鈕的框要跟著走

  constructor(layout: RoomLayout, vp: HTMLElement, cv: HTMLCanvasElement, on: Hooks, private turner: Turner) {
    super(layout, vp, cv, on); this.pad = this.info.pad; keys(this, vp);
    cv.addEventListener('webglcontextlost', e => e.preventDefault()); cv.addEventListener('webglcontextrestored', () => { turner.start(); this.art.clear(); this.forget(); this.ready = null; if (this.opened) void this.open().catch(() => {}); });
  }
  /* ---------- 格子: 打開才載 ---------- */
  async open() { this.dial.reset(); this.last2 = ''; await super.open(); if (this.opened && !this.warmed) { this.warmed = true; setTimeout(() => this.warm(), 320); } }
  private warmed = false;
  private warm() { const d = this.dial; if (!this.opened || d.busy || this.turner.lost) return; this.turner.warm(d.angle, this.puts); this.last2 = ''; this.paint(); }
  /** 盤子先載好才換過來; 載不到就用原本的圖 (turn.ts) */
  async board() { await (this.ready ??= this.load()); return this; }
  protected async load() {
    const r = await fetch('/gacha/room/tray/tray.json'); if (!r.ok) throw new Error(`tray.json ${r.status}`); const n = await r.json() as Near; await this.part('_tray', '_base');
    const [W, H] = this.turner.plan.size; this.near = { ...n, size: [W, H - this.pad[1] - 96] };   // 96: trayNear.ts 上面留的
  }
  private async part(id: string, file = id) { if (this.turner.has(id)) return; const r = await fetch(`/gacha/room/tray/turn/${file}.json?v=${this.info.files[file]}`); if (!r.ok) throw new Error(`${file} ${r.status}`); this.turner.add(await unzip(r)); }
  protected async art1(id: string) { await this.part(id); return [[NUL]]; }

  /* ---------- 公分和像素 ---------- */
  private cell(u: number, v: number): [number, number] { const { g, margin } = this.near!; let X = Math.round((u + margin[0]) * g); const Y = Math.round((v + margin[1]) * g); X += (X + Y) % 2; return [X, Y]; }
  private get felt() { return Math.round((TRAY.felt + this.near!.lift) * this.near!.vh); }
  protected corner(u: number, v: number): [number, number] { return this.turner.at(...this.cell(u, v), this.felt); }
  protected plan(px: number, py: number): [number, number] { const { g, margin } = this.near!, [x, y] = this.turner.ground(px, py, this.felt); return [x / g - margin[0], y / g - margin[1]]; }
  way(d: number[] | undefined) { return sharp(d, this.dial.side); }

  /* ---------- 畫 ---------- */
  private put(i: Item): Put { const [k, z] = this.info.turn[i.id], [X, Y] = this.cell(i.u!, i.v!); return { id: i.id, o: [X, Y, this.felt + Math.round(z * this.near!.vh)], k, star: true }; }
  draw() {
    if (!this.near || !this.opened) return; const now = performance.now(); this.dial.step(now); let busy = this.dial.busy;
    const p = this.press, held = p?.it && p.mode === 'move' ? p.it : null, list = this.shown(), all: Put[] = [{ id: '_tray', o: [0, 0, 0], k: 0 }], who: (Item | null)[] = [null]; for (const i of this.items) if (!this.turner.has(i.id)) this.fetch(i.id).catch(() => {});
    const lands = held && list.find(i => i.id === held.id), away = held && this.on.overBox(p!.cx, p!.cy), show = held && !lands && !away && this.turner.has(held.id) ? [...list, { ...held, u: held.u ?? 0, v: held.v ?? 0 }] : list;
    for (const i of show) {
      if (!this.turner.has(i.id)) continue; const q = this.put(i), a = this.act(i), w = this.sways.get(i); if (a) { const m = this.shot(i)!; q.hop = [-m.ax, -m.ay]; busy = true; }
      if (w) { const u = (now - w.at) / w.ms, [sx, sy] = this.turner.size(i.id); if (u < 1) { q.spin = { a: 6 * Math.sin(u * Math.PI * 4) * (1 - u), c: q.k & 1 ? [q.o[0] + sy / 2, q.o[1] + sx / 2] : [q.o[0] + sx / 2, q.o[1] + sy / 2], up: 0 }; busy = true; } else this.sways.delete(i); }
      if (held && i.id === held.id) { const [x, y] = this.artXY(p!.cx, p!.cy), [X, Y] = this.corner(i.u!, i.v!); q.hop = [Math.round(x + p!.dx - X), Math.round(y + p!.dy - Y) - LIFT]; q.top = true; q.noShadow = !lands; }
      all.push(q); who.push(i);
    }
    let lit: number[] | null = null; if (lands) { const c = trayCell(cellAt(lands.u!, lands.v!)), { g, margin } = this.near; lit = [c.x + margin[0], c.y + margin[1], c.x + TRAY.cw + margin[0], c.y + TRAY.cd + margin[1]].map(v => v * g); }
    const rim = loose.rim ? Math.max(1, Math.round(1.2 / this.zoom.s)) : 0, sig = JSON.stringify([this.dial.angle, all, rim, lit, this.zoom.s]); const S = this.dial.fine(this.zoom.s);
    if (sig !== this.last2) { this.last2 = sig; this.who = who; this.puts = all; this.turner.draw(this.dial.angle, all, S, { rim, lit }); if (this.dial.angle !== this.faced) { this.faced = this.dial.angle; this.vp.dispatchEvent(new Event('zoom')); } }
    if (busy) this.paint();
  }
  sway(it: object, ms: number) { this.sways.set(it, { at: performance.now(), ms }); this.paint(); }

  /* ---------- 點到哪一件: 照剛才畫的那一張 ---------- */
  /** 先看圖; 沒有就看是不是點在哪一件的洞裡 (戒指中間), 再看那一格 */
  protected pick(px: number, py: number, type: string) {
    const who = (r: number, want: (p: Put) => boolean) => { const p = this.turner.pick(px, py, r, want); return p && this.who[this.puts.indexOf(p)]; }, hit = who(0, () => true); if (hit) return hit;
    const on = this.puts.filter(p => p.star).map(p => ({ p, r: this.turner.rect(p) })).filter(({ r }) => px >= r.x && py >= r.y && px <= r.x + r.w && py <= r.y + r.h).sort((a, b) => a.r.w * a.r.h - b.r.w * b.r.h); for (const { p } of on) { const it = who(48, q => q === p); if (it) return it; }      // 好幾件疊在一起: 小的先
    return super.pick(px, py, type);
  }
  protected touch() { return false; }
  protected box(i: Item) { return this.turner.rect(this.put(i)); }
  protected middle(id: string) { const at = { id, on: 'tray', x: 0, y: 0, z: 0, k: 0, u: 0, v: 0 } as Item, r = this.box(at), [X, Y] = this.corner(0, 0); return [X - r.x - r.w / 2, Y - r.y - r.h / 2]; }
}
