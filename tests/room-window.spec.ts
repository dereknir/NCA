import { test, expect, type Page, type CDPSession } from '@playwright/test';

// 首頁開場那扇窗: 照真的拉窗動 — 拖的時候窗就在手指那裡, 放手帶著速度滑、被摩擦每秒扣掉固定的速度、突然停住,
// 點一下是推一把滑到底, 撞到窗框彈回一格。這裡的檢查換成彈簧或緩動曲線都會紅。
// 位置一律用原圖像素 (8 = 原本開著的縫, 72 = 全開), 從畫面上那扇窗實際的位移換算回來。
// 機器忙的時候會少畫幾格, 所以不看等了多久、隔幾格走了多遠: 放手之後真的畫出來的每一格, 用它自己的時間算窗該在哪, 再比對。
const X0 = 8, X1 = 72, AF = 55, VHIT = 48, VMAX = 130, HOLD = .3;   // 跟 room.js 同一組數字
const PUSH = .32, HIT = PUSH + .7033;   // 點一下: 推 0.32 秒放開, 再滑 0.703 秒撞到窗框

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

// 頁面的主執行緒到現在自己花了幾秒處理器時間 (被別的程式搶走的不算, 所以機器忙不忙都準)
const work = new WeakMap<Page, { spent: () => Promise<number>; from: number }>();
async function meter(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable', { timeDomain: 'threadTicks' });
  const spent = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration')!.value;
  work.set(page, { spent, from: await spent() });
}

