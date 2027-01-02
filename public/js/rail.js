/* rail.js — 一排記號, 帶著放不下的一長條東西走: 停在哪個記號, 東西就滑到那一段 (窗簾桿上的夾子用這個)
 *
 * 只管手在哪裡、要去哪裡。有幾段、現在看到哪裡由用的地方說 (at、see), 去哪裡用 go 回報, 記號長什麼樣在 draw 裡自己畫。
 * 最前面的記號是最前面那一段, 最後面的是最後面, 中間照比例; 停好的時候, 那一段正好在指著的地方旁邊, 往旁邊移就碰得到。
 * 很快掃過去不算: 停一下、或沿著這一排移動才開始跟。按下去馬上去; 手指按著滑也一樣。離開就停在那一段。
 *
 *   const r = Rail({ el, at, along, still, go, draw })
 *     el     感應的那一塊 (手指要滑的話, 樣式要有 touch-action: none)
 *     at     每個記號在 el 上的哪裡, 0–1, 由前到後
 *     along  'x' 橫的 (沒給就是)、'y' 直的
 *     still  減少動態: 直接到, 不用滑的
 *     go(f)  捲到哪裡: 0 最前面, 1 最後面。滑的時候一格畫面一次
 *     draw({ on, at })  on: 每個記號的那一段現在看不看得到; at: 指著第幾個, 沒有是 -1。有變才叫
 *   r.see(a, b)  現在看到全部的哪一段, 0–1。一捲動就要說 (不管是誰捲的)
 *   r.run(ms)    亮的那一段自己從頭到尾跑一趟再回來, 東西不動: 讓人看出這一排是活的
 *   r.near(x)    全部的 x (0–1) 那裡是第幾個記號
 *   r.stop()     別人要捲了 (滾輪、拖著走), 不要再滑
 *   r.end()
 */
window.Rail = ({ el, at, along = 'x', still, go, draw }) => {
  const REST = 90, SWEEP = 1.2, STIFF = 18;   // 停多久算停 (毫秒)、比這個快的是掃過去 (px/毫秒)、跟手的快慢 (1/秒)
  const n = at.length, first = at[0], span = at[n - 1] - first || 1, clamp = x => Math.min(1, Math.max(0, x)), side = along === 'y', on = new AbortController(), is = { signal: on.signal };
  let a = 0, b = 1, p = 0, v = 0, to = 0, raf = 0, last = 0, live = false, held = false, rest = 0, from = null, prev = null, spot = -1, shown = '', ghost = null, runs = 0;
  const whole = k => (at[k] - first) / span * (1 - b + a) + at[k] * (b - a);   // 第 k 個記號是全部的哪裡
  const closest = (x, f) => at.reduce((m, _, k) => Math.abs(f(k) - x) < Math.abs(f(m) - x) ? k : m, 0);

  function look() {
    const x = ghost ? ghost.p * (1 - b + a) : a, y = x + b - a, s = { on: at.map((_, k) => whole(k) > x - 1e-3 && whole(k) < y + 1e-3), at: ghost ? ghost.at : spot }, key = s.on.map(Number).join('') + spot;
    if (key !== shown) { shown = key; draw(s); }
  }
  // 像有阻尼的彈簧拉著: 起步和停下都是慢慢的, 不會衝過頭
  function step(now) {
    const t = Math.min(.05, Math.max(0, now - last) / 1000), x = p - to, c = (v + STIFF * x) * t, e = Math.exp(-STIFF * t);
    last = now; v = (v - STIFF * c) * e; p = to + (x + c) * e;
    const done = Math.abs(p - to) < 5e-4 && Math.abs(v) < .01; if (done) { p = to; v = 0; }
    raf = done ? 0 : requestAnimationFrame(step); go(p);
  }
  function aim(e) {
    const r = el.getBoundingClientRect(), f = side ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
    spot = closest(f, k => at[k]); to = clamp((f - first) / span); look();
    if (still) { p = to; go(p); } else if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); }
  }
  const spotOf = e => side ? { m: e.clientY, c: e.clientX, t: e.timeStamp } : { m: e.clientX, c: e.clientY, t: e.timeStamp };
  const calm = () => { cancelAnimationFrame(runs); ghost = null; };
  function wake(e) { clearTimeout(rest); calm(); live = true; prev = spotOf(e); aim(e); }
  function leave() { clearTimeout(rest); from = null; live = false; if (spot >= 0) { spot = -1; look(); } }
  const hear = (type, f) => el.addEventListener(type, f, is);
  hear('pointermove', e => {
    if (e.buttons && !held || e.pointerType === 'touch' && !held) return;   // 正在拖別的東西
    const s = spotOf(e);
    if (live) { const along = Math.abs(s.m - prev.m) >= Math.abs(s.c - prev.c); prev = s; if (held || along) aim(e); return; }   // 往旁邊走 (要去拿那一段的東西) 就不跟了
    from ||= s; clearTimeout(rest); rest = setTimeout(wake, REST, e);
    const d = Math.abs(s.m - from.m), t = s.t - from.t; if (d > 16 && d > 2 * Math.abs(s.c - from.c) && t > 60 && d < t * SWEEP) wake(e);
  });
  hear('pointerdown', e => { if (e.button) return; held = true; try { el.setPointerCapture(e.pointerId); } catch {} wake(e); });
  hear('pointerup', e => { held = false; if (e.pointerType === 'touch') leave(); });
  hear('pointercancel', () => { held = false; leave(); });
  hear('pointerleave', () => { if (!held) leave(); });
  hear('lostpointercapture', () => { held = false; });

  const stop = () => { cancelAnimationFrame(raf); raf = 0; v = 0; if (ghost) { calm(); look(); } };
  return {
    see(x, y) { a = x; b = y; if (!raf) p = clamp(a / (1 - b + a || 1)); look(); },
    run(ms) {
      if (still || live || on.signal.aborted) return; const p0 = p, far = p0 < .5 ? 1 : 0, t0 = performance.now();
      const f = now => { const u = (now - t0) / ms; if (u >= 1) { ghost = null; return look(); } const q = p0 + (far - p0) * Math.sin(Math.PI * Math.max(0, u)) ** 2; ghost = { p: q, at: closest(first + q * span, k => at[k]) }; look(); runs = requestAnimationFrame(f); };
      runs = requestAnimationFrame(f);
    },
    near: x => closest(x, whole),
    stop,
    end() { on.abort(); clearTimeout(rest); calm(); cancelAnimationFrame(raf); },
  };
};
