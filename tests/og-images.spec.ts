import { test, expect } from '@playwright/test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import sharp from 'sharp';

// 分享圖: 每一頁指到的圖都要在, 而且都是 1200×630 (比例不對的會被平台裁掉或留白)
const pages = readdirSync('dist', { recursive: true, encoding: 'utf-8' }).filter((f) => f.endsWith('.html'));
const ogOf = (f: string) => readFileSync(`dist/${f}`, 'utf-8').match(/<meta property="og:image" content="([^"]+)"/)?.[1];

test('每一頁的分享圖都在, 而且是 1200×630', async () => {
  const images = new Map<string, string>();   // 圖 → 第一個用到它的頁面
  for (const f of pages) {
    const og = ogOf(f);
    if (og) images.set(new URL(og, 'http://x').pathname, images.get(og) ?? f);
  }
  expect(images.size).toBeGreaterThan(50);
  for (const [img, f] of images) {
    expect(existsSync(`dist${img}`), `${f}: ${img}`).toBe(true);
    const meta = await sharp(`dist${img}`).metadata();
    expect([meta.width, meta.height], `${f}: ${img}`).toEqual([1200, 630]);
  }
});

test('每首歌的頁面都用自己的分享圖卡', () => {
  const ids = readdirSync('src/content/translations').filter((f) => /\.mdx?$/.test(f)).map((f) => f.replace(/\.mdx?$/, ''));
  for (const id of ids) expect(ogOf(`translations/${id}/index.html`), id).toMatch(new RegExp(`/og/song/${id}\\.png$`));
});

test('年度回顧的分享圖畫的是頁面站的那顆星球', async () => {
  const { planets } = JSON.parse(readFileSync('src/data/site-nav.json', 'utf-8'));
  for (const y of readdirSync('dist/year').filter((f) => /^\d{4}$/.test(f))) {
    const planet = readFileSync(`dist/year/${y}/index.html`, 'utf-8').match(/ data-planet="([^"]+)"/)![1];
    const { data, info } = await sharp(`dist/og/year-${y}.png`).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const seen = new Set<string>();
    for (let i = 0; i < data.length; i += info.channels) seen.add(data.subarray(i, i + 3).join());
    expect(planets[planet].palette.filter((c: number[]) => seen.has(c.join())).length, `${y}: ${planet}`).toBeGreaterThanOrEqual(4);
  }
});

test('public/ 下的獨立頁面都有自己的分享圖', () => {
  for (const p of ['galaxy', 'kwic', 'lyric-universe', 'star-map']) expect(ogOf(`${p}/index.html`), p).toMatch(new RegExp(`/og/${p}\\.png$`));
  for (const p of ['timeline', 'concerts', 'footprint']) expect(ogOf(`live/${p}/index.html`), p).toMatch(new RegExp(`/og/${p}\\.png$`));
});
