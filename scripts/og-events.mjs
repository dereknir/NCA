/**
 * og-events.mjs — 公演史、年表、出演足跡、宇宙四頁的 OG 分享圖 (1200×630 像素風, 畫法見 og-lib.mjs)
 *
 * 用法 (repo root):  node scripts/og-events.mjs [concerts] [timeline] [footprint] [galaxy]   不帶參數就四張都畫
 *   → public/og/concerts.png    最近三場巡演的票根 (名稱、期間從 tour_stops.json 來)
 *   → public/og/timeline.png    時間軸: 每張單曲 / 專輯的封面放在發行那個月, 軸上亮的格子是有官方消息的月份
 *   → public/og/footprint.png   日本地圖, 顏色跟頁面上的地圖同一套: 藍 = 有出演, 金 = 只有單獨公演, 兩種都有的在藍底上加一個金點
 *   → public/og/galaxy.png      太陽和八顆行星, 用頁面自己的著色器畫 (public/galaxy/index.html, 開一個無頭瀏覽器取圖)
 * live/data/、data/apple_tracks.json 更新或新增歌曲後重跑。
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { Resvg } from '@resvg/resvg-js';
import { ROOT, W, H, P, baseBuffer, t, compose, measure, twoRows } from './og-lib.mjs';

const text = rel => readFileSync(path.join(ROOT, rel), 'utf-8');
const json = rel => JSON.parse(text(rel));
const { planets } = json('src/data/site-nav.json');
const { tours } = json('live/data/tour_stops.json');

async function render(name, planet, draw) {
  const { buf, px, rect } = baseBuffer(name.length * 7919 + 20210625, planets[planet].palette[1]);
  const texts = await draw({ px, rect });
  const out = await compose(buf, texts, { palette: false });
  mkdirSync(path.join(ROOT, 'public/og'), { recursive: true });
  writeFileSync(path.join(ROOT, 'public/og', `${name}.png`), out);
  console.log(`✓ public/og/${name}.png (${(out.length / 1024).toFixed(0)}KB)`);
}
/** 圖縮成 n×n 貼在 (ox, oy) */
async function tile(rect, file, n, ox, oy) {
  const raw = await sharp(path.join(ROOT, 'public', file)).resize(n, n, { fit: 'cover' }).removeAlpha().raw().toBuffer();
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 3;
    rect(ox + x, oy + y, 1, 1, [raw[i], raw[i + 1], raw[i + 2]]);
  }
}

