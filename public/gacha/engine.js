/**
 * gacha/engine.js — 像素引擎瀏覽器版(自 src/pixelArt.ts + renderPixel.ts 忠實移植)
 * 純 JS、零依賴、無 DOM。卡框 / 圖標是畫好的 sprite (art/gacha/*.aseprite → public/gacha/art/*.png),
 * 由頁面載入後把 ImageData 傳進 composeCard; 這裡只做換色跟疊圖。
 * (node 版 src/pixelArt.ts 跟 scripts/test-parity.ts 在改成にしな專站時已經移除, 不用再同步)
 */
export const W = 168, H = 126, SCALE = 5;
export const MARGIN = 12;
const contentW = () => W - MARGIN * 2;

/* ---------- 色盤 ---------- */
export const hex2rgb = h => {
  const v = h.replace('#', '');
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
};
const mix = (a, b, t) => [0, 1, 2].map(i => Math.round(a[i] * (1 - t) + b[i] * t));
export function makePalette(accentHex) {
  const bg = [12, 18, 32], white = [242, 244, 250];
  const accent = hex2rgb(accentHex);
  return {
    bg, bgSoft: mix(bg, accent, 0.10), accent,
    accentDim: mix(accent, bg, 0.45), accentDeep: mix(accent, bg, 0.72),
    light: mix(accent, white, 0.55), text: white, dim: [139, 152, 184], gold: [232, 201, 74],
  };
}

/* ---------- RNG(mulberry32,與 node 版一致) ---------- */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- 畫布 ---------- */
export class Buf {
  constructor() { this.data = new Uint8Array(W * H * 3); }
  set(x, y, c) {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 3;
    this.data[i] = c[0]; this.data[i + 1] = c[1]; this.data[i + 2] = c[2];
  }
  rect(x, y, w, h, c) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, c);
  }
  frameRect(x, y, w, h, c, t = 1) {
    this.rect(x, y, w, t, c); this.rect(x, y + h - t, w, t, c);
    this.rect(x, y, t, h, c); this.rect(x + w - t, y, t, h, c);
  }
}

