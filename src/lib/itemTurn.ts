/**
 * 房間裡的小物轉四分之一圈 (布置才載)。中間每一張都用一格一格的資料即時畫, 一般的畫布就夠; 停著的時候用原本的圖。
 * 資料一件一份: public/gacha/room/turn/<id>-<視角>.json (build_room.py --spin)。布置一打開就載房間裡有的那幾件, 收納箱裡的拿出來才載。
 * 座標: 沒轉的樣子, 一公分兩格; 轉 a = 繞佔位的中心。斜角: 橫 x - y, 直 (x + y) / 2 - z; 正面: 橫 x, 直 .4 y - z。
 */
import { canvas, type Pic } from './stage';

type View = 'iso' | 'front';
/** has: 低四位是哪幾個方向有這一格, 高四位是停著的時候哪幾個方向看得到; ix: 四個方向各是什麼顏色; 前 cast 格才有影子 (弦、火花沒有); s: 畫幾倍細 */
interface Cells { n: number; cast: number; shape: number[]; mid: number[]; pal: number[]; wide: boolean; x: Uint16Array; y: Uint16Array; z: Uint16Array; has: Uint8Array; ix: (Uint8Array | Uint16Array)[]; s: number; late: number }
/** 轉到一半的樣子 (StorageRoom.between)。從第 from 面到第 to 面 (0–3, 差一面), 轉了 t (0–1), 離地 up 公分; at: 佔位的中心落在像素的零點幾
 *  回傳的圖和影子, ax、ay 都對到佔位的中心; null = 還沒載到 */
export type Between = (q: { id: string; view: View; from: number; to: number; t: number; up: number; at: number[] }) => Pic & { shadow: Pic } | null;

const SUN = { iso: [-1, 1, 1.685, 2.5], front: [-1, .75, 1.5, 2] };   // 往光的方向 (公分), 一公分幾個像素高
// 停著的圖一格對一個整數像素, 這裡是連續的: 差的零點幾格補回來 (身體 x y, 影子 x y); grow: 影子的點往哪補才沒有縫
const SEAT = { iso: [0, .25, -.5, .5], front: [0, .8, 0, .5], grow: { iso: [[0, 0], [1, 0]], front: [[0, 0]] } };
const SLOW = 14, MANY = 1e5;   // 好幾張都超過這麼多毫秒, 這一件改畫兩倍細; 格子特別多的一開始就是, 而且只畫停著的時候看得到的

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v)), ease = (a: number, b: number, t: number) => { const q = clamp((t - a) / (b - a), 0, 1); return q * q * (3 - 2 * q); };
/** 像用手轉: 提起來一點, 轉過去, 放下。u = 0–1, h: 這件多高 */
export const swing = (u: number, h: number) => ({ t: ease(.1, .9, u), up: Math.min(2.5, h * .2) * Math.sin(Math.PI * clamp(u, 0, 1)) ** .8 });
/** 離地 up 公分, 影子在地上移幾個像素 */
export const drift = (view: View, up: number) => { const [lx, ly, lz] = SUN[view], x = -lx / lz * 2 * up, y = -ly / lz * 2 * up; return view === 'iso' ? [x - y, (x + y) / 2] : [x, .4 * y]; };
export const rise = (view: View, up: number) => up * SUN[view][3];

