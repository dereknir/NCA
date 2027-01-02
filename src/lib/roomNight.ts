/**
 * 收納房間的天色和燈 (/gacha/room/): 窗外、夜裡的房間、會亮的小物、天花板的吊燈。index.astro 另外載, 接在 StorageRoom.after 上。
 * 天色跟主房間同一套 (東京的太陽高度, ?t=21:00 看某個時刻)。白天只換窗外、畫吊燈。天黑以後一格一格乘上光圖 (nightLight.ts)。
 *
 * 吊燈: 照 2001 年型錄上的 CJ 6279, 四疊半到六疊用。拉繩拉一下換一段: 兩圈都亮 → 一圈 → 小燈泡 → 關; 左牆的開關也能開關。
 * 進來的時候都是關的。拉繩的動作、開著的樣子在 roomLamp.ts, 碰到燈才載。
 */
import type { Lights } from './nightLight';
import type { RoomLamp } from './roomLamp';
import type { Scenery, Small } from './roomScenery';
import type { StorageRoom, View } from './storageRoom';
import { blit, canvas, load, solid, type Pic } from './stage';
import { hung } from './window-hang.mjs';

interface NightData { lamp: Record<View, { v: string; box: [number, number, number, number]; cord: [number, number, number] }>; glow: Record<string, Glow> }
export type Tone = 'd' | 'h' | 'k' | 'n';   // 白天、薄明、傍晚、晚上 (跟主房間同一套)
export type V3 = [number, number, number];
/** 會亮的: 光從佔位的哪裡出來 (at, 寬深高的比例)、顏色 c、照多遠 r (公分)、多亮 p; em: 自己會亮的顏色, 在圖由上往下的 rows 之間
 *  to: 只往前照, down: 往下斜多少; self、spill: 照到自己; lift: 光從裡面透出來, 暗面提亮幾成; stars: 投星星; eve: 傍晚以後才亮 */
export interface Glow { at: V3; c: string; r: number; p: number; rows: [number, number]; em: string; to?: 1; down?: number; self?: number; spill?: number; lift?: number; stars?: 1; eve?: 1 }

export const PANE = { x: 304, y: 40, w: 352, h: 208 };   // 窗外: 主房間那張天空 (960 × 540) 的這一塊
/** 一種視角的窗玻璃: 在 box (左、上、寬、高) 裡的第 to 格, 畫窗外的第 from 格。lit: 原本的牆, g: 畫好窗外的 */
export interface Pane { lit: CanvasImageSource; g: CanvasRenderingContext2D; to: number[]; from: number[]; at: number; box: [number, number, number, number] }
const FRONT = [202.75, 157.75];   // 擋在吊燈前面的: 比這裡靠近鏡頭
export const RIM = 6;   // 指著的時候一圈亮邊, 留給它的空位
const SWITCH = [214, 478, 17, 40], WINDOW = [188, 360, 74, 180], GLASS = [0x9fcbe8, 0xb9daee, 0xd6eaf3];   // 牆上的開關; 窗戶在後牆的哪裡 (公分), 玻璃的顏色
const AMBIENT: Record<Tone, number[]> = { d: [.95, .945, .94], h: [.8, .79, .85], k: [.63, .62, .78], n: [.5, .47, .6] };
const css = (c: number[]) => `rgb(${c.map(v => Math.round(v * 255))})`;

/** 網址的 ?t=21:00 跟現在差多少毫秒 (東京時間) */
const shifted = () => { const t = new URLSearchParams(location.search).get('t'), now = Date.now(); if (!t) return 0; const [h, m] = t.split(':').map(Number), j = new Date(now + 9 * 36e5); j.setUTCHours(h || 0, m || 0, 0, 0); return j.getTime() - 9 * 36e5 - now; };
const skyOf = (k: string) => load(`/img/room/sky/${k}.webp`);
export const cityUrl = (s: string) => `/img/room/city-${s}.webp`;
/** 掛著的風景 (roomScenery.ts): 有掛才載 */
let hanging: Promise<Scenery> | null = null;
const scenery = (s: Tone) => (hanging ??= import('./roomScenery').then(m => m.open()).catch(e => { hanging = null; throw e; })).then(async m => { await m.light(s); return m; });
const hangs = () => JSON.stringify(hung());

