/**
 * og-default.mjs — 首頁和沒有自己圖卡的頁面用的 OG 分享圖: 首頁那間像素房間 (1200×630)
 *
 * 用法 (repo root):  node scripts/og-default.mjs   → public/og/default.png
 *   --room <資料夾>  圖從別的資料夾讀 (預設 public/img/room), 房間的圖改版前先看效果用
 * public/img/room/ 的圖有改就重跑。
 *
 * 圖層跟首頁一樣疊 (src/components/RoomScene.astro、public/css/room.css): 天空 → 大樓 → 房間 (窗玻璃是透明的) → しっぽ → 放大鏡。
 * 用晚上開著檯燈的那一組, 天空是凌晨 2:47。圖 960×540, 裁 800×420, 放大 1.5 倍 (先放大 3 倍再兩格平均成一格, 每一格才一樣寬)。
 * 電腦的終端機上寫「にしな」。首頁上由 room.js 畫的三塊在這裡補: 海報貼 poster-n.webp; 月曆畫一個月的日期, 標頭留白 (圖是固定的, 不寫月份);
 * 書櫃上的鬧鐘是 2:47, 跟天空同一個時間。
 * src/config.ts 的 defaultOGImage 指向這張。
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { ROOT, W, H, P, t, textLayer } from './og-lib.mjs';

const flag = process.argv.indexOf('--room');
const ROOM = flag > 0 ? path.resolve(process.argv[flag + 1]) : path.join(ROOT, 'public/img/room');
const LAYERS = ['sky/a0', 'city-n', 'room', 'shippo', 'loupe'].map(n => path.join(ROOM, `${n}.webp`));
// 位置都是圖上的格子 (首頁的座標 × 2)
const CROP = { left: 36, top: 16, width: 800, height: 420 };
const TERM = { left: 550, top: 284, width: 92, height: 38 };         // 終端機裡放字的地方 (游標那一行不動)
const POSTER = { left: 62, top: 66 };                                // 132×132
const CAL = { left: 790, top: 46, width: 88, height: 108 };
const CLOCK = { left: 108, top: 242, width: 50, height: 16 };

const base = await sharp(LAYERS[0]).composite(LAYERS.slice(1).map(input => ({ input }))).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const { width: BW, height: BH } = base.info;
if (BW !== 960 || BH !== 540) throw new Error(`房間的圖應該是 960×540, 讀到 ${BW}×${BH}`);
const at = (x, y) => [...base.data.subarray((y * BW + x) * 3, (y * BW + x) * 3 + 3)];
const [r, g, b] = at(TERM.left + 2, TERM.top + 2);
const blank = { create: { width: TERM.width, height: TERM.height, channels: 3, background: { r, g, b } } };
const png = (raw, width, height) => sharp(raw, { raw: { width, height, channels: 4 } }).png().toBuffer();

/** にしな: 12px 的像素字放大兩倍, 斜的筆畫中間補一格 (跟 room.js 月份的字同一個做法) */
async function name() {
  const src = await textLayer([t('にしな', 6, 1, 12, 'JP12', P.gold)]), w = TERM.width / 2, h = TERM.height / 2, out = Buffer.alloc(w * h * 16);
  const on = (x, y) => x >= 0 && y >= 0 && x < W && y < H && src[(y * W + x) * 4 + 3] > 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const me = on(x, y), u = on(x, y - 1), d = on(x, y + 1), l = on(x - 1, y), q = on(x + 1, y);
    [[l, u, d, q], [u, q, l, d], [d, l, q, u], [q, d, u, l]].forEach(([p1, p2, n1, n2], i) => {
      if (me || (p1 && p2 && !n1 && !n2)) out.set([...P.gold, 255], ((y * 2 + (i >> 1)) * w * 2 + x * 2 + (i & 1)) * 4);
    });
  }
  return png(out, w * 2, h * 2);
}