// ---------- 公演史: 票根 ----------
const PAPER = [239, 231, 211], PAPER_LO = [214, 203, 178], INK = [42, 34, 58], INK_DIM = [120, 108, 116];
const BANDS = [[214, 72, 92], [46, 98, 190], [38, 132, 108]];
async function concerts({ rect }) {
  rect(8, 8, 86, 111, P.bg);
  const TW = 128, TH = 35, STUB = 24;
  const texts = [
    t('にしな', 14, 12, 12, 'JP12', P.dim), t('公演史', 14, 30, 24, 'JP12', P.gold),
    t('SETLIST', 14, 86, 12, 'JP12', P.text), t('参戦記録', 14, 102, 12, 'JP12', P.dim),
  ];
  const last = tours.slice(-3).reverse();
  for (const [i, tour] of last.entries()) {
    const x = [101, 97, 104][i], y = 9 + i * 37, sx = x + TW - STUB;   // sx = 撕票線
    rect(x - 2, y - 2, TW + 4, TH + 4, P.bg);
    rect(x + 1, y + 1, TW, TH, [4, 4, 10]);                              // 影子
    rect(x, y, TW, TH, PAPER);
    rect(x, y + TH - 1, TW, 1, PAPER_LO);
    rect(x, y, 5, TH, BANDS[i]); rect(sx + 1, y, STUB - 1, 5, BANDS[i]);
    for (let k = 1; k < TH; k += 3) rect(sx, y + k, 1, 2, PAPER_LO);      // 撕票線的孔
    for (const ny of [y - 1, y + TH - 2]) { rect(sx - 2, ny, 5, 3, P.bg); rect(sx - 1, ny === y - 1 ? ny + 3 : ny - 1, 3, 1, P.bg); }   // 上下兩個半圓缺口
    // 副券上的條碼: 粗細照公演的資料排, 每張不一樣
    let bx = sx + 5, code = [...(tour.id + tour.period)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
    while (bx < x + TW - 3) { const w = 1 + (code & 1); rect(bx, y + 9, Math.min(w, x + TW - 3 - bx), TH - 14, INK); bx += w + 1 + ((code >> 1) & 1); code = (code >>> 2) || 0x9e37; }
    // 名稱: 「」裡面那一段。12px 放不下就 10px, 再放不下 8px 兩行
    const name = tour.name.match(/「(.+?)」/)?.[1] ?? tour.name, room = TW - STUB - 13;
    let rows = [name], size = 12;
    if (await measure(name, 12) > room) {
      size = await measure(name, 10, 'JP10') <= room ? 10 : 8;
      if (size === 8) rows = await twoRows(name, 8, 'JP8', room) ?? [];
      if (!rows.length) throw new Error(`公演名稱放不下: ${name}`);
    }
    const top = rows.length > 1 ? 2 : size === 10 ? 9 : 8;   // 兩行的時候不印歌手名, 讓出一行
    if (rows.length === 1) texts.push(t('にしな', x + 9, y, 8, 'JP8', INK_DIM));
    texts.push(...rows.map((s, k) => t(s, x + 9, y + top + k * 9, size, `JP${size}`, INK)),
      t(tour.period.replace(' - ', '-'), x + 9, y + 23, 8, 'JP8', INK_DIM));
  }
  return texts;
}

// ---------- 年表: 時間軸 ----------
/** 每張封面第一次出現的發行日 (同一張封面算一次)。日期照 Apple Music; 那邊還沒有日期、或沒有這首的, 用歌曲頁的 publishDate */
function releases() {
  const base = s => s.replace(/\s*[([].*$/, '').trim(), dates = {};
  for (const { name, releaseDate: d } of Object.values(json('data/apple_tracks.json').tracks))
    if (d && (!dates[base(name)] || d < dates[base(name)])) dates[base(name)] = d;
  const covers = {};
  for (const f of readdirSync(path.join(ROOT, 'src/content/translations'))) {
    const src = text(`src/content/translations/${f}`), get = k => src.match(new RegExp(`^${k}:\\s*"?(.*?)"?\\s*$`, 'm'))?.[1];
    const cover = get('coverImage'), date = dates[base(get('title') ?? '')] ?? get('publishDate');
    if (!cover) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) throw new Error(`${f}: 找不到發行日, 封面排不上時間軸`);
    if (!covers[cover] || date < covers[cover]) covers[cover] = date;
  }
  return Object.entries(covers).map(([cover, date]) => ({ cover, date })).sort((a, b) => a.date.localeCompare(b.date));
}
async function timeline({ rect }) {
  const news = json('live/data/nishina_news_classified.json').map(n => n.date.split('.').map(Number));
  const y0 = Math.min(...news.map(n => n[0])), years = Math.max(...news.map(n => n[0])) - y0 + 1;
  const X0 = 12, SPAN = W - X0 * 2, AXIS = 100, N = 15, ROWS = 3;
  const at = (y, m, d = 15) => X0 + (y - y0 + (m - 1 + d / 31) / 12) / years * SPAN;
  rect(8, 8, 70, 36, P.bg); rect(4, 44, W - 8, 76, P.bg);
  // 封面: 對準發行日往左右排, 下面那一排滿了往上疊
  const ends = Array(ROWS).fill(X0 - 2);
  for (const { cover, date } of releases()) {
    const [y, m, d] = date.split('-').map(Number);
    if (y < y0) continue;
    const want = Math.min(Math.round(at(y, m, d) - N / 2), W - X0 - N);
    let r = ends.findIndex(e => e + 1 <= want);
    if (r < 0) r = ends.indexOf(Math.min(...ends));
    const x = Math.max(want, ends[r] + 1);
    if (x + N > W - 8) throw new Error(`時間軸排不下: ${cover}`);
    ends[r] = x + N;
    await tile(rect, cover, N, x, AXIS - 4 - (r + 1) * (N + 1));
  }
  // 軸: 每年一格刻度, 有消息的月份亮起來
  rect(X0, AXIS, SPAN, 1, P.dim);
  for (let i = 0; i <= years; i++) rect(Math.min(Math.round(X0 + i * SPAN / years), W - X0 - 1), AXIS - 2, 1, 5, P.light);
  for (const [y, m] of news) rect(Math.round(at(y, m)) - 1, AXIS - 1, 2, 3, P.gold);
  const labels = [];
  for (let i = 0; i < years; i++) {
    const s = String(y0 + i), w = await measure(s, 12);
    labels.push(t(s, Math.round(X0 + (i + .5) * SPAN / years - w / 2), AXIS + 2, 12, 'JP12', P.dim));
  }
  return [t('にしな', 12, 6, 12, 'JP12', P.dim), t('年表', 12, 16, 24, 'JP12', P.gold), ...labels];
}

// ---------- 出演足跡: 日本地圖 ----------
async function footprint({ px, rect }) {
  const japan = json('live/data/japan_paths.json');
  // 場地 → 都道府縣的規則直接取自頁面的範本, 圖和頁面才會一致
  const geo = [...text('live/footprint.template.html').match(/const GEO = \[([\s\S]*?)\];/)[1].matchAll(/\['([^']+)','([^']+)'\]/g)];
  const solo = new Set(tours.flatMap(x => x.stops.map(s => s.pref))), app = new Set();   // 單獨公演 / 音樂祭和活動
  for (const ev of json('live/data/nishina_live_events.json').appearance) {
    const hit = geo.find(([, k]) => `${ev.name} ${ev.venue || ''}`.includes(k));
    if (hit) app.add(hit[2]);
  }
  const lit = new Set([...solo, ...app]);
  const names = Object.keys(japan.prefs), OKI = '沖縄';
  /** 把這幾個縣縮成 mw×mh 格貼在 (ox, oy), box = 原圖座標的 [x, y, 寬, 高]; 回傳原圖座標 → 格子 */
  async function map(list, box, ox, oy, mw, mh) {
    // 每個縣塗一個編號色, 放大畫再逐格取最多的那一色: 縣界和島都留得住
    const K = 8, svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${mw * K}" height="${mh * K}" viewBox="${box.join(' ')}" shape-rendering="crispEdges">`
      + list.map(n => `<path d="${japan.prefs[n].d}" fill="rgb(${names.indexOf(n) + 1},0,0)"/>`).join('') + '</svg>';
    const { data } = await sharp(new Resvg(svg, { font: { loadSystemFonts: false } }).render().asPng()).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const cell = new Uint8Array(mw * mh);
    for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
      const n = new Map();
      for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) {
        const k = ((y * K + j) * mw * K + x * K + i) * 4, id = data[k + 3] ? data[k] : 0;
        n.set(id, (n.get(id) ?? 0) + 1);
      }
      const land = K * K - (n.get(0) ?? 0);
      n.delete(0);
      if (land >= K * K * .35) cell[y * mw + x] = [...n].sort((a, b) => b[1] - a[1])[0][0];
    }
    const id = (x, y) => x < 0 || y < 0 || x >= mw || y >= mh ? 0 : cell[y * mw + x];
    const each = f => { for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) if (id(x, y)) f(x, y, id(x, y)); };
    each((x, y, n) => {
      const c = app.has(names[n - 1]) ? BLUE : solo.has(names[n - 1]) ? GOLD : NONE;
      const border = [id(x + 1, y), id(x, y + 1)].some(o => o && o !== n), coast = !id(x, y - 1) || !id(x - 1, y);
      px(ox + x, oy + y, c[border ? 2 : coast ? 1 : 0]);
    });
    for (const n of list) if (solo.has(n) && app.has(n)) {
      const x = ox + Math.round((japan.prefs[n].cx - box[0]) * mw / box[2]), y = oy + Math.round((japan.prefs[n].cy - box[1]) * mh / box[3]);
      rect(x - 1, y - 1, 3, 3, P.gold); px(x - 1, y - 1, [255, 240, 176]);
    }
  }
  // 一種顏色三階: 面、海岸的亮邊、縣界
  const BLUE = [[61, 99, 255], [118, 146, 255], [38, 62, 176]], GOLD = [P.gold, [250, 226, 134], [168, 138, 40]], NONE = [[50, 64, 104], [50, 64, 104], [30, 40, 70]];
  rect(8, 8, 224, 111, P.bg);   // 不放星星: 會跟地圖上的點、小島混在一起
  // 本州到九州、北海道: 高度撐滿框; 沖繩另外放大一點擺在右下角, 用兩條線隔開
  const boxOf = list => {
    const v = list.flatMap(n => [...japan.prefs[n].d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(m => [+m[1], +m[2]]));
    const xs = v.map(p => p[0]), ys = v.map(p => p[1]), x = Math.min(...xs), y = Math.min(...ys);
    return [x, y, Math.max(...xs) - x, Math.max(...ys) - y];
  };
  const main = names.filter(n => n !== OKI), box = boxOf(main), MH = 110, MW = Math.round(box[2] * MH / box[3]);
  await map(main, box, W - 9 - MW, 8, MW, MH);
  const oki = boxOf([OKI]), OH = 9, OW = Math.round(oki[2] * OH / oki[3]);
  await map([OKI], oki, W - 11 - OW, H - 10 - OH, OW, OH);
  rect(W - 16 - OW, H - 14 - OH, OW + 8, 1, NONE[0]); rect(W - 16 - OW, H - 14 - OH, 1, OH + 6, NONE[0]);
  return [
    t('にしな', 14, 12, 12, 'JP12', P.dim), t('出演足跡', 14, 30, 24, 'JP12', P.gold),
    t(`${lit.size} 都道府県`, 14, 102, 12, 'JP12', P.text),
  ];
}

