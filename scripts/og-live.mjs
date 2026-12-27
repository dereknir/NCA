/**
 * og-live.mjs — 完整 Live 和留席的分享圖 (1200×630 JPEG): 一條底片, 每一格是這首歌實際用到的一段現場畫面
 * 留席的歌, 還沒有現場的那幾格是還沒顯影的畫面 (畫法在 og-live-partial.mjs)。
 *
 *   node scripts/og-live.mjs [full | partial]  有變的才重畫 (用了哪幾段、畫面、歌名、版面版本任一個變了); 不寫就兩種都看
 *   node scripts/og-live.mjs --force           全部重畫
 *   node scripts/og-live.mjs --no-frames       不放影片畫面, 每一格改用封面 (權利人不同意放畫面時用這個)
 *   node scripts/og-live.mjs --segments       印出每一段要用的畫面, 兩種都有 (scripts/og_live_frames.py 讀這個)
 *   node scripts/og-live.mjs --stale          不畫, 只印一行: 哪幾首的圖過期、還沒有、多出來 (不用 npm ci, workflow 跑這個)
 *
 * 每一格的畫面: data/og_live_frames/<影片 id>_<那一段開始的秒數>.jpg, 只放在本機 (gitignored)
 *   - scripts/og_live_frames.py (要 opencv) 在那一段影片裡挑「有完整人臉」的一幀, 以臉為中心裁好;
 *     沒有人臉的 (MV 插畫、遠景) 用那一段最亮的一幀; 整段都沒有可用畫面的 (index.json 記 src: 'thumb'),
 *     這支改抓那支影片的縮圖
 *   - 畫面不齊的歌不畫, 現有的圖留著不動; 資料夾是空的就一張都不重畫。還沒有圖的歌, 頁面先用歌曲卡
 *   - 留席還沒有現場的那幾格: <影片 id>_<第幾秒>s.jpg, 用哪個畫面寫在 data/og_live_faint.json
 * 畫好的圖 (public/og/live-full/、public/og/live-partial/) 跟著 repo 走, GitHub 上不重畫。
 * 哪幾張要重畫看 data/og_live_cards.json、data/og_live_partial_cards.json, 每首記兩個雜湊: inputs = 版面版本、歌名、用了哪幾段
 * (沒有畫面檔也算得出來, --stale 比這個); tiles = 每一格的畫面。不比對 jpg 本身 (不同機器壓出來的位元組不會一樣)。
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, unlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DESIGN as PARTIAL_DESIGN, partialCard, partialSongs } from './og-live-partial.mjs';

// 要畫圖才載入: --stale、--segments 在沒有 node_modules 的地方也能跑
let sharp, satori, Resvg;
async function loadDrawing() {
  sharp ??= (await import('sharp')).default;
  satori ??= (await import('satori')).default;
  Resvg ??= (await import('@resvg/resvg-js')).Resvg;
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FRAMES = path.join(ROOT, 'data/og_live_frames');
const INDEX = path.join(FRAMES, 'index.json');
const CARDS = path.join(ROOT, 'data/og_live_cards.json');
const OUT = path.join(ROOT, 'public/og/live-full');
const FONT_DIR = path.join(ROOT, 'fonts_src');
// 版面改了就加一, 全部的卡會重畫
const DESIGN = 2;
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
/** 一段的畫面檔叫什麼; 留席還沒有現場、也沒指定畫面的那一段沒有檔 */
export const frameKey = seg => seg.studio ? seg.pic && `${seg.pic[0]}_${seg.pic[1]}s` : `${seg.v}_${Math.floor(seg.start)}`;

/** 接得完的歌, 每首列出它的段落 (跟 /live/full/<id>/ 用同一個 plan()) */
export async function songs() {
  // 底片條畫的是「哪幾支影片各唱哪一段」: 用 basePlan (照原版時間軸接好的版本切點不同、還多了補的段落, 畫面不必跟著重挑)
  const { basePlan: plan, summary } = await import('../src/lib/fullLive.ts');
  return readJson(path.join(ROOT, 'src/data/full_live.json')).songs
    .filter(s => summary(s).complete)
    .map(s => {
      const segs = plan(s).filter(g => !g.gap).map(g => ({ v: g.v, start: g.start, end: g.end, live: !!g.live }));
      return { id: s.id, title: s.title, segs };
    });
}

const h = (type, style, ...children) => ({ type, props: { style: { display: 'flex', ...style }, children: children.length === 1 ? children[0] : children } });
const img = (buf, style) => ({ type: 'img', props: { src: `data:image/jpeg;base64,${buf.toString('base64')}`, style } });
const svg = (size, d, attrs, style) => ({ type: 'svg', props: { width: size, height: size, viewBox: '0 0 24 24', style, children: { type: 'path', props: { d, ...attrs } } } });

