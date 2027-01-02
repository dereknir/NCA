/**
 * 像素圖的共用零件: 圖怎麼切、在視窗裡多大、移到哪 (收納房間和收藏盤近看都用)。
 * 圖上一個像素是整數個螢幕點時最銳利; 全景可以不是整數。
 */
import type { Dial } from './turner';
export type Cut = [number, number, number, number];   // 寬、高、佔位的角在這一塊裡的 x、y
/** 圖上的一塊: 從 im 的 (sx, sy) 切 w × h, (ax, ay) 對到佔位的角 */
export interface Pic { im: HTMLImageElement | HTMLCanvasElement; sx: number; sy: number; w: number; h: number; ax: number; ay: number; alpha?: Uint8ClampedArray; g?: CanvasRenderingContext2D }

export const SLOP = 4;   // 螢幕上移動不到這麼多不算拖
export const load = (src: string) => { const i = new Image(); i.src = src; return i.decode().then(() => i); };
export const canvas = (w = 1, h = 1) => { const g = document.createElement('canvas').getContext('2d')!; g.canvas.width = w; g.canvas.height = h; g.imageSmoothingEnabled = false; return g; };
/** 跟這一塊一樣大的暫存畫布, 清空 */
export const sized = (p: Pic) => { const g = p.g ??= canvas(p.w, p.h); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, p.w, p.h); return g; };
export const blit = (g: CanvasRenderingContext2D, p: Pic, x: number, y: number) => g.drawImage(p.im, p.sx, p.sy, p.w, p.h, x, y, p.w, p.h);
/** 同一個輪廓往四邊各移 d 格, 中間挖掉 (透明的東西才不會蓋到自己) */
export function rim(p: Pic, d: number, color: string) {
  const g = canvas(p.w + 2 * d, p.h + 2 * d);
  for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d]]) blit(g, p, d + dx, d + dy);
  g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, g.canvas.width, g.canvas.height); g.globalCompositeOperation = 'destination-out'; blit(g, p, d, d); return g.canvas;
}
/** 布置的時候才有 (roomFeel.ts): 能動的東西後面的亮邊 (s: 一格是幾個螢幕像素)、地板上的格線 */
export const loose: { rim: ((g: CanvasRenderingContext2D, p: Pic, x: number, y: number, s: number) => void) | null; mat: ((g: CanvasRenderingContext2D) => void) | null } = { rim: null, mat: null };
/** 一張圖切成幾排 (build_room.py 的 sheet()) */
export function cutUp(im: HTMLImageElement, at: Cut[][]) {
  let sy = 0;
  return at.map(row => {
    let sx = 0;
    const out = row.map(([w, h, ax, ay]): Pic => { const p = { im, sx, sy, w, h, ax, ay }; sx += w; return p; });
    sy += Math.max(0, ...row.map(c => c[1]));
    return out;
  });
}
/** 這一塊的 (x, y) 有沒有畫東西 */
export function solid(p: Pic, x: number, y: number) {
  if (x < 0 || y < 0 || x >= p.w || y >= p.h) return false;
  if (!p.alpha) { const g = canvas(p.w, p.h); blit(g, p, 0, 0); const d = g.getImageData(0, 0, p.w, p.h).data; p.alpha = new Uint8ClampedArray(p.w * p.h).map((_, n) => d[n * 4 + 3]); }
  return p.alpha[y * p.w + x] > 0;
}

const PINCH = 1.25;   // 兩指的距離變成幾倍算一級

/** 這一刻畫成什麼樣子 (影子沒給就用平常的)。go: 轉的才有, 離它站的地方幾個像素; off 是連後面排隊的一起算 */
interface Act { from: number; ms: number; pic(t: number, off: number[]): Pic & { shadow?: Pic }; go?(t: number): number[]; at?: number; shot?: Pic & { shadow?: Pic } }

export abstract class Stage {
  /** 正在轉、正在晃的那幾件 */
  private acts = new WeakMap<object, Act[]>();
  readonly zoom = { s: 1, tx: 0, ty: 0, fit: true };
  dial: Dial | null = null;   // 整個箱子轉得動的才有 (townTurn.ts、trayTurn.ts)
  protected pad = [0, 0];     // 畫布比 size 多出來的左邊、上緣: 很高的東西站在最後面、轉到一半的尖角也畫得下
  private auto = true;   // 沒按過放大縮小: 跟著視窗的大小
  private seen = [0, 0, 0];   // 上一次擺的時候視窗多大、放多大

