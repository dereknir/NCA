// public/ 底下自己一份 HTML 的頁 (歌詞索引、星圖、歌詞宇宙、扭蛋、live 三頁) 的頁尾。
// 頁尾只有一份: src/components/SiteFooter.astro。這幾頁不經過 Astro, 用不了元件, 所以 build 完從一般頁面把它印出來的那一段
// (頁尾 + 緊接著的 script) 原封不動放到這幾頁的 </body> 前面; 改元件, 這幾頁就跟著變。樣式在 /css/site-shell.css 的「頁尾」, 每一頁都有載。
// 要頁尾的頁在 <body> 標 data-sh-foot (位置也靠它, 見樣式); 沒標的 (銀河, 整頁是 3D) 不放。
// 找不到元件印出來的那一段就讓 build 停下來, 不要少了頁尾還照樣上線。dev server 不經過這裡 → 這幾頁在 astro dev 沒有頁尾。
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const FROM = 'about/index.html';   // 一般頁面的頁尾每一頁都一樣, 取哪一頁都可以
const FOOTER = /<footer class="site-footer"[\s\S]*?<\/footer>\s*<script>[\s\S]*?<\/script>/;

/** @param {{ pages: string[] }} opts */
export default function staticFooter({ pages }) {
  return {
    name: 'static-footer',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        const footer = (await readFile(join(root, FROM), 'utf-8')).match(FOOTER)?.[0];
        if (!footer) throw new Error(`${FROM} 裡找不到頁尾 (SiteFooter.astro 印出來的 <footer class="site-footer"> 和後面的 <script>)`);
        let n = 0;
        for (const page of pages) {
          const file = join(root, page, 'index.html'), html = await readFile(file, 'utf-8');
          if (!/<body\b[^>]*\sdata-sh-foot\b/.test(html)) continue;
          const at = html.lastIndexOf('</body>');
          await writeFile(file, `${html.slice(0, at)}${footer}\n${html.slice(at)}`);
          n++;
        }
        logger.info(`靜態子站放上頁尾 ${n} 頁`);
      },
    },
  };
}