/* ---------- 資料 ---------- */
const store = new Map<string, Cells | null>(), line: [string, string][] = [], miss = (e: unknown) => console.info('轉的時候直接換面:', e); let files: Promise<Record<string, string>> | null = null, busy = 0;   // null: 在載
async function open(key: string, v: string): Promise<Cells> {
  const r = await fetch(`/gacha/room/turn/${key}.json?v=${v}`, { priority: 'low' } as RequestInit); if (!r.ok) throw new Error(`${key} ${r.status}`);
  const bytes = Uint8Array.from(atob((await r.json()).gz), c => c.charCodeAt(0)), b = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const len = new DataView(b.buffer).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + len))); let at = 4 + len;
  const u8 = () => b.subarray(at, at += h.n), u16 = () => new Uint16Array(b.slice(at, at += h.n * 2).buffer), [x, y, z] = [u16(), u16(), u16()];
  const has = u8(), ix = [0, 1, 2, 3].map(() => h.wide ? u16() : u8()); return { ...h, x, y, z, has, ix, s: h.n > MANY ? 2 : 3, late: 0 };
}
/** 先載好這幾件, 一次四件。房間每畫一次就問一次, 載過的、在載的跳過。載不到的先直接換面, 三秒後再試 */
export function warm(ids: string[], view: View) {
  const lack = ids.map(id => `${id}-${view}`).filter(k => !store.has(k)); if (!lack.length || typeof DecompressionStream !== 'function') return;
  const later = (keys: string[], e: unknown) => { miss(e); setTimeout(() => keys.forEach(k => store.delete(k)), 3000); };
  const next = async (): Promise<void> => { const k = line.shift(); if (!k) return; await open(...k).then(c => { store.set(k[0], c); }, e => later([k[0]], e)); return next(); };
  lack.forEach(k => store.set(k, null));
  files ??= fetch('/gacha/room/turn/turn.json').then(r => r.ok ? r.json() : Promise.reject(new Error(`turn.json ${r.status}`))).catch(e => { files = null; throw e; });
  files.then(all => { for (const k of lack) if (all[k]) line.push([k, all[k]]); for (; busy < 4 && line.length; busy++) void next().finally(() => { busy--; }); }, e => later(lack, e));
}
export const ready = (id: string, view: View) => !!store.get(`${id}-${view}`);

/* ---------- 畫 ---------- */
let near = new Float32Array(0), who = new Int32Array(0), soil = new Uint8Array(0);   // 一直用同一塊, 不用每張重新要
export const between: Between = ({ id, view, ...q }) => { const v = store.get(`${id}-${view}`); if (!v) return null; const from = performance.now(), p = pose(v, view, q); if (performance.now() - from > SLOW && ++v.late > 3) v.s = 2; return p; };

