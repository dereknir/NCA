/**
 * 播放頁的幕 — 每一格自己算有多亮, 再收成 27 階的藍灰色 (階跟階中間只有窄窄一條抖色, 其他都是平的)。1 格 = 網頁 1px = 2 公分。
 * 掛著、後面打燈把樂手的影子映上來、投影歌名、落下來, 都是同一塊布: 布的起伏只算一次, 之後換的是光。
 */
const STEPS = 26, RAMP = [[0, 0x0a0b16], [.12, 0x161828], [.26, 0x282d43], [.42, 0x454f6d], [.58, 0x6b7a9b], [.74, 0x9dacc8], [.88, 0xcfdbec], [1, 0xf4f9ff]];
const COLORS = Uint32Array.from({ length: STEPS + 1 }, (_, i) => {
  const v = i / STEPS, k = Math.max(1, RAMP.findIndex(r => r[0] >= v)), [a, A] = RAMP[k - 1], [b, B] = RAMP[k], t = (v - a) / (b - a);
  const at = (sh: number) => { const x = A >> sh & 255; return Math.round(x + ((B >> sh & 255) - x) * t); };
  return 0xff000000 | at(0) << 16 | at(8) << 8 | at(16);
});
const DITHER = Float64Array.from([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5], v => ((v + .5) / 16 - .5) * .42);
const clamp = (v: number, a: number, b: number) => v < a ? a : v > b ? b : v;

const hash = (x: number, y: number, seed: number) => {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0; h = Math.imul(h ^ h >>> 13, 1274126177);
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
};
/** 平滑的雜訊 0–1: 整數點上是固定的亂數, 中間平滑地接起來 */
export function noise(x: number, y: number, seed: number): number {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return (hash(i, j, seed) * (1 - a) + hash(i + 1, j, seed) * a) * (1 - b) + (hash(i, j + 1, seed) * (1 - a) + hash(i + 1, j + 1, seed) * a) * b;
}
/** 同一列要連續取很多點的時候用: 那一列上下兩排整數點先算好放著, 結果跟 noise() 完全一樣, 快好幾倍 (x 要在 0 到 last 之間) */
function noiseRow(seed: number, last: number) {
  const n = Math.ceil(last) + 3, up = new Float64Array(n), low = new Float64Array(n); let row = NaN, b = 0;
  return {
    row(y: number) {
      const j = Math.floor(y), v = y - j; b = v * v * (3 - 2 * v);
      if (j !== row) { row = j; for (let i = 0; i < n; i++) { up[i] = hash(i, j, seed); low[i] = hash(i, j + 1, seed); } }
    },
    at(x: number) { const i = Math.floor(x), u = x - i, a = u * u * (3 - 2 * u); return (up[i] * (1 - a) + up[i + 1] * a) * (1 - b) + (low[i] * (1 - a) + low[i + 1] * a) * b; },
  };
}

/* 落下: 重力加空氣阻力, 長度的單位是「幕的高度」(12.2 公尺)。上緣鬆開以後越掉越快, 到 0.83 個幕高／秒空氣撐住布, 差不多等速;
 * 1.9 秒落地, 再 0.28 秒攤平, 0.75 秒從兩邊收走 */
const G = .80, FAST = .83, K = FAST * FAST / G, LAND = Math.acosh(Math.exp(1 / K)) * FAST / G, SETTLE = .28, CLEAR = .75;
const fall = (t: number) => t <= 0 ? 0 : t >= LAND ? 1 : K * Math.log(Math.cosh(G * t / FAST));
/** 從鬆開到地上收乾淨要幾秒 */
export const DROP_TIME = LAND + SETTLE + CLEAR;
const MORE = 40;                                           // 布比台口多算 40 列: 落下的時候上緣會起伏
const WAVES = 1024, WAVE = WAVES / 2 / Math.PI, SIN = Float32Array.from({ length: WAVES }, (_, i) => Math.sin(i / WAVE));

/** 後面打過來的幾圈光 (桌機、手機, 照影子那張圖的寬度分): 中心的 x、離下緣多高、橫的和直的半徑 */
export const POOLS: Record<number, [number, number, number, number][]> = { 1280: [[214, 58, 270, 172], [640, 52, 214, 158], [1046, 48, 300, 150]], 440: [[112, 44, 200, 140], [336, 44, 200, 140]] };

