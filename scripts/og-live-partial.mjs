/**
 * og-live-partial.mjs — 留席每首歌的分享圖 (1200×630 JPEG): 跟完整 Live 同一種底片條, 還沒有現場的那幾格是還沒顯影的畫面
 *
 * 畫法在這裡; 要不要重畫、存檔、雜湊、過期提醒跟完整 Live 共用 og-live.mjs, 指令也在那邊:
 *   python scripts/og_live_frames.py      先挑好每一格的畫面 (只在本機)
 *   node scripts/og-live.mjs partial      有變的才重畫
 * 每一格照實際會播的排法 (partialLive.ts 的 planOf), 一段一格。現場那幾段是彩色的; 錄音室版唱的那幾段是同一首歌的
 * 另一個現場畫面, 只有一片灰藍裡浮出來的輪廓, 越往下越淡。用哪個畫面寫在 data/og_live_faint.json:
 * 歌曲 id → 照順序一格一個 [影片, 第幾秒, 左右, 上下, 高] (裁法跟 og_live_picks.json 一樣), 避開影片裡印的歌詞。
 * 沒寫到的那一格只塗底色。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 版面改了就加一, 全部的卡會重畫
export const DESIGN = 2;

const FAINT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../data/og_live_faint.json');
const W = 1200, H = 630, EDGE = 48;                        // 字和播放鍵離邊至少 48
const SQUARE = [285, 915];                                 // 聊天室裁成正方形時留下的範圍
const CELL = { w: 212, h: 244 }, GAP = 10, STRIP = 1104;
const BAND = { top: 206, h: 306, hole: 9, cell: 31 };      // 底片: 上緣、高、齒孔離邊、格子離邊
const C = { bg: '#0b0b12', film: '#1b1b26', gold: '#e8c94a', miss: '#565c74', missNo: '#8b90a6' };
const DIM = [34, 36, 50], LIT = [104, 110, 134];            // 還沒顯影的畫面: 最暗和最亮的顏色

/** 能播的留席, 每首列出它的段落。v / start = 哪支影片、從第幾秒; studio = 錄音室版唱的, pic = 那一格用的畫面; sec = 唱幾秒 */
export async function partialSongs() {
  const [{ hallRows }, { planOf }] = await Promise.all([import('../src/lib/liveHall.ts'), import('../src/lib/partialLive.ts')]);
  const faint = JSON.parse(readFileSync(FAINT, 'utf-8'));
  return hallRows().partial.filter(r => r.playable).map(({ song }) => {
    let k = 0;
    return {
      id: song.id, title: song.title,
      segs: planOf(song).filter(g => !g.gap && g.to >= g.from).map(g => ({
        v: g.v, start: g.start, end: g.end, live: g.live, sec: +(g.end - g.start).toFixed(1),
        ...(g.studio ? { studio: true, pic: faint[song.id]?.[k++] ?? null } : { studio: false }),
      })),
    };
  });
}

let sharp, satori, Resvg, fonts;
const h = (type, style, ...ch) => ({ type, props: { style: { display: 'flex', ...style }, children: ch.length === 1 ? ch[0] : ch } });
const at = (x, y, w, hh, style, ...ch) => h('div', { position: 'absolute', left: x + 'px', top: y + 'px', width: w + 'px', height: hh + 'px', ...style }, ...(ch.length ? ch : ['']));
const render = async (node, width, height) => new Resvg(await satori(node, { width, height, fonts }), { font: { loadSystemFonts: false } });

/** 一行字實際的筆畫範圍 (相對於字框的左上角) */
const inks = new Map();
async function ink(str, style) {
  const k = str + JSON.stringify(style);
  if (!inks.has(k)) {
    const b = (await render(h('div', { width: '3000px', height: '400px', fontFamily: 'Gothic', color: '#fff' },
      h('div', { position: 'absolute', left: '100px', top: '100px', whiteSpace: 'nowrap', lineHeight: 1, ...style }, str)), 3000, 400)).getBBox();
    inks.set(k, { x: b.x - 100, y: b.y - 100, w: b.width, h: b.height });
  }
  return inks.get(k);
}
/** 照筆畫擺一行字: 中心在 cx, 上緣在 top */
async function line(str, style, cx, top) {
  const b = await ink(str, style);
  return h('div', { position: 'absolute', left: cx - b.w / 2 - b.x + 'px', top: top - b.y + 'px', whiteSpace: 'nowrap', lineHeight: 1, ...style }, str);
}

/** 歌名: 正方形裡放得進一行就一行, 太長就兩行: 有空格的在空格斷, 沒有的在詞組的邊界 */
async function fit(title, maxW = 566, one = [98, 60], two = [58, 40]) {
  const big = s => ({ fontSize: s + 'px', fontWeight: 700 });
  for (let s = one[0]; s >= one[1]; s -= 2) if ((await ink(title, big(s))).w <= maxW) return { rows: [title], size: s };
  const cs = [...title], spaces = cs.flatMap((c, i) => c === ' ' ? [i] : []), phrase = new Set();
  if (!spaces.length) {
    let n = 0;
    for (const p of (await import('budoux')).loadDefaultJapaneseParser().parse(title)) phrase.add(n += [...p].length);
  }
  let best = null;
  for (const i of spaces.length ? spaces : cs.keys()) {
    const rows = [cs.slice(0, i).join('').trim(), cs.slice(i).join('').trim()];
    if (!rows[0] || !rows[1]) continue;
    const wide = Math.max(...await Promise.all(rows.map(async r => (await ink(r, big(two[0]))).w)));
    const cost = wide + (spaces.length || phrase.has(i) ? 0 : two[0] * 4);
    if (!best || cost < best.cost) best = { rows, wide, cost };
  }
  if (!best) return { rows: [title], size: one[1] };
  return { rows: best.rows, size: Math.max(two[1], Math.min(two[0], Math.floor(two[0] * maxW / best.wide))) };
}

