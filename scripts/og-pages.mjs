/**
 * og-pages.mjs — 每首歌 + 靜態頁的 OG 分享圖 (1200×630 像素風, 畫法見 og-lib.mjs)
 *
 * 用法 (repo root):  node scripts/og-pages.mjs [歌曲 id …] [year-<年> …] [靜態頁名稱 (gacha …) …]
 *   → public/og/song/<id>.png   左上封面馬賽克 + 歌手 + 歌名 + 專輯 + 第一句歌詞 (日 / 中)
 *   → public/og/<page>.png      歌詞宇宙 / 星圖 / ガチャ / 索引, 右側畫該頁的像素行星 (歌詞宇宙是月亮的圖, ガチャ是扭蛋機台)
 *   → public/og/year-<年>.png   年度回顧 (數字跟 /year/<年>/ 同一份資料算)
 *   → public/images/about/how-nca-works.png   運作方式頁: 標題 + 七個步驟的圖示
 *   → public/og/live-full/<id>.jpg  完整 Live: 底片條, 每一格是用到的一段現場畫面 (畫法在 og-live.mjs, 不是像素風)
 *   → public/og/live-partial/<id>.jpg  留席: 同一種底片條, 還沒有現場的那幾格是還沒顯影的畫面 (畫法在 og-live-partial.mjs)
 *     只重畫這兩種:  node scripts/og-pages.mjs full、node scripts/og-pages.mjs partial   (只畫有變的、畫面齊的; 畫面只在本機,
 *     GitHub 上不重畫, full_live.json 重產的那幾支 workflow 只提醒哪幾首過期)
 * 新增歌曲、改歌名或第一句歌詞後重跑; 不帶參數就全部重畫。
 * 歌曲頁 (translations/[id].astro) 有圖就用, 沒有就退回封面。
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { ROOT, W, H, P, baseBuffer, t, compose, textLayer, measure, twoRows, drawOrb } from './og-lib.mjs';
import { drawCards } from './og-live.mjs';
import { STEP_ICONS, drawIcon } from './og-icons.mjs';

const nav = JSON.parse(readFileSync(path.join(ROOT, 'src/data/site-nav.json'), 'utf-8'));
const outDir = path.join(ROOT, 'public/og');
mkdirSync(path.join(outDir, 'song'), { recursive: true });
const save = (rel, buf) => {
  const file = path.join(outDir, rel);
  writeFileSync(file, buf);
  console.log(`✓ ${path.relative(ROOT, file)} (${(buf.length / 1024).toFixed(0)}KB)`);
};
const seedOf = s => [...s].reduce((a, c) => (a * 31 + c.codePointAt(0)) >>> 0, 20210625);

// ---------- 歌曲 ----------
const fm = (src, key) => src.match(new RegExp(`^${key}:\\s*"?(.*?)"?\\s*$`, 'm'))?.[1];
const LYRIC_W = 212;   // 歌詞那兩行的寬
const INK = { 10: [3, 9], 12: [3, 11], 20: [6, 18], 24: [6, 22] };   // 字級 → [字框上緣到筆畫的空白, 筆畫的高] (漢字、假名)
// 客演的歌 (album: "feat.") 沒有專輯可寫, 歌手那行改寫完整的掛名「主要歌手 feat. にしな」: 主要歌手是 tags 裡 feat 後面那一個,
// 客演的人照 Apple Music 的曲名 (EDEN 是 にしな & 唾奇)。tags 裡沒有 feat 的 (翻唱) 就只寫歌手
const FEAT = 'feat.';
const guests = {};
for (const { name } of Object.values(JSON.parse(readFileSync(path.join(ROOT, 'data/apple_tracks.json'), 'utf-8')).tracks)) {
  const m = name.match(/^(.+?)\s*[([]?feat\. ([^)\]]+)/);
  if (m) guests[m[1].replace(/\s*[([].*$/, '').trim()] = m[2].trim();
}
function creditOf(src, title, artist) {
  const tags = [...(src.match(/^tags:\s*\[(.*)\]/m)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map(m => m[1]);
  const main = tags[tags.indexOf('feat') + 1];
  return tags.includes('feat') && main ? `${main} feat. ${guests[title] ?? artist}` : artist;
}
const plain = s => s.replace(/<rt>.*?<\/rt>/g, '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();

async function song(id) {
  const src = readFileSync(path.join(ROOT, 'src/content/translations', id + '.md'), 'utf-8');
  const title = fm(src, 'title'), feat = fm(src, 'album') === FEAT, album = feat ? null : fm(src, 'album');
  const artist = feat ? creditOf(src, title, fm(src, 'artist') ?? '') : fm(src, 'artist') ?? '';
  const coverPath = fm(src, 'coverImage');
  const cover = coverPath && existsSync(path.join(ROOT, 'public', coverPath)) ? coverPath : null;
  const instrumental = fm(src, 'instrumental') === 'true';
  const line = src.match(/<div class="lyrics-line">([\s\S]*?<\/div>)\s*<\/div>/);
  const ja = line && plain(line[1].match(/<div class="ja">([\s\S]*?)<\/div>/)?.[1] ?? '');
  const zh = line && plain(line[1].match(/<div class="zh">([\s\S]*?)<\/div>/)?.[1] ?? '');

  const { buf, px, rect } = baseBuffer(seedOf(id));
  // 封面: 縮成 32×32 再每格放大 2 倍 = 64×64 的馬賽克 (跟歌曲頁 hero 背景同一種顆粒)
  if (cover) {
    const raw = await sharp(path.join(ROOT, 'public', cover)).resize(32, 32, { fit: 'cover' }).removeAlpha().raw().toBuffer();
    rect(13, 13, 66, 66, P.deep);
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      const i = (y * 32 + x) * 3;
      rect(14 + x * 2, 14 + y * 2, 2, 2, [raw[i], raw[i + 1], raw[i + 2]]);
    }
  }
  const x0 = cover ? 88 : 14, tw = 226 - x0;
  // 文字底下的星星清掉, 不然貼在字旁邊像多出來的標點
  rect(x0 - 8, 8, tw + 12, 73, P.bg);
  rect(8, 81, 222, 38, P.bg);
  // 歌名一律不截斷: 24px 一行 → 20px 一行 → 20px 兩行。兩行的時候歌手和專輯也縮成同一套 10px 的字, 每一行之間才留得出跟單行一樣的空
  const title24 = await measure(title, 24) <= tw;
  const rows = title24 || await measure(title, 20, 'JP10') <= tw ? [title] : await twoRows(title, 20, 'JP10', tw);
  if (!rows) throw new Error(`${id}: 歌名 20px 兩行放不下: ${title}`);
  const two = rows.length > 1, GAP = two ? 5 : 6;
  const sub = two || await measure(artist, 12) > tw ? [10, 'JP10'] : [12, 'JP12'];   // 太長的掛名也用 10px
  if (await measure(artist, ...sub) > tw) throw new Error(`${id}: 歌手一行放不下: ${artist}`);
  const lines = [[artist, ...sub, P.dim], ...rows.map(r => [r, ...title24 ? [24, 'JP12'] : [20, 'JP10'], P.gold]), ...album ? [[album, ...sub, P.light]] : []];
  // 一行一行往下排: 照字實際的高度算 (字框上面有空白), 歌名的兩行之間少一格, 整塊對齊封面的中線
  const gapAt = i => i === 0 ? 0 : lines[i][3] === P.gold && lines[i - 1][3] === P.gold ? GAP - 1 : GAP;
  const COVER_MID = 46;
  let ty = Math.round(COVER_MID - lines.reduce((a, l, i) => a + INK[l[1]][1] + gapAt(i), 0) / 2);
  const texts = lines.map(([str, size, fam, c], i) => {
    const top = ty + gapAt(i);
    ty = top + INK[size][1];
    return t(str, x0, top - INK[size][0], size, fam, c);
  });
  if (ja && !instrumental) {
    // 第一句歌詞: 12px 放不下就 10px, 還放不下 10px 兩行
    const lyric = async (str, lang) => {
      if (await measure(str, 12, lang + '12') <= LYRIC_W) return { rows: [str], size: 12, fam: lang + '12' };
      const small = await measure(str, 10, lang + '10') <= LYRIC_W ? [str] : await twoRows(str, 10, lang + '10', LYRIC_W);
      if (!small) throw new Error(`${id}: 歌詞 10px 兩行放不下: ${str}`);
      return { rows: small, size: 10, fam: lang + '10' };
    };
    // 譯文跟原文一樣的 (整句英文) 只印一次, 放在歌詞那一區的中間
    const parts = [[await lyric(ja, 'JP'), P.text], ...zh && zh !== ja ? [[await lyric(zh, 'TC'), P.dim]] : []];
    const tight = parts.some(([p]) => p.rows.length > 1);
    let y = tight ? 82 : parts.length > 1 ? 86 : 94;
    for (const [p, color] of parts) {
      for (const r of p.rows) { texts.push(t(r, 14, y, p.size, p.fam, color)); y += p.size; }
      y += tight ? 2 : 4;
    }
  } else if (instrumental) {
    texts.push(t('Instrumental', 14, 94, 12, 'TC12', P.text));
  } else {
    texts.push(t('翻譯中', 14, 86, 12, 'TC12', P.text));
    texts.push(t('日文歌翻譯', 14, 102, 12, 'TC12', P.dim));
  }
  await assertLayout(id, texts, x0);
  save(`song/${id}.png`, await compose(buf, texts));
}
// 每段字實際的筆畫都要在自己的範圍裡 (封面右邊、封面下面、不碰到框), 彼此不重疊; 封面旁邊那幾行之間至少空 3 格
async function assertLayout(id, texts, x0) {
  const boxes = [];
  for (const node of texts) {
    const ink = await textLayer([node]);
    const b = { x: W, y: H, r: -1, b: -1, str: node.props.children };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (ink[(y * W + x) * 4 + 3]) {
      b.x = Math.min(b.x, x); b.y = Math.min(b.y, y); b.r = Math.max(b.r, x); b.b = Math.max(b.b, y);
    }
    const left = b.y < 80 ? x0 : 14;
    if (b.x < left || b.r > 228 || b.y < 8 || b.b > 118) throw new Error(`${id}: 字超出範圍 ${JSON.stringify(b)}`);
    const air = o => o.y < 80 && b.y < 80 ? 3 : 0;
    const hit = boxes.find(o => o.x <= b.r && b.x <= o.r && o.y <= b.b + air(o) && b.y <= o.b + air(o));
    if (hit) throw new Error(`${id}: 字疊在一起或太擠 ${JSON.stringify([hit, b])}`);
    boxes.push(b);
  }
}

// ---------- 靜態頁 ----------
// planet: 框的顏色 (palette[1]) + 右側的行星, 跟那一頁在選單上的星球 (site-nav.json) 同一顆; 有 art 的改貼那張像素圖 (repo 裡的路徑), 不畫行星
// ガチャ的機台: art/gacha/og_machine.aseprite 'machine' 圖層匯出;
//   標題 24px 會壓到機台, 改用 10px 字 ×2
const PAGES = {
  // 月亮用翻譯頁天上那一張: 看得出月海, 不是一顆灰色的球
  'lyric-universe': { planet: 'moon', title: '歌詞宇宙', art: { file: 'scripts/og-assets/og_earth_moon.webp', x: 180, y: 10 },
                      lines: [['用資料回答：', 'TC12'], ['她的歌詞世界是由什麼構成的。', 'TC12']], tag: 'IMAGERY・COLOR・WORDS' },
  'star-map': { planet: 'uranus', title: '歌詞星圖', lines: [['每一句歌詞都是一顆星', 'TC12'], ['意思相近的句子聚在一起', 'TC12']], tag: 'LYRICS・STARS' },
  'gacha': { planet: 'jupiter', title: '小物ガチャ', titleFont: [20, 'JP10'], art: { file: 'scripts/og-assets/og_machine.png', x: 150, y: 4 },
             lines: [['每天轉三次', 'TC12'], ['收集歌曲中的小物', 'TC12']], tag: 'GACHA' },
  'kwic': { planet: 'orbit', title: '歌詞索引', lines: [['Key Word In Context', 'JP12'], ['以原形檢索，包含各種活用形', 'TC12']], tag: 'KWIC' },
};
async function page(name) {
  const cfg = PAGES[name], planet = nav.planets[cfg.planet];
  const { buf, px, rect } = baseBuffer(seedOf(name), planet.palette[1]);
  const [titleSize, titleFam] = cfg.titleFont ?? [24, 'JP12'];
  const texts = [
    t('にしな', 14, 12, 12, 'JP12', P.dim),
    t(cfg.title, 14, 30, titleSize, titleFam, P.gold),
    ...cfg.lines.map(([s, fam], i) => t(s, 14, 62 + i * 16, 12, fam, i ? P.dim : P.text)),
    t(cfg.tag, 14, 102, 12, 'JP12', P.light),
  ];
  rect(12, 10, 164, 106, P.bg);
  if (cfg.art) await drawArt(px, rect, cfg.art, texts);
  else drawOrb(px, 178, 8, planet);
  save(`${name}.png`, await compose(buf, texts));
}
// 像素圖 (讀 raw RGBA) 原尺寸貼在框內 (x 4..235, y 4..120)。貼之前星星多清三處:
// 字左邊 x 4..13 (行首的像項目符號)、每段字筆畫周圍 2 格 (像標點 / 變音符號)、圖周圍 2 格 (黏在圖的外框線上像髒點)
async function drawArt(px, rect, { file, x: ox, y: oy }, texts) {
  const inFrame = (x, y) => x >= 4 && x <= 235 && y >= 4 && y <= 120;
  const clearAround = (x, y) => {
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if (inFrame(x + i, y + j)) px(x + i, y + j, P.bg);
  };
  rect(4, 10, 10, 106, P.bg);
  const glyph = await textLayer(texts);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (glyph[(y * W + x) * 4 + 3]) clearAround(x, y);
  const { data, info } = await sharp(path.join(ROOT, file)).ensureAlpha().raw()
    .toBuffer({ resolveWithObject: true });
  const at = (x, y) => (y * info.width + x) * 4;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++)
    if (data[at(x, y) + 3] >= 128) clearAround(ox + x, oy + y);
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    const k = at(x, y);
    if (data[k + 3] >= 128 && inFrame(ox + x, oy + y)) px(ox + x, oy + y, [data[k], data[k + 1], data[k + 2]]);
  }
}

// ---------- 運作方式 ----------
// 標題 + 七個步驟的圖示 (四個一排、三個一排, 前一步接一個箭頭到下一步)
async function howItWorks() {
  const { buf, rect } = baseBuffer(seedOf('how-nca-works'), nav.planets.belt.palette[1]);
  rect(8, 8, 224, 111, P.bg);
  const title = fm(readFileSync(path.join(ROOT, 'src/docs/how-nca-works.mdx'), 'utf-8'), 'title');
  const colors = { '#': P.text, '+': P.dim, '*': P.gold };
  const PITCH = 58, SIZE = 32, ROWS = [STEP_ICONS.slice(0, 4), STEP_ICONS.slice(4)];
  ROWS.forEach((icons, r) => {
    const x0 = (W - ((icons.length - 1) * PITCH + SIZE)) / 2 + r * 9, y = 44 + r * 38;   // 第二排前面多一個箭頭, 往右讓一半
    icons.forEach((icon, i) => {
      const x = x0 + i * PITCH;
      drawIcon(rect, icon, x, y, 2, colors);
      if (r || i) {   // 箭頭: 一格一格的方塊, 跟頁面上流程圖的箭頭同一種畫法
        const ax = x - 19, ay = y + 14;
        rect(ax, ay, 2, 2, P.dim); rect(ax + 4, ay, 2, 2, P.dim);
        [3, 2, 1].forEach((n, k) => rect(ax + 8 + k * 2, ay + 1 - n * 2 + 1, 2, n * 4 - 2, P.dim));
      }
    });
  });
  const tw = await measure(title, 20, 'TC10');
  save('../images/about/how-nca-works.png', await compose(buf, [t(title, Math.round((W - tw) / 2), 9, 20, 'TC10', P.gold)]));
}

// ---------- 年度回顧 ----------
// 跟 src/pages/year/<年>.astro 用同一份資料、同一種算法, 圖卡上的數字才會跟頁面一致。
// 印在圖上的數字另外存進 og-assets/year-numbers.json: 資料變了、圖沒有重畫的時候 check_sync.py 會提醒
const readJson = rel => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf-8'));
async function year(Y) {
  const stops = readJson('live/data/tour_stops.json').tours.flatMap(t => t.stops).filter(s => s.date.startsWith(Y));
  const fests = readJson('live/data/nishina_live_events.json').appearance.filter(a => (a.event_date ?? '').startsWith(Y));
  const sid = tr => tr.matched_song_id ?? `title:${tr.title}`;
  const songs = new Set(readJson('src/data/setlists.json').tours
    .filter(t => t.tracks.length > 0 && t.date.startsWith(Y)).flatMap(t => t.tracks.map(sid)));
  const translated = Object.values(readJson('src/data/translation_dates.json'))
    .filter(d => (d.translated ?? '').startsWith(Y)).length;
  const file = path.join(ROOT, 'scripts/og-assets/year-numbers.json');
  const printed = existsSync(file) ? JSON.parse(readFileSync(file, 'utf-8')) : {};
  printed[Y] = { stops: stops.length, fests: fests.length, songs: songs.size, translated };
  writeFileSync(file, JSON.stringify(printed, null, 2) + '\n');
  const planet = nav.planets.mercury;      // 跟年表同一顆, 頁面也是
  const { buf, px, rect } = baseBuffer(seedOf(`year-${Y}`), planet.palette[1]);
  rect(12, 10, 164, 106, P.bg);
  drawOrb(px, 178, 8, planet);
  save(`year-${Y}.png`, await compose(buf, [
    t('にしな', 14, 12, 12, 'JP12', P.dim),
    t(`${Y} 年度回顧`, 14, 30, 24, 'TC12', P.gold),
    t(`巡演 ${stops.length} 場 · 音樂祭與活動 ${fests.length} 場`, 14, 62, 12, 'TC12', P.text),
    t(`巡演曲目 ${songs.size} 首 · 翻譯 ${translated} 首`, 14, 78, 12, 'TC12', P.dim),
    t(`cat ${Y}.log`, 14, 102, 12, 'JP12', P.light),
  ]));
}
const YEARS = ['2026'];

// ---------- 完整 Live、留席 ----------
const args = process.argv.slice(2);
if (['full', 'partial'].includes(args[0])) { await drawCards(args[0], { force: args.includes('--force'), noFrames: args.includes('--no-frames') }); process.exit(0); }
// year-2026 這種參數只重畫那一年的圖卡, 靜態頁名稱 (gacha …) 只重畫那一頁
const HOW = 'how-nca-works';
const isYear = a => /^year-\d{4}$/.test(a), isPage = a => Object.hasOwn(PAGES, a) || a === HOW;
for (const a of args.filter(isYear)) await year(a.slice(5));
for (const a of args.filter(isPage)) await (a === HOW ? howItWorks() : page(a));
const only = args.filter(a => !isYear(a) && !isPage(a));
if (args.length && !only.length) process.exit(0);
const ids = only.length ? only : readdirSync(path.join(ROOT, 'src/content/translations'))
  .filter(f => /\.mdx?$/.test(f)).map(f => f.replace(/\.mdx?$/, ''));
for (const id of ids) await song(id);
if (!only.length) { for (const name of Object.keys(PAGES)) await page(name); await howItWorks(); }
if (!only.length) for (const Y of YEARS) await year(Y);
if (!only.length) for (const kind of ['full', 'partial']) await drawCards(kind);
