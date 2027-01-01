/**
 * og-lib.mjs — OG 分享圖共用畫法 (og-default.mjs / og-pages.mjs / og-events.mjs 共用)
 * 基底 240×126, 放大 ×5 = 1200×630; 星星和貼上去的圖 (星球、機台) 細一點, 一格是輸出的 2 點。字用 fusion-pixel 12px (ガチャ標題用 10px ×2), 字緣二值化保持像素感。
 * 字型讀 fonts_src/ (gitignored) — 先跑 scripts/build_pixel_fonts.py 會自動下載。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';
import { loadDefaultJapaneseParser } from 'budoux';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const W = 240, H = 126, SCALE = 5, FINE = 2;
export const P = { bg: [10, 10, 21], deep: [30, 42, 74], accent: [61, 99, 255], dim: [139, 152, 184],
                   light: [158, 180, 255], text: [242, 244, 250], gold: [232, 201, 74] };

const fontFile = n => path.join(ROOT, 'fonts_src', n);
export const fonts = [
  { name: 'JP12', data: readFileSync(fontFile('fusion-pixel-12px-proportional-ja.ttf')), weight: 400, style: 'normal' },
  { name: 'TC12', data: readFileSync(fontFile('fusion-pixel-12px-proportional-zh_hant.ttf')), weight: 400, style: 'normal' },
  // 放最後: 其他字型缺字時的備援順序不變
  { name: 'JP10', data: readFileSync(fontFile('fusion-pixel-10px-proportional-ja.ttf')), weight: 400, style: 'normal' },
  { name: 'JP8', data: readFileSync(fontFile('fusion-pixel-8px-proportional-ja.ttf')), weight: 400, style: 'normal' },
  { name: 'TC10', data: readFileSync(fontFile('fusion-pixel-10px-proportional-zh_hant.ttf')), weight: 400, style: 'normal' },
];
// satori 已經把字轉成路徑, 不用讓 resvg 每次去讀系統字型 (一次要三四百毫秒)
const NO_FONTS = { font: { loadSystemFonts: false } };
/** 字串在某字型某大小下的實際寬 (px): satori 畫一次, 找最右邊不透明的像素。排版前用來決定字級 / 斷行 */
export async function measure(str, size, fam = 'JP12') {
  const MW = 1200, MH = size * 2;
  const svg = await satori(h('div', { width: MW + 'px', height: MH + 'px', fontSize: size + 'px', fontFamily: fam, color: '#fff' }, str),
    { width: MW, height: MH, fonts });
  const { data, info } = await sharp(Buffer.from(new Resvg(svg, NO_FONTS).render().asPng())).ensureAlpha().raw()
    .toBuffer({ resolveWithObject: true });
  let right = 0;
  for (let y = 0; y < info.height; y++) for (let x = info.width - 1; x > right; x--)
    if (data[(y * info.width + x) * 4 + 3] >= 128) { right = x; break; }
  return right + 1;
}
const jaParser = loadDefaultJapaneseParser();
// 不放在行首的字: 小寫假名、長音、收尾的標點
const NO_START = /^[ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮー々、。，．！？・…～」』）]/u;
/**
 * 斷成兩行, 每行都放得進 maxW, 放不進就回傳 null。
 * 有空格的在空格斷; 沒有空格的日文先找詞組的邊界 (budoux), 找不到合適的才在字中間斷。兩行盡量一樣長, 差不多時短的在上。
 */
export async function twoRows(str, size, fam, maxW) {
  const cs = [...str], spaces = cs.flatMap((c, i) => c === ' ' ? [i] : []);
  const phrase = new Set();
  let n = 0;
  for (const p of jaParser.parse(str)) phrase.add(n += [...p].length);
  const cuts = spaces.length ? spaces : cs.map((_, i) => i).filter(i => i > 0 && !NO_START.test(cs[i]));
  let best = null;
  for (const i of cuts) {
    const rows = [cs.slice(0, i).join('').trim(), cs.slice(i).join('').trim()];
    const [a, b] = [await measure(rows[0], size, fam), await measure(rows[1], size, fam)];
    if (a > maxW || b > maxW) continue;
    const cost = Math.abs(a - b) + (spaces.length || phrase.has(i) ? 0 : size * 4) + (a > b ? size / 4 : 0);
    if (!best || cost < best.cost) best = { cost, rows };
  }
  return best?.rows ?? null;
}

/** 底色、框和星星。星星到 compose 才畫: 畫過別的東西 (px、rect) 的格子就沒有星星, 要清掉星星就用底色塗一塊 */
export function baseBuffer(seed, frame = P.accent) {
  const buf = Object.assign(new Uint8Array(W * H * 3), { used: new Uint8Array(W * H), stars: [], art: [] });
  const px = (x, y, c) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 3; buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf.used[y * W + x] = 1; };
  const rect = (x, y, w, h, c) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) px(i, j, c); };
  rect(0, 0, W, H, P.bg);
  buf.used.fill(0);
  let s = seed;
  const rnd = () => { s = (s * 1103515245 + 12345) >>> 0; return s / 4294967296; };
  for (let i = 0; i < 130; i++) {
    buf.stars.push([(rnd() * W) | 0, (rnd() * H) | 0, rnd()]);
  }
  const fr = (x, y, w, h, c, t) => { rect(x, y, w, t, c); rect(x, y + h - t, w, t, c); rect(x, y, t, h, c); rect(x + w - t, y, t, h, c); };
  fr(2, 2, W - 4, H - 4, frame, 2);
  rect(2, H - 5, W - 4, 3, frame);
  return { buf, px, rect };
}

