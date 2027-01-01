// @ts-check
import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import { satteri } from '@astrojs/markdown-satteri';
import siteUrl, { siteFromEnv, shareBaseFromEnv } from './src/integrations/site-url.mjs';
import pageFonts from './src/integrations/page-fonts.mjs';
import staticFooter from './src/integrations/static-footer.mjs';
import staticGround from './src/integrations/static-ground.mjs';
import minifyPublicJs from './src/integrations/minify-public-js.mjs';

// 網站的正式網址: 環境變數 SITE_URL (規則在 site-url.mjs)。
// sitemap、canonical、og:url、RSS、robots.txt 的 Sitemap 都跟著它一起打開; 沒設就是空的, 這些都不輸出。
// 只有分享圖 (og:image、twitter:image) 例外: 沒設 SITE_URL 時, 在 Vercel 上建置就用平台給的正式網址, 不然社群平台抓不到圖。
const SITE = siteFromEnv(process.env);

// public/ 下不經 Astro 路由的靜態子站, sitemap 掃不到, 手動列 (與 NAVIGATION 對齊)
const STATIC_PAGES = ['/lyric-universe/', '/kwic/', '/star-map/', '/live/timeline/', '/live/concerts/',
  '/live/footprint/', '/gacha/'];

// 宇宙選單裡演出那兩行會出現的字 (public/js/universe.js 的 signs)
const eventText = (/** @type {{ d: string, n: string, s?: string, t?: string }[]} */ list) => list.map(e => e.n).join('') + list.filter(e => e.d >= new Date(Date.now() + 324e5).toISOString().slice(0, 10)).map(e => `${e.t ?? ''}${e.s ?? ''}`).join('') + '・下一場天後今天年前的　' + Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');

// 只負責轉到別的網址的頁 (歌湊齊之後, 留席的舊網址: src/pages/live/partial/[moved].astro)
/** @param {string} page */
function isMoved(page) {
  const file = new URL(`./dist${new URL(page).pathname}index.html`, import.meta.url);
  return existsSync(file) && readFileSync(file, 'utf-8').includes('http-equiv="refresh"');
}