/** 月曆: 排法和顏色跟 room.js 的 drawCal() 一樣 (夜裡那套), 一個 30 天的月, 17 號圈起來 */
async function calendar() {
  const INK = { day: [90, 58, 72], sun: [184, 68, 31], sat: [54, 88, 156], line: [143, 130, 112], dots: [171, 158, 133], ring: [217, 80, 122] };
  const tone = i => i === 0 ? INK.sun : i === 6 ? INK.sat : INK.day, START = 0, DAYS = 30, words = [];
  [...'SMTWTFS'].forEach((ch, i) => words.push(t(ch, 6 + 12 * i, 22, 8, 'JP8', tone(i))));
  for (let day = 1; day <= DAYS; day++) {
    const n = START + day - 1;
    words.push(t(String(day), 2 + 12 * (n % 7) + (day > 9 ? 1 : 4), 36 + 14 * Math.floor(n / 7), 8, 'JP8', tone(n % 7)));
  }
  const text = await textLayer(words), out = Buffer.alloc(CAL.width * CAL.height * 4);
  const dot = (x, y, c) => out.set([...c, 255], (y * CAL.width + x) * 4);
  for (let x = 2; x < 86; x++) dot(x, 32, INK.line);
  for (let k = 1; k < Math.ceil((START + DAYS) / 7); k++) for (let x = 2; x < 86; x += 2) dot(x, 33 + 14 * k, INK.dots);
  for (let y = 0; y < CAL.height; y++) for (let x = 0; x < CAL.width; x++) {
    const i = (y * W + x) * 4;
    if (text[i + 3]) dot(x, y, text.subarray(i, i + 3));
  }
  const n = START + 16, cx = 2 + 12 * (n % 7) + 5, cy = 34 + 14 * Math.floor(n / 7) + 6;
  for (let a = 0; a < 360; a += 3) dot(Math.round(cx + 6 * Math.cos(a * Math.PI / 180)), Math.round(cy + 5.4 * Math.sin(a * Math.PI / 180)), INK.ring);
  return png(out, CAL.width, CAL.height);
}

/** 鬧鐘: 筆畫和顏色跟 room.js 的 tickClock() 在 2:47 的時候一樣 */
function clock() {
  const SEG = [[1, 0, 4, 2], [4, 1, 2, 4], [4, 5, 2, 4], [1, 8, 4, 2], [0, 5, 2, 4], [0, 1, 2, 4], [1, 4, 4, 2]];   // a b c d e f g: x y 寬 高
  const DIG = { 0: 63, 2: 91, 4: 102, 7: 7 }, COL = [217, 80, 122], RIM = [240, 122, 156], OFF = [33, 16, 29];
  const out = Buffer.alloc(CLOCK.width * CLOCK.height * 4);
  const box = (c, x, y, w, h) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) out.set([...c, 255], (j * CLOCK.width + i) * 4); };
  [...'02:47'].forEach((ch, i) => {
    const x0 = 8 + i * 8 - (i > 2 ? 4 : 0), y0 = 3;
    if (ch === ':') { box(RIM, x0, y0 + 2, 2, 2); box(RIM, x0, y0 + 6, 2, 2); return; }
    for (const lit of [0, 1]) SEG.forEach(([x, y, w, h], n) => {
      if ((DIG[ch] >> n & 1) !== lit) return;
      box(lit ? COL : OFF, x0 + x, y0 + y, w, h);
      if (!lit) return;
      if (x !== 1) box(RIM, x0 + (x ? 5 : 0), y0 + y, 1, h); else if (y !== 4) box(RIM, x0 + x, y0 + (y ? 9 : 0), w, 1);
    });
  });
  return png(out, CLOCK.width, CLOCK.height);
}

// sharp 同一條鏈裡裁切、縮放和合成的順序不照寫的順序, 所以先合成一張再裁、再放大
const scene = await sharp(base.data, { raw: base.info }).composite([
  { input: blank, left: TERM.left, top: TERM.top }, { input: await name(), left: TERM.left, top: TERM.top },
  { input: path.join(ROOM, 'poster-n.webp'), ...POSTER },
  { input: await calendar(), left: CAL.left, top: CAL.top },
  { input: await clock(), left: CLOCK.left, top: CLOCK.top },
]).png().toBuffer();
const crop = await sharp(scene).extract(CROP).png().toBuffer();
const X3 = CROP.width * 3, OW = X3 / 2, OH = CROP.height * 3 / 2;
const big = await sharp(crop).resize(X3, OH * 2, { kernel: 'nearest' }).removeAlpha().raw().toBuffer();
const half = Buffer.alloc(OW * OH * 3);
for (let y = 0; y < OH; y++) for (let x = 0; x < OW; x++) for (let c = 0; c < 3; c++) {
  const i = (y * 2 * X3 + x * 2) * 3 + c;
  half[(y * OW + x) * 3 + c] = (big[i] + big[i + 3] + big[i + X3 * 3] + big[i + X3 * 3 + 3] + 2) >> 2;
}
const out = await sharp(half, { raw: { width: OW, height: OH, channels: 3 } }).png({ compressionLevel: 9 }).toBuffer();
mkdirSync(path.join(ROOT, 'public/og'), { recursive: true });
writeFileSync(path.join(ROOT, 'public/og/default.png'), out);
console.log(`✓ public/og/default.png (${OW}×${OH}, ${(out.length / 1024).toFixed(0)}KB, 圖從 ${path.relative(ROOT, ROOM)})`);