/* ---------- 抖色 / 星空 / 圖標 / 邊框(與 node 版逐行一致) ---------- */
const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
export function ditherField(b, p, zones, dir, strength) {
  const inZ = (x, y) => zones.some(z => x >= z.x - 2 && x < z.x + z.w + 2 && y >= z.y - 2 && y < z.y + z.h + 2);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (zones.length && inZ(x, y)) continue;
    let t = dir === 'right' ? (x / W - 0.55) / 0.45
      : dir === 'bottom' ? (y / H - 0.55) / 0.45
      : ((x / W + y / H) / 2 - 0.5) / 0.5;
    t *= strength;
    if (t <= 0) continue;
    const th = BAYER[y % 4][x % 4] / 16;
    if (t > th + 0.55) b.set(x, y, p.accentDim);
    else if (t > th) b.set(x, y, p.accentDeep);
  }
}
export const STAR_EDGE = 8;   // 星星避開最外 8 格: 卡框佔外圈 7 格, 貼在框線上的星星像黏在框上的髒點
export function starfield(b, p, zones, r, count) {
  const inZ = (x, y) => zones.some(z => x >= z.x - 2 && x < z.x + z.w + 2 && y >= z.y - 2 && y < z.y + z.h + 2);
  const inside = (x0, y0, x1, y1) => x0 >= STAR_EDGE && y0 >= STAR_EDGE && x1 < W - STAR_EDGE && y1 < H - STAR_EDGE;
  for (let i = 0; i < count; i++) {
    const x = Math.floor(r() * W), y = Math.floor(r() * H);
    if (zones.length && inZ(x, y)) continue;
    const roll = r();   // 先抽再判斷邊界: 亂數消耗跟原本一樣, 其他星星的位置不變
    if (roll < 0.72) { if (inside(x, y, x, y)) b.set(x, y, roll < 0.4 ? p.dim : p.light); }
    else if (roll < 0.92) { if (inside(x, y, x + 1, y + 1)) b.rect(x, y, 2, 2, p.accentDim); }
    else if (inside(x - 1, y - 1, x + 1, y + 1)) {
      b.set(x, y, p.gold); b.set(x - 1, y, p.gold); b.set(x + 1, y, p.gold);
      b.set(x, y - 1, p.gold); b.set(x, y + 1, p.gold);
    }
  }
}
/* ---------- 圖標 (16×16 sprite, card-icons.png 的順序 = MOTIF_KEYS) ---------- */
export const MOTIF_KEYS = ['moon', 'star', 'drop', 'note', 'planet', 'fruit', 'heart', 'wave'];
export const ICON = 16;
export const motifSize = () => ({ w: ICON, h: ICON });
// sprite 的佔位色 → 這首歌的色槽; 其他顏色 (外框黑、金、葉子的綠、葉柄的棕、LIVE 的燈槽) 照原樣畫
export const SLOT = { '5ca8ff': 'accent', '3f63a8': 'accentDim', '22377a': 'accentDeep', '8fb0e0': 'light', '142050': 'bgSoft' };
// 卡框: card-frames.png 由左到右 7 格; N 卡照 variant.frameStyle 挑 N1~N3, LIVE 跟 LIVE2 輪播 (跑馬燈), 靜態的地方用 LIVE2
export const FRAME_KEYS = ['N1', 'N2', 'N3', 'R', 'SR', 'LIVE', 'LIVE2'];
export const frameKeyOf = (rarity, v) => rarity === 'N' ? `N${v.frameStyle + 1}` : rarity;
// 主色接近金色 (色相在金色 ±25 度內, 例: #ef9f27) 的歌: R 框會看起來像金框 (高一階), SR 的寶石會融進金框;
// 這兩款框的佔位色改用色盤裡往紅色挪一階的 #e2603a
const GOLD_HUE = 47, SHIFT_ACCENT = '#e2603a';
const hueOf = ([r, g, b]) => {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (!d) return null;
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};
export function framePalette(accentHex, key) {
  const h = hueOf(hex2rgb(accentHex));
  const goldish = h != null && Math.abs(((h - GOLD_HUE + 540) % 360) - 180) <= 25;
  return goldish && (key === 'R' || key === 'SR') ? makePalette(SHIFT_ACCENT) : makePalette(accentHex);
}
/** sprite 貼圖: sheet = {data, width} (RGBA), dst = {data, width, height} (RGBA)。alpha < 128 不畫; 佔位色換成 pal 的色槽 */
export function blit(dst, sheet, sx, sy, w, h, dx, dy, pal = null) {
  const sd = sheet.data, dd = dst.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = dx + x, Y = dy + y;
    if (X < 0 || Y < 0 || X >= dst.width || Y >= dst.height) continue;
    const s = ((sy + y) * sheet.width + sx + x) * 4;
    if (sd[s + 3] < 128) continue;
    let r = sd[s], g = sd[s + 1], b = sd[s + 2];
    if (pal) {
      const k = SLOT[((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')];
      if (k) [r, g, b] = pal[k];
    }
    const d = (Y * dst.width + X) * 4;
    dd[d] = r; dd[d + 1] = g; dd[d + 2] = b; dd[d + 3] = 255;
  }
}
export function scanlines(b) {
  for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3;
    b.data[i] = Math.max(0, b.data[i] - 6);
    b.data[i + 1] = Math.max(0, b.data[i + 1] - 6);
    b.data[i + 2] = Math.max(0, b.data[i + 2] - 5);
  }
}
export function snapToPalette(data, p) {
  const pal = [p.bg, p.bgSoft, p.accent, p.accentDim, p.accentDeep, p.light, p.text, p.dim, p.gold, [6, 12, 27]];
  for (let i = 0; i < data.length; i += 3) {
    let best = 0, bd = Infinity;
    for (let k = 0; k < pal.length; k++) {
      const d = (data[i] - pal[k][0]) ** 2 + (data[i + 1] - pal[k][1]) ** 2 + (data[i + 2] - pal[k][2]) ** 2;
      if (d < bd) { bd = d; best = k; }
    }
    data[i] = pal[best][0]; data[i + 1] = pal[best][1]; data[i + 2] = pal[best][2];
  }
}

/* ---------- 版面(與 node 版一致) ---------- */
const isFullWidth = ch => /[\u1100-\uFFE6]/.test(ch) && !/[\uFF61-\uFF9F]/.test(ch);
export const textWidth = (s, size) =>
  [...s].reduce((w, ch) => w + (isFullWidth(ch) ? size : size / 2), 0);
const TITLE_LADDER = [24, 20, 16, 12, 10, 8];
// m = 量字寬的方法 (預設用估算的 textWidth: 全形 = 字級, 半形 = 字級一半)。頁面傳實際量的進來: 這套字型的拉丁字比字級一半寬,
// 照估算挑字級的話「FRIDAY KIDS CHINA TOWN」會伸進卡框。實際量哪一級都放不下時退回估算, 不會出現字級 0
const fitSize = (text, ladder, maxW, m = textWidth) =>
  ladder.find(sz => m(text, sz) <= maxW) ?? ladder.find(sz => textWidth(text, sz) <= maxW) ?? 0;
export const famJP = { 24: 'JP12', 20: 'JP10', 16: 'JP8', 12: 'JP12', 10: 'JP10', 8: 'JP8' };
export const famTC = { 12: 'TC12', 10: 'TC10', 8: 'TC8' };

export function computeLayout(d, mJP = textWidth, mTC = textWidth) {   // mJP / mTC: (字串, 字級) → 寬, 日文 / 中文字型
  const cw = contentW();
  // 實際量字寬時, 一行可以寬到框內緣 (x 8..159 = 152 格; 文字那幾列 (y 28..118) 卡框都在這範圍外)。只用 144 的話
  // 「FRIDAY KIDS CHINA TOWN」(150) 會掉到 10px, 整首歌的歌詞跟著掉到 8px。估算模式 (node 對照用) 維持 144 不變
  const fw = mJP === textWidth && mTC === textWidth ? cw : W - 16;
  const titleSize = fitSize(d.titleJa, TITLE_LADDER, fw, mJP);
  const lyricCap = titleSize >= 16 ? 12 : titleSize === 12 ? 10 : 8;
  const lyricLadder = [12, 10, 8].filter(sz => sz <= lyricCap);
  const lyricSize = d.lyricJa ? fitSize(d.lyricJa, lyricLadder, fw, mJP) : lyricCap;
  const zhLadder = [12, 10, 8].filter(sz => sz <= (lyricSize || lyricCap));
  let zhSize = d.lyricZh ? fitSize(d.lyricZh, zhLadder, fw, mTC) : 0;
  const zhDropped = !!d.lyricZh && zhSize === 0;
  if (zhDropped) zhSize = 0;
  const TITLE_TOP = 32;
  const titleBottom = TITLE_TOP + titleSize;
  const blockH = (d.lyricJa ? lyricSize : 0) + (d.lyricJa && zhSize ? 5 : 0) + zhSize;
  const spaceTop = titleBottom + 6, spaceBottom = H - 12;
  const lyricTop = spaceTop + Math.max(0, Math.floor((spaceBottom - spaceTop - blockH) * 0.6));
  const zhTop = lyricTop + (d.lyricJa ? lyricSize + 5 : 0);
  const contentBottom = zhTop + zhSize;
  const fits = titleSize > 0 && (!d.lyricJa || lyricSize > 0) && contentBottom <= H - 10;
  const w = { title: titleSize ? mJP(d.titleJa, titleSize) : 0, ja: d.lyricJa && lyricSize ? mJP(d.lyricJa, lyricSize) : 0, zh: zhSize ? mTC(d.lyricZh, zhSize) : 0 };   // 圖標避讓用
  // 左緣照常 x=12 (跟其他行對齊); 寬到右邊超過 159 的行才往左挪, 最多挪到 x=8 (寬 152 以內都不會伸進卡框)
  const xOf = k => Math.max(8, Math.min(MARGIN, W - 8 - w[k]));
  const x = { title: xOf('title'), ja: xOf('ja'), zh: xOf('zh') };
  return { titleSize, lyricSize, zhSize, zhDropped, lyricTop, zhTop, contentBottom, fits, w, x };
}

/* ---------- 變體 + 背景組裝(RNG 消耗順序與 node 版一致) ---------- */
export function makeVariant(seed, motifGiven) {
  const r = rng(seed);
  const motif = motifGiven ?? MOTIF_KEYS[Math.floor(r() * MOTIF_KEYS.length)];
  const motifPos = [];
  const n = 1 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const { w, h } = motifSize(motif);
    motifPos.push([12 + Math.floor(r() * (W - w - 24)), 12 + Math.floor(r() * (H - h - 30))]);
  }
  return {
    dither: ['right', 'bottom', 'corner'][Math.floor(r() * 3)],
    ditherStrength: 0.7 + r() * 0.6,
    stars: Math.round((60 + Math.floor(r() * 90)) * W / 240),
    scan: r() < 0.45, frameStyle: Math.floor(r() * 3),
    motif, motifPos,
  };
}

