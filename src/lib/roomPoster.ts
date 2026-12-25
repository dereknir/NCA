/**
 * 首頁牆上的畫 (今日の一曲的封面) — 每張封面白天、夜裡各一張 132×132 的像素畫, 一點就是房間圖上的一格。
 *   畫好的放在 public/img/room/posters/<封面檔名>-{d,n}.webp (原檔不進 repo)。
 *   還沒畫的 (剛湊齊的歌) 建站時由 src/pages/img/room/posters/[file].ts 照這裡的算法先打底, 牆上不會空著;
 *   scripts/check_sync.py 會提醒哪幾張還沒畫。
 * 打底: 封面縮到一格 4×4 點, 抹平顆粒 (邊緣留著), 收成 26 個顏色, 每一格取佔最多的那個, 太小的色塊併進旁邊。
 * 顏色: 白天是印在紙上的顏色 (最亮是紙 PAPER, 最黑是墨 INK), 夜裡是白天的乘上房間夜裡的光 (NIGHT), 都在線性的 RGB 裡算。
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const N = 132, Q = 4, W = N * Q, K = 26, CHROMA = 1.4, MIN = 3;
const PAPER = [.893, .885, .872], INK = [.0046, .0044, .0062], NIGHT = [.36, .335, .46];
const DIR = 'img/room/posters';

/** /covers/nishina/x.jpg → x */
const nameOf = (cover: string) => path.basename(cover).replace(/\.\w+$/, '');
/** 牆上那張的網址, 不含最後的 -d.webp / -n.webp */
export const posterAt = (cover?: string | null) => cover ? `/${DIR}/${nameOf(cover)}` : null;
/** 已經畫好、放在 public/ 底下的 */
export const isPainted = (cover: string) => ['d', 'n'].every(t => existsSync(path.join(process.cwd(), 'public', DIR, `${nameOf(cover)}-${t}.webp`)));

const lin = (v: number) => v > .04045 ? ((v + .055) / 1.055) ** 2.4 : v / 12.92;
const srgb = (l: number) => { const v = Math.min(1, Math.max(0, l)); return v > .0031308 ? 1.055 * v ** (1 / 2.4) - .055 : v * 12.92; };
function oklab(r: number, g: number, b: number) {
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s];
}
function unoklab(L: number, a: number, b: number) {
  const l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s];
}

/** 抹平顆粒: 只跟顏色相近的鄰居平均 */
function smooth(v: Float64Array) {
  const out = new Float64Array(v.length), R = 3, S = 2 * .05 * .05;
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3; let a = 0, b = 0, c = 0, sum = 0;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      if (dx * dx + dy * dy > R * R) continue;
      const j = (Math.min(W - 1, Math.max(0, y + dy)) * W + Math.min(W - 1, Math.max(0, x + dx))) * 3;
      const g = Math.exp(-((v[j] - v[i]) ** 2 + (v[j + 1] - v[i + 1]) ** 2 + (v[j + 2] - v[i + 2]) ** 2) / S);
      a += v[j] * g; b += v[j + 1] * g; c += v[j + 2] * g; sum += g;
    }
    out[i] = a / sum; out[i + 1] = b / sum; out[i + 2] = c / sum;
  }
  return out;
}

const near = (c: number[][], a: number, b: number, d: number) => {
  let best = 0, min = Infinity;
  c.forEach((q, n) => { const e = (a - q[0]) ** 2 + (b - q[1]) ** 2 + (d - q[2]) ** 2; if (e < min) { min = e; best = n; } });
  return [best, min];
};
/** 收成 K 個顏色 (k-means; 亂數用固定的種子, 同一張封面每次建站都一樣) */
function palette(v: Float64Array) {
  let seed = 247; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pts = Array.from({ length: 8000 }, () => { const i = Math.floor(rnd() * W * W) * 3; return [v[i], v[i + 1] * CHROMA, v[i + 2] * CHROMA]; });
  let c = [pts[0]];
  while (c.length < K) {
    const d = pts.map(p => near(c, p[0], p[1], p[2])[1]); let t = rnd() * d.reduce((a, b) => a + b, 0);
    c.push(pts[Math.max(0, d.findIndex(x => (t -= x) <= 0))]);
  }
  for (let n = 0; n < 20; n++) {
    const sum = c.map(() => [0, 0, 0, 0]);
    for (const p of pts) { const s = sum[near(c, p[0], p[1], p[2])[0]]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++; }
    c = c.map((q, i) => sum[i][3] ? sum[i].slice(0, 3).map(x => x / sum[i][3]) : q);
  }
  return c;
}

/** 比 MIN 格小的色塊併進周圍最多的那個顏色 */
function tidy(idx: Uint8Array) {
  for (let round = 0; round < 3; round++) {
    const seen = new Uint8Array(N * N); let hit = false;
    for (let i = 0; i < N * N; i++) {
      if (seen[i]) continue;
      const blob = [i], ring: number[] = []; seen[i] = 1;
      for (let k = 0; k < blob.length; k++) {
        const x = blob[k] % N, y = Math.floor(blob[k] / N);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const a = x + dx, b = y + dy, j = b * N + a;
          if (a < 0 || b < 0 || a >= N || b >= N) continue;
          if (idx[j] !== idx[i]) ring.push(idx[j]); else if (!seen[j]) { seen[j] = 1; blob.push(j); }
        }
      }
      if (blob.length >= MIN || !ring.length) continue;
      const votes = new Map<number, number>(); ring.forEach(q => votes.set(q, (votes.get(q) ?? 0) + 1));
      const to = [...votes].sort((a, b) => b[1] - a[1])[0][0]; blob.forEach(j => { idx[j] = to; }); hit = true;
    }
    if (!hit) break;
  }
}

/** 打底: 封面的檔案 → 白天、夜裡兩張 WebP */
export async function posterBase(file: string) {
  const raw = await sharp(file).resize(W, W, { fit: 'cover' }).removeAlpha().toColourspace('srgb').raw().toBuffer();
  let v = new Float64Array(W * W * 3);
  for (let i = 0; i < v.length; i += 3) v.set(oklab(lin(raw[i] / 255), lin(raw[i + 1] / 255), lin(raw[i + 2] / 255)), i);
  v = smooth(smooth(v));
  const c = palette(v), idx = new Uint8Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const votes = new Array(K).fill(0);
    for (let j = 0; j < Q; j++) for (let k = 0; k < Q; k++) { const i = ((y * Q + j) * W + x * Q + k) * 3; votes[near(c, v[i], v[i + 1] * CHROMA, v[i + 2] * CHROMA)[0]]++; }
    idx[y * N + x] = votes.indexOf(Math.max(...votes));
  }
  tidy(idx);
  const day = c.map(q => unoklab(q[0], q[1] / CHROMA, q[2] / CHROMA).map((l, i) => INK[i] + Math.min(1, Math.max(0, l)) * (PAPER[i] - INK[i])));
  const webp = (cols: number[][]) => {
    const px = Buffer.alloc(N * N * 3), rgb = cols.map(q => q.map(l => Math.round(srgb(l) * 255)));
    idx.forEach((n, i) => px.set(rgb[n], i * 3));
    return sharp(px, { raw: { width: N, height: N, channels: 3 } }).webp({ lossless: true }).toBuffer();
  };
  return { d: await webp(day), n: await webp(day.map(q => q.map((l, i) => l * NIGHT[i]))) };
}
