import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// 內部工具 (/admin/、/annotate/) 的無障礙底線: 欄位有名稱、有 main、縮圖有 alt、清單鍵盤捲得到、藍色字對比 ≥ 4.5、清單外框只在鍵盤 focus 時畫。
// 以前 admin 三個欄位的 <label> 沒接 for、整頁沒有 main; annotate 的 #3d63ff 當字色壓在深底只有 3.9:1。
// auto_anchors.json 用 route 換成假資料, 不動真的資料檔; 外部請求 (YouTube 等) 一律擋掉。

const queue = JSON.parse(readFileSync('public/annotate/annotation_queue.json', 'utf-8')).queue;
const first = Object.values(queue).flat()[0] as { videoId: string; songId: string };

const fixture = {
  meta: {},
  items: {
    [first.videoId]: {
      videoId: first.videoId, songId: first.songId, queueSongId: first.songId, matchMethod: 'hashtag',
      songCandidates: [], transcript: [], anchors: [], confidence: 70, conflict: false,
      grade: 'C', needsReview: ['ambiguous_start'],
    },
  },
};

const lum = (rgb: number[]) => {
  const c = rgb.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// 字色對實際底色的對比: 底色往上找到第一個不透明的, 元素自己的 opacity 也算進去
async function contrast(page: Page, sel: string) {
  const got = await page.locator(sel).first().evaluate(el => {
    const parse = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);
    const cs = getComputedStyle(el);
    let bg = [0, 0, 0, 0];
    for (let n: Element | null = el; n; n = n.parentElement) {
      const b = parse(getComputedStyle(n).backgroundColor);
      if ((b[3] ?? 1) === 1) { bg = b; break; }
    }
    return { fg: parse(cs.color).slice(0, 3), bg: bg.slice(0, 3), alpha: Number(cs.opacity) };
  });
  const fg = got.fg.map((v, i) => v * got.alpha + got.bg[i] * (1 - got.alpha));
  return ratio(fg, got.bg);
}

async function openAnnotate(page: Page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.fulfill({ status: 200, body: '' }));
  await page.route('**/annotate/auto_anchors.json', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixture) }));
  await page.addInitScript(() => localStorage.setItem('nishina-annotator-gh-token', 'test-token'));   // 過門: 沒 token 只看得到門
  await page.goto('/annotate/');
  await expect(page.locator('.short-item').first()).toBeAttached();
}

test('admin: 三個登入欄位都有名稱、內容在 main 裡、不給索引', async ({ page }) => {
  await page.goto('/admin/');
  await expect(page.getByLabel('GitHub Token')).toHaveAttribute('id', 'github-token');
  await expect(page.getByLabel('Repository')).toHaveAttribute('id', 'github-repo');
  await expect(page.getByLabel('Branch')).toHaveAttribute('id', 'github-branch');
  await expect(page.locator('main')).toHaveCount(1);
  await expect(page.locator('main #login-screen')).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
});

test('annotate: 縮圖有 alt、清單鍵盤到得了、選檔鈕與歌曲選單有名稱', async ({ page }) => {
  await openAnnotate(page);
  expect(await page.locator('.short-item img').count()).toBeGreaterThan(0);
  await expect(page.locator('.short-item img:not([alt])')).toHaveCount(0);
  await expect(page.locator('.short-item img').first()).toHaveAttribute('alt', '');

  const drawer = page.locator('#queueToggle');   // 手機版清單收在抽屜裡, 打開才 focus 得到
  if (await drawer.isVisible()) await drawer.click();
  const panel = page.locator('#queuePanel');
  await expect(panel).toHaveAttribute('aria-label', /\S/);
  await panel.focus();
  await expect(panel).toBeFocused();

  await expect(page.locator('#filePick')).toHaveAttribute('aria-label', /\S/);

  await page.locator('.short-item').first().click();
  await expect(page.getByLabel('歌曲', { exact: true })).toHaveAttribute('id', 'songSelect');
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);   // 手機版標題只是看不到, 不是拿掉
});

