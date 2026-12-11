/**
 * og-live.mjs — 完整 Live 的分享圖 (1200×630 JPEG): 一條底片, 每一格是這首歌實際用到的一段現場畫面
 *
 *   node scripts/og-pages.mjs full            有變的才重畫 (段落、畫面、歌名、版面版本任一個變了)
 *   node scripts/og-pages.mjs full --force    全部重畫
 *   node scripts/og-pages.mjs full --no-frames  不放影片畫面, 每一格改用封面 (權利人不同意放畫面時用這個)
 *   node scripts/og-live.mjs --segments       印出每一段要用的畫面 (scripts/og_live_frames.py 讀這個)
 *
 * 每一格的畫面: data/og_live_frames/<影片 id>_<那一段開始的秒數>.jpg
 *   - scripts/og_live_frames.py (本機跑, 要 opencv) 在那一段影片裡挑「有完整人臉」的一幀, 以臉為中心裁好;
 *     沒有人臉的 (MV 插畫、遠景) 用那一段最亮的一幀
 *   - 還沒挑過的, 這支先抓 YouTube 的影片縮圖頂著 (index.json 記 src: 'thumb'), 之後本機跑挑圖時會換掉
 * 畫面檔跟著 repo 走, 所以 CI 不用連 YouTube 也畫得出一樣的圖。
 * 哪幾張要重畫看 data/og_live_cards.json 記的輸入雜湊; 不比對 jpg 本身 (不同機器壓出來的位元組不會一樣)。
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, unlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FRAMES = path.join(ROOT, 'data/og_live_frames');
const INDEX = path.join(FRAMES, 'index.json');
const CARDS = path.join(ROOT, 'data/og_live_cards.json');
const OUT = path.join(ROOT, 'public/og/live-full');
const FONT_DIR = path.join(ROOT, 'fonts_src');
// 版面改了就加一, 全部的卡會重畫
const DESIGN = 1;
// 一格的寬高比 (跟 og_live_frames.py 的 ASPECT 同一個數字), 存檔尺寸是顯示的 2 倍
export const CELL = { w: 212, h: 250 };
const GAP = 10, STRIP_W = 1104;

const FONTS = [
  ['ZenKakuGothicNew-Bold.ttf', 700], ['ZenKakuGothicNew-Medium.ttf', 500],
];
async function fonts() {
  mkdirSync(FONT_DIR, { recursive: true });
  const out = [];
  for (const [file, weight] of FONTS) {
    const f = path.join(FONT_DIR, file);
    if (!existsSync(f)) {
      // 字型檔不進 repo (跟像素字、粉圓一樣), 第一次用的時候抓 (Zen Kaku Gothic New, OFL-1.1)
      const r = await fetch(`https://github.com/google/fonts/raw/main/ofl/zenkakugothicnew/${file}`);
      if (!r.ok) throw new Error(`抓不到字型 ${file}: HTTP ${r.status}`);
      writeFileSync(f, Buffer.from(await r.arrayBuffer()));
    }
    out.push({ name: 'Gothic', data: readFileSync(f), weight, style: 'normal' });
  }
  return out;
}

const readJson = (f, d) => existsSync(f) ? JSON.parse(readFileSync(f, 'utf-8')) : d;
const writeJson = (f, v) => writeFileSync(f, JSON.stringify(v, null, 2) + '\n');
const fm = (src, key) => src.match(new RegExp(`^${key}:\\s*"?(.*?)"?\\s*$`, 'm'))?.[1];
const mmss = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
export const frameKey = seg => `${seg.v}_${Math.floor(seg.start)}`;

/** 接得完的歌, 每首列出它的段落 (跟 /live/full/<id>/ 用同一個 plan()) */
export async function songs() {
  // 底片條畫的是「哪幾支影片各唱哪一段」: 用 basePlan (照原版時間軸接好的版本切點不同、還多了補的段落, 畫面不必跟著重挑)
  const { basePlan: plan, summary } = await import('../src/lib/fullLive.ts');
  return readJson(path.join(ROOT, 'src/data/full_live.json')).songs
    .filter(s => summary(s).complete)
    .map(s => {
      const segs = plan(s).filter(g => !g.gap).map(g => ({ v: g.v, start: g.start, end: g.end, live: !!g.live }));
      return { id: s.id, title: s.title, segs, total: segs.reduce((n, g) => n + (g.end - g.start), 0) };
    });
}