/** 挑過但沒有可用畫面的那一段: 用影片縮圖 (直式的 shorts 縮圖; 長影片沒有直式的就拿橫式的) */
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
      // 歌名那一塊高度固定: 長歌名用小一級的字, 底下的底片條位置不變
      h('div', { height: '92px', alignItems: 'center', marginTop: '4px', fontSize: [...song.title].length > 12 ? '62px' : '80px', fontWeight: 700, lineHeight: 1.15, whiteSpace: 'nowrap' }, song.title)),
    h('div', { flexDirection: 'column', background: '#1b1b26', padding: '12px 0', marginTop: '18px' },
      holes(true), h('div', { padding: '0 48px', justifyContent: 'center' }, ...frames), holes(false)),
    // 播放鍵, 幾段就幾根短條 › 一條長線 (好幾段收成一首); 長線一路接到底片的右緣
    h('div', { padding: '18px 48px 0', alignItems: 'center' },
      h('div', { width: '52px', height: '52px', marginRight: '24px', borderRadius: '26px', background: '#e8c94a', alignItems: 'center', justifyContent: 'center' }, svg(34, 'M8 5v14l11-7z', { fill: '#0b0b12' })),
      ...Array.from({ length: n }, () => h('div', { width: '10px', height: '34px', borderRadius: '3px', background: '#8b98b8', marginRight: '7px' }, '')),
      svg(34, 'M9 5l7 7-7 7', { stroke: '#e8c94a', 'stroke-width': 3, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, { margin: '0 8px 0 4px' }),
      h('div', { flexGrow: 1, height: '12px', borderRadius: '6px', background: '#e8c94a' }, '')));
  const png = new Resvg(await satori(node, { width: 1200, height: 630, fonts: fontData }), { fitTo: { mode: 'width', value: 1200 } }).render().asPng();
  return sharp(png).jpeg({ quality: 86, mozjpeg: true }).toBuffer();
}

const sha = v => createHash('sha256').update(v).digest('hex');
const short = v => sha(JSON.stringify(v)).slice(0, 16);
/** 兩種卡。inputs = 變了就要重畫的資料; 留席連還沒有現場的是哪幾格、用哪個畫面、每一段幾秒 (底下那條線的長短) 都算 */
const KINDS = {
  full: { name: '完整 Live 分享圖', cardsFile: CARDS, outDir: OUT, songs, card, inputs: song => [DESIGN, song.title, song.segs.map(frameKey)] },
  partial: {
    name: '留席分享圖', cardsFile: path.join(ROOT, 'data/og_live_partial_cards.json'), outDir: path.join(ROOT, 'public/og/live-partial'), songs: partialSongs, card: partialCard,
    inputs: song => [PARTIAL_DESIGN, song.title, song.segs.map(s => [s.studio ? ['studio', s.pic] : frameKey(s), s.sec])],
  },
};

/** 過期的圖: 還沒畫過的歌、畫的時候用的段落 / 歌名 / 版面跟現在不同的、已經不在這一邊的歌留下來的 */
export async function staleCards({ kind = 'full', cardsFile = KINDS[kind].cardsFile, outDir = KINDS[kind].outDir } = {}) {
  const inputsOf = song => short(KINDS[kind].inputs(song));
  const cards = readJson(cardsFile, {}), list = await KINDS[kind].songs(), ids = new Set(list.map(s => s.id));
  const jpgs = existsSync(outDir) ? readdirSync(outDir).filter(f => f.endsWith('.jpg')).map(f => f.slice(0, -4)) : [];
  return {
    kind, total: list.length,
    missing: list.filter(s => !jpgs.includes(s.id)).map(s => s.id),
    outdated: list.filter(s => jpgs.includes(s.id) && cards[s.id]?.inputs !== inputsOf(s)).map(s => s.id),
    orphan: jpgs.filter(id => !ids.has(id)),
  };
}
export function staleLine({ kind, total, missing, outdated, orphan }) {
  const parts = [['過期', outdated], ['還沒有', missing], ['多出來的', orphan]].filter(([, l]) => l.length).map(([k, l]) => `${k} ${l.join(', ')}`);
  return KINDS[kind].name + (parts.length ? `要在本機重畫 (python scripts/og_live_frames.py, 再 node scripts/og-live.mjs ${kind}): ${parts.join('; ')}`
    : `: ${total} 首都是最新的`);
}

