import { test, expect, type Page, type CDPSession } from '@playwright/test';

// 首頁開場那扇窗: 照真的拉窗動 — 拖的時候窗就在手指那裡, 放手帶著速度滑、被摩擦每秒扣掉固定的速度、突然停住,
// 點一下是推一把滑到底, 撞到窗框彈回一格。這裡的檢查換成彈簧或緩動曲線都會紅。
// 位置一律用原圖像素 (8 = 原本開著的縫, 72 = 全開), 從畫面上那扇窗實際的位移換算回來。
const X0 = 8, X1 = 72, AF = 55;   // 跟 room.js 同一組數字

// 用 CDP 送真的滑鼠 / 觸控事件, 每一下都帶時間戳記 — 放手時的速度是照事件的時間算的, 時間自己給才每次都一樣
const FINGER = { radiusX: 12.5, radiusY: 12.5 };
const sleepUntil = async (t: number) => { const d = t * 1000 - Date.now(); if (d > 0) await new Promise((r) => setTimeout(r, d)); };
async function hand(page: Page, touch: boolean) {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  const send = async (type: 'down' | 'move' | 'up', x: number, y: number, t: number) => {
    await sleepUntil(t);
    if (touch) {
      await cdp.send('Input.dispatchTouchEvent', { type: type === 'down' ? 'touchStart' : type === 'move' ? 'touchMove' : 'touchEnd',
        touchPoints: type === 'up' ? [] : [{ x, y, ...FINGER }], timestamp: t });
    } else {
      await cdp.send('Input.dispatchMouseEvent', { type: type === 'down' ? 'mousePressed' : type === 'move' ? 'mouseMoved' : 'mouseReleased',
        x, y, button: 'left', buttons: type === 'up' ? 0 : 1, clickCount: type === 'move' ? 0 : 1, timestamp: t });
    }
  };
  return send;
}

