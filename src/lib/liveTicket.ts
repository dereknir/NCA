/**
 * 完整 Live 的票根: 照日本超商發券的實體票排的一張紀念票 (2400×1260, 畫的時候用 1200×630 的座標 ×2)
 * - 票紙: 全部是現場片段 = 淡綠; 有用 MV 等非現場版本補 = 淡粉
 * - 底紋: 網點排出來的「247」(にしな), 或這首歌現場最常唱到的一句鋪成細字
 * - 左邊副券的條碼就是這首歌: 一條是一句歌詞, 粗細是那一句唱多久, 換段的地方空隙比較大
 * - 會場 = 瀏覽器 ・ 裝置; 開場 = 打開這一頁的時間; 開演 = 按下票根的時間
 * - 座位那一行 = 按的當下聽到第幾段、第幾句 (還沒播 = 01 段 01 句)
 * - 最下面: 発券 (這個站的網址)、票號 (日期時間)、非官方紀念券的聲明、掃了會到這一頁的 QR
 * 這支只在打開票根時才載入 (LiveTicket.astro 用 import() 抓), 字型跟 QR 的程式也是那時才拿。
 */
export type TicketOpts = {
  title: string;
  cover: HTMLImageElement | null;
  segs: { from: number; to: number }[];
  L: number[];               // 每一句唱多久 (秒)
  nonLive: boolean;
  hook: string;              // 現場最常唱到的一句 (底紋用)
  mark: '247' | 'lyric';
  line: number;              // 現在聽到第幾句 (0 起算; 還沒播 = -1)
  opened: Date;
  now: Date;
  host: string;
  url: string;
  ua: string;
};

const W = 1200, H = 630, SCALE = 2;
const TK = { x: 38, y: 60, w: 1124, h: 510 };
const INK = '#1d1d1b';
const FONT = '"Zen Kaku Gothic New", "Hiragino Sans", "Noto Sans JP", "Yu Gothic", sans-serif';
const FONTS_CSS = 'https://fonts.googleapis.com/css2?family=Zen+Kaku+Gothic+New:wght@500;700&display=swap';
const TINT = {
  green: { paper: ['#e3f3dc', '#f4faee', '#fbfdf8'], stub: '#fbfdf8', perf: '#b9c9b0', dot: '110,165,100', micro: 'rgba(95,150,88,.30)', sub: '#55604f' },
  pink: { paper: ['#fbdfe7', '#fdf1f4', '#fffafb'], stub: '#fffafb', perf: '#dbb8c3', dot: '205,120,150', micro: 'rgba(196,110,140,.30)', sub: '#6b5258' },
};

const p2 = (v: number) => String(v).padStart(2, '0');
/** 半形數字、冒號換成全形 (實體票的日期、座位都是全形) */
const fw = (v: string | number) => String(v).replace(/[0-9:]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xFEE0));
const hm = (d: Date) => `${p2(d.getHours())}:${p2(d.getMinutes())}`;
const WD = ['日', '月', '火', '水', '木', '金', '土'];

/** 會場那一行: 用什麼看的。認不出來的寫 Browser / Device, 不硬猜 */
export function venue(ua: string): string {
  const browser = /Edg(e|A|iOS)?\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\/|FxiOS\//.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const device = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
    : /Macintosh|Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux|CrOS/.test(ua) ? 'Linux' : 'Device';
  return `${browser} ・ ${device}`;
}

/** 座位那一行: 第幾段、第幾句 (1 起算)。句子不在任何一段裡 (沒人拍到、跳過的) 就算在前一段 */
export function seat(line: number, segs: { from: number; to: number }[]): { seg: number; line: number } {
  const at = Math.max(0, line);
  let k = 0;
  segs.forEach((s, i) => { if (at >= s.from) k = i; });
  return { seg: k + 1, line: at + 1 };
}