// 中文的粗體: markdown 規定 `**` 前面是字、後面緊接標點 (例「是**「啟程」**。」) 時不算粗體開頭,
// 中文這樣寫很常見, 結果畫面上出現星號, 甚至跟下一組粗體配錯對。
// build 的時候: 段落 / 標題的原文裡有 ** 的, 把星號照順序兩兩換成 <strong></strong> 再重新解析
// (標籤不吃那條規則; 中間的連結、斜體照樣是 markdown)。md 照常用 ** 寫, 原檔不動。
// 行內程式碼 `…` 裡的星號、跳脫的 \*\* 不算; 單數多出來的最後一個保持原樣。
// 注意: 只改這幾個函式的內容, Astro 不會重新渲染沒改過的 md (快取在 node_modules/.astro), 本機要先刪掉那個資料夾再 build
/** @param {string} src */
function strongTags(src) {
  let open = false;
  const parts = src.split(/(`+[^`]*`+)/);   // 奇數位置是行內程式碼, 不碰
  const fixed = parts.map((/** @type {string} */ p, /** @type {number} */ i) => i % 2 ? p : p.replace(/(?<!\\)\*\*(?!\*)/g, () => (open = !open) ? '<strong>' : '</strong>'));
  if (!open) return fixed.join('');
  // 單數: 最後一個換錯了, 還原成 **
  const out = fixed.join(''), k = out.lastIndexOf('<strong>');
  return out.slice(0, k) + '**' + out.slice(k + 8);
}
/** @param {any} node satteri mdast 節點 @param {any} ctx satteri 外掛 context */
function fixBold(node, ctx) {
  const p = node.position;
  if (!p) return;
  const src = ctx.source.slice(p.start.offset, p.end.offset);
  if (!src.includes('**') || /\n\s*>/.test(src)) return;   // 引用區塊裡跨行的段落切出來會變形, 不碰
  const out = strongTags(src);
  if (out !== src) ctx.replaceNode(node, { raw: out });
}
// 表格的格子不是段落, 不能整格重新解析: 格子裡同一段文字還留著的 **…** 直接補成粗體
const BOLD = /\*\*(?=\S)([^*]*?\S)\*\*/g;
/** @param {any} node @param {any} ctx */
function fixCellText(node, ctx) {
  if (!node.value.includes('**') || ctx.parent(node)?.type !== 'tableCell') return;
  const out = [];
  let last = 0;
  for (const m of node.value.matchAll(BOLD)) {
    if (m.index > last) out.push({ type: 'text', value: node.value.slice(last, m.index) });
    out.push({ type: 'strong', children: [{ type: 'text', value: m[1] }] });
    last = m.index + m[0].length;
  }
  if (!last) return;
  if (last < node.value.length) out.push({ type: 'text', value: node.value.slice(last) });
  ctx.replaceNode(node, out);
}
const cjkBold = { name: 'cjk-bold', options: { position: true }, paragraph: fixBold, heading: fixBold, text: fixCellText };

// https://astro.build/config
export default defineConfig({
  site: SITE,
  output: 'static',
  // 純靜態網站不需要 adapter，Vercel 會自動偵測並部署
  // Astro 7 把 compressHTML default 從 true 改為 'jsx' (inline element 間空白會被吃掉)
  // 顯式設回 true 保留 v6 行為, 避免 zh/ja 混排文本被意外壓縮
  compressHTML: true,
  vite: {
    plugins: [tailwindcss()],
    build: {
      // 元件的 <script> 一律輸出成外部檔, 不內嵌: ClientRouter 換頁時如果最後一支 module script 是內嵌的,
      // 會自己補一支 <script type="module" src="data:..."> 來等它跑完, 被 CSP (script-src 沒有 data:) 擋下。
      // 只管 .js; CSS、圖片照預設 (4KB 以下內嵌)
      assetsInlineLimit: (/** @type {string} */ file) => (file.endsWith('.js') ? false : undefined),
    },
  },
  integrations: [
    mdx(),
    // sitemap-index.xml + sitemap-0.xml (要有網址才產得出來)
    ...(SITE ? [sitemap({
      // 內部工具 (robots.txt 也 Disallow)、轉址用的頁不進 sitemap
      filter: (page) => !page.includes('/admin') && !page.endsWith('/galaxy/') && !isMoved(page),
      customPages: STATIC_PAGES.map(p => new URL(p, SITE).href),
    })] : []),
    // 靜態子站的 og:image / canonical、robots.txt 的 Sitemap (沒網址時不動)
    siteUrl({ site: SITE, shareBase: shareBaseFromEnv(process.env), staticPages: STATIC_PAGES }),
    // 靜態子站的頁尾: 跟一般頁面同一份 (src/components/SiteFooter.astro)。要排在 pageFonts 前面: 頁尾的字要一起切進那頁的字型
    staticFooter({ pages: STATIC_PAGES }),
    // 靜態子站的地面和兩個角落: 跟一般頁面同一支程式印的 (src/lib/ground.mjs)。一樣排在 pageFonts 前面
    staticGround({ pages: STATIC_PAGES }),
    // 這幾頁只抓自己用到的粉圓字 (build 時從共用切片切, 資料每天更新也跟得上)。
    // 年度回顧、作品集、關於、日記、歌曲標籤頁: 粉圓原本 250~670 KB, 切完都剩 ~160 KB。
    // 完整 Live、留席的清單頁只切那兩頁本身: 粉圓只有頁首那一句說明, 其中五個字各在一片共用切片裡 (170 KB → 9 KB)。
    // 歌詞頁不用 (已經有每首歌自己的字型); 公演史那幾頁只用到第 0 片, 切了也省不到。
    // 像素字 (N74) 則是用到 site-shell.css 的每一頁都切 (全站一個大檔 94~169 KB → 每頁幾 KB)。
    // 年表 / 公演清單 / 足跡的內容是 JS 畫的 (資料在頁面 script 裡): 那些字也要餵進小檔, 不然小檔 + 大檔都抓。
    // 扭蛋的小物名、歌詞行在 objects.json 裡 (follow 會跟著 script 裡的路徑收)。
    pageFonts({
      pages: ['year', 'about', 'translations/tags', 'live/full/index.html', 'live/partial/index.html'],
      pageField: { kwic: 'zh', 'lyric-universe': 'zh' },
      pixelData: ['live/timeline', 'live/concerts', 'live/footprint', 'gacha'],
      // 完整 Live、留席: 歌詞指到座位才浮出來 (一句 = [日文, 中文, 哪一種影片])
      pixelLater: [{
        pages: ['live/full', 'live/partial'], data: ['live/full/words.json', 'live/partial/words.json'],
        faces: [{ family: 'HL-JA', from: 'PX-JA', text: d => Object.values(d).flat().map(l => l[0]).join('') },
          { family: 'HL-ZH', from: 'PX-ZH', text: d => Object.values(d).flat().map(l => l.slice(1).join('')).join('') }],
      }, {
        // 收納房間: 點了小物才出現的名字、歌詞、說明 (扭蛋的 item.js 畫的)
        pages: ['gacha/room'], data: ['gacha/objects.json'],
        faces: [{ family: 'GR-JA', from: 'PX-JA', text: d => d.songs.map((/** @type {any} */ s) => `〈${s.title}〉`).join('') + d.objects.map((/** @type {any} */ o) => o.ja ?? '').join('') },
          { family: 'GR-ZH', from: 'PX-ZH', text: d => '出現在 MV 裡的這一幕出自歌名▶ 聽看這首的現場歌詞這一段 ↗' + d.objects.map((/** @type {any} */ o) => o.name + (o.zh ?? '') + (o.scene ?? '')).join('') }],
      }, {
        // 星圖: 歌詞躺下以後才出現 (一句 = [星等, 日文, 中文, …])
        pages: ['star-map'], data: ['star-map/index.html'],
        faces: [{ family: 'SKY-JA', from: 'PX-JA', text: d => d.songs.flatMap((/** @type {any} */ s) => [s.title, ...s.lines.map((/** @type {string[]} */ l) => l[1])]).join('') },
          { family: 'SKY-ZH', from: 'PX-ZH', text: d => d.songs.flatMap((/** @type {any} */ s) => s.lines.map((/** @type {string[]} */ l) => l[2])).join('') }],
      }, {
        // 宇宙選單: 下一場、N 年前的今天的演出名稱, 每一頁都打得開, 所以寫在選單自己的樣式裡
        css: 'css/universe.css', data: ['live/events.json'],
        faces: [{ family: 'UV-ZH', from: 'PX-ZH', text: eventText }, { family: 'UV-JA', from: 'PX-JA', text: eventText }],
      }],
    }),
    // public/js/ 的外殼 JS 送出去前壓過 (原始檔註解照寫)。要排在 pageFonts 後面: 它從 dist 的 site-shell.js 收字
    minifyPublicJs(),
  ],
  markdown: {
    processor: satteri({ mdastPlugins: [cjkBold] }),
    shikiConfig: {
      theme: 'github-dark',
      // langs 只收自訂 LanguageRegistration; js/ts/python/bash/markdown 都是 shiki 內建, 不用列
    },
  },
});
