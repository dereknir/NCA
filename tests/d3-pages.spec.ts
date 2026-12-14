import { test, expect, type Page } from '@playwright/test';

// 歌詞宇宙、星圖改用只留用到部分的 d3 之後, 真的去拖、去縮放一次。
// 少 export 一個函式的話頁面會直接丟 TypeError (被 pageerror 抓到), 或圖畫不出來。

async function open(page: Page, path: string) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.context().route('**/*', (route) => {
    const u = route.request().url();
    return u.startsWith('http://127.0.0.1') ? route.continue() : route.abort('blockedbyclient');
  });
  await page.goto(path);
  return errors;
}

test('歌詞宇宙: 力導向圖畫得出來, 節點拖得動, 點了側欄有內容', async ({ page }) => {
  const errors = await open(page, '/lyric-universe/');
  const nodes = page.locator('#net circle');
  await expect.poll(() => nodes.count()).toBeGreaterThan(5);
  await expect.poll(() => page.evaluate(() => typeof (window as any).d3?.forceSimulation)).toBe('function');

  const n = nodes.first();
  // 先點再拖: d3-drag 拖完會吞掉緊接著的那一下 click (本來就這樣設計)。
  // 節點還在模擬裡飄, 用座標點會點空, 所以直接對這顆派 click。
  await n.dispatchEvent('click');
  await expect(page.locator('#netside')).toContainText('出現');
  // 捲到畫面中間再拖: 靠上緣的節點會被固定在頂端的站台列蓋住, 滑鼠按到的就不是節點
  await n.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  // 等這顆慢下來再抓 (兩個畫格動不到半格): 量完位置到按下去之間它還在飄, 太快的話按下去的地方已經不是它
  await expect.poll(() => n.evaluate((el) => new Promise<number>((done) => {
    const x = Number(el.getAttribute('cx'));
    requestAnimationFrame(() => requestAnimationFrame(() => done(Math.abs(Number(el.getAttribute('cx')) - x))));
  }))).toBeLessThan(0.5);
  const box = (await n.boundingBox())!;
  const px = box.x + box.width / 2, py = box.y + box.height / 2;
  await page.mouse.move(px, py);
  await page.mouse.down();
  // 起點在按下去之後才量: 按下那一刻 d3-drag 把節點固定住 (fx), 在那之前它還在模擬裡飄。
  // 模擬剛開始時這顆每秒往左飄一百多格, 按之前量的話中間隔 0.1 秒就少掉十幾格 (CI 上偶爾因此不到門檻)
  await expect.poll(() => n.evaluate((el) => {
    const fx = (el as any).__data__.fx;
    return fx != null && Math.abs(fx - Number(el.getAttribute('cx'))) < 0.01;
  })).toBe(true);
  const cx0 = Number(await n.getAttribute('cx'));
  // 畫布座標跟螢幕不是 1:1 (svg 照 viewBox 縮放): 螢幕上拖 60px, 換成畫布是 60 / k 格
  const net = page.locator('#net');
  const k = await net.evaluate((el) => (el as SVGSVGElement).getScreenCTM()!.a);
  // 往畫布中間拖: 節點每一格都會被夾回畫布裡 (左右各留 30 格), 往外拖會停在邊上
  const nb = (await net.boundingBox())!;
  const dir = px < nb.x + nb.width / 2 ? 1 : -1;
  await page.mouse.move(px + dir * 60, py + 30, { steps: 8 });
  // 拖曳中節點固定在指標下 (fx), 位置要跟著指標走 (差不到 1 格)
  await expect.poll(async () => Math.abs(Math.abs(Number(await n.getAttribute('cx')) - cx0) - 60 / k)).toBeLessThan(1);
  await page.mouse.up();

  expect(errors).toEqual([]);
});

test('星圖: 星星畫得出來, 滾輪縮放、重設鈕回原位', async ({ page }) => {
  const errors = await open(page, '/star-map/');
  await expect.poll(() => page.locator('#sky circle').count()).toBeGreaterThan(5);
  await expect(page.locator('#side')).not.toContainText('D3 載入失敗');

  const root = page.locator('#sky > g').first();
  const sky = (await page.locator('#sky').boundingBox())!;
  await page.mouse.move(sky.x + sky.width / 2, sky.y + sky.height / 2);
  await page.mouse.wheel(0, -400);
  await expect.poll(async () => (await root.getAttribute('transform')) ?? '').toMatch(/scale\((?!1\))/);

  await page.locator('#reset').click();
  // 重設用 transition 回到 identity (d3-transition 沒帶到的話這裡會丟錯)
  await expect.poll(async () => (await root.getAttribute('transform')) ?? '', { timeout: 3000 }).toMatch(/translate\(0,0\) scale\(1\)/);
  expect(errors).toEqual([]);
});