/** 細的圖, 左上角對齊 (x, y) 那一格; 只畫在框內, 星星離它兩格以上 */
export async function addArt(buf, file, x, y) {
  const { data, info } = await sharp(path.resolve(ROOT, file)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  buf.art.push({ data, w: info.width, h: info.height, x: x * SCALE, y: y * SCALE });
}

// 星星跟網站天上的是同一套 (public/js/stars.js): 一顆星寫成幾組四個數字, 往右幾格、往下幾格、多亮、多白 (0 到 9), 上下左右和斜的都對稱
const STARS = '0091 00941020 009910411110 0099107411412020 009910981174205121303010 00991099119820852162223030403130321040205010 009910991199209921862252307431513230331040514130422043105040512052106030611070208010'.split(' ').map(k => k.match(/..../g).map(n => [...n].map(Number)));
const HUES = [[140, 161, 255], [226, 232, 255], [255, 197, 143], [255, 156, 99]];
/** 第 n 顆星的樣子: 位置照舊, 大小和顏色從 r 算。碰到別的東西 (busy) 的整顆不畫 */
function star(put, busy, [x, y, r], n) {
  const q = (r * 7919 + n * .618) % 1, k = [.5, .76, .9, .965, .99, .997].filter(t => r > t).length, far = [0, 1, 1, 2, 3, 5, 8][k];
  const hue = HUES[[.55, .8, .93].filter(t => q > t).length], light = k ? 1 : .5 + .25 * Math.floor(q * 97 % 3), cx = Math.round(x * SCALE / FINE), cy = Math.round(y * SCALE / FINE);
  for (let v = cy - far; v <= cy + far; v++) for (let u = cx - far; u <= cx + far; u++) if (busy(u * FINE, v * FINE) || busy(u * FINE + FINE - 1, v * FINE + FINE - 1)) return;
  for (const [a, b, v, w] of STARS[k]) {
    const c = hue.map((m, i) => { const top = m + (255 - m) * w / 9; return Math.round(P.bg[i] + (top - P.bg[i]) * Math.round(v / 9 * light * 8) / 8); });
    for (const [p, q] of [[a, b], [b, a]]) for (const i of [p, -p]) for (const j of [q, -q]) put((cx + i) * FINE, (cy + j) * FINE, FINE, c);
  }
}

export const h = (type, style, ...children) => ({
  type, props: { style: { display: 'flex', ...style }, children: children.length === 1 ? children[0] : children } });
export const t = (str, x, y, size, fam, c) =>
  h('div', { position: 'absolute', left: x + 'px', top: y + 'px', fontSize: size + 'px',
             fontFamily: fam, color: `rgb(${c[0]},${c[1]},${c[2]})` }, str);

/** 文字層 240×126 raw RGBA (alpha 只有 0 / 255); compose 用, 也拿來找字實際的筆畫在哪 */
export async function textLayer(texts) {
  const svg = await satori(
    h('div', { width: W + 'px', height: H + 'px', position: 'relative', fontFamily: 'JP12' }, ...texts),
    { width: W, height: H, fonts });
  const raw = new Resvg(svg, { ...NO_FONTS, fitTo: { mode: 'width', value: W } }).render().asPng();
  const ti = await sharp(Buffer.from(raw)).ensureAlpha().raw().toBuffer();
  for (let i = 3; i < ti.length; i += 4) ti[i] = ti[i] >= 128 ? 255 : 0;   // 字緣二值化, 保持像素感
  return ti;
}

/** 背景 buffer (底、框、星星、細的圖) + 文字 → 1200×630 PNG buffer */
export async function compose(buf, texts, { palette = true } = {}) {
  const OW = W * SCALE, OH = H * SCALE, out = Buffer.alloc(OW * OH * 3), ti = await textLayer(texts), near = Uint8Array.from(buf.used);
  const put = (x, y, n, c) => { for (let j = Math.max(0, y); j < Math.min(OH, y + n); j++) for (let i = Math.max(0, x); i < Math.min(OW, x + n); i++) out.set(c, (j * OW + i) * 3); };
  const keep = (x, y) => { for (let j = Math.max(0, y - 2); j <= Math.min(H - 1, y + 2); j++) near.fill(1, j * W + Math.max(0, x - 2), j * W + Math.min(W - 1, x + 2) + 1); };   // 周圍兩格不放星星
  const inFrame = (x, y) => x >= 4 * SCALE && x < (W - 4) * SCALE && y >= 4 * SCALE && y < (H - 5) * SCALE;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { put(x * SCALE, y * SCALE, SCALE, buf.subarray((y * W + x) * 3, (y * W + x) * 3 + 3)); if (ti[(y * W + x) * 4 + 3]) keep(x, y); }
  const dots = ({ data, w, h, x, y }, f) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = (j * w + i) * 4; if (data[k + 3] >= 128) f(x + i * FINE, y + j * FINE, data.subarray(k, k + 3)); } };
  for (const a of buf.art) dots(a, (x, y) => keep(Math.floor(x / SCALE), Math.floor(y / SCALE)));
  const busy = (x, y) => x < 0 || y < 0 || x >= OW || y >= OH || near[Math.floor(y / SCALE) * W + Math.floor(x / SCALE)];
  buf.stars.forEach((s, n) => star(put, busy, s, n));
  for (const a of buf.art) dots(a, (x, y, c) => { for (let j = 0; j < FINE; j++) for (let i = 0; i < FINE; i++) if (inFrame(x + i, y + j)) put(x + i, y + j, 1, c); });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = (y * W + x) * 4; if (ti[k + 3]) put(x * SCALE, y * SCALE, SCALE, ti.subarray(k, k + 3)); }
  return sharp(out, { raw: { width: OW, height: OH, channels: 3 } }).png({ palette }).toBuffer();
}
