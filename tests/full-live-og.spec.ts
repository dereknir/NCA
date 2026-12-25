import { test, expect } from '@playwright/test';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { fullLive, songs, staleCards, staleLine } from '../scripts/og-live.mjs';

// 完整 Live 的分享圖 (底片條): 每一頁的 og:image 要嘛是自己的 live-full 卡, 要嘛退回歌曲卡 (新上架還沒畫);
// 卡片是在本機用 scripts/og-pages.mjs full 畫好的; full_live.json 重產的 workflow 不重畫, 只提醒哪幾首過期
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

type Card = { inputs: string; tiles: string };
const CARDS = 'data/og_live_cards.json', OUT = 'public/og/live-full', FRAMES = 'data/og_live_frames';
const jpgIds = (dir: string) => readdirSync(dir).filter((f) => f.endsWith('.jpg')).map((f) => f.slice(0, -4)).sort();
const hashes = (dir: string) => Object.fromEntries(readdirSync(dir).sort().map((f) => [f, createHash('sha256').update(readFileSync(path.join(dir, f))).digest('hex')]));

test('底片條: 畫好的卡跟記錄的雜湊一張對一張; 本機有畫面檔時, 清單上的每一格都在', () => {
  const cards = JSON.parse(readFileSync(CARDS, 'utf-8')) as Record<string, Card>;
  // 舊的像素卡 (png) 不留
  expect(readdirSync(OUT).filter((f) => !f.endsWith('.jpg'))).toEqual([]);
  expect(jpgIds(OUT).length).toBeGreaterThan(0);
  expect(Object.keys(cards).sort()).toEqual(jpgIds(OUT));
  for (const [id, c] of Object.entries(cards)) {
    expect(c.inputs, id).toMatch(/^[0-9a-f]{16}$/);
    expect(c.tiles, id).toMatch(/^[0-9a-f]{16}$/);
  }
  if (!existsSync(`${FRAMES}/index.json`)) return;
  // 來源: 有完整人臉的一幀 / 沒有人臉時最亮的一幀 / 沒有可用畫面時的影片縮圖 (重畫的時候才抓, 檔案可以還沒有)
  const index = JSON.parse(readFileSync(`${FRAMES}/index.json`, 'utf-8')) as Record<string, { src: string }>;
  for (const [key, e] of Object.entries(index)) {
    expect(['face', 'frame', 'thumb'], key).toContain(e.src);
    if (e.src !== 'thumb') expect(existsSync(`${FRAMES}/${key}.jpg`), key).toBe(true);
  }
});

test('每一格的畫面跟周邊像素圖只在本機: 不進 repo, workflow 不重畫也不 commit', () => {
  const local = [FRAMES, 'art/merch'];
  expect(execFileSync('git', ['ls-files', '--', ...local], { encoding: 'utf-8' })).toBe('');
  for (const dir of local) expect(execFileSync('git', ['check-ignore', `${dir}/x.jpg`], { encoding: 'utf-8' }).trim()).toBe(`${dir}/x.jpg`);
  const flows = readdirSync('.github/workflows').map((f) => ({ f, yml: readFileSync(`.github/workflows/${f}`, 'utf-8') }));
  for (const { f, yml } of flows) {
    expect(yml, f).not.toContain(FRAMES);
    expect(yml, f).not.toMatch(/og-pages\.mjs|og_live_frames\.py/);
    // 會重產 full_live.json 的都要提醒哪幾首的圖過期
    if (yml.includes('build_full_live.py') && yml.includes('git push')) expect(yml, f).toContain('node scripts/og-live.mjs --stale');
  }
});

test('沒有畫面檔: 過期的、還沒有的只列出來, 現有的圖一張都不動, 也不連外站', async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'og-live-'));
  const outDir = path.join(tmp, 'out'), cardsFile = path.join(tmp, 'cards.json'), framesDir = path.join(tmp, 'frames');
  const realFetch = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = (() => { fetched++; return Promise.reject(new Error('offline')); }) as typeof fetch;
  try {
    cpSync(OUT, outDir, { recursive: true });
    const cards = JSON.parse(readFileSync(CARDS, 'utf-8')) as Record<string, Card>;
    const live = new Set<string>((await songs()).map((s: { id: string }) => s.id));
    const [changed, fresh] = Object.keys(cards).filter((id) => live.has(id));
    // 一首換過段落, 一首還沒畫過
    cards[changed].inputs = '0'.repeat(16);
    delete cards[fresh];
    unlinkSync(path.join(outDir, `${fresh}.jpg`));
    writeFileSync(cardsFile, JSON.stringify(cards));
    const before = hashes(outDir);

    const stale = await staleCards({ cardsFile, outDir });
    expect(stale.outdated).toContain(changed);
    expect(stale.missing).toContain(fresh);
    expect(staleLine(stale)).not.toContain('\n');
    expect(staleLine(stale)).toContain(changed);
    expect(staleLine(stale)).toContain(fresh);

    const { drawn, skipped } = await fullLive({ force: true, framesDir, cardsFile, outDir });
    expect(drawn).toEqual([]);
    expect(skipped.length).toBe(live.size);
    const after = hashes(outDir);
    for (const id of live) expect(after[`${id}.jpg`], id).toBe(before[`${id}.jpg`]);
    expect(existsSync(path.join(outDir, `${fresh}.jpg`))).toBe(false);
    expect(fetched).toBe(0);
    // 過期的紀錄留著, 下次還會提醒
    expect((await staleCards({ cardsFile, outDir })).outdated).toContain(changed);
  } finally {
    globalThis.fetch = realFetch;
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('完整 Live 頁沒有操作提示的句子, 說明是書面語', async ({ page }) => {
  const id = readdirSync('dist/live/full', { withFileTypes: true }).filter((d) => d.isDirectory())[0].name;
  await page.goto(`/live/full/${id}/`);
  await expect(page.locator('.flp-legend')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('都可以直接跳過去');
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /段現場片段接成完整的一首/);
});