// ---------- 還沒顯影的一格 ----------
async function faint(buf, w, hh) {
  const W2 = w * 2, H2 = hh * 2, px = Buffer.alloc(W2 * H2 * 3);     // 先畫成 2 倍再縮
  const g = buf && await sharp(buf).resize(W2, H2, { fit: 'cover', position: 'top' }).greyscale().normalise({ lower: 3, upper: 99 }).blur(1.2)
    .toColourspace('b-w').raw().toBuffer();
  for (let y = 0; y < H2; y++) {
    const fade = Math.min(1, 1.15 - y / (H2 - 1) * .75);
    for (let x = 0; x < W2; x++) {
      const i = y * W2 + x, v = g ? (g[i] / 255) ** .85 * fade : 0;
      for (let j = 0; j < 3; j++) px[i * 3 + j] = DIM[j] + v * (LIT[j] - DIM[j]);
    }
  }
  return sharp(px, { raw: { width: W2, height: H2, channels: 3 } }).resize(w, hh, { kernel: 'lanczos3' }).png().toBuffer();
}

// ---------- 一張卡 ----------
/** tiles = 每一段的畫面 (og-live.mjs 讀好的 jpg); 沒有指定畫面的是 null */
export async function partialCard(song, tiles, fontData) {
  [sharp, satori, Resvg] = [(await import('sharp')).default, (await import('satori')).default, (await import('@resvg/resvg-js')).Resvg];
  fonts = fontData;
  const { PARTIAL_NAME } = await import('../src/lib/liveHall.ts');
  const { segs } = song, n = segs.length, w = Math.min(CELL.w, Math.floor((STRIP - (n - 1) * GAP) / n)), x0 = Math.round((W - n * w - (n - 1) * GAP) / 2), y = BAND.top + BAND.cell;
  const cells = await Promise.all(segs.map(async (s, i) => {
    const buf = s.studio ? await faint(tiles[i], w, CELL.h) : await sharp(tiles[i]).resize(w, CELL.h, { fit: 'cover', position: 'top' }).png().toBuffer();
    return at(x0 + i * (w + GAP), y, w, CELL.h, { borderRadius: '4px', overflow: 'hidden' },
      { type: 'img', props: { src: `data:image/png;base64,${buf.toString('base64')}`, width: w, height: CELL.h, style: { width: w + 'px', height: CELL.h + 'px' } } },
      ...(s.studio ? [] : [at(0, CELL.h - 70, w, 70, { backgroundImage: 'linear-gradient(to bottom, rgba(0,0,0,0), rgba(0,0,0,.75))' })]),
      h('div', { position: 'absolute', left: '10px', bottom: '8px', fontWeight: 700, fontSize: '22px', color: s.studio ? C.missNo : '#fff' }, String(i + 1).padStart(2, '0')));
  }));
  const holes = top => Array.from({ length: 35 }, (_, i) => at(-5 + i * 35, top, 20, 14, { borderRadius: '3px', background: C.bg }));

  // 上面: 小字, 下面大字是歌名, 在小字和底片中間
  const label = `にしな ・ ${PARTIAL_NAME}`, small = { fontSize: '32px', fontWeight: 500, letterSpacing: '2px' }, { rows, size } = await fit(song.title);
  const big = { fontSize: size + 'px', fontWeight: 700 }, lead = 14, hs = (await Promise.all(rows.map(r => ink(r, big)))).map(b => b.h);
  const top = EDGE + (await ink(label, small)).h + 16, names = [];
  let ty = top + (BAND.top - 16 - top - hs.reduce((a, b) => a + b, lead * (rows.length - 1))) / 2;
  for (const [i, r] of rows.entries()) { names.push(await line(r, big, W / 2, ty)); ty += hs[i] + lead; }

  // 下面: 播放鍵和整首歌, 一段一節、長短照秒數。現場是金色, 還沒有現場的跟上面那幾格一樣是灰藍; 都在正方形裡面
  const D = 48, by = H - EDGE - D, bx = SQUARE[0] + 24, lx = bx + D + 20, gap = 5;
  const unit = (SQUARE[1] - 24 - lx - gap * (n - 1)) / segs.reduce((a, s) => a + s.sec, 0);
  let q = lx;
  const bar = segs.map((s, i) => {
    const l = i ? 2 : 6, r = i < n - 1 ? 2 : 6, x = q;
    q += s.sec * unit + gap;
    return at(x, by + D / 2 - 6, s.sec * unit, 12, { borderRadius: `${l}px ${r}px ${r}px ${l}px`, background: s.studio ? C.miss : C.gold });
  });
  const node = h('div', { width: W + 'px', height: H + 'px', position: 'relative', background: C.bg, color: '#fff', fontFamily: 'Gothic' },
    await line(label, { ...small, color: C.gold }, W / 2, EDGE), ...names,
    at(0, BAND.top, W, BAND.h, { background: C.film }), ...holes(BAND.top + BAND.hole), ...holes(BAND.top + BAND.h - BAND.hole - 14), ...cells,
    at(bx, by, D, D, { borderRadius: D / 2 + 'px', background: C.gold, alignItems: 'center', justifyContent: 'center' },
      { type: 'svg', props: { width: 32, height: 32, viewBox: '0 0 24 24', children: { type: 'path', props: { d: 'M8 5v14l11-7z', fill: C.bg } } } }), ...bar);
  return sharp((await render(node, W, H)).render().asPng()).jpeg({ quality: 90, mozjpeg: true, chromaSubsampling: '4:4:4' }).toBuffer();
}