// ---------- 宇宙: 太陽在左下角, 行星照離太陽的順序排在軌道上 ----------
/** 頁面上的天體畫成 n×n 格, light = 光從哪裡來 (0–1, 左上是 0,0); 回傳每一顆的 RGBA */
async function bodies(list) {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(pathToFileURL(path.join(ROOT, 'public/galaxy/index.html')).href);
    return await page.evaluate(`((list) => {
      if (!GLP) throw new Error('這個瀏覽器沒有 WebGL, 畫不出行星');
      const cv = document.createElement('canvas');
      cv.width = cv.height = 128;
      const c = cv.getContext('2d', { willReadFrequently: true });
      return list.map(({ id, n, light }) => {
        c.clearRect(0, 0, 128, 128);
        c.drawImage(GLP.render({ ...BODIES.find(b => b.id === id), glPixels: n }, 4000, light), 0, 0);
        const d = c.getImageData(0, 0, 128, 128).data, at = k => Math.floor((k + .5) * 128 / n);
        return Array.from({ length: n * n }, (_, i) => { const k = (at(Math.floor(i / n)) * 128 + at(i % n)) * 4; return [d[k], d[k + 1], d[k + 2], d[k + 3]]; });
      });
    })(${JSON.stringify(list)})`);
  } finally { await browser.close(); }
}
async function galaxy({ px, rect }) {
  const SX = 26, SY = 104, FLAT = .62;
  // n = 直徑 (格), r = 軌道半徑, a = 在軌道上的角度 (度, 0 是正右方, 負的往上)
  const planets = [
    { id: 'mercury', n: 10, r: 62, a: -8 }, { id: 'venus', n: 14, r: 80, a: -50 }, { id: 'earth', n: 16, r: 100, a: 4 }, { id: 'mars', n: 13, r: 120, a: -38 },
    { id: 'jupiter', n: 32, r: 146, a: -12 }, { id: 'saturn', n: 44, r: 170, a: -44 }, { id: 'uranus', n: 16, r: 190, a: 2 }, { id: 'neptune', n: 15, r: 208, a: -34 },
  ].map(b => ({ ...b, x: Math.round(SX + Math.cos(b.a * Math.PI / 180) * b.r), y: Math.round(SY + Math.sin(b.a * Math.PI / 180) * b.r * FLAT) }));
  for (const { r } of planets) for (let k = 0; k < r * 7; k++) {
    const a = k / (r * 7) * Math.PI * 2, x = Math.round(SX + Math.cos(a) * r), y = Math.round(SY + Math.sin(a) * r * FLAT);
    if (x < 5 || y < 5 || x > W - 6 || y > H - 7 || (y < 54 && (x < 72 || (x < 88 && k % 3)))) continue;   // 標題那一塊不畫, 旁邊漸漸淡掉
    px(x, y, [26, 32, 56]);
  }
  rect(8, 8, 62, 44, P.bg);   // 標題底下不留星星
  const list = [{ id: 'sun', n: 116, x: SX, y: SY, light: [.5, .5] }, ...planets.map(b => {
    const m = Math.hypot(SX - b.x, SY - b.y);
    return { ...b, light: [.5 + (SX - b.x) / m * .42, .5 + (SY - b.y) / m * .42] };
  })];
  const art = await bodies(list.map(({ id, n, light }) => ({ id, n, light })));
  for (const [i, { n, x, y }] of list.entries()) for (const [k, [r, g, b, a]] of art[i].entries()) {
    const cx = x - Math.floor(n / 2) + k % n, cy = y - Math.floor(n / 2) + Math.floor(k / n);
    if (a >= 128 && cx > 3 && cy > 3 && cx < W - 4 && cy < H - 5) px(cx, cy, [r, g, b]);   // 不畫到框上
  }
  return [t('にしなの', 14, 10, 12, 'JP12', P.dim), t('宇宙', 14, 22, 24, 'JP12', P.gold)];
}

const CARDS = { concerts: ['mars', concerts], timeline: ['mercury', timeline], footprint: ['mars', footprint], galaxy: ['sun', galaxy] };
const only = process.argv.slice(2);
for (const [name, [planet, draw]] of Object.entries(CARDS)) if (!only.length || only.includes(name)) await render(name, planet, draw);