test('annotate: 藍色字、主要按鈕、選中那列、行號對比 ≥ 4.5', async ({ page }) => {
  await openAnnotate(page);
  const drawer = page.locator('#queueToggle');
  const mobile = await drawer.isVisible();
  if (mobile) await drawer.click();
  await page.locator('.short-item').first().click();
  await expect(page.locator('#lyricsPanel .lyr').first()).toBeVisible();
  // 版本標籤 (.vt) 只有選了版本才會出現: 自己點一顆 chip 把它叫出來, 一定要量到, 不能因為資料沒有就靜靜跳過
  await page.locator('.v-chip[data-v]:not(.active)').first().click();
  if (mobile) await drawer.click();   // 點了清單會自動收起, 再打開才量得到選中那列
  // .vt 這個 class 也用在純演奏 (.inst)、完整 Live 徽章 (.flp): 只數版本那顆, 第一支剛好有徽章也不會誤紅
  await expect(page.locator('.short-item.active .vt:not(.inst):not(.flp)')).toHaveCount(1);

  const sels = ['#curTime', '#doneBtn', '.short-item.active .vc', '.short-item.active .vt:not(.inst):not(.flp)', '#lyricsPanel .lyr .idx'];
  for (const sel of sels) expect(await contrast(page, sel), sel).toBeGreaterThanOrEqual(4.5);

  // 正在唱的那句是亮藍底, 中譯與行號要跟著變亮 (兩個元素每句都有, 找不到就是標記壞了, 要紅)
  await page.locator('#lyricsPanel .lyr').first().evaluate(el => el.classList.add('playing'));
  for (const sel of ['.lyr.playing .zh', '.lyr.playing .idx']) {
    await expect(page.locator(sel)).toHaveCount(1);
    expect(await contrast(page, sel), sel).toBeGreaterThanOrEqual(4.5);
  }
});

// 清單 (nav tabindex=0) 的外框: 滑鼠點不畫, 鍵盤 Tab 到才畫 (:focus-visible), 顏色對深底 ≥ 3:1
const outlineOf = (page: Page) => page.locator('#queuePanel').evaluate(el => {
  const cs = getComputedStyle(el);
  return { style: cs.outlineStyle, width: cs.outlineWidth, color: cs.outlineColor };
});

test('annotate: 清單用滑鼠點不畫 focus 外框', async ({ page }) => {
  await openAnnotate(page);
  const drawer = page.locator('#queueToggle');
  const mobile = await drawer.isVisible();
  if (mobile) await drawer.click();
  await page.locator('.short-item').first().click();
  // 手機點了項目清單會自動收起 (focus 也走了), 這樣什麼都量不到: 再打開, 點清單左上角 (不是項目) 讓 focus 留在清單上
  if (mobile) { await drawer.click(); await page.locator('#queuePanel').click({ position: { x: 2, y: 2 } }); }
  await expect(page.locator('#queuePanel')).toBeFocused();   // 點了 focus 確實在清單上, 只是不畫框
  const o = await outlineOf(page);
  expect(o.style === 'none' || o.width === '0px', JSON.stringify(o)).toBe(true);
});

test('annotate: 清單用鍵盤 Tab 到要畫外框、對比 ≥ 3', async ({ page }) => {
  await openAnnotate(page);
  const drawer = page.locator('#queueToggle');
  if (await drawer.isVisible()) await drawer.click();
  const panel = page.locator('#queuePanel');
  // 先退一格再 Tab 回來: 最後一次互動是鍵盤, :focus-visible 才會成立
  await panel.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(panel).not.toBeFocused();
  await page.keyboard.press('Tab');
  await expect(panel).toBeFocused();
  const o = await outlineOf(page);
  expect(o.style, JSON.stringify(o)).toBe('solid');
  expect(parseFloat(o.width)).toBeGreaterThanOrEqual(2);
  const parse = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number).slice(0, 3);
  const bg = await panel.evaluate(el => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      const b = getComputedStyle(n).backgroundColor;
      if (!/rgba\(.*, 0\)$/.test(b)) return b;
    }
    return 'rgb(0, 0, 0)';
  });
  expect(ratio(parse(o.color), parse(bg)), `${o.color} on ${bg}`).toBeGreaterThanOrEqual(3);
});
