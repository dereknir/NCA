import { test, expect, type APIRequestContext } from '@playwright/test';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { drawCards, songs, staleCards, staleLine } from '../scripts/og-live.mjs';
import { partialSongs } from '../scripts/og-live-partial.mjs';

// 完整 Live 和留席的分享圖 (底片條): 每一頁的 og:image 是自己的卡, 還沒畫的退回歌曲卡; 兩張清單各有一張畫好的圖。
// 卡片是在本機用 scripts/og-live.mjs 畫好的; full_live.json 重產的 workflow 不重畫, 只提醒哪幾首過期
type Card = { inputs: string; tiles: string };
type Song = { id: string; title: string; segs: { v: string; start: number; end: number; studio?: boolean; sec?: number }[] };
const SIDES = [
  { kind: 'full', name: '完整 Live', cards: 'data/og_live_cards.json', out: 'public/og/live-full', list: songs as () => Promise<Song[]> },
  { kind: 'partial', name: '留席', cards: 'data/og_live_partial_cards.json', out: 'public/og/live-partial', list: partialSongs as () => Promise<Song[]> },
];
const FRAMES = 'data/og_live_frames';

/** 頁面寫的分享圖就是 want, 抓得到, 1200×630 */
async function shares(request: APIRequestContext, page: string, want: string) {
  const html = readFileSync(`dist${page}index.html`, 'utf-8');
  const og = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1], tw = html.match(/<meta name="twitter:image" content="([^"]+)"/)?.[1];
  expect(new URL(og!, 'http://x').pathname, page).toBe(want);
  expect(tw, page).toBe(og);
  const res = await request.get(want);
  expect(res.status(), page).toBe(200);
  const meta = await sharp(await res.body()).metadata();
  expect([meta.width, meta.height], page).toEqual([1200, 630]);
}

for (const { kind, name, out, list } of SIDES) {
  test(`${name}: 清單和每一首的分享圖是該用的那張, 抓得到, 1200×630`, async ({ request }) => {
    await shares(request, `/live/${kind}/`, `/og/list-${kind}.png`);
    const ids = (await list()).map((s) => s.id);
    if (kind === 'full') expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) await shares(request, `/live/${kind}/${id}/`, existsSync(`${out}/${id}.jpg`) ? `/og/live-${kind}/${id}.jpg` : `/og/song/${id}.png`);
  });
}

const files = (dir: string) => existsSync(dir) ? readdirSync(dir) : [];
const jpgIds = (dir: string) => files(dir).filter((f) => f.endsWith('.jpg')).map((f) => f.slice(0, -4)).sort();
const hashes = (dir: string) => Object.fromEntries(readdirSync(dir).sort().map((f) => [f, createHash('sha256').update(readFileSync(path.join(dir, f))).digest('hex')]));

test('底片條: 畫好的卡跟記錄的雜湊一張對一張; 本機有畫面檔時, 清單上的每一格都在', () => {
  for (const { kind, cards: file, out } of SIDES) {
    const cards = JSON.parse(readFileSync(file, 'utf-8')) as Record<string, Card>;
    // 舊的像素卡 (png) 不留
    expect(files(out).filter((f) => !f.endsWith('.jpg'))).toEqual([]);
    if (kind === 'full') expect(jpgIds(out).length).toBeGreaterThan(0);
    expect(Object.keys(cards).sort(), file).toEqual(jpgIds(out));
    for (const [id, c] of Object.entries(cards)) {
      expect(c.inputs, id).toMatch(/^[0-9a-f]{16}$/);
      expect(c.tiles, id).toMatch(/^[0-9a-f]{16}$/);
    }
  }
  if (!existsSync(`${FRAMES}/index.json`)) return;
  // 來源: 有完整人臉的一幀 / 沒有人臉時最亮的一幀 / og_live_picks.json 指定的 / 沒有可用畫面時的影片縮圖 (重畫的時候才抓, 檔案可以還沒有)
  const index = JSON.parse(readFileSync(`${FRAMES}/index.json`, 'utf-8')) as Record<string, { src: string }>;
  for (const [key, e] of Object.entries(index)) {
    expect(['face', 'frame', 'pick', 'thumb'], key).toContain(e.src);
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
    expect(yml, f).not.toMatch(/og-pages\.mjs|og_live_frames\.py|node scripts\/og-live\.mjs(?! --stale)/);
    // 會重產 full_live.json 的都要提醒哪幾首的圖過期
    if (yml.includes('build_full_live.py') && yml.includes('git push')) expect(yml, f).toContain('node scripts/og-live.mjs --stale');
  }
});