function pose(v: Cells, view: View, { from: k0, to: k1, t, up, at: [fx, fy] }: { from: number; to: number; t: number; up: number; at: number[] }) {
  const S = v.s, iso = view === 'iso', [bx, by, cx, cy] = SEAT[view] as number[], a = (k0 + ((k1 - k0 + 4) % 4 === 3 ? -t : t)) * Math.PI / 2, c = Math.cos(a), s = Math.sin(a), [lx, ly, lz, tall] = SUN[view], [mx, my] = v.mid, lift = up * tall;
  const ux = iso ? [c - s, (c + s) / 2] : [c, .4 * s], uy = iso ? [-s - c, (c - s) / 2] : [-s, .4 * c], hw = (Math.abs(ux[0]) + Math.abs(uy[0])) / 2, hh = (Math.abs(ux[1]) + Math.abs(uy[1]) + 1) / 2;   // 沿 x、y 走一格在畫面上走多少; 一格方塊的半寬、半高
  const far = Math.hypot(mx, my), R = Math.ceil(far * (iso ? 1.42 : 1)) + 3, D = Math.ceil(far * (iso ? .71 : .4)) + 3, H = v.shape[2] + Math.ceil(lift) + D, W = 2 * R, T = H + D, w = W * S, size = w * T * S;
  if (near.length < size) { near = new Float32Array(size); who = new Int32Array(size); }
  near.fill(-1e9, 0, size); who.fill(-1, 0, size);
  // 一格方塊蓋住哪幾個小點: 六角形。rim: 取整數漏掉的那一欄, 旁邊的方塊補; 比自己遠一格半才算, 蓋不到同一面的鄰居
  const stamp: number[] = [], rim: number[] = [], e = iso ? [c + s, c - s, 1] : [s, c, .4], det = ux[0] * uy[1] - ux[1] * uy[0];
  const inside = (px: number, py: number) => { let lo = -1e9, hi = 1e9; [(px * uy[1] - py * uy[0]) / det, (ux[0] * py - ux[1] * px) / det, 0].forEach((o, n) => { const g = e[n]; if (Math.abs(g) < 1e-6) { if (Math.abs(o) > .5) hi = -1e9; return; } const p = (-.5 - o) / g, q = (.5 - o) / g; lo = Math.max(lo, Math.min(p, q)); hi = Math.min(hi, Math.max(p, q)); }); return lo <= hi; };
  for (let j = Math.floor(-hh * S); j <= hh * S; j++) for (let i = Math.floor(-hw * S) - 1; i <= hw * S + 1; i++) { const px = (i + .5) / S, py = (j + .5) / S; if (inside(px, py)) stamp.push(j * w + i); else if (inside(px - .5 / S, py) || inside(px + .5 / S, py)) rim.push(j * w + i); }
  const PAD = Math.ceil((v.shape[2] / tall + up) * 2 * Math.abs(lx / lz) * (iso ? 2 : 1)) + 8, SW = W + 2 * PAD, SH = T + 64, sx = -lx / lz, sy = -ly / lz, bit = 1 << (t < .5 ? k0 : k1), seen = v.n > MANY ? 16 << k0 | 16 << k1 : 255, grow = SEAT.grow[view];
  if (soil.length < SW * SH) soil = new Uint8Array(SW * SH); else soil.fill(0, 0, SW * SH);
  let x0 = SW, x1 = -1, y0 = SH, y1 = -1; const nx = stamp.length, nr = rim.length;
  for (let n = 0; n < v.n; n++) {
    if (!(v.has[n] & bit)) continue;
    const x = v.x[n] + .5 - mx, y = v.y[n] + .5 - my, X = x * c - y * s, Y = x * s + y * c, z = v.z[n];
    if (v.has[n] & seen) {
      const dep = iso ? X + Y + z : Y + .4 * z, at = Math.round(((iso ? (X + Y) / 2 : .4 * Y) + H - z - .5 - lift + by + fy) * S) * w + Math.round(((iso ? X - Y : X) + R + bx + fx) * S);
      for (let m = 0; m < nx; m++) { const q = at + stamp[m]; if (q >= 0 && q < size && dep > near[q]) { near[q] = dep; who[q] = n; } }
      for (let m = 0; m < nr; m++) { const q = at + rim[m]; if (q >= 0 && q < size && dep - 1.5 > near[q]) { near[q] = dep - 1.5; who[q] = n; } }
    }
    if (n >= v.cast) continue;
    const q = (z / tall + up) * 2, gx = X + sx * q, gy = Y + sy * q, u = Math.floor((iso ? gx - gy : gx) + R + PAD + cx + fx), r = Math.floor((iso ? (gx + gy) / 2 : .4 * gy) + H + cy + fy);   // 沿著光走到地上
    for (const [i, j] of grow) { const f = u + i, o = r + j; if (f < 0 || o < 0 || f >= SW || o >= SH) continue; soil[o * SW + f] = 1; if (f < x0) x0 = f; if (f > x1) x1 = f; if (o < y0) y0 = o; if (o > y1) y1 = o; }
  }
  const g = canvas(W, T), im = g.createImageData(W, T), A = v.ix[k0], B = v.ix[k1], mix = ease(0, 1, t), P = v.pal, half = S * S / 2;
  for (let j = 0; j < T; j++) for (let i = 0; i < W; i++) {
    let r = 0, e = 0, b = 0, m = 0;
    for (let q = 0; q < S; q++) for (let o = (j * S + q) * w + i * S, end = o + S; o < end; o++) {
      const n = who[o]; if (n < 0) continue;
      const h = v.has[n], a = h >> (k0 + 4) & 1, z = h >> (k1 + 4) & 1, p = P[z && !a ? B[n] : A[n]], d = P[a && !z ? A[n] : B[n]];   // 只有一面看得到的格子用那一面的顏色
      r += (p >> 16) * (1 - mix) + (d >> 16) * mix; e += (p >> 8 & 255) * (1 - mix) + (d >> 8 & 255) * mix; b += (p & 255) * (1 - mix) + (d & 255) * mix; m++;
    }
    if (m <= half) continue; const o = (j * W + i) * 4; im.data[o] = r / m; im.data[o + 1] = e / m; im.data[o + 2] = b / m; im.data[o + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  const sw = Math.max(1, x1 - x0 + 1), sh = Math.max(1, y1 - y0 + 1), dark = canvas(sw, sh), fill = dark.createImageData(sw, sh), on = (u: number, r: number) => u >= x0 && u <= x1 && r >= y0 && r <= y1 && soil[r * SW + u];
  for (let r = y0; r <= y1; r++) for (let u = x0; u <= x1; u++) if (soil[r * SW + u] || (on(u - 1, r) && on(u + 1, r)) || (on(u, r - 1) && on(u, r + 1))) fill.data[((r - y0) * sw + u - x0) * 4 + 3] = 255;   // 一格的洞補起來
  dark.putImageData(fill, 0, 0);
  return { im: g.canvas, sx: 0, sy: 0, w: W, h: T, ax: R, ay: H, shadow: { im: dark.canvas, sx: 0, sy: 0, w: sw, h: sh, ax: R + PAD - x0, ay: H - y0 } };
}
