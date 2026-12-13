import { test, expect } from '@playwright/test';

// 像素字只有每個字的左緣落在整數 px 才清楚 (Chromium 照小數排字, 落在 .5px 的字每一畫都糊成兩格)。會讓整排字跑掉的三件事:
//   字距用 em (12px 的 .06em = 0.72px, 一個字累積一點) / 空白走系統字 (正黑體 .25em、Arial .278em) /
//   置中時外面跟裡面一奇一偶 (margin: auto 算出 .5px, 整頁一起糊; 視窗寬是奇數的時候才看得到, 所以開 1281 / 393)。
// 這裡量外殼元件裡每個像素字的左緣 (Range 的 rect), 小數部分都要是 0。
const SEL = ['.sh-hd', '.sh-prompt', '.sh-title', '.sh-facts', '.sh-chip', '.sh-btn', '.sh-label', '.sh-tag', '.sh-back', '.sh-tabs', '.sh-tbl .c-n', '.sh-tbl .c-a', '.sh-cli-pill'];
const PAGES = ['/about/', '/translations/', '/live/', '/setlists/'];

for (const width of [1281, 393]) {
  for (const path of PAGES) {
    test(`外殼的像素字落在整數 px: ${path} @${width}`, async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop', '自己開寬度, 跑一次就好');
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      const bad = await page.evaluate((sels) => {
        const out: string[] = [];
        const rg = document.createRange();
        for (const sel of sels) {
          for (const el of document.querySelectorAll(sel)) {
            const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            while (w.nextNode()) {
              const n = w.currentNode as Text;
              const p = n.parentElement!;
              if (!p.checkVisibility() || !/^\s*["']?(PX|PX10)-(ZH|JA)\b/.test(getComputedStyle(p).fontFamily)) continue;
              for (let i = 0; i < n.data.length; i++) {
                if (/\s/.test(n.data[i])) continue;
                rg.setStart(n, i); rg.setEnd(n, i + 1);
                const x = rg.getClientRects()[0]?.left;
                if (x !== undefined && Math.abs(x - Math.round(x)) > 0.01) out.push(`${sel} 「${n.data[i]}」 x=${x}`);
              }
            }
          }
        }
        return out;
      }, SEL);
      expect(bad.slice(0, 20), `${bad.length} 個字落在小數位置`).toEqual([]);
    });
  }
}