/** 掛著的時候的光: front 客席的燈照到多少, back 舞台的燈從後面透過來多少, title 投影有多亮 */
export interface CurtainLight { front: number; back: number; title: number }

export class Curtain {
  readonly w: number; readonly h: number;
  private g: CanvasRenderingContext2D; private im: ImageData; private px: Uint32Array; private fold: Float32Array;
  private phase?: Float32Array; private shadow?: Float32Array; private words?: Uint8Array; private beam?: number[];

  constructor(cv: HTMLCanvasElement, w: number, h: number) {
    this.w = cv.width = w; this.h = cv.height = h; this.g = cv.getContext('2d')!; this.im = this.g.createImageData(w, h); this.px = new Uint32Array(this.im.data.buffer); this.fold = this.hang();
  }

  /** 布的起伏, −1 到 1 (朝著光的那一側是正的): 一道一道直的摺 (寬 20–50 格), 從吊點往下慢慢歪、有的到一半就平掉, 再加上很大的波浪。
   *  吊點 52 格 (1 公尺) 一個, 上緣在吊點之間會垂一點 */
  private hang(): Float32Array {
    const { w } = this, h = this.h + MORE, f = new Float32Array(w * h), pleats: { x: number; w: number; deep: number; at: number }[] = [];
    for (let x = -30, k = 0; x < w + 60; k++) { const d = 20 + 30 * hash(k, 1, 23); pleats.push({ x, w: d, deep: .25 + .75 * hash(k, 2, 29), at: hash(k, 3, 31) * 9 }); x += d; }
    const sway = noiseRow(43, w / 160), wide = noiseRow(3, w / 150 + h / 3000), fine = noiseRow(11, w / 9), deep = new Float64Array(pleats.length), done = new Int32Array(pleats.length).fill(-1);
    const hook = Int32Array.from({ length: w }, (_, x) => Math.abs((x + 26) % 52 - 26)), dip = Float64Array.from({ length: w }, (_, x) => .40 * Math.cos(((x + 26) % 52 - 26) / 26 * Math.PI) * (hook[x] < 13 ? 1 : .7));
    for (let y = 0; y < h; y++) {
      const drift = 9 * (noise(y / 260, .5, 41) - .5), near = Math.exp(-y / 40), seam = y % 212 === 150 ? -.42 : y % 212 === 151 ? .20 : 0; let j = 0;      // seam: 布跟布接起來的橫線
      sway.row(y / 210); wide.row(y / 520); fine.row(y / 120);
      for (let x = 0; x < w; x++) {
        const q = x + drift + 5 * (sway.at(x / 160) - .5); while (j < pleats.length - 1 && q >= pleats[j].x + pleats[j].w) j++; while (j > 0 && q < pleats[j].x) j--;
        const p = pleats[j], u = clamp((q - p.x) / p.w, 0, 1); if (done[j] !== y) { done[j] = y; deep[j] = p.deep * clamp(1.5 * noise(j * 3.7 + .5, y / 170 + p.at, 47) - .12, 0, 1); }
        let v = deep[j] * (u < .34 ? Math.sin(u / .34 * Math.PI / 2) * .95 : u < .72 ? .95 * Math.cos((u - .34) / .38 * Math.PI) : -.95 * Math.cos((u - .72) / .28 * Math.PI / 2));      // 亮的面寬、暗的面窄, 摺底最暗
        v += .55 * (wide.at(x / 150 + y / 3000) - .5) * 1.3 + .16 * (fine.at(x / 9) - .5);
        if (near > 1e-5) v += near * (dip[x] + .22 * Math.sin((hook[x] + y * .6) / 3.2));
        f[y * w + x] = clamp(v + seam, -1, 1);
      }
    }
    return f;
  }