let fontsCss: Promise<void> | null = null;
let fontsSlow = false;
async function loadFonts(text: string) {
  fontsCss ??= new Promise<void>(res => {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = FONTS_CSS;
    l.onload = l.onerror = () => res();
    document.head.append(l);
  });
  if (fontsSlow) return;
  // 字型卡住不回: 最多等 4 秒, 等不到就用系統的黑體畫
  let timer = 0;
  await Promise.race([
    fontsCss.then(() => Promise.all([
      document.fonts.load(`500 30px "Zen Kaku Gothic New"`, text), document.fonts.load(`700 60px "Zen Kaku Gothic New"`, text),
    ])).catch(() => {}),
    new Promise<void>(res => { timer = window.setTimeout(() => { fontsSlow = true; res(); }, 4000); }),
  ]);
  clearTimeout(timer);
}

type G = CanvasRenderingContext2D;
/** 畫一串字, 回傳寬度。align: 'l' 從 x 往右、'r' 到 x 為止、'c' 以 x 為中心 */
function text(g: G, s: string, x: number, y: number, px: number, o: { w?: number; ls?: number; align?: 'l' | 'r' | 'c'; color?: string } = {}) {
  g.font = `${o.w ?? 500} ${px}px ${FONT}`;
  (g as G & { letterSpacing?: string }).letterSpacing = `${o.ls ?? 0}px`;
  g.fillStyle = o.color ?? INK;
  g.textBaseline = 'alphabetic';
  const w = g.measureText(s).width;
  g.fillText(s, o.align === 'r' ? x - w : o.align === 'c' ? x - w / 2 : x, y);
  return w;
}
/** 量一段字的寬度 (跟 text() 同樣的字型設定, 但不畫) */
function measure(g: G, s: string, px: number, ls = 0, w = 500) {
  g.font = `${w} ${px}px ${FONT}`;
  (g as G & { letterSpacing?: string }).letterSpacing = `${ls}px`;
  return g.measureText(s).width;
}
/** 大小字混排的一行 (數字大、單位小), 靠右對齊到 x; parts: [字, 字級, 後面留多少] */
function mixedRight(g: G, parts: [string, number, number][], x: number, y: number, ls: number) {
  const widths = parts.map(([s, px]) => { g.font = `500 ${px}px ${FONT}`; (g as G & { letterSpacing?: string }).letterSpacing = `${px > 30 ? ls : 1}px`; return g.measureText(s).width; });
  let cx = x - widths.reduce((a, b) => a + b, 0) - parts.reduce((a, p) => a + p[2], 0);
  parts.forEach(([s, px, gap], i) => { text(g, s, cx, y, px, { ls: px > 30 ? ls : 1 }); cx += widths[i] + gap; });
}

/** 網點排出來的大字: 先把字畫在小畫布上, 一格一格看有沒有墨, 有就點一顆 */
function halftone(g: G, str: string, x: number, y: number, cols: number, rows: number, cell: number, rgb: string) {
  const c = document.createElement('canvas');
  c.width = cols * 4; c.height = rows * 4;
  const m = c.getContext('2d')!;
  m.font = `700 ${Math.round(rows * 4 * 1.12)}px ${FONT}`;
  m.textAlign = 'center'; m.textBaseline = 'middle';
  (m as G & { letterSpacing?: string }).letterSpacing = '3px';
  m.fillText(str, c.width / 2, c.height / 2 + rows * .2);
  const d = m.getImageData(0, 0, c.width, c.height).data;
  g.fillStyle = `rgba(${rgb},.3)`;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    // 那一格中間的 2×2 取平均
    let a = 0;
    for (let v = 1; v < 3; v++) for (let u = 1; u < 3; u++) a += d[((j * 4 + v) * c.width + i * 4 + u) * 4 + 3];
    if (a / 4 < 115) continue;
    g.beginPath(); g.arc(x + i * cell + cell / 2, y + j * cell + cell / 2, cell * .42, 0, Math.PI * 2); g.fill();
  }
}

async function qrMatrix(url: string): Promise<boolean[][] | null> {
  try {
    const { default: qrcode } = await import('qrcode-generator');
    const q = qrcode(0, 'M');
    q.addData(url); q.make();
    const n = q.getModuleCount();
    return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => q.isDark(r, c)));
  } catch { return null; }
}