  /** size: 圖多大; 還沒有圖就回傳 null */
  constructor(readonly vp: HTMLElement, readonly cv: HTMLCanvasElement, private size: () => readonly [number, number] | null) {
    new ResizeObserver(() => { if (this.auto) return this.start(); const [w, h] = this.seen; if (w && vp.clientWidth) { this.zoom.tx += (vp.clientWidth - w) / 2; this.zoom.ty += (vp.clientHeight - h) / 2; } this.place(); }).observe(vp);   // 放大著改視窗大小: 中間的還在中間
    // 兩指張開、捏合: 跟按 +、− 一樣一級一級來, 兩指中間的那一點不動
    let span = 0; const gap = ({ touches: [a, b] }: TouchEvent) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    vp.addEventListener('touchstart', e => { span = e.touches.length === 2 ? gap(e) : 0; }, { passive: true });
    vp.addEventListener('touchmove', e => {
      if (!span || e.touches.length !== 2) return; const [a, b] = e.touches, k = gap(e) / span, r = vp.getBoundingClientRect(), at: [number, number] = [(a.clientX + b.clientX) / 2 - r.left, (a.clientY + b.clientY) / 2 - r.top];
      if (k > PINCH) this.zoomIn(at); else if (k < 1 / PINCH) this.zoomOut(at); else return; span = gap(e);
    }, { passive: true });
  }
  abstract paint(): void;
  /** 轉到一半又轉: 排在後面, 一個一個來。晃到一半的換掉 */
  play(it: object, ms: number, pic: Act['pic'], go?: Act['go']) { const now = performance.now(), q = (this.acts.get(it) ?? []).filter(a => a.go && a.from + a.ms > now), z = q.at(-1); this.acts.set(it, [...q, { from: z ? z.from + z.ms : now, ms, pic, go }]); this.paint(); }
  protected act(it: object) { const q = this.acts.get(it), now = q ? performance.now() : 0, n = q?.findIndex(a => now < a.from + a.ms) ?? -1; return n < 0 ? null : { a: q![n], t: Math.max(0, (now - q![n].from) / q![n].ms), then: q!.slice(n + 1) }; }
  protected turning(it: object) { return !!this.act(it)?.a.go; }
  /** 這一刻的樣子; 同一格畫面裡問幾次都是同一張 */
  protected shot(it: object) {
    const c = this.act(it); if (!c) return null; const { a, t, then } = c;
    const now = Number(document.timeline.currentTime); if (a.at !== now) { a.at = now; a.shot = a.pic(t, then.reduce((s, b) => { const [x, y] = b.go?.(0) ?? [0, 0]; return [s[0] + x, s[1] + y]; }, a.go?.(t) ?? [0, 0])); }
    return a.shot!;
  }
  /** 這一件平常的圖是 p, 這一刻要畫的 */
  protected now(it: object, p: Pic): Pic {
    const q = this.shot(it); if (!q) return p; this.paint(); return q;
  }
  private fitScale() { const [W, H] = this.size() ?? [1, 1]; return Math.min(this.vp.clientWidth / W, this.vp.clientHeight / H); }
  private levels() { const d = devicePixelRatio || 1; return Array.from({ length: 12 }, (_, n) => (n + 1) / d).filter(s => s >= .2 && s <= 4); }
  protected place() {
    const size = this.size(); if (!size || !this.vp.clientWidth) return;
    const [W, H] = size, z = this.zoom, d = devicePixelRatio || 1, vw = this.vp.clientWidth, vh = this.vp.clientHeight;
    if (z.fit) z.s = this.fitScale();
    // 放大之後: 圖的邊移得到視窗的邊; 有東西蓋在視窗上的版面 (--slack), 再多移這麼多, 底下的才看得到
    const slack = this.zoomed ? +getComputedStyle(this.vp).getPropertyValue('--slack') : 0;
    const fix = (t: number, room: number, size: number, more: number) => { const mid = (room - size) / 2, far = Math.max(0, -mid) + more; return Math.round(Math.max(mid - far, Math.min(mid + far, t)) * d) / d; };
    z.tx = fix(z.tx, vw, W * z.s, slack); z.ty = fix(z.ty, vh, H * z.s, slack / 4);
    const [w, h] = this.wide; this.cv.style.width = `${w * z.s}px`; this.cv.style.height = `${h * z.s}px`;
    this.cv.style.transform = `translate(${z.tx - this.pad[0] * z.s}px, ${z.ty - this.pad[1] * z.s}px)`;
    this.cv.classList.toggle('smooth', Math.abs(z.s * d - Math.round(z.s * d)) > 1e-3);
    if (loose.rim && this.seen[2] !== z.s) this.paint();   // 亮邊的粗細跟著放大縮小
    this.seen = [vw, vh, z.s]; this.vp.dispatchEvent(new Event('zoom'));
  }
  private scale(s: number, [x, y] = [this.vp.clientWidth / 2, this.vp.clientHeight / 2]) {
    const z = this.zoom, cx = (x - z.tx) / z.s, cy = (y - z.ty) / z.s;
    z.fit = false; z.s = s; z.tx = x - cx * s; z.ty = y - cy * s; this.place();
  }
  /** 一開始整張放進畫面; 有差不多大的整數倍就用它 */
  protected start() {
    this.zoom.fit = true; this.place();
    if (!this.size()) return;
    this.auto = true;
    const s = this.whole(); if (s) this.scale(s);
  }
  private whole() { const f = this.fitScale(); return this.levels().filter(s => s <= f && s >= f * .8).pop(); }
  /** 真的比整張大的那幾級: 只差一點點的, 按了像沒有反應, 跳過 */
  private larger() { const f = this.fitScale(), w = (this.whole() ?? f) * 1.1; return this.levels().filter(s => s > f && s > w); }
  get next() { return this.larger().find(s => s > this.zoom.s + 1e-6); }
  get prev() { const f = this.fitScale(); return this.zoom.fit || this.zoom.s <= f * 1.02 ? undefined : this.larger().filter(s => s < this.zoom.s - 1e-6).pop() ?? 0; }
  /** 放大了沒有: 放大的時候按著拖是移畫面; 整個都看得到的時候是轉整個箱子 */
  get zoomed() { return this.prev !== undefined; }
  zoomIn(at?: [number, number]) { const s = this.next; if (s) { this.auto = false; this.scale(s, at); } }
  zoomOut(at?: [number, number]) { const s = this.prev; if (s) this.scale(s, at); else if (s === 0) this.start(); }
  /** 放大之後, 移到看得到這一塊的地方 (鍵盤) */
  reach(r: { x: number; y: number; w: number; h: number } | null) {
    const z = this.zoom; if (!r) return;
    const near = (t: number, a: number, n: number, room: number) => a < 8 ? t + 8 - a : a + n > room - 8 ? t + room - 8 - a - n : t;
    z.tx = near(z.tx, r.x, r.w, this.vp.clientWidth); z.ty = near(z.ty, r.y, r.h, this.vp.clientHeight); this.place();
  }
  /** 沒有拖: 點一下, 或按久了一點 */
  tapped(p: { mode: string; n: number; sx: number; sy: number; cx: number; cy: number }) { return p.mode === 'pending' || (p.mode === 'lift' && !p.n && Math.hypot(p.cx - p.sx, p.cy - p.sy) < SLOP); }
  /** 螢幕上的點是圖上的哪裡 */
  artXY(x: number, y: number): [number, number] { const r = this.cv.getBoundingClientRect(); return [(x - r.left) / this.zoom.s, (y - r.top) / this.zoom.s]; }
  /** 圖上的一塊在視窗的哪裡 */
  onScreen(x: number, y: number, w: number, h: number) { const { s, tx, ty } = this.zoom; return { x: tx + (x - this.pad[0]) * s, y: ty + (y - this.pad[1]) * s, w: w * s, h: h * s }; }
  /** 圖的大小 (畫布裡可能畫小一點) */
  protected get wide(): [number, number] { return [this.cv.width, this.cv.height]; }
  /** 鍵盤的上下左右是箱子的哪個方向 */
  way(d: number[] | undefined) { return d; }
  /** 轉不了, 晃一下: 有自己的晃法才有 */
  sway?(it: object, ms: number): void;
}