test('提醒只有一行, 完整 Live 和留席都講到, 不用裝套件', () => {
  const line = execFileSync('node', ['scripts/og-live.mjs', '--stale'], { encoding: 'utf-8', env: { ...process.env, GITHUB_ACTIONS: '' } }).trim();
  expect(line).not.toContain('\n');
  expect(line).toContain('完整 Live 分享圖');
  expect(line).toContain('留席分享圖');
  // 開頭載入的只有 node 自己的模組 (sharp、satori 要畫的時候才載入)
  for (const f of ['og-live.mjs', 'og-live-partial.mjs']) {
    const from = [...readFileSync(`scripts/${f}`, 'utf-8').matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]);
    expect(from.filter((x) => !x.startsWith('node:') && !x.startsWith('./og-live')), f).toEqual([]);
  }
});

for (const { kind, name, cards: CARDS, out: OUT, list } of SIDES) test(`${name}沒有畫面檔: 過期的、還沒有的、多出來的只列出來, 現有的圖一張都不動, 也不連外站`, async () => {
  const cards = JSON.parse(readFileSync(CARDS, 'utf-8')) as Record<string, Card>;
  const live = new Set<string>((await list()).map((s) => s.id));
  const [changed, fresh] = Object.keys(cards).filter((id) => live.has(id));
  test.skip(!fresh, `${name}畫好的不到兩首`);
  const tmp = mkdtempSync(path.join(tmpdir(), 'og-live-'));
  const outDir = path.join(tmp, 'out'), cardsFile = path.join(tmp, 'cards.json'), framesDir = path.join(tmp, 'frames');
  const realFetch = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = (() => { fetched++; return Promise.reject(new Error('offline')); }) as typeof fetch;
  try {
    cpSync(OUT, outDir, { recursive: true });
    // 一首換過段落, 一首還沒畫過, 一首已經不在這一邊
    cards[changed].inputs = '0'.repeat(16);
    delete cards[fresh];
    unlinkSync(path.join(outDir, `${fresh}.jpg`));
    cpSync(path.join(outDir, `${changed}.jpg`), path.join(outDir, 'moved-away.jpg'));
    writeFileSync(cardsFile, JSON.stringify(cards));
    const before = hashes(outDir);

    const stale = await staleCards({ kind, cardsFile, outDir });
    expect(stale.outdated).toContain(changed);
    expect(stale.missing).toContain(fresh);
    expect(stale.orphan).toContain('moved-away');
    expect(staleLine(stale)).not.toContain('\n');
    expect(staleLine(stale)).toContain(changed);
    expect(staleLine(stale)).toContain(fresh);
    expect(staleLine(stale)).toContain('moved-away');

    const { drawn, skipped } = await drawCards(kind, { force: true, framesDir, cardsFile, outDir });
    expect(drawn).toEqual([]);
    expect(skipped.length).toBe(live.size);
    const after = hashes(outDir);
    for (const id of live) expect(after[`${id}.jpg`], id).toBe(before[`${id}.jpg`]);
    expect(existsSync(path.join(outDir, `${fresh}.jpg`))).toBe(false);
    expect(fetched).toBe(0);
    // 過期的紀錄留著, 下次還會提醒
    expect((await staleCards({ kind, cardsFile, outDir })).outdated).toContain(changed);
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
