// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import { satteri } from '@astrojs/markdown-satteri';
import siteUrl from './src/integrations/site-url.mjs';
import pageFonts from './src/integrations/page-fonts.mjs';
import minifyPublicJs from './src/integrations/minify-public-js.mjs';

// 正式網域還沒定: 買好之後填在這裡 (例 'https://example.com'), 或在 Vercel 設環境變數 SITE_URL,
// sitemap、canonical、og:image 絕對網址、RSS、robots.txt 的 Sitemap 會一起打開。留空時這些都不輸出。
const SITE = process.env.SITE_URL || undefined;

// public/ 下不經 Astro 路由的靜態子站, sitemap 掃不到, 手動列 (與 NAVIGATION 對齊)
const STATIC_PAGES = ['/lyric-universe/', '/kwic/', '/star-map/', '/live/timeline/', '/live/concerts/',
  '/live/footprint/', '/gacha/', '/galaxy/'];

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
    // sitemap-index.xml + sitemap-0.xml (要有網域才產得出來)
    ...(SITE ? [sitemap({
      // 內部工具不進 sitemap (robots.txt 也 Disallow)
      filter: (page) => !page.includes('/admin'),
      customPages: STATIC_PAGES.map(p => new URL(p, SITE).href),
    })] : []),
    // 靜態子站的 og:image / canonical、robots.txt 的 Sitemap (沒網域時不動)
    siteUrl({ site: SITE, staticPages: STATIC_PAGES }),
    // 這幾頁只抓自己用到的粉圓字 (build 時從共用切片切, 資料每天更新也跟得上)。
    // 年度回顧、作品集、關於、日記、主題標籤頁: 粉圓原本 250~670 KB, 切完都剩 ~160 KB。
    // 歌詞頁不用 (已經有每首歌自己的字型); 公演史那幾頁只用到第 0 片, 切了也省不到。
    // 單字卡: 下拉選單裡 42 個歌名讓它多抓 3 片 (~100 KB); 卡片上的字是選了歌才畫的, 照舊從共用切片補。
    // 像素字 (N74) 則是用到 site-shell.css 的每一頁都切 (全站一個大檔 94~169 KB → 每頁幾 KB)。
    // 年表 / 公演清單 / 足跡的內容是 JS 畫的 (資料在頁面 script 裡): 那些字也要餵進小檔, 不然小檔 + 大檔都抓。
    // 扭蛋不切: 畫卡片的 canvas 本來就把大檔整個載進來了。
    pageFonts({
      pages: ['year', 'projects', 'about', 'diary', 'translations/tags', 'extras/flashcards'],
      pixelData: ['live/timeline', 'live/concerts', 'live/footprint'],
      pixelSkip: ['gacha'],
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
