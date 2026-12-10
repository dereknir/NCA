import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import sharp from 'sharp';

// 完整 Live 的分享圖 (底片條): 每一頁的 og:image 要嘛是自己的 live-full 卡, 要嘛退回歌曲卡 (新上架還沒畫);
// 卡片是 scripts/og-pages.mjs full 預先畫好的, full_live.json 重產的 workflow 會跟著重畫有變的
test('每個完整 Live 頁的分享圖都在, 而且是 1200×630', async ({ request }) => {
  const ids = readdirSync('dist/live/full', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  expect(ids.length).toBeGreaterThan(0);
  for (const id of ids) {
    const html = readFileSync(`dist/live/full/${id}/index.html`, 'utf-8');
    const og = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
    const tw = html.match(/<meta name="twitter:image" content="([^"]+)"/)?.[1];
    expect(og, id).toMatch(new RegExp(`/og/(live-full/${id}\\.jpg|song/${id}\\.png)$`));
    expect(tw, id).toBe(og);
    const res = await request.get(new URL(og!, 'http://x').pathname);
    expect(res.status(), id).toBe(200);
    const meta = await sharp(await res.body()).metadata();
    expect([meta.width, meta.height], id).toEqual([1200, 630]);
  }
});

test('底片條: 畫好的卡、記錄的雜湊、每一格的畫面對得起來', () => {
  const cards = JSON.parse(readFileSync('data/og_live_cards.json', 'utf-8')) as Record<string, string>;
  const index = JSON.parse(readFileSync('data/og_live_frames/index.json', 'utf-8')) as Record<string, { src: string }>;
  const jpgs = readdirSync('public/og/live-full').filter((f) => f.endsWith('.jpg')).map((f) => f.slice(0, -4));
  // 舊的像素卡 (png) 不留; 有記雜湊的卡一定有圖
  expect(readdirSync('public/og/live-full').filter((f) => !f.endsWith('.jpg'))).toEqual([]);
  expect(jpgs.length).toBeGreaterThan(0);
  for (const id of Object.keys(cards)) expect(jpgs, id).toContain(id);
  // index 裡每一格都有檔案; 來源: 有完整人臉的一幀 / 沒有人臉時最亮的一幀 / 還沒挑過先用的影片縮圖
  for (const [key, e] of Object.entries(index)) {
    expect(existsSync(`data/og_live_frames/${key}.jpg`), key).toBe(true);
    expect(['face', 'frame', 'thumb'], key).toContain(e.src);
  }
});

test('完整 Live 頁沒有操作提示的句子, 說明是書面語', async ({ page }) => {
  const id = readdirSync('dist/live/full', { withFileTypes: true }).filter((d) => d.isDirectory())[0].name;
  await page.goto(`/live/full/${id}/`);
  await expect(page.locator('.flp-legend')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('都可以直接跳過去');
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /段現場片段接成完整的一首/);
});