const h = (type, style, ...children) => ({ type, props: { style: { display: 'flex', ...style }, children: children.length === 1 ? children[0] : children } });
const img = (buf, style) => ({ type: 'img', props: { src: `data:image/jpeg;base64,${buf.toString('base64')}`, style } });
const svg = (size, d, attrs, style) => ({ type: 'svg', props: { width: size, height: size, viewBox: '0 0 24 24', style, children: { type: 'path', props: { d, ...attrs } } } });

/** 還沒挑過畫面的那一段: 先用影片縮圖 (直式的 shorts 縮圖; 長影片沒有直式的就拿橫式的) */
async function thumbFor(seg) {
  for (const kind of ['oar2', 'hq720']) {
    const r = await fetch(`https://i.ytimg.com/vi/${seg.v}/${kind}.jpg`).catch(() => null);
    if (!r?.ok) continue;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 12000) continue;   // 空白的佔位圖
    return sharp(buf).resize(CELL.w * 2, CELL.h * 2, { fit: 'cover', position: 'attention' }).jpeg({ quality: 86 }).toBuffer();
  }
  return null;
}

async function card(song, tiles, fontData) {
  const n = song.segs.length, fw = Math.min(CELL.w, Math.floor((STRIP_W - (n - 1) * GAP) / n));
  const frames = tiles.map((buf, i) =>
    h('div', { width: fw + 'px', height: CELL.h + 'px', borderRadius: '4px', overflow: 'hidden', position: 'relative', marginRight: i < n - 1 ? GAP + 'px' : '0' },
      img(buf, { width: fw + 'px', height: CELL.h + 'px', objectFit: 'cover' }),
      h('div', { position: 'absolute', left: '0', bottom: '0', width: fw + 'px', height: '70px', backgroundImage: 'linear-gradient(to bottom, rgba(0,0,0,0), rgba(0,0,0,.75))' }, ''),
      h('div', { position: 'absolute', left: '10px', bottom: '8px', color: '#fff', fontWeight: 700, fontSize: '22px' }, String(i + 1).padStart(2, '0'))));
  const holes = top => h('div', { justifyContent: 'space-between', padding: '0 20px', height: '14px', marginTop: top ? '0' : '10px', marginBottom: top ? '10px' : '0' },
    ...Array.from({ length: 34 }, () => h('div', { width: '20px', height: '14px', borderRadius: '3px', background: '#0b0b12' }, '')));
  const node = h('div', { width: '1200px', height: '630px', flexDirection: 'column', background: '#0b0b12', color: '#fff', fontFamily: 'Gothic' },
    h('div', { flexDirection: 'column', padding: '40px 48px 0' },
      h('div', { fontSize: '26px', fontWeight: 500, color: '#e8c94a', letterSpacing: '2px' }, 'にしな ・ FULL LIVE'),
      h('div', { fontSize: [...song.title].length > 12 ? '62px' : '80px', fontWeight: 700, lineHeight: 1.15, marginTop: '4px', whiteSpace: 'nowrap' }, song.title)),
    h('div', { flexDirection: 'column', background: '#1b1b26', padding: '12px 0', marginTop: '18px' },
      holes(true), h('div', { padding: '0 48px', justifyContent: 'center' }, ...frames), holes(false)),
    // 左: 播放鍵 + 總長度; 右: 幾段就幾根短條 › 一根長條 (好幾段收成一首)
    h('div', { padding: '18px 48px 0', alignItems: 'center', justifyContent: 'space-between' },
      h('div', { alignItems: 'center' },
        h('div', { width: '52px', height: '52px', borderRadius: '26px', background: '#e8c94a', alignItems: 'center', justifyContent: 'center' }, svg(34, 'M8 5v14l11-7z', { fill: '#0b0b12' })),
        h('div', { fontSize: '44px', fontWeight: 700, marginLeft: '16px', letterSpacing: '1px' }, mmss(song.total))),
      h('div', { alignItems: 'center' },
        ...Array.from({ length: n }, () => h('div', { width: '10px', height: '34px', borderRadius: '3px', background: '#8b98b8', marginRight: '7px' }, '')),
        svg(34, 'M9 5l7 7-7 7', { stroke: '#e8c94a', 'stroke-width': 3, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, { margin: '0 8px 0 4px' }),
        h('div', { width: '150px', height: '34px', borderRadius: '6px', background: '#e8c94a' }, ''))));
  const png = new Resvg(await satori(node, { width: 1200, height: 630, fonts: fontData }), { fitTo: { mode: 'width', value: 1200 } }).render().asPng();
  return sharp(png).jpeg({ quality: 86, mozjpeg: true }).toBuffer();
}

export async function fullLive({ force = false, noFrames = false } = {}) {
  mkdirSync(FRAMES, { recursive: true });
  mkdirSync(OUT, { recursive: true });
  const index = readJson(INDEX, {}), cards = readJson(CARDS, {});
  const list = await songs();
  let fontData = null, drawn = 0;
  const used = new Set();
  for (const song of list) {
    const md = readFileSync(path.join(ROOT, 'src/content/translations', song.id + '.md'), 'utf-8');
    const coverPath = fm(md, 'coverImage'), cover = coverPath && path.join(ROOT, 'public', coverPath);
    const coverTile = () => sharp(cover).resize(CELL.w * 2, CELL.h * 2, { fit: 'cover' }).blur(6).modulate({ brightness: .6 }).jpeg({ quality: 86 }).toBuffer();
    const tiles = [];
    let whole = true;   // 每一格都有存好的畫面 (或這次是封面版) 才記雜湊; 縮圖沒抓到的下次再試
    for (const seg of song.segs) {
      const key = frameKey(seg), file = path.join(FRAMES, key + '.jpg');
      used.add(key);
      if (noFrames) { tiles.push(await coverTile()); continue; }
      if (!existsSync(file)) {
        const t = await thumbFor(seg);
        if (t) { writeFileSync(file, t); index[key] = { ...index[key], src: 'thumb' }; }
      }
      if (existsSync(file)) tiles.push(readFileSync(file));
      else { tiles.push(await coverTile()); whole = false; }
    }
    const hash = createHash('sha256').update(JSON.stringify([DESIGN, noFrames, song.title, song.segs.map(s => [frameKey(s), Math.round(s.end - s.start)]),
      ...tiles.map(t => createHash('sha256').update(t).digest('hex'))])).digest('hex').slice(0, 16);
    const out = path.join(OUT, song.id + '.jpg');
    if (!force && cards[song.id] === hash && existsSync(out)) continue;
    fontData ??= await fonts();
    const buf = await card(song, tiles, fontData);
    writeFileSync(out, buf);
    if (whole) cards[song.id] = hash; else delete cards[song.id];
    drawn++;
    console.log(`✓ public/og/live-full/${song.id}.jpg (${(buf.length / 1024).toFixed(0)}KB, ${song.segs.length} 格)`);
  }
  // 已經接不完的歌、舊的 png、沒有任何一段在用的畫面: 清掉
  const ids = new Set(list.map(s => s.id));
  for (const f of readdirSync(OUT)) if (f.endsWith('.png') || !ids.has(f.replace(/\.jpg$/, ''))) { unlinkSync(path.join(OUT, f)); console.log(`- public/og/live-full/${f}`); }
  for (const id of Object.keys(cards)) if (!ids.has(id)) delete cards[id];
  for (const f of readdirSync(FRAMES)) if (f.endsWith('.jpg') && !used.has(f.slice(0, -4))) unlinkSync(path.join(FRAMES, f));
  for (const k of Object.keys(index)) if (!used.has(k)) delete index[k];
  writeJson(INDEX, Object.fromEntries(Object.entries(index).sort(([a], [b]) => a.localeCompare(b))));
  writeJson(CARDS, Object.fromEntries(Object.entries(cards).sort(([a], [b]) => a.localeCompare(b))));
  const by = src => [...used].filter(k => index[k]?.src === src).length;
  const todo = [...used].filter(k => index[k]?.src === 'thumb' && !index[k].tried).length;
  console.log(`完整 Live 分享圖: ${list.length} 首, 這次畫了 ${drawn} 張; ${used.size} 格 = 有人臉 ${by('face')} + 沒有人臉用最亮的一幀 ${by('frame')} + 影片縮圖 ${by('thumb')}`
    + (todo ? ` (${todo} 格還沒挑過: 本機跑 scripts/og_live_frames.py)` : ''));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--segments')) {
    const index = readJson(INDEX, {});
    const out = (await songs()).flatMap(s => s.segs.map(g => ({ id: s.id, key: frameKey(g), v: g.v, start: g.start, end: g.end, live: g.live, have: index[frameKey(g)]?.src ?? null })));
    process.stdout.write(JSON.stringify(out));
  } else await fullLive({ force: process.argv.includes('--force'), noFrames: process.argv.includes('--no-frames') });
}
