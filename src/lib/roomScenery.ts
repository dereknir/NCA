/**
 * 收納房間窗外掛著的風景: 訪客在主房間掛的那一張 (存檔 nishina-window)。有掛才載, 接在 roomNight.ts 上。
 * 圖和疊法都用主房間那支 (/js/room-window.js), 畫在一張看不到的 canvas 上, 所以哪一層在前面、什麼時候動都跟主房間一樣。
 * 房間的窗玻璃裡放的是不動時的樣子; 動起來的時候只換看得到玻璃的那幾格, 房間和光都不重畫。
 * 小樓的格子 (roomTower.ts) 也從這裡拿顏色。
 */
import { cityUrl, PANE, type Night } from './roomNight';
import { canvas } from './stage';
import { hung } from './window-hang.mjs';

interface Layer { s?: { loop?: unknown; once?: { t: Record<string, string> } } }
interface Kit { parts(now: number, layers: Layer[], quiet: boolean): { out: unknown[] }; paint(g: CanvasRenderingContext2D, out: unknown[], q: number): void; covers(layers: Layer[]): boolean }
interface Win { refresh(light: string): Promise<void>; kit: Kit }
interface Options { canvas: HTMLCanvasElement; city(light: string): string; fine(): boolean; still: boolean; before: Element; cover(on: boolean): void; asleep(): boolean; changed(layers: Layer[], light: string): void; drew(): void }
declare global { interface Window { RoomWindow?: { create(o: Options): Win }; __hung?: typeof hung } }

/** 小樓的一格: 先把玻璃塗成記號, 擺上東西以後還是記號的就是窗外, 顏色照那幾格平均 */
export interface Small { mark(g: CanvasRenderingContext2D): void; seen(d: Uint8ClampedArray, p: number): boolean; colour(x0: number, y0: number, x1: number, y1: number): number[] }

const VIVID = 1.5;   // 平均過的顏色會變灰, 補回來: 一眼看得出海是藍的、夕陽是橘的
const MARK = [255, 0, 254], Q = 4, AT = [333, 127];   // 小樓的房間四格併一格; 它的 (0, 0) 在窗外那張的左上方多遠, 跟正面的窗對齊

export class Scenery {
  tone = ''; layers: Layer[] = []; covered = false; moving = false;   // covered: 原本那排大樓換掉了
  private night: Night | null = null; private live = this.fast(); private behind = canvas(PANE.w, PANE.h); private mix = this.fast(); private calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private seen: { im: ImageData; px: Uint32Array; to: number[]; from: number[] } | null = null;
  private glass: HTMLCanvasElement | null = null;
  private win: Win;

  constructor() {
    this.win = window.RoomWindow!.create({ canvas: this.live.canvas, city: cityUrl, fine: () => false, still: this.calm, before: document.createElement('i'), cover: on => { this.covered = on; },
      asleep: () => document.hidden || !this.night || this.night.room.holding, drew: () => this.put(),
      changed: (layers, light) => { this.layers = layers; this.tone = light; this.moving = !this.calm && layers.some(l => l.s?.loop || l.s?.once?.t[light]); const n = this.night; if (n?.tone === light) { n.outside(this); n.room.paint(); } } });
  }
  private fast() { const c = canvas(PANE.w, PANE.h).canvas.cloneNode() as HTMLCanvasElement; return c.getContext('2d', { willReadFrequently: true })!; }
  light(tone: string) { return this.win.refresh(tone); }
  /** 接上房間。比房間晚到的自己補畫 */
  join(night: Night) { if (this.night) return; this.night = night; night.outside(this); night.room.paint(); }

  /** 後面的天空 (和大樓) 記著, 疊上不動時的樣子 */
  draw(out: CanvasRenderingContext2D) {
    const { kit } = this.win, g = canvas(PANE.w, PANE.h); this.behind.drawImage(out.canvas, 0, 0);
    kit.paint(g, kit.parts(0, this.layers, true).out, 1); out.drawImage(g.canvas, 0, 0);
  }
  /** 房間和光都畫好了 (Night.draw): 正在動的接著畫 */
  after() { this.seen = null; this.put(); }
  /** 現在這一格畫進看得到的玻璃: 跟不動時同一個顏色的就是沒有被東西、亮邊擋住的。手上拿著東西的時候不動 */
  private put() {
    const { night, mix, moving } = this, p = night?.pane.get(night.room.view); if (!night || !moving || this.tone !== night.tone || night.room.holding || p?.at !== night.mark) return;
    mix.drawImage(this.behind.canvas, 0, 0); mix.drawImage(this.live.canvas, 0, 0); const now = new Uint32Array(mix.getImageData(0, 0, PANE.w, PANE.h).data.buffer), { still, room: { ctx } } = night, [l, t, w, h] = p.box;
    if (!this.seen) {
      if (now.every((c, i) => c === still[i])) return;   // 現在就是不動時的樣子
      const im = ctx.getImageData(l, t, w, h), px = new Uint32Array(im.data.buffer), at = p.to.flatMap((n, i) => px[n] === still[p.from[i]] ? i : []); this.seen = { im, px, to: at.map(i => p.to[i]), from: at.map(i => p.from[i]) };
    }
    const { im, px, to, from } = this.seen; for (let i = 0; i < to.length; i++) px[to[i]] = now[from[i]]; ctx.putImageData(im, l, t);
  }

  readonly small: Small = {
    mark: g => {
      if (!this.glass) {   // 小樓空房間的圖裡, 藍的那幾格
        const { width: w, height: h } = g.canvas, im = g.getImageData(0, 0, w, h), { data: d } = im, o = canvas(w, h); for (let p = 0; p < d.length; p += 4) if (d[p + 2] > 225 && d[p + 2] - d[p] > 22) d.set(MARK, p); else d[p + 3] = 0;
        o.putImageData(im, 0, 0); this.glass = o.canvas;
      }
      g.drawImage(this.glass, 0, 0);
    },
    seen: (d, p) => d[p] === MARK[0] && d[p + 1] === MARK[1] && d[p + 2] === MARK[2],
    colour: (x0, y0, x1, y1) => {
      const at = (v: number, a: number, max: number) => Math.max(0, Math.min(max, Math.round(v * Q - a))), a = at(x0, AT[0], PANE.w - 1), b = at(y0, AT[1], PANE.h - 1), w = Math.max(1, at(x1, AT[0], PANE.w) - a), h = Math.max(1, at(y1, AT[1], PANE.h) - b), sum = [0, 0, 0], d = new Uint8ClampedArray(this.night!.still.buffer);
      for (let y = b; y < b + h; y++) for (let x = a; x < a + w; x++) for (let c = 0; c < 3; c++) sum[c] += d[(y * PANE.w + x) * 4 + c]; const grey = (sum[0] + sum[1] + sum[2]) / 3; return sum.map(v => (grey + (v - grey) * VIVID) / (w * h));
    },
  };
}

export async function open() {
  window.__hung = hung; if (!window.RoomWindow) await import(/* @vite-ignore */ `${location.origin}/js/room-window.js`);   // 完整的網址: 開發的時候才不會當成自己的模組
  return new Scenery();
}