export async function drawTicket(cv: HTMLCanvasElement, o: TicketOpts) {
  cv.width = W * SCALE; cv.height = H * SCALE;
  const g = cv.getContext('2d')!;
  const [qr] = await Promise.all([qrMatrix(o.url), loadFonts(o.title + o.hook + 'にしな〜FULLLIVE全席自由税込開場開演段句発券非公式記念券・入場不可年月日（）０１２３４５６７８９：¥' + WD.join('') + venue(o.ua) + o.host)]);
  const C = TINT[o.nonLive ? 'pink' : 'green'];
  g.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  g.fillStyle = '#14131a'; g.fillRect(0, 0, W, H);

  // 票紙
  g.save();
  g.beginPath(); g.roundRect(TK.x, TK.y, TK.w, TK.h, 6); g.clip();
  g.translate(TK.x, TK.y);
  const grad = g.createLinearGradient(0, 0, TK.w, 0);
  grad.addColorStop(0, C.paper[0]); grad.addColorStop(.55, C.paper[1]); grad.addColorStop(1, C.paper[2]);
  g.fillStyle = grad; g.fillRect(0, 0, TK.w, TK.h);

  // 底紋
  if (o.mark === 'lyric' && o.hook) {
    g.save();
    g.translate(60, 150); g.rotate(-7 * Math.PI / 180);
    const row = [...(o.hook + '　').repeat(Math.ceil(90 / (o.hook.length + 1)))];
    // 底紋一個字一個字印: 會壓到小字的 (¥0 那一行、最下面発券 / 票號 / 聲明那一排) 整個字不印, 小字底下留白
    const KEEP_OUT = [[196, 342, 372, 372], [130, 454, 1000, 488]];   // 票紙座標 [x0, y0, x1, y1]
    const cos = Math.cos(-7 * Math.PI / 180), sin = Math.sin(-7 * Math.PI / 180);
    const adv = new Map<string, number>();
    for (const ch of new Set(row)) adv.set(ch, measure(g, ch, 17, 3));
    for (let i = 0; i < 14; i++) {
      let cx = (i % 3) * -70;
      const cy = i * 30;
      for (const ch of row) {
        const w = adv.get(ch)!;
        // 這個字在票紙上佔的範圍 (中心轉回票紙座標, 四邊各留半個字)
        const mx = cx + w / 2, my = cy - 6, px = 60 + mx * cos - my * sin, py = 150 + mx * sin + my * cos;
        if (!KEEP_OUT.some(([x0, y0, x1, y1]) => px > x0 - 10 && px < x1 + 10 && py > y0 - 10 && py < y1 + 10)) text(g, ch, cx, cy, 17, { ls: 3, color: C.micro });
        cx += w;
      }
    }
    g.restore();
  } else halftone(g, '247', 190, 160, 78, 30, 8, C.dot);

  // 左邊副券: 條碼 (= 這首歌) + 撕線
  g.fillStyle = C.stub; g.fillRect(0, 0, 92, TK.h);
  g.strokeStyle = C.perf; g.lineWidth = 3; g.setLineDash([9, 7]);
  g.beginPath(); g.moveTo(92.5, 0); g.lineTo(92.5, TK.h); g.stroke(); g.setLineDash([]);
  const starts = new Set(o.segs.slice(1).map(s => s.from));
  const GAP = 3, SEG = 9, dur = o.L.map(d => Math.max(d || 0, .8));
  const room = 430 - (dur.length - 1) * GAP - starts.size * (SEG - GAP), k = room / dur.reduce((a, b) => a + b, 0);
  let by = (TK.h - 430) / 2;
  g.fillStyle = INK;
  dur.forEach((d, i) => {
    if (i) by += starts.has(i) ? SEG : GAP;
    const bh = Math.max(1.5, d * k);
    g.fillRect(23, by, 46, bh); by += bh;
  });

  // 公演名 (置中在封面左邊那一塊)
  const cx = 502, tl = [...o.title].length;
  text(g, 'にしな', cx, 62, 26, { ls: 6, align: 'c' });
  // 歌名太長就縮到放得下 (最寬 760)
  let tpx = tl > 14 ? 40 : tl > 9 ? 50 : 60;
  g.font = `700 ${tpx}px ${FONT}`; (g as G & { letterSpacing?: string }).letterSpacing = '3px';
  const tw = g.measureText(o.title).width;
  if (tw > 760) tpx = Math.floor(tpx * 760 / tw);
  text(g, o.title, cx, 62 + 14 + tpx, tpx, { w: 700, ls: 3, align: 'c' });
  text(g, '〜 FULL LIVE 〜', cx, 62 + 14 + tpx + 36, 22, { ls: 6, align: 'c' });

  // 會場 / 日期 開場 開演 / 席種 / 票價
  const d = o.now;
  text(g, venue(o.ua), 140, 246, 32, { ls: 3 });
  let x = 140 + text(g, `${fw(d.getFullYear())}年${fw(p2(d.getMonth() + 1))}月${fw(p2(d.getDate()))}日（${WD[d.getDay()]}）`, 140, 290, 28, { ls: 1 }) + 26;
  x += text(g, fw(hm(o.opened)), x, 290, 28, { ls: 1 }) + 8;
  x += text(g, '開場', x, 288, 18, { ls: 1 }) + 16;
  x += text(g, fw(hm(d)), x, 290, 28, { ls: 1 }) + 8;
  text(g, '開演', x, 288, 18, { ls: 1 });
  text(g, '全席自由', 140, 336, 30, { ls: 4 });
  text(g, '¥０（税込）', 210, 364, 20, { ls: 2 });

  // 座位那一行: 第幾段、第幾句
  const st = seat(o.line, o.segs);
  mixedRight(g, [[fw(p2(st.seg)), 44, 8], ['段', 22, 16], [fw(p2(st.line)), 44, 8], ['句', 22, 0]], 990, 358, 3);

  // 最下面一排: 先放右邊的聲明, 網址和票號排進剩下的空間。
  // 預覽站的網址很長 (nca-git-develop-…vercel.app), 照原本的字級會把票號推到聲明上 → 先縮網址的字, 還不夠就截短
  const warnW = text(g, '＜非公式記念券・入場不可＞', 990, 474, 18, { ls: 2, align: 'r' });
  const no = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}${hm(d).replace(':', '')}`;
  x = 140 + text(g, '発券：', 140, 474, 16, { ls: 2 }) + 10;
  const space = 990 - warnW - 28 - x, noW = measure(g, no, 16, 2);   // 網址 + 間距 + 票號能用的寬度
  let host = o.host, hp = 20, gap = 44;
  while (hp > 13 && measure(g, host, hp, 2) + gap + noW > space) { hp--; gap = Math.max(24, gap - 4); }
  if (measure(g, host, hp, 2) + gap + noW > space) {
    while (host.length > 4 && measure(g, host + '…', hp, 2) + gap + noW > space) host = host.slice(0, -1);
    host += '…';
  }
  x += text(g, host, x, 475, hp, { ls: 2 }) + gap;
  text(g, no, x, 474, 16, { ls: 2, color: C.sub });
  if (qr) {
    const S = 88, q0 = { x: TK.w - 30 - S, y: 398 }, n = qr.length, cell = (S - 8) / n;
    g.fillStyle = '#fff'; g.fillRect(q0.x, q0.y, S, S);
    g.fillStyle = INK;
    qr.forEach((r, j) => r.forEach((on, i) => { if (on) g.fillRect(q0.x + 4 + i * cell, q0.y + 4 + j * cell, cell + .15, cell + .15); }));
  }

  // 右上角斜貼一張封面 (跟抄歌詞卡片的拍立得同一個手法)
  if (o.cover && o.cover.naturalWidth) {
    g.save();
    g.translate(TK.w - 40 - 86, 34 + 98); g.rotate(5 * Math.PI / 180);
    g.shadowColor = 'rgba(0,0,0,.22)'; g.shadowBlur = 14; g.shadowOffsetY = 6;
    g.fillStyle = '#fff'; g.fillRect(-86, -98, 172, 196);
    g.shadowColor = 'transparent';
    g.drawImage(o.cover, -76, -88, 152, 152);
    g.restore();
  }
  g.restore();
}