// 站在窗外; 回傳倍率、把手的中心, 順便開始每一格記下窗在哪
async function outside(page: Page) {
  await page.goto('/');
  await expect(page.locator('html')).toHaveClass(/rm-intro/);
  await page.waitForFunction(() => !!document.querySelector<HTMLElement>('.rm-ol-sash')?.style.translate);   // room.js 排好版了
  await meter(page);
  return page.evaluate(() => {
    const o = document.querySelector<HTMLElement>('.rm-out')!, s = o.querySelector<HTMLElement>('.rm-ol-sash')!, g = o.querySelector<HTMLElement>('.rm-grab')!;
    const k = parseFloat(getComputedStyle(o).getPropertyValue('--k')), r = g.getBoundingClientRect();
    const w = window as any; w.__rec = []; w.__at = []; w.__up = w.__in = null;
    // 放手 (或按鍵) 的那一刻: 事件自己的時間, 晚送到也照那時候算, 但不早於已經畫好的那一格; 鐘對不上就用現在 (跟 room.js 的 at 同一條)
    const mark = (e: Event) => { const t = e.timeStamp / 1000, n = performance.now() / 1000; w.__up = Math.abs(t - n) > 5 ? n : Math.max(w.__rec.at(-1)?.[0] ?? 0, t); };
    for (const t of ['pointerup', 'pointercancel', 'keydown']) addEventListener(t, mark, true);
    // 每一下是什麼時候 (毫秒); 同一格裡送到的好幾下會併成一個事件, 拆開來記
    for (const t of ['pointerdown', 'pointermove', 'pointerup']) addEventListener(t, (e) => {
      const all = (e as PointerEvent).getCoalescedEvents(); w.__at.push(...(all.length ? all : [e]).map((x) => x.timeStamp));
    }, true);
    w.__pos = () => Math.round(parseFloat(s.style.translate) / k);
    const f = (ts: number) => { if (!s.isConnected) { w.__in = ts / 1000; return; } w.__rec.push([ts / 1000, w.__pos()]); requestAnimationFrame(f); };
    requestAnimationFrame(f);
    return { k, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
  });
}
const pos = (page: Page) => page.evaluate(() => (window as any).__pos() as number);
type Frame = [u: number, x: number];
// 等頁面畫到放手後 s 秒, 或已經進了房間。拿回放手之後的每一格 [放手後幾秒, 窗在哪], 和放手後幾秒進的房間 (還在窗外就是 null)
async function since(page: Page, s = 10) {
  await page.waitForFunction((s) => { const { __rec: r, __up: up, __in: into } = window as any; return up != null && (into != null || r.at(-1)?.[0] - up >= s); }, s);
  // 沒畫出來的格子比不到, 所以另外看頁面自己有沒有卡住: 平常整段不到 0.1 秒, 卡住的話窗會停一下再跳過去
  const { spent, from } = work.get(page)!;
  expect(await spent() - from, '頁面自己沒有卡住 (處理器時間, 秒)').toBeLessThan(.35);
  return page.evaluate(() => { const { __rec: r, __up: up, __in: into } = window as any;
    return { after: r.filter(([t]: Frame) => t > up).map(([t, x]: Frame) => [t - up, x]) as Frame[], into: (into == null ? null : into - up) as number | null }; });
}
// 事件送出去之後等兩格, 讓它送到頁面、畫出來
const settle = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

// 往右甩: 每 16ms 一下, 窗的速度 (原圖像素 / 秒) 固定, 最後一下之後 8ms 放手; 回傳放手時窗在哪。
// 時間從現在往回排好才送, 機器忙、送得慢也不影響速度。最後一下隔兩格再送: 真的甩會跨好幾格, 放手那一格只有一兩個點,
// 速度要連前面幾格的點一起算。等頁面開得比這一甩久才送: 比頁面打開還早的時間, 瀏覽器一律當成 0
async function flick(page: Page, send: Awaited<ReturnType<typeof hand>>, o: { k: number; cx: number; cy: number }, speed: number, steps: number) {
  const far = speed * .016 * steps, x = (i: number) => o.cx + far * o.k * i / steps;
  for (let n = 0; n < 3; n++) {
    await page.waitForFunction((ms) => performance.now() > ms, 16 * steps + 100);
    const now = Date.now() / 1000, step = (i: number) => send(i ? 'move' : 'down', x(i), o.cy, now - .008 - .016 * (steps - i));
    await Promise.all(Array.from({ length: steps }, (_, i) => step(i)));
    await settle(page);
    await Promise.all([step(steps), send('up', x(steps), o.cy, now)]);
    // 電腦校時剛好落在兩批中間, 瀏覽器換算出來的時間會差一秒多, 那就不是這一甩了: 重開頁面再甩一次
    const at = await page.evaluate(() => (window as any).__at as number[]), want = [...Array(steps).fill(16), 8];
    if (at.length === steps + 2 && want.every((ms, i) => Math.abs(at[i + 1] - at[i] - ms) < 1)) return X0 + far;
    await page.evaluate(() => sessionStorage.removeItem('rm-intro'));
    await outside(page);
  }
  throw new Error('這一甩沒有照排好的時間送到頁面');
}

// 只剩摩擦: 從 x0 帶著 v 滑, 每秒扣掉 AF, 扣完就停在那裡
const slide = (x0: number, v: number) => (u: number) => { const t = Math.min(u, v / AF); return x0 + v * t - AF * t * t / 2; };
// 不在該在的地方的格子 [放手後幾秒, 窗在哪, 該在哪]; 窗整格整格畫, 四捨五入就差半格
const off = (frames: Frame[], want: (u: number) => number, tol = .75) => frames.map(([u, x]) => [u, x, want(u)]).filter(([, x, w]) => Math.abs(x - w) > tol);
// 往回走的格子
const backward = (frames: Frame[]) => frames.filter(([, x], i) => i && x < frames[i - 1][1]);

type Seen = Awaited<ReturnType<typeof since>>;
// 第 hit 秒撞到窗框, 那時候 v 格/秒: 先看得到 72 (25ms, 畫得到就是一格), 再彈開 (0.2 倍的速度, 最多 14 格/秒); 停穩之後停 0.3 秒進房間
function knock({ after, into }: Seen, hit: number, v: number) {
  const calm = hit + Math.min(.2 * v, 14) / AF, still = after.filter(([u]) => u > calm + .005);
  expect(after.filter(([u, x]) => u > hit && u < hit + .02 && x !== X1 || u > hit + .03 && x >= X1), '撞到窗框, 彈開').toEqual([]);
  expect(into, '停穩才進房間').toBeGreaterThan(calm + HOLD - .005);
  expect(Math.max(0, ...still.map(([u]) => u - still[0][0])), '停 0.3 秒就進去').toBeLessThan(HOLD + .001);   // 剛好落在 0.3 秒的那一格, 小數有誤差, 進去了、還沒進去都對
}
// 推一把的整段: 推出去、放開、滑到底, 彈回一格停住, 進房間
function pushed(seen: Seen) {
  const till = seen.after.filter(([u]) => u < HIT);
  expect(backward(till), '撞到之前不倒退').toEqual([]);
  // 手推著的 0.32 秒: 力慢慢加上去再收掉, 放開的那一刻剛好是滑到底還有 48 格/秒的速度
  const b = .6 * AF * PUSH, vr = -b + Math.sqrt(b * b + VHIT ** 2 + 2 * AF * (X1 - X0));
  expect(off(till.filter(([u]) => u < PUSH), (u) => { const r = u / PUSH; return X0 + vr * PUSH * (2 * r ** 3 - 2 * r ** 4 + .6 * r ** 5); }), '推出去').toEqual([]);
  // 手放開之後 (0.32 秒) 只有摩擦, 撞上去的時候還有 48 格/秒: 從撞到的那一刻往回推, 每一格都在曲線上 (不會變快, 也不是慢慢靠上去)
  expect(off(till.filter(([u]) => u >= PUSH), (u) => X1 - VHIT * (HIT - u) - AF * (HIT - u) ** 2 / 2), '推 0.32 秒 + 滑 0.70 秒').toEqual([]);
  knock(seen, HIT, VHIT);
  // 彈回一格就停在那 (71), 沒有再晃
  expect(seen.after.filter(([u, x]) => u > HIT + .03 && x !== X1 - 1), '彈回一格').toEqual([]);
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
    const { after } = await since(page, .7);
    expect(after.filter(([, x]) => x !== here), '停在放手的地方').toEqual([]);
    await expect(page.locator('html')).toHaveClass(/rm-intro/);   // 沒開到底, 還在窗外
  });

  test('輕輕甩: 帶著放手的速度滑, 每秒扣掉固定的速度, 不會變快、不會倒退, 停在哪就在哪', async ({ page, hasTouch }) => {
    const o = await outside(page), send = await hand(page, !!hasTouch);
    const from = await flick(page, send, o, 45, 12), { after } = await since(page, 1.9), rest = after[after.length - 1][1];
    expect(rest, '沒滑到底').toBeLessThan(X1 - 4);
    expect(rest - from, '有滑出去').toBeGreaterThan(8);
    expect(backward(after), '不倒退').toEqual([]);
    // 乾摩擦 = 等減速: 滑了多遠 = 速度² / 2AF, 反推回去就是手指放手的速度 (45 格/秒)
    const v = Math.sqrt(2 * AF * (rest - from));
    expect(v, '放手的速度').toBeGreaterThan(45 * .8); expect(v).toBeLessThan(45 * 1.2);
    // 每一格都照公式走 (差不到一格): 越來越慢, 第 v / AF 秒停住, 之後就在那裡, 不會被拉回去, 也不會自己開
    expect(off(after, slide(from, v), 1), '減速度').toEqual([]);
    await expect(page.locator('html')).toHaveClass(/rm-intro/);
  });

  test('點一下: 推一把滑到底, 約 1 秒撞到窗框, 彈回一格停住, 然後進房間', async ({ page, hasTouch }) => {
    const o = await outside(page), send = await hand(page, !!hasTouch);
    const t0 = Date.now() / 1000 + .05;
    await send('down', o.cx, o.cy, t0);
    await send('up', o.cx, o.cy, t0 + .06);
    pushed(await since(page));
  });

  test('用力甩: 最快 130 格/秒, 撞到窗框彈回不到兩格, 停住之後進房間', async ({ page, hasTouch }) => {
    const o = await outside(page), send = await hand(page, !!hasTouch);
    const from = await flick(page, send, o, 200, 6), seen = await since(page), { after } = seen;
    // 手指是 200 格/秒, 放手的速度有上限: 每一格都在從 130 開始減速的曲線上
    const vHit = Math.sqrt(VMAX ** 2 - 2 * AF * (X1 - from)), hit = (VMAX - vHit) / AF, till = after.filter(([u]) => u < hit);
    expect(off(till, slide(from, VMAX)), '最快 130 格/秒, 一路在減速').toEqual([]);
    expect(backward(till), '撞到之前不倒退').toEqual([]);
    knock(seen, hit, vHit);
    const last = after[after.length - 1][1], back = after.filter(([u]) => u > hit + .03);
    expect(last, '彈回一兩格').toBeGreaterThanOrEqual(X1 - 2); expect(last).toBeLessThan(X1);
    for (let j = 1; j < back.length; j++) expect(back[j][1], '彈回之後不再往前').toBeLessThanOrEqual(back[j - 1][1]);
  });

  test('Enter 跟點一下一樣推到底; Esc 直接進房間', async ({ page }) => {
    await outside(page);
    await page.keyboard.press('Enter');
    pushed(await since(page));

    await page.evaluate(() => sessionStorage.removeItem('rm-intro'));
    await outside(page);
    await page.keyboard.press('Escape');
    expect((await since(page)).after, 'Esc 之後窗就不在了').toEqual([]);
    await expect(page.locator('html')).not.toHaveClass(/rm-intro/);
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
    expect((await since(page, .7)).after.filter(([, x]) => x !== X0), '放手之後也沒動').toEqual([]);
    t0 = Date.now() / 1000 + .05;
    await send('down', wall.x, wall.y, t0);
    await send('up', wall.x, wall.y, t0 + .06);
    pushed(await since(page));
    expect(o.k).toBeGreaterThan(0);
  });

  test('不要動畫的: 點一下直接進房間, 窗不滑', async ({ page, hasTouch }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const o = await outside(page), send = await hand(page, !!hasTouch);
    const t0 = Date.now() / 1000 + .05;
    await send('down', o.cx, o.cy, t0);
    await send('up', o.cx, o.cy, t0 + .06);
    expect((await since(page)).after, '點完窗就不在了').toEqual([]);
    await expect(page.locator('html')).not.toHaveClass(/rm-intro/);
    expect(await page.evaluate(() => (window as any).__rec.every(([, x]: [number, number]) => x === 8))).toBe(true);
  });
});