/** 東京現在是哪一種光 (s)、天空是哪一張 (k)。跟主房間 RoomScene.astro 的 now() 一樣, 有測試對著 */
export function skyAt(t: number): { s: Tone; k: string } {
  const alt = (ms: number) => {
    const rad = Math.PI / 180, n = ms / 864e5 + 2440587.5 - 2451545, g = (357.528 + .9856003 * n) * rad, lam = (280.46 + .9856474 * n + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * rad;
    const eps = (23.439 - 4e-7 * n) * rad, ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)), dec = Math.asin(Math.sin(eps) * Math.sin(lam)), lst = ((18.697374558 + 24.06570982441908 * n) % 24 + 139.69 / 15) * 15 * rad, lat = 35.68 * rad;
    return Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(lst - ra)) / rad;
  };
  const a = alt(t), up = alt(t + 6e4) > a, s = a >= 0 ? 'd' : a > (up ? -7 : -5) ? 'h' : a > (up ? -10 : -9) ? 'k' : 'n';
  if (a < -12) { const d = (t / 6e4 + 540) % 1440 - 167; if (d >= 0 && d < 1) return { s, k: 'a0' }; if (Math.abs(d) <= 60) return { s, k: 'a' + Math.ceil(Math.abs(d) / 10) }; }
  return { s, k: (up ? 'r' : 's') + (a < -18 ? 'n' : a < -12 ? 2 * Math.floor(a / 2) : a < 12 ? Math.floor(a) : Math.min(36, 12 + 4 * Math.floor((a - 12) / 4))) };
}

export class Night {
  tone: Tone = 'd'; step = 0; want = 0;   // 吊燈現在、要換到: 0 關、1 兩圈、2 一圈、3 小燈泡
  private sky = ''; private out = canvas(PANE.w, PANE.h); private behind: CanvasImageSource[] = []; mark = 0;   // behind: 天空、大樓; mark: 窗外換過幾次
  still = new Uint32Array();   // 窗外現在這一張 (out 的每一格)
  readonly pane = new Map<View, Pane>();
  private scene: Scenery | null = null; private hang = ''; private small: Small | null = null; private tell: ((o: Small | null) => void) | null = null;   // 掛著的風景; 小樓的格子也要換
  private lights: Lights | null = null; private lamp: RoomLamp | null = null;   // 算光的、拉繩和開著的燈: 用到才載
  readonly base = canvas();   // 剛畫好、還沒乘光圖的房間
  private frame = 0; private tint = new Map<string, HTMLCanvasElement>();
  readonly cord = this.key('吊燈的拉繩', () => void this.tap('cord')); readonly wall = this.key('牆上的開關', () => void this.tap('wall'));
  private shift = shifted();

  constructor(readonly room: StorageRoom, readonly data: NightData, private pics: Record<View, HTMLImageElement>) {
    this.cord.ariaLabel = '吊燈的拉繩，關著'; this.wall.ariaPressed = 'false';
    for (const b of [this.cord, this.wall]) {
      b.addEventListener('keydown', e => { if (e.repeat) e.preventDefault(); });   // 按住不放只算一下
      b.addEventListener('focus', () => { const { offsetLeft: x, offsetTop: y, offsetWidth: w, offsetHeight: h } = b; room.vp.scrollTo(0, 0); room.reach({ x, y, w, h }); });   // 放大之後移到看得到
    }
  }
  /** 天色都載好了才接上房間: 少一張圖就整個不接, 還是白天的樣子 */
  join() {
    const { room } = this, { vp } = room; const { near } = room.on; room.lamp = (x, y) => this.body(x, y); room.on.near = k => k === 'lamp' ? void this.tap('cord') : near(k); room.before = () => this.glaze(); room.after = () => this.paint();
    vp.addEventListener('pointerdown', e => this.down(e), true);
    vp.addEventListener('pointermove', e => { if (room.holding || e.buttons) return; vp.classList.toggle('on-lamp', e.pointerType === 'mouse' && !!this.aim(e)); });
    vp.addEventListener('zoom', () => this.place());
    for (const t of ['pointermove', 'pointerdown', 'focusin']) vp.addEventListener(t, this.reach, { once: true, capture: true });
  }
  /** 鍵盤和報讀用的按鈕 (滑鼠和手指照畫面上的位置算, 見 aim) */
  private key(label: string, act: () => void) { const b = Object.assign(document.createElement('button'), { type: 'button', ariaLabel: label }); b.addEventListener('click', act); return b; }