export async function drawCards(kind, { force = false, noFrames = false, framesDir = FRAMES, cardsFile = KINDS[kind].cardsFile, outDir = KINDS[kind].outDir } = {}) {
  mkdirSync(outDir, { recursive: true });
  const index = readJson(path.join(framesDir, 'index.json'), {}), cards = readJson(cardsFile, {});
  const { name, inputs, card } = KINDS[kind], list = await KINDS[kind].songs();
  let fontData = null;
  const drawn = [], skipped = [];
  for (const song of list) {
    const files = song.segs.map(frameKey).map(k => k && path.join(framesDir, k + '.jpg'));
    if (!noFrames) {
      for (const [i, seg] of song.segs.entries()) {
        if (!files[i]) continue;
        const e = index[frameKey(seg)];
        if (existsSync(files[i]) || !(e?.src === 'thumb' && e.tried)) continue;
        await loadDrawing();
        const t = await thumbFor(seg);
        if (t) writeFileSync(files[i], t);
      }
      if (!files.every(f => !f || existsSync(f))) { skipped.push(song.id); continue; }   // 畫面不齊: 現有的圖留著
    }
    let tiles;
    if (noFrames) {
      await loadDrawing();
      const md = readFileSync(path.join(ROOT, 'src/content/translations', song.id + '.md'), 'utf-8');
      const cover = path.join(ROOT, 'public', fm(md, 'coverImage'));
      const tile = await sharp(cover).resize(CELL.w * 2, CELL.h * 2, { fit: 'cover' }).blur(6).modulate({ brightness: .6 }).jpeg({ quality: 86 }).toBuffer();
      tiles = files.map(f => f && tile);
    } else tiles = files.map(f => f && readFileSync(f));
    const entry = { inputs: short(inputs(song)), tiles: short([noFrames, ...tiles.map(t => t && sha(t))]) };
    const out = path.join(outDir, song.id + '.jpg');
    if (!force && cards[song.id]?.inputs === entry.inputs && cards[song.id].tiles === entry.tiles && existsSync(out)) continue;
    await loadDrawing();
    fontData ??= await fonts();
    const buf = await card(song, tiles, fontData);
    writeFileSync(out, buf);
    cards[song.id] = entry;
    drawn.push(song.id);
    console.log(`✓ ${path.relative(ROOT, out)} (${(buf.length / 1024).toFixed(0)}KB, ${song.segs.length} 格)`);
  }
  // 已經不在這一邊的歌、舊的 png: 清掉。畫面檔不清 (不在 repo 裡, 刪了找不回來)
  const ids = new Set(list.map(s => s.id));
  for (const f of readdirSync(outDir)) if (f.endsWith('.png') || !ids.has(f.replace(/\.jpg$/, ''))) { unlinkSync(path.join(outDir, f)); console.log(`- ${path.relative(ROOT, path.join(outDir, f))}`); }
  for (const id of Object.keys(cards)) if (!ids.has(id)) delete cards[id];
  writeJson(cardsFile, Object.fromEntries(Object.entries(cards).sort(([a], [b]) => a.localeCompare(b))));
  console.log(`${name}: ${list.length} 首, 這次畫了 ${drawn.length} 張` + (skipped.length ? `, ${skipped.length} 首的畫面不齊, 沒有重畫` : ''));
  if (skipped.length) console.log(staleLine(await staleCards({ kind, cardsFile, outDir })));
  return { drawn, skipped };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--stale')) {
    const stale = [await staleCards(), await staleCards({ kind: 'partial' })];
    const old = stale.some(s => s.missing.length + s.outdated.length + s.orphan.length);
    console.log((old && process.env.GITHUB_ACTIONS ? '::warning::' : '') + stale.map(staleLine).join('。'));   // Actions 的執行摘要會列出 warning
  } else if (process.argv.includes('--segments')) {
    const index = readJson(INDEX, {});
    const out = [...await songs(), ...await partialSongs()].flatMap(s => s.segs.filter(frameKey).map(g => ({
      id: s.id, key: frameKey(g), ...(g.studio ? { v: g.pic[0], pick: g.pic.slice(1) } : { v: g.v, start: g.start, end: g.end, live: g.live }), have: index[frameKey(g)]?.src ?? null,
    })));
    process.stdout.write(JSON.stringify(out));
  } else {
    const asked = Object.keys(KINDS).filter(k => process.argv.includes(k));
    for (const kind of asked.length ? asked : Object.keys(KINDS)) await drawCards(kind, { force: process.argv.includes('--force'), noFrames: process.argv.includes('--no-frames') });
  }
}