// 文字佔的框 (圖標不能碰)。頂列 (にしな / 專輯) 底下多留 2 格, 圖標才不會黏在字下面;
// 專輯名靠右: 從字頭 (L.albumX = composeCard 用實際字寬算的起點) 一路到框邊
export function textZones(L, d) {
  const ax = L.albumX ?? W - 8 - textWidth(d.album, 12);
  const z = [{ x: 8, y: 8, w: 60, h: 16 }, { x: ax - 2, y: 8, w: W - 4 - (ax - 2), h: 16 }];
  const tw = (k, s, sz) => L.w?.[k] ?? textWidth(s, sz);
  const lx = k => (L.x?.[k] ?? MARGIN) - 2;
  z.push({ x: lx('title'), y: 32, w: tw('title', d.titleJa, L.titleSize) + 6, h: L.titleSize + 2 });
  if (d.lyricJa) z.push({ x: lx('ja'), y: L.lyricTop - 2, w: tw('ja', d.lyricJa, L.lyricSize) + 6, h: L.lyricSize + 4 });
  if (L.zhSize && d.lyricZh) z.push({ x: lx('zh'), y: L.zhTop - 2, w: tw('zh', d.lyricZh, L.zhSize) + 6, h: L.zhSize + 4 });
  return z;
}
/** 圖標放哪: 1~3 個 (個數跟 makeVariant 同一個亂數), 每個用第一個亂數在「放得下的左上角」(不碰文字, 跟已放的隔 2 格) 裡均勻挑。
 *  原本整行寬的避讓帶 + 碰到就跳過, 換成 16×16 後 9 成的卡一個都畫不出來 */