// 站在窗外; 回傳倍率、把手的中心, 順便開始每一格記下窗在哪
async function outside(page: Page) {
  await page.goto('/');
  await expect(page.locator('html')).toHaveClass(/rm-intro/);
  await page.waitForFunction(() => !!document.querySelector<HTMLElement>('.rm-ol-sash')?.style.translate);   // room.js 排好版了
  return page.evaluate(() => {
    const o = document.querySelector<HTMLElement>('.rm-out')!, s = o.querySelector<HTMLElement>('.rm-ol-sash')!, g = o.querySelector<HTMLElement>('.rm-grab')!;
    const k = parseFloat(getComputedStyle(o).getPropertyValue('--k')), r = g.getBoundingClientRect();
    const w = window as any; w.__rec = []; w.__up = null;
    // 放手那一下「頁面收到」的時間 (觸控事件會排到下一格才送到, 比手指離開的時間晚一點); 之後的每一格才是放手後的窗
    g.addEventListener('pointerup', () => { w.__up = performance.now() / 1000; }, true);
    w.__pos = () => Math.round(parseFloat(s.style.translate) / k);
    const f = (ts: number) => { if (!s.isConnected) return; w.__rec.push([ts / 1000, w.__pos()]); requestAnimationFrame(f); };
    requestAnimationFrame(f);
    return { k, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
  });
}
const pos = (page: Page) => page.evaluate(() => (window as any).__pos() as number);
const record = (page: Page) => page.evaluate(() => ({ rec: (window as any).__rec as [number, number][], up: (window as any).__up as number }));
// 事件送出去之後等兩格, 讓它送到頁面、畫出來
const settle = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
const inRoom = (page: Page) => expect(page.locator('html')).not.toHaveClass(/rm-intro/, { timeout: 4000 });

// 往右拖: 每 16ms 一下, 窗的速度 (原圖像素 / 秒) 固定; 回傳最後的位置跟時間
async function pull(send: Awaited<ReturnType<typeof hand>>, o: { k: number; cx: number; cy: number }, speed: number, steps: number) {
  const t0 = Date.now() / 1000 + .05;
  await send('down', o.cx, o.cy, t0);
  let x = o.cx, t = t0;
  for (let i = 1; i <= steps; i++) { x = o.cx + speed * o.k * .016 * i; t = t0 + .016 * i; await send('move', x, o.cy, t); }
  return { x, t };
}

// 最小平方配一條二次曲線 x = a + b·u + c·u²
function quad(pts: [number, number][]) {
  const S = [0, 0, 0, 0, 0], B = [0, 0, 0];
  for (const [u, x] of pts) { let w = 1; for (let i = 0; i < 5; i++) { S[i] += w; if (i < 3) B[i] += x * w; w *= u; } }
  const det = (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  const D = det(S[0], S[1], S[2], S[1], S[2], S[3], S[2], S[3], S[4]);
  const a = det(B[0], S[1], S[2], B[1], S[2], S[3], B[2], S[3], S[4]) / D, b = det(S[0], B[0], S[2], S[1], B[1], S[3], S[2], B[2], S[4]) / D, c = det(S[0], S[1], B[0], S[1], S[2], B[1], S[2], S[3], B[2]) / D;
  return { a, b, c, worst: Math.max(...pts.map(([u, x]) => Math.abs(a + b * u + c * u * u - x))) };
}
// 每 100ms 走了幾格 (看速度有沒有變快)
function per100(rec: [number, number][], from: number, to: number) {
  const out: number[] = [];
  const at = (t: number) => { let p = rec[0][1]; for (const [tt, x] of rec) { if (tt > t) break; p = x; } return p; };
  for (let t = from; t + .1 <= to + 1e-9; t += .1) out.push(at(t + .1) - at(t));
  return out;
}

test.describe('首頁開場的窗', () => {
  test('拖: 窗就在手指那裡 (一格對一格), 碰到兩頭就停; 慢慢放手停在放手的地方', async ({ page, hasTouch }) => {
    const o = await outside(page), send = await hand(page, !!hasTouch);
    const t0 = Date.now() / 1000 + .05;
    await send('down', o.cx, o.cy, t0);
    let i = 0;
    for (const dx of [10, 25, 40, 31, 7, -30, 3, 60, 96, 64 * o.k + 40, 64 * o.k - 20, 50]) {
      await send('move', o.cx + dx, o.cy, t0 + .05 * ++i);
      await settle(page);
      const want = Math.min(X1, Math.max(X0, X0 + dx / o.k));
      expect(Math.abs(await pos(page) - want), `手指移了 ${dx}px`).toBeLessThanOrEqual(.5 + 1e-6);
    }
    const here = await pos(page);
    await send('up', o.cx + 50, o.cy, t0 + .05 * i + .2);   // 停了 0.2 秒才放手: 沒有速度
    await page.waitForTimeout(700);
    expect(await pos(page)).toBe(here);
    await expect(page.locator('html')).toHaveClass(/rm-intro/);   // 沒開到底, 還在窗外
  });

  test('輕輕甩: 帶著放手的速度滑, 每秒扣掉固定的速度, 不會變快、不會倒退, 停在哪就在哪', async ({ page, hasTouch }) => {
    const o = await outside(page), send = await hand(page, !!hasTouch);
    const end = await pull(send, o, 45, 12);
    await send('up', end.x, o.cy, end.t + .008);
    await page.waitForTimeout(1900);
    const { rec, up } = await record(page);
    const after = rec.filter(([t]) => t > up), rest = after[after.length - 1][1];
    const stop = after.find(([, x]) => x === rest)![0];
    const glide = after.filter(([t]) => t <= stop).map(([t, x]) => [t - up, x] as [number, number]);
    expect(rest, '沒滑到底').toBeLessThan(X1 - 4);
    expect(rest - glide[0][1], '有滑出去').toBeGreaterThan(8);
    for (let j = 1; j < after.length; j++) expect(after[j][1], '不倒退').toBeGreaterThanOrEqual(after[j - 1][1]);
    // 乾摩擦 = 等減速: 位置是時間的二次曲線, 二次項 = -AF/2; 放手的速度就是手指的速度 (45 格/秒)
    const f = quad(glide);
    expect(-2 * f.c, '減速度').toBeGreaterThan(AF * .75); expect(-2 * f.c).toBeLessThan(AF * 1.25);
    expect(f.b, '放手的速度').toBeGreaterThan(45 * .8); expect(f.b).toBeLessThan(45 * 1.2);
    expect(f.worst, '照公式走 (差不到一格)').toBeLessThanOrEqual(1);
    expect(Math.abs(stop - up - f.b / AF), '滑多久 = 速度 / 減速度 (最後半格走得慢, 看起來會早一點停)').toBeLessThan(.25);
    const w = per100(rec, up, stop);
    for (let j = 1; j < w.length; j++) expect(w[j], `第 ${j} 個 0.1 秒不比前一個快`).toBeLessThanOrEqual(w[j - 1] + 1);
    // 停住之後就在那裡: 不會被拉回去, 也不會自己開
    expect(after.filter(([t]) => t > stop + .2).every(([, x]) => x === rest)).toBe(true);
    await expect(page.locator('html')).toHaveClass(/rm-intro/);
  });

  test('點一下: 推一把滑到底, 約 1 秒撞到窗框, 彈回一格停住, 然後進房間', async ({ page, hasTouch }) => {
    const o = await outside(page), send = await hand(page, !!hasTouch);
    const t0 = Date.now() / 1000 + .05;
    await send('down', o.cx, o.cy, t0);
    await send('up', o.cx, o.cy, t0 + .06);
    await inRoom(page);
    const { rec, up } = await record(page);
    const after = rec.filter(([t]) => t > up), hit = after.find(([, x]) => x === X1);
    expect(hit, '撞到窗框').toBeTruthy();
    const tHit = hit![0] - up;
    expect(tHit, '推 0.32 秒 + 滑 0.70 秒').toBeGreaterThan(.9); expect(tHit).toBeLessThan(1.2);
    const before = after.filter(([t]) => t <= hit![0]), bounced = after.filter(([t]) => t > hit![0] + .06);
    for (let j = 1; j < before.length; j++) expect(before[j][1], '撞到之前不倒退').toBeGreaterThanOrEqual(before[j - 1][1]);
    // 手放開之後 (0.32 秒) 只有摩擦: 速度一路往下掉
    const w = per100(rec, up + .32, hit![0]);
    for (let j = 1; j < w.length; j++) expect(w[j], `放手後第 ${j} 個 0.1 秒不比前一個快`).toBeLessThanOrEqual(w[j - 1] + 1);
    expect(w[0], '撞到之前還在滑, 不是慢慢靠上去').toBeGreaterThan(w[w.length - 1]);
    expect(w[w.length - 1], '撞上去的時候還有速度 (約 48 格/秒)').toBeGreaterThanOrEqual(3);
    // 彈回一格就停在那 (71), 沒有再晃
    expect(bounced.length).toBeGreaterThan(5);
    expect(bounced.every(([, x]) => x === X1 - 1), '彈回一格').toBe(true);
    // 停穩之後再停 0.3 秒才進房間
    const tIn = after[after.length - 1][0] - hit![0];
    expect(tIn).toBeGreaterThan(.35); expect(tIn).toBeLessThan(.9);
  });

  test('用力甩: 最快 130 格/秒, 撞到窗框彈回不到兩格, 停住之後進房間', async ({ page, hasTouch }) => {
    const o = await outside(page), send = await hand(page, !!hasTouch);
    const end = await pull(send, o, 200, 6);
    await send('up', end.x, o.cy, end.t + .008);
    await inRoom(page);
    const { rec, up } = await record(page);
    const after = rec.filter(([t]) => t > up), hit = after.find(([, x]) => x === X1)!;
    expect(hit, '撞到窗框').toBeTruthy();
    const before = after.filter(([t]) => t <= hit[0]).map(([t, x]) => [t - up, x] as [number, number]), f = quad(before);
    expect(f.b, '放手的速度有上限 (手指是 200)').toBeLessThan(130 * 1.15); expect(f.b).toBeGreaterThan(130 * .8);
    expect(f.c, '一路在減速').toBeLessThan(0);
    for (let j = 1; j < before.length; j++) expect(before[j][1], '撞到之前不倒退').toBeGreaterThanOrEqual(before[j - 1][1]);
    const last = after[after.length - 1][1];
    expect(last, '彈回一兩格').toBeGreaterThanOrEqual(X1 - 2); expect(last).toBeLessThan(X1);
    const back = after.filter(([t]) => t > hit[0] + .06);
    for (let j = 1; j < back.length; j++) expect(back[j][1], '彈回之後不再往前').toBeLessThanOrEqual(back[j - 1][1]);
  });

  test('Enter 跟點一下一樣推到底; Esc 直接進房間', async ({ page }) => {
    await outside(page);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(450);
    const mid = await pos(page);
    expect(mid, '0.45 秒: 已經推出去, 還沒到底').toBeGreaterThan(X0 + 10); expect(mid).toBeLessThan(X1);
    await inRoom(page);
    const { rec } = await record(page);
    expect(Math.max(...rec.map(([, x]) => x))).toBe(X1);
    expect(rec[rec.length - 1][1]).toBe(X1 - 1);

    await page.evaluate(() => sessionStorage.removeItem('rm-intro'));
    await outside(page);
    await page.keyboard.press('Escape');
    await expect(page.locator('html')).not.toHaveClass(/rm-intro/, { timeout: 500 });
  });

  test('窗旁邊的牆: 點一下也是推到底; 在牆上拖, 窗不跟著動', async ({ page, hasTouch }) => {
    const o = await outside(page), send = await hand(page, !!hasTouch);
    // 窗的正上方 (窗框外面的牆)
    const wall = await page.evaluate(() => { const r = document.querySelector('.rm-grab')!.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top - 20 }; });
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.className, wall)).toContain('rm-near');
    let t0 = Date.now() / 1000 + .05;
    await send('down', wall.x, wall.y, t0);
    for (let i = 1; i <= 6; i++) await send('move', wall.x + 20 * i, wall.y, t0 + .016 * i);
    await settle(page);
    expect(await pos(page), '牆上拖: 窗還在原本的縫').toBe(X0);
    await send('up', wall.x + 120, wall.y, t0 + .3);
    await page.waitForTimeout(400);
    expect(await pos(page)).toBe(X0);
    t0 = Date.now() / 1000 + .05;
    await send('down', wall.x, wall.y, t0);
    await send('up', wall.x, wall.y, t0 + .06);
    await inRoom(page);
    const { rec } = await record(page);
    expect(Math.max(...rec.map(([, x]) => x)), '推到底').toBe(X1);
    expect(rec[rec.length - 1][1], '彈回一格').toBe(X1 - 1);
    expect(o.k).toBeGreaterThan(0);
  });

  test('不要動畫的: 點一下直接進房間, 窗不滑', async ({ page, hasTouch }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const o = await outside(page), send = await hand(page, !!hasTouch);
    const t0 = Date.now() / 1000 + .05;
    await send('down', o.cx, o.cy, t0);
    await send('up', o.cx, o.cy, t0 + .06);
    await expect(page.locator('html')).not.toHaveClass(/rm-intro/, { timeout: 500 });
    const { rec } = await record(page);
    expect(rec.every(([, x]) => x === X0)).toBe(true);
  });
});