  /* ---------- 天色 ---------- */
  /** 看一下現在的天色; 變了就換窗外、重畫 */
  async dusk(now = Date.now() + this.shift) {
    const { s, k } = skyAt(now), hang = hangs(); if (k === this.sky && s === this.tone && hang === this.hang) return false;
    const view = hang === '{}' && !hanging ? true : Promise.race([scenery(s).then(m => { m.join(this); return true; }), new Promise<boolean>(r => setTimeout(r, 900, false))]).catch(() => false);   // 慢的話先畫房間, 到了再換
    const [sky, city, , ok] = await Promise.all([skyOf(k), load(cityUrl(s)), s === 'd' ? null : this.rays(), view]);
    this.behind = [sky, city]; this.sky = k; this.tone = s; this.hang = ok ? hang : ''; this.room.bare = s !== 'd'; this.outside(); return true;
  }
  /** 窗外疊成一張: 天空、大樓, 掛著的風景 */
  outside(scene = this.scene) {
    const { x, y, w, h } = PANE, { out, behind } = this; this.scene = scene; if (!behind.length) return;
    const on = scene?.tone === this.tone && scene.layers.length > 0; behind.forEach((im, n) => { if (!n || !on || !scene.covered) out.drawImage(im, x, y, w, h, 0, 0, w, h); });
    if (on) scene.draw(out); this.still = new Uint32Array(out.getImageData(0, 0, w, h).data.buffer); this.mark++; this.small = on ? scene.small : null; this.tell?.(this.small);
  }
  /** 小樓: 窗外換了就叫 f */
  watch(f: (o: Small | null) => void) { this.tell = f; f(this.small); }
  /** 把窗外畫進房間那張底圖的窗玻璃裡: 東西疊在上面就自己擋住 */
  glaze() {
    const { room } = this, { view } = room, plate = room.plate.get(view)!, p = this.pane.get(view) ?? { lit: plate.lit, g: canvas(...room.data.views[view].size), to: [], from: [], at: 0, box: [0, 0, 0, 0] }; if (p.at === this.mark) return;
    const { g, to, from } = p, [W, H] = room.data.views[view].size, [l, t] = room.corner(WINDOW[0], 0, WINDOW[3]), [r, b] = room.corner(WINDOW[1], 0, WINDOW[2]), w = r - l, h = b - t;   // 只看窗戶那一塊
    g.clearRect(0, 0, W, H); g.drawImage(p.lit, 0, 0); const im = g.getImageData(l, t, w, h), { data } = im, px = new Uint32Array(data.buffer);
    if (!to.length) {
      const iso = view === 'iso', ax = room.data.views[view].at[0], hole = new Uint8Array(w * h), row = (n: number) => Math.floor(n / w) - (iso ? Math.floor((n % w + l - ax) / 2) : 0); let x0 = w, x1 = 0, bottom = -H;
      for (let n = 0; n < w * h; n++) if (GLASS.includes(data[n * 4] << 16 | data[n * 4 + 1] << 8 | data[n * 4 + 2])) { to.push(n); hole[n] = 1; x0 = Math.min(x0, n % w); x1 = Math.max(x1, n % w + 1); bottom = Math.max(bottom, row(n) + 1); }
      // 橫的直的都一格對一格 (斜角照牆的斜度錯開), 靠右下對齊; 正面往上移 16 格, 月亮才不會被窗簾軌切到
      for (const n of to) from.push(Math.max(0, Math.min(PANE.h - 1, row(n) - bottom + PANE.h - (iso ? 0 : 16))) * PANE.w + n % w + PANE.w - x1);
      this.clear(plate.walls, hole, p.box = [l, t, w, h]);
    }
    for (let i = 0; i < to.length; i++) px[to[i]] = this.still[from[i]];
    g.putImageData(im, l, t); p.at = this.mark; this.pane.set(view, p); plate.lit = g.canvas;
  }
  /** 白天的影子落在窗上: 那幾塊圖裡的玻璃挖掉, 不然會蓋住窗外 */
  private clear(walls: { pic: Pic; x: number; y: number }[], hole: Uint8Array, [l, t, w, h]: number[]) {
    for (const f of walls) {
      const x = Math.max(l, f.x), y = Math.max(t, f.y), x1 = Math.min(l + w, f.x + f.pic.w), y1 = Math.min(t + h, f.y + f.pic.h); if (x >= x1 || y >= y1) continue;
      const g = canvas(f.pic.w, f.pic.h); blit(g, f.pic, 0, 0); const im = g.getImageData(x - f.x, y - f.y, x1 - x, y1 - y);
      for (let n = 0; n < im.width * im.height; n++) if (hole[(Math.floor(n / im.width) + y - t) * w + n % im.width + x - l]) im.data[n * 4 + 3] = 0;
      g.putImageData(im, x - f.x, y - f.y); f.pic = { ...f.pic, im: g.canvas, sx: 0, sy: 0 };
    }
  }

