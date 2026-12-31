// public/ 底下自己一份 HTML 的頁 (歌詞索引、星圖、歌詞宇宙、扭蛋、live 三頁) 的地面和兩個角落。
// 一般的頁由 BaseLayout / PageHero 在產生頁面的時候就寫好; 這幾頁不經過 Astro, 所以 build 完用同一支程式 (src/lib/ground.mjs)
// 印出一樣的 HTML 放進去, 打開的時候就有, 不等 JS。
// 放在哪裡由那幾頁自己標: <!-- ground:scene -->、<!-- ground:spot --> 這種註解, 各是哪一塊見 groundParts。
// 兩個角落從一般頁面拿 SiteCorners.astro 印出來的那一段, 放在 .sh-hd 前面 (跟頁尾同一招, 見 static-footer.mjs)。
// 找不到位置、標了卻沒有東西可以放, 都讓 build 停下來, 不要少了地面還照樣上線。dev server 不經過這裡 → 這幾頁在 astro dev 沒有地面。
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { groundOf, groundParts, headHTML, rootAttrs } from '../lib/ground.mjs';

const FROM = 'about/index.html';   // 兩個角落每一頁都一樣, 取哪一頁都可以
const CORNERS = /<nav class="sh-corner"[\s\S]*?<\/nav>/;
const BAR = '<div class="sh-hd" aria-hidden="true"><div class="sh-prog"></div></div>';   // 角落後面的那一條
const MARK = /<!-- ground:(\w+) -->/g;

/** 換掉剛好出現一次的那一段 @param {string} html @param {string} from @param {string} to @param {string} page */
function swapOnce(html, from, to, page) {
  const n = html.split(from).length - 1;
  if (n !== 1) throw new Error(`${page}: 「${from}」應該剛好有一個, 找到 ${n} 個, 放不了地面`);
  return html.replace(from, () => to);
}

/**
 * 一頁的 HTML 放上地面和角落
 * @param {string} html @param {{ page: string, ground: any, corners: string }} o
 */
export function putGround(html, { page, ground, corners }) {
  const g = groundOf(ground, page);
  if (!g) throw new Error(`${page}: src/data/ground.json 沒有這一頁`);
  const root = html.match(/<html\b[^>]*>/)?.[0];
  if (!root || /\s(class|style)=/.test(root)) throw new Error(`${page}: 找不到 <html>, 或上面已經有 class / style`);
  const attrs = Object.entries(rootAttrs(g)).filter(([, v]) => v !== undefined).map(([k, v]) => ` ${k}="${String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`).join('');
  let out = swapOnce(html, root, root.replace(/>$/, `${attrs}>`), page);
  out = swapOnce(out, '</head>', `${headHTML(g)}\n</head>`, page);
  out = swapOnce(out, BAR, `${corners}\n${BAR}`, page);
  for (const [part, piece] of Object.entries(groundParts(g))) out = swapOnce(out, `<!-- ground:${part} -->`, piece, page);
  const left = out.match(MARK);
  if (left) throw new Error(`${page}: 這種版面沒有 ${left.join('、')}`);
  return out;
}

/** @param {{ pages: string[] }} opts */
export default function staticGround({ pages }) {
  return {
    name: 'static-ground',
    hooks: {
      'astro:build:done': async (/** @type {{ dir: URL, logger: any }} */ { dir, logger }) => {
        const root = fileURLToPath(dir);
        const ground = JSON.parse(await readFile(new URL('../data/ground.json', import.meta.url), 'utf-8'));
        const corners = (await readFile(join(root, FROM), 'utf-8')).match(CORNERS)?.[0];
        if (!corners) throw new Error(`${FROM} 裡找不到兩個角落 (SiteCorners.astro 印出來的 <nav class="sh-corner">)`);
        for (const page of pages) {
          const file = join(root, page, 'index.html');
          await writeFile(file, putGround(await readFile(file, 'utf-8'), { page, ground, corners }));
        }
        logger.info(`靜態子站放上地面 ${pages.length} 頁`);
      },
    },
  };
}