  /** 舞台的燈從後面打過來的時候, 映在布上的樂手和器材。圖貼著下緣置中, 只存影子的形狀 (白: 沒有影子, 灰: 影子鬆開的那一圈, 黑: 影子);
   *  光圈是平滑的漸層, 存成圖要 30 KB, 在這裡算: 中間最亮, 往外暗下去, 光圈外面還有一點點, 往上 420 格淡到沒有 */
  backlight(im: HTMLImageElement) {
    const { w, h } = this, W = im.width, left = Math.round((w - W) / 2), d = this.read(g => g.drawImage(im, left, h - im.height)), out = this.shadow = new Float32Array(w * h);
    for (let y = Math.max(0, h - 420); y < h; y++) for (let x = Math.max(0, left); x < Math.min(w, left + W); x++) {
      const i = y * w + x, m = d[i * 4]; let b = .16 * Math.max(0, 1 - Math.abs(x - left - W / 2) / (W * .56)) * ((y - h + 420) / 420);
      for (const [cx, up, rx, ry] of POOLS[W] ?? []) { const p = (x - left - cx) / rx, q = (y - h + up) / ry, r = Math.sqrt(p * p + q * q); if (r < 1) b = Math.max(b, 1 - r * Math.sqrt(r)); }
      out[i] = Math.round((m > 200 ? b : m > 80 ? b * .55 : b * .10) * 255) / 255;
    }
  }
  /** 投影: draw 把字畫成一格一格 (邊緣半透明的那一圈會去掉), 之後跟布的起伏一起算。beam = 投影機照到的框 [左, 上, 右, 下], 黑的地方也比布亮一點點 */
  project(draw?: (g: CanvasRenderingContext2D) => void, beam?: number[]) {
    this.beam = beam; this.words = undefined; if (!draw) return;
    const d = this.read(draw); this.words = Uint8Array.from({ length: this.w * this.h }, (_, i) => d[i * 4 + 3] > 110 ? 1 : 0);
  }
  private read(draw: (g: CanvasRenderingContext2D) => void) {
    const c = document.createElement('canvas'); c.width = this.w; c.height = this.h; const g = c.getContext('2d', { willReadFrequently: true })!; draw(g); return g.getImageData(0, 0, this.w, this.h).data;
  }

  /** 掛著的樣子 */
  light({ front, back, title }: CurtainLight) {
    const { w, h, fold, px } = this, words = title > 0 ? this.words : undefined, beam = title > 0 ? this.beam : undefined, shadow = back > 0 ? this.shadow : undefined, side = Float64Array.from({ length: w }, (_, x) => 1 - .34 * Math.pow(Math.abs(x / w - .5) * 2, 2));
    for (let y = 0, i = 0; y < h; y++) {
      const tall = .80 + .34 * Math.sin(Math.PI * clamp((y + 90) / (h + 180), 0, 1)) - .30 * clamp(1 - y / 26, 0, 1), hem = y > h - 9 ? (y === h - 8 ? -.55 : .12) : 0, lit = !!beam && y >= beam[1] && y < beam[3], row = (y & 3) * 4;
      for (let x = 0; x < w; x++, i++) {
        const f = clamp(fold[i] + hem, -1, 1); let v = (.045 + .165 * front) * tall * side[x] * (1 + .34 * f);
        if (shadow) v += back * shadow[i] * (.40 + .085 * f);
        if (lit && x >= beam![0] && x < beam![2]) v += .028 * title * (1 + .3 * f);
        if (words) { const q = x + (f > .42 ? 1 : f < -.42 ? -1 : 0); if (q >= 0 && q < w && words[y * w + q]) v = Math.max(v, title * (.93 + .09 * f)); }      // 字跟著摺歪一格
        px[i] = COLORS[clamp(Math.round(v * STEPS + DITHER[row + (x & 3)]), 0, STEPS)];
      }
    }
    this.g.putImageData(this.im, 0, 0);
  }

  /** 要落下之前先算好 (算一次要幾十毫秒), 鬆開的那一格才不會頓一下 */
  ready() { this.phase ??= this.wrinkles(); }
  /** 落下時橫的摺痕在哪裡: 不隨時間變的部分先算好, 每一格畫的時候只查表 */
  private wrinkles(): Float32Array {
    const { w } = this, h = this.h + MORE, a = new Float32Array(w * h), k = Float32Array.from({ length: w }, (_, x) => 1 / (30 + 12 * noise(x / 200, 2, 17))), wide = noiseRow(21, w / 130);
    for (let m = 0; m < h; m++) { wide.row(m / 420); for (let x = 0; x < w; x++) a[m * w + x] = m * k[x] + 5.2 * wide.at(x / 130); }
    return a;
  }

