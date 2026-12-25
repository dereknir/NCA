/**
 * og-default.mjs — 首頁和沒有自己圖卡的頁面用的 OG 分享圖: 首頁那間像素房間 (1200×630)
 *
 * 用法 (repo root):  node scripts/og-default.mjs   → public/og/default.png
 *   --room <資料夾>  圖從別的資料夾讀 (預設 public/img/room), 房間的圖改版前先看效果用
 * public/img/room/ 的圖有改就重跑。
 *
 * 圖層跟首頁一樣疊 (src/components/RoomScene.astro、public/css/room.css): 天空 → 房間 (窗玻璃是透明的) → しっぽ → 放大鏡。
 * 用晚上開著檯燈的那一組, 天空是凌晨 2:47。原圖 480×270 裁 400×210, 每格放大 3 倍。
 * 電腦的終端機上寫「にしな」。月曆的標頭留白: 圖是固定的, 不寫月份。
 * src/config.ts 的 defaultOGImage 指向這張。
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { ROOT, W, H, P, t, textLayer } from './og-lib.mjs';

const flag = process.argv.indexOf('--room');
const ROOM = flag > 0 ? path.resolve(process.argv[flag + 1]) : path.join(ROOT, 'public/img/room');
const LAYERS = ['sky/a0', 'room', 'shippo', 'loupe'].map(n => path.join(ROOM, `${n}.png`));
const CROP = { left: 18, top: 8, width: 400, height: 210 }, SCALE = 3;
const TERM = { left: 275, top: 142, width: 46, height: 19 };         // 終端機裡放字的地方 (游標那一行不動)
const CAL_HEAD = { left: 395, top: 23, width: 44, height: 10 };      // 月曆標頭的字 (room.js 畫月曆的那塊畫布最上面 10 格)

const fill = ({ left, top, width, height }, [r, g, b]) => ({ left, top,
  input: { create: { width, height, channels: 3, background: { r, g, b } } } });
const base = await sharp(LAYERS[0]).composite(LAYERS.slice(1).map(input => ({ input }))).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const { width: BW, height: BH } = base.info;
if (BW !== 480 || BH !== 270) throw new Error(`房間的圖應該是 480×270, 讀到 ${BW}×${BH}`);
const at = (x, y) => [...base.data.subarray((y * BW + x) * 3, (y * BW + x) * 3 + 3)];
const name = await sharp(await textLayer([t('にしな', 6, 1, 12, 'JP12', P.gold)]), { raw: { width: W, height: H, channels: 4 } })
  .extract({ left: 0, top: 0, width: TERM.width, height: TERM.height }).png().toBuffer();

// sharp 同一條鏈裡裁切、縮放和合成的順序不照寫的順序, 所以先合成一張再裁、再放大
const scene = await sharp(base.data, { raw: base.info }).composite([
  fill(TERM, at(TERM.left + 1, TERM.top + 1)), { input: name, left: TERM.left, top: TERM.top },
  fill(CAL_HEAD, at(CAL_HEAD.left + 1, CAL_HEAD.top + 1)),
]).png().toBuffer();
const crop = await sharp(scene).extract(CROP).png().toBuffer();
const out = await sharp(crop).resize(CROP.width * SCALE, CROP.height * SCALE, { kernel: 'nearest' }).png({ compressionLevel: 9 }).toBuffer();
mkdirSync(path.join(ROOT, 'public/og'), { recursive: true });
writeFileSync(path.join(ROOT, 'public/og/default.png'), out);
console.log(`✓ public/og/default.png (${(out.length / 1024).toFixed(0)}KB, 圖從 ${path.relative(ROOT, ROOM)})`);