  /* ---------- 畫 ---------- */
  /** 房間畫完一次 (StorageRoom.after) */
  paint() {
    const { room, base } = this;
    if (base.canvas.width !== room.ctx.canvas.width || base.canvas.height !== room.ctx.canvas.height) { base.canvas.width = room.ctx.canvas.width; base.canvas.height = room.ctx.canvas.height; } else base.clearRect(0, 0, base.canvas.width, base.canvas.height);
    base.drawImage(room.ctx.canvas, 0, 0); this.update(); this.draw(); this.place();
  }
  go() { if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw(true); }); }
  /** again: 房間沒有重畫, 從剛剛那張開始 */
  private draw(again = false) {
    const { room, base, lamp } = this, g = room.ctx, now = performance.now(), on = lamp?.on(now) ?? 1;
    if (again) { g.clearRect(0, 0, base.canvas.width, base.canvas.height); g.drawImage(base.canvas, 0, 0); }
    this.lights?.draw(g, on); this.lampOn(g, on, now); this.scene?.after(); lamp?.next(now, on);
  }
  private front = (e: StorageRoom['stack'][0]) => e.it && ((this.room.view === 'iso' && e.it.x >= FRONT[0]) || e.it.y >= FRONT[1]);
  /** 這一格是不是吊燈: 被前面的東西擋住的不算; 布置的時候只剩淡框, 也不算 */
  private body(x: number, y: number) {
    const { room } = this, [a, b] = this.data.lamp[room.view].box; return !room.on.edit() && this.cell(room.view, 0).getContext('2d')!.getImageData(x - a, y - b, 1, 1).data[3] > 0 && !room.stack.some(e => this.front(e) && solid(e.pic, x - e.x, y - e.y));
  }
  /** 吊燈和拉繩。布置的時候只留淡淡的框 */
  private lampOn(g: CanvasRenderingContext2D, on: number, now: number) {
    const { room, step, lamp } = this, { view } = room, { box: [bx, by, w], cord: [cx, y0, y1] } = this.data.lamp[view], lit = (step === 1 || step === 2) && on > .5;
    const c = canvas(w + 2 * RIM, y1 + 24 - by + RIM), put = (n: number, a = 1) => { c.globalAlpha = a; c.drawImage(this.cell(view, n), 0, 0); c.globalAlpha = 1; }; c.translate(RIM, RIM);
    if (room.on.edit()) put(5);
    else if (lamp) lamp.glow(c, put, on, now); else put(0);
    const x = cx - bx, y = y1 - by + (lamp?.sway(now) ?? 0), glow = !lit && this.tone !== 'd' && this.tone !== 'h';
    c.fillStyle = glow ? '#9690ac' : '#a8a190'; c.fillRect(x, y0 - by, room.zoom.s < .8 ? 2 : 1, y - y0 + by);   // 縮得很小的時候繩子粗一點, 不然看不到
    c.drawImage(this.pics[view], 6 * w + (glow ? 16 : 0), 0, 16, 16, x - 7, y - 6, 16, 16);   // 尾端的小球, 暗的時候發綠光
    c.globalCompositeOperation = 'destination-out'; for (const e of room.stack) if (this.front(e)) blit(c, e.pic, e.x - bx, e.y - by);
    g.drawImage(c.canvas, bx - RIM, by - RIM);
  }
  /** 吊燈的第 n 格 (night_web.py); 沒亮的時候跟小物一樣暗下來 */
  cell(view: View, n: number) {
    const dim = !n || (n === 5 && !(this.step === 1 || this.step === 2)), day = n === 3 || ((n === 1 || n === 2) && (this.tone === 'd' || this.tone === 'h')), key = `${view}${n}${dim || day ? this.tone : ''}`; let c = this.tint.get(key); if (c) return c;
    const { box: [, , w, h] } = this.data.lamp[view], g = canvas(w, h), im = this.pics[view]; g.drawImage(im, -n * w, 0);
    if (dim) { g.globalCompositeOperation = 'multiply'; g.fillStyle = css(AMBIENT[this.tone]); g.fillRect(0, 0, w, h); g.globalCompositeOperation = 'destination-in'; g.drawImage(im, -n * w, 0); }
    if (day) this.lamp?.bright(g, im, w, h, n, AMBIENT[this.tone]);
    this.tint.set(key, c = g.canvas); return c;
  }

  /* ---------- 拉繩和牆上的開關 ---------- */
  /** 布置的時候先算東西: 直接點到的、比拉繩的小球近的, 都不是要拉燈 */
  private aim(e: PointerEvent): 'cord' | 'wall' | null {
    const { room } = this, [x, y] = room.artXY(e.clientX, e.clientY), { s } = room.zoom, mouse = e.pointerType === 'mouse', edit = room.on.edit(), [cx, y0, y1] = this.data.lamp[room.view].cord, far = Math.hypot(x - cx - .5, y - y1 - 2) * s, X = Math.floor(x), Y = Math.floor(y), top = room.topAt(X, Y);
    if ((far <= (mouse || edit ? 7 : 12) || (!top && (far <= (mouse ? 10 : 22) || (Math.abs(x - cx) * s <= 4 && y > y0 && y < y1)))) && !(edit && room.around(X, Y, Math.min(far, 12), i => !!i))) return 'cord';
    const [a, b, w, h] = SWITCH, m = (mouse ? 3 : 14) / s; return room.view === 'iso' && !top && x > a - m && y > b - m && x < a + w + m && y < b + h + m ? 'wall' : null;
  }
  /** 碰到燈: 拉繩的動作、開著的樣子在另一份 (roomLamp.ts), 滑鼠或手指進到房間就先載 */
  private reach = () => this.hand ??= import('./roomLamp').then(m => { this.lamp = new m.RoomLamp(this); this.go(); }).catch(() => { this.hand = null; });
  private hand: Promise<void> | null = null;
  private async tap(on: 'cord' | 'wall') { await this.reach(); this.lamp?.tap(on); }
  private down(e: PointerEvent) {
    const on = !this.room.holding && e.isPrimary && !e.button && this.aim(e); if (!on) return; e.stopPropagation(); e.preventDefault();
    if (this.lamp) this.lamp.down(e, on); else void this.tap(on);
  }
  /** 吊燈換到第幾段 */
  async turn(step: number) { await this.reach(); if (!this.lamp) return; this.want = step; this.update(); this.go(); }

  /** 光照現在的擺法、天色、吊燈算 (nightLight.ts): 天黑、或白天開了燈才要 */
  private update() {
    if (this.tone !== 'd' || (this.want && this.lights)) { this.lights!.update(); return; }
    this.lights?.clear(); this.show(); if (this.want) void this.rays().then(() => { this.update(); this.go(); }, () => {});
  }
  private code: Promise<void> | null = null;
  private rays() { return this.code ??= import('./nightLight').then(m => { this.lights = new m.Lights(this); }, e => { this.code = null; throw e; }); }
  /** 吊燈換到 want 那一段 */
  show() { const { want, step } = this; if (want === step) return; this.lamp?.changed(step, want); this.step = want; this.go(); }
  /** 走到別間: 那一間的吊燈是關的, 這一間的光不帶過去 */
  enter() { this.want = this.step = 0; this.lights?.clear(true); this.lamp?.reset(); }

  /** 按鈕跟著房間放大縮小 */
  private place() {
    const { room, cord, wall } = this; if (!cord.isConnected) { room.vp.append(wall, cord); }
    const put = (b: HTMLElement, x: number, y: number, w: number, h: number) => { const r = room.onScreen(x, y, w, h); b.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`; }, [x, , y] = this.data.lamp[room.view].cord;
    put(cord, x - 8, y - 6, 18, 18); wall.hidden = room.view !== 'iso'; put(wall, ...SWITCH as [number, number, number, number]);
  }
}

/** home: 房間建好了; 不用等它就先載 */
export async function start(home: Promise<StorageRoom>) {
  const { s, k } = skyAt(Date.now() + shifted()), early = (p: Promise<unknown>) => void p.catch(() => {}); early(skyOf(k)); early(load(cityUrl(s))); if (hangs() !== '{}') early(scenery(s)); if (s !== 'd') early(import('./nightLight'));
  const r = await fetch('/gacha/room/night/night.json'); if (!r.ok) throw new Error(`night.json ${r.status}`);
  const data = await r.json() as NightData;
  const [iso, front] = await Promise.all((['iso', 'front'] as const).map(v => load(`/gacha/room/night/lamp-${v}.webp?v=${data.lamp[v].v}`))), room = await home, night = new Night(room, data, { iso, front });
  await night.dusk(); night.join(); room.paint(); const look = () => { if (!room.holding) void night.dusk().then(on => { if (on) room.paint(); }, () => {}); };
  setInterval(look, 15000); addEventListener('storage', e => { if (!e.key || e.key === 'nishina-window') look(); }); addEventListener('pageshow', e => { if (e.persisted) look(); });   // 別的分頁換了窗景、按上一頁回來
  return night;
}