  /** 鬆開以後第 t 秒。掛著的時候很暗: 前 0.3 秒分五格亮起來, 才不會閃一下。
   *  back = 鬆開的那一刻後面的燈透過來多少: 光圈留在原地 (是光, 不跟著布往下掉), 布亮起來的那五格裡一格一格併進去, 影子跟著淡掉 */
  drop(t: number, back = 0) {
    this.ready(); const { w, h, fold, px } = this, phase = this.phase!, shadow = this.shadow, glow = shadow ? STEPS * .40 * back * (1 - Math.min(5, Math.floor(t / .06)) / 5) : 0, s = fall(t), land = t - LAND, flat = land <= 0 ? 1 : Math.max(.16, 1 - land / SETTLE * .84), gone = clamp((land - SETTLE) / CLEAR, 0, 1);
    const edge = w * (1 - gone * gone * (3 - 2 * gone)), slow = 1 - Math.min(1, s * 5), am = Math.min(1, s * 2.4), pile = Math.min(1, Math.max(0, s - .06) * 1.25), move = t * 4.2, last = h + MORE - 1, bright = STEPS * (.2 + .16 * Math.min(5, Math.floor(t / .06))); px.fill(0);
    const put = (i: number, v: number, dot: number) => { const q = (v * bright + (glow && glow * shadow![i]) + dot + .5) | 0; px[i] = COLORS[q < 0 ? 0 : q > STEPS ? STEPS : q]; };
    for (let x = 0; x < edge; x++) {
      const e = Math.min(x, w - 1 - x), u = (x + 26) % 52 - 26;
      // 上緣: 兩邊慢一點, 中間飄; 剛鬆開的時候吊點之間還垂著
      const top = Math.round(s * h + slow * 2 * (1 - (u / 26) ** 2) + (1 - slow) * (2.6 * Math.sin(x / 47 + t * 7) + 2.2 * Math.sin(x / 19 - t * 9 + 2) + 5 * (noise(x / 64, t * 2.4, 5) - .5)) - 26 * Math.min(1, s * 4) * (1 - s) * Math.exp(-e / 22));
      // 落到地上的布: 一堆一堆的, 越落越高, 落完再攤平
      const heap = h - Math.max(0, Math.round(flat * pile * (19 + 9 * Math.sin(x / 61 + .7) + 6 * Math.sin(x / 23 + t * 1.5) + 8 * (noise(x / 37, 3 + t * .8, 9) - .5))) + (pile > 0 ? 2 : 0));
      const base = .52 + .10 * (1 - Math.abs(x / w - .5) * 2) - .10 * Math.exp(-e / 14), grow = am * .075 / (h - top), y0 = Math.max(0, top), low = Math.max(y0, heap), dots = DITHER.subarray(x & 3);
      // 還在空中: 布整片往下, 橫的摺痕往上跑 (空氣把它撐起來); 上緣最亮, 快碰到地的地方暗一點
      for (let y = y0, m = y0 - top, i = y0 * w + x, j = Math.min(m, last) * w + x; y < low; y++, m++, i += w) {
        const v = base + .19 * fold[j] + (am * .045 + grow * m) * SIN[((phase[j] - move) * WAVE) & (WAVES - 1)], near = heap - y;
        put(i, m > 4 && near > 21 ? v : v + (m > 4 ? 0 : m === 0 ? .30 : m === 1 ? .16 : .05) - (near < 22 ? .10 * (1 - near / 22) : 0), dots[(y & 3) << 2]); if (m < last) j += w;
      }
      const wide = 1 / (9 + 4 * noise(x / 50, 1, 13));
      for (let y = Math.max(low, heap); y < h; y++) {
        const d = y - heap, a = (x + 9 * Math.sin(y / 5 + x / 31)) * wide; put(y * w + x, .60 + .20 * Math.sin(a) + .10 * Math.sin(a * .43 + d / 4) - .30 * Math.min(1, d / 26) + (d === 0 ? .24 : d === 1 ? .10 : 0), dots[(y & 3) << 2]);
      }
    }
    this.g.putImageData(this.im, 0, 0);
  }
}