export function iconPositions(seed, motifGiven, L, d) {
  const r = rng(seed);
  if (motifGiven == null) r();
  const n = 1 + Math.floor(r() * 3), out = [], zones = textZones(L, d);
  const clash = (x, y, z, pad) => x < z.x + z.w + pad && x + ICON + pad > z.x && y < z.y + z.h + pad && y + ICON + pad > z.y;
  for (let i = 0; i < n; i++) {
    const r1 = r(); r();
    const ok = [];
    for (let y = 12; y < H - ICON - 18; y++) for (let x = 12; x < W - ICON - 12; x++) {
      if (zones.some(z => clash(x, y, z, 0))) continue;
      if (out.some(([ox, oy]) => clash(x, y, { x: ox, y: oy, w: ICON, h: ICON }, 2))) continue;
      ok.push([x, y]);
    }
    if (ok.length) out.push(ok[Math.floor(r1 * ok.length)]);
  }
  return out;
}

/** 卡面的底: 底色 → 抖色 → 星空 → 掃描線。圖標跟卡框不在這裡 (composeCard 在 snapToPalette 之後疊, 不吃掃描線也不被 snap 掉) */
export function buildCardArt(d, L, seed) {
  const p = makePalette(d.accent);
  const v = makeVariant(seed, d.motif);
  const b = new Buf();
  b.rect(0, 0, W, H, p.bg);
  ditherField(b, p, [], v.dither, v.ditherStrength);
  starfield(b, p, [], rng(seed ^ 0x9e3779b9), v.stars);
  if (v.scan) scanlines(b);
  return { buf: b, palette: p, variant: v };
}
/** 在已經 snap 過的卡面 (RGBA, 168×126) 上疊圖標跟卡框。art = { icons, frames } (ImageData) */
export function overlayCard(img, d, L, seed, v, p, key, art) {
  const k = MOTIF_KEYS.indexOf(v.motif);
  if (k >= 0) for (const [x, y] of iconPositions(seed, d.motif, L, d)) blit(img, art.icons, k * ICON, 0, ICON, ICON, x, y, p);
  const f = FRAME_KEYS.indexOf(key);
  blit(img, art.frames, f * W, 0, W, H, 0, 0, framePalette(d.accent, key));
}
