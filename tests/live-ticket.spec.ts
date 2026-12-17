import { test, expect, type Page } from '@playwright/test';
import { seat, venue } from '../src/lib/liveTicket';

// 完整 Live 的票根: 按了才畫的一張紀念票 (src/components/LiveTicket.astro + src/lib/liveTicket.ts)
// 外站一律擋掉 (字型抓不到就用系統字畫, 票還是要出得來); 播放器用 ?mock=1 的假播放器
const SONG = 'nishina-toumei-na-kuro';

async function open(page: Page, query = '?mock=1') {
  await page.route('**/*', (route) => {
    const u = route.request().url();
    return u.startsWith('http://127.0.0.1') ? route.continue() : route.abort('blockedbyclient');
  });
  await page.goto(`/live/full/${SONG}/${query}`);
}
/** 畫布上那一小塊的像素 (用 1200×630 的座標; 畫布是 2 倍) */
const pixels = (page: Page, x: number, y: number, w: number, h: number) =>
  page.locator('[data-lt-dlg] canvas').evaluate((c: HTMLCanvasElement, r) => Array.from(c.getContext('2d')!.getImageData(r.x * 2, r.y * 2, r.w * 2, r.h * 2).data), { x, y, w, h });
const inked = (px: number[]) => { let n = 0; for (let i = 0; i < px.length; i += 4) if (px[i] < 90 && px[i + 1] < 90 && px[i + 2] < 90) n++; return n; };

test('按「領取票根」: 票畫出來、可以下載, 檔名帶歌名代號', async ({ page }) => {
  await open(page);
  const dlg = page.locator('[data-lt-dlg]');
  await expect(dlg).toBeHidden();
  await page.locator('[data-lt] [data-a=open]').click();
  await expect(dlg).toBeVisible();
  const save = dlg.locator('[data-a=save]');
  await expect(save).toBeVisible({ timeout: 15000 });
  await expect(save).toHaveAttribute('download', `${SONG}-ticket.png`);
  await expect(save).toHaveAttribute('href', /^data:image\/png;base64,/);
  await expect(dlg.locator('.lt-wait')).toBeHidden();
  // 畫布是 2400×1260; 票紙是淡色的, 上面有字 (深色像素)
  expect(await dlg.locator('canvas').evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([2400, 1260]);
  const paper = await pixels(page, 700, 520, 4, 4);
  expect(paper[0]).toBeGreaterThan(200);
  expect(inked(await pixels(page, 150, 250, 500, 60))).toBeGreaterThan(200);    // 會場那一行
  expect(inked(await pixels(page, 60, 105, 50, 430))).toBeGreaterThan(2000);    // 左邊的條碼
  // 視窗在畫面裡、沒有超出去
  const box = (await dlg.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
  await dlg.locator('[data-a=close]').click();
  await expect(dlg).toBeHidden();
});

test('底紋可以換成歌詞: 切換後重畫, 開演時間不變', async ({ page }) => {
  await open(page);
  await page.locator('[data-lt] [data-a=open]').click();
  const dlg = page.locator('[data-lt-dlg]');
  await expect(dlg.locator('[data-a=save]')).toBeVisible({ timeout: 15000 });
  const before = await dlg.locator('[data-a=save]').getAttribute('href');
  const issued = await dlg.locator('canvas').getAttribute('data-issued');
  expect(issued).toMatch(/^\d{4}-\d\d-\d\dT/);
  await dlg.locator('[data-o=lyric]').check();
  await expect.poll(() => dlg.locator('[data-a=save]').getAttribute('href')).not.toBe(before);
  await expect(dlg.locator('[data-a=save]')).toBeVisible();
  // 開演時間是按下去那一刻, 重畫不會往後跳
  expect(await dlg.locator('canvas').getAttribute('data-issued')).toBe(issued);
});

test('也可以換成底片: 顯示、下載的是事先畫好的底片條, 再切回票根照舊', async ({ page }) => {
  await open(page);
  await page.locator('[data-lt] [data-a=open]').click();
  const dlg = page.locator('[data-lt-dlg]');
  const save = dlg.locator('[data-a=save]');
  await expect(save).toBeVisible({ timeout: 15000 });
  await dlg.locator('input[value=film]').check();
  await expect(dlg.locator('.lt-film')).toBeVisible();
  await expect(dlg.locator('canvas')).toBeHidden();
  await expect(dlg.locator('[data-o=lyric]')).toBeHidden();   // 歌詞底紋只有票根有
  await expect(save).toHaveAttribute('href', `/og/live-full/${SONG}.jpg`);
  await expect(save).toHaveAttribute('download', `${SONG}-filmstrip.jpg`);
  await dlg.locator('input[value=ticket]').check();
  await expect(dlg.locator('canvas')).toBeVisible();
  await expect(save).toHaveAttribute('download', `${SONG}-ticket.png`, { timeout: 15000 });
});

test('座位那一行跟著播放位置: 還沒播是第 1 段第 1 句, 播到後面就變', async ({ page }) => {
  await open(page);
  const seatInk = async () => {
    await page.locator('[data-lt] [data-a=open]').click();
    await expect(page.locator('[data-lt-dlg] [data-a=save]')).toBeVisible({ timeout: 15000 });
    const px = await pixels(page, 780, 345, 260, 60);
    await page.locator('[data-lt-dlg] [data-a=close]').click();
    return px.join(',');
  };
  const first = await seatInk();
  // 播放器報「現在第 20 句」(跟實際播放時發的是同一個事件)
  await page.evaluate(() => document.querySelector('[data-flp]')!.dispatchEvent(new CustomEvent('flp:line', { detail: 19 })));
  expect(await seatInk()).not.toBe(first);
});

test('N247i 用 iframe 開的精簡版不出現票根按鈕', async ({ page }) => {
  await open(page, '?mock=1&embed=1');
  await expect(page.locator('[data-lt] [data-a=open]')).toBeHidden();
});

test('票面上的會場與座位怎麼算', () => {
  expect(venue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')).toBe('Safari ・ iPhone');
  expect(venue('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0')).toBe('Edge ・ Windows');
  expect(venue('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36')).toBe('Chrome ・ Android');
  expect(venue('Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:132.0) Gecko/20100101 Firefox/132.0')).toBe('Firefox ・ Mac');
  expect(venue('something else')).toBe('Browser ・ Device');
  const segs = [{ from: 0, to: 5 }, { from: 6, to: 13 }, { from: 15, to: 20 }];
  expect(seat(-1, segs)).toEqual({ seg: 1, line: 1 });      // 還沒播
  expect(seat(6, segs)).toEqual({ seg: 2, line: 7 });
  expect(seat(14, segs)).toEqual({ seg: 2, line: 15 });     // 沒人拍到的那一句算在前一段
  expect(seat(20, segs)).toEqual({ seg: 3, line: 21 });
});
