/* room-window-pick.js — 點窗簾, 挑窗外掛什麼 (點了才載; 畫窗外的是 room-window.js, 拉窗簾的是 room-drape.js)
 *
 * 集滿一首歌的小物, 那首歌的窗景就能掛; 解鎖過的歌記在 got, 之後那首歌多了小物也不收回 (扭蛋頁集滿的當下就記, 這裡再補一次)。
 * 點窗簾: 兩片拉上, 小圖夾在布上, 一欄一欄往右排, 放不下的左右滑; 窗簾桿上的夾子也帶得動 (rail.js)。第一張是原本的窗外。
 * 挑一張就存, 窗簾拉開, 窗外已經換好; 挑正在掛的那張 = 拿下來。點布、點房間別的地方、Esc 是不換了, 原樣拉開。
 */
window.RoomWindowPick = ({ kit, drape, stage, pan, spot, sky, room, tag, hideTip }) => {
  const { canvas, still } = kit, GW = 352, GH = 208, X0 = 304, Y0 = 40, DRAG = .35 * 980 * 2, FREE = 'kyomo-sky';
  const ALL = /[?&](own=all|many=)/.test(location.search);   // 試看用: 網址加 ?own=all (或 ?many=64) 全部能掛
  const el = (t, c, a = {}) => { const e = document.createElement(t); e.className = c; for (const k in a) e.setAttribute(k, a[k]); return e; };
  let now = null, turn = 0, down = false, wide = 0, bye = 0, x0 = 0;   // now = 夾著的那些小圖; turn: 拉到一半又點了, 前一次的就不算
  // 名牌停一下就收, 不一直蓋著景色 (hold = 滑鼠還停在上面)
  const hush = () => { clearTimeout(bye); hideTip(); };
  const label = (e, text, hold) => { clearTimeout(bye); tag(e, text); if (!hold) bye = setTimeout(hideTip, 2200); };

  /* ---------- 解鎖 ---------- */
  // 全部的窗景: 能掛的在前, 還沒集滿的一首歌一張 (寫收了幾件)。小物的清單載不到, 就只有以前解鎖過的
  async function shelf() {
    const [all, objs] = await Promise.all([kit.list(), kit.json('/gacha/objects.json').then(j => j.objects).catch(() => [])]), n = new Map();
    let own = {}; try { own = JSON.parse(localStorage.getItem('nishina-gacha-objects'))?.own ?? {}; } catch {}
    for (const o of objs) { const c = n.get(o.song) ?? n.set(o.song, [0, 0]).get(o.song); c[0] += own[o.id] > 0; c[1]++; }
    const was = Array.isArray(kit.stored().got) ? kit.stored().got : [], got = new Set(was);
    for (const [song, c] of n) if (c[0] === c[1]) got.add(song);
    if (got.size > was.length) kit.save({ got: [...got] });
    return [...all.values()].map(s => ALL || s.id === FREE || got.has(s.song) ? { s, text: `${s.title}　${s.name}` } : { s, shut: n.get(s.song)?.join('/') ?? '', text: `${s.title}　${n.get(s.song)?.join('/') ?? ''}`.trim() });
  }
  const view = (img, f = img.naturalWidth / 960) => [img, X0 * f, Y0 * f, GW * f, GH * f, 0, 0, GW, GH];   // 房間那幾張圖裡, 玻璃那一塊
  // 拉上的窗簾: 房間左邊那片的布, 一幅一幅接過去 (圖上 x 256–303)
  const cloth = (img, w, h, f = img.naturalWidth / 960) => Array.from({ length: Math.ceil(w / 48) }, (_, i) => [img, 256 * f, 44 * f, Math.min(48, w - i * 48) * f, h * f, i * 48, 0, Math.min(48, w - i * 48), h]);

  // 現在這種光看不出差別的 (只有晚上的星星…), 名字後面寫什麼時候看得到
  const WHEN = { n: '夜晚', k: '傍晚', h: '傍晚', d: '白天' };
  const has = (s, l) => s.t[l] || s.front?.[l];
  const when = i => i.shut != null || has(i.s, kit.light()) ? '' : '　' + [...new Set(['d', 'h', 'k', 'n'].filter(l => has(i.s, l)).map(l => WHEN[l]))].join('、') + '限定';

  /* ---------- 夾在布上的小圖 ---------- */
  // 排得下就畫大一點: 十張以內五欄, 再多六欄; 手機三欄 (放得下整片窗的橫的手機也是, 不然手指點不到)。還有沒露出來的, 右邊就留半張
  // wide = 看得到的那一段布有幾個單位, px = 一個單位幾 px。一排最高 34 個單位, 所以一欄最寬 51
  function fit(n, wide, px) {
    const cols = wide < 224 || wide * px < 400 ? 3 : n > 10 ? 6 : 5, rows = Math.min(3, Math.ceil(n / cols)), step = n > cols * rows ? (wide - 1.5) / (cols + .42) : (wide - 12) / cols, w = Math.round((Math.min(step, 51) - 4.5) * 2);
    return { rows, w, h: Math.round(w * GH / GW) };
  }
  function prints(items, x0, wide) {
    const box = el('div', 'rm-pins', { role: 'group', 'aria-label': '窗景' }), row = el('div', ''), songs = new Set();
    const KINDS = ['sky', 'far', 'special', 'weather', 'near', 'glass'], now0 = kit.light(), order = items.slice().sort((a, b) => (a.shut != null) - (b.shut != null) || !has(a.s, now0) - !has(b.s, now0) || KINDS.indexOf(a.s.kind) - KINDS.indexOf(b.s.kind))
      .filter(i => i.shut == null || !songs.has(i.s.song) && songs.add(i.s.song));
    const pins = []; let told = null, held = null, raf = 0, moved = false, eye = null;
    const { rows, w: W, h: H } = fit(order.length + 1, wide, canvas.getBoundingClientRect().width / GW * 2);
    box.style.cssText = `--rows:${rows};--tw:${W / 2};--th:${H / 2}`;
    for (const i of [null, ...order]) {   // 第一張: 原本的窗外, 一次還原
      const b = el('button', 'rm-pin', { type: 'button', 'aria-label': i ? i.text : '原本的窗外', tabindex: -1 }), c = document.createElement('canvas'); c.width = W; c.height = H; b.append(c); b.item = i;
      if (i?.shut != null) { b.setAttribute('aria-disabled', 'true'); const n = document.createElement('span'); n.textContent = i.shut; b.append(n); }
      b.addEventListener('click', () => { if (moved || box.classList.contains('off')) return; focus(b, false); if (i?.shut != null) return say(b); choose(i?.s); });
      b.addEventListener('focus', () => { if (b.matches(':focus-visible')) say(b); });
      b.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && !held && told !== b) say(told = b, true); }); b.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { told = null; hush(); } });   // 滑鼠真的動了才寫: 小圖剛好夾到停著的滑鼠下面不算
      pins.push(b); row.append(b);
    }
    box.append(row);
    const say = (b, hold) => b.item ? label(b, b.item.s.title + when(b.item), hold) : hush();
    const mark = (h = window.__hung()) => { const on = kit.seen(h); for (const b of pins) if (b.item?.shut == null) b.setAttribute('aria-pressed', b.item ? on.includes(b.item.s.id) : !on.length); };
    // 掛上去, 已經掛著就拿下來; 改挑別層 = 不要整片的了; 換遠景 = 前面掛著的近景一起拿下來; 沒給 = 原本的窗外
    function choose(s) {
      const h = s ? { ...window.__hung() } : {};
      if (s && kit.seen(h).includes(s.id)) delete h[s.kind]; else if (s) { h[s.kind] = s.id; if (s.kind !== 'special') delete h.special; if (s.kind === 'far') delete h.near; }
      mark(h); close(h);
    }
    // 小圖: 現在這種光掛上去的樣子
    async function paint(b) {
      const t = kit.light(), i = b.item, c = b.firstChild.getContext('2d');
      if (i?.shut != null) { const r = await kit.load(room()); if (r) kit.paint(c, cloth(r, W, H), 1); return; }
      const [s, city, plan] = await Promise.all([kit.load(sky()), kit.load(kit.city(t)), kit.prepare(t, i ? { [i.s.kind]: i.s.id } : {})]);
      if (t !== kit.light()) return;
      const o = document.createElement('canvas'), g = o.getContext('2d', { willReadFrequently: true }); o.width = GW; o.height = GH; g.imageSmoothingEnabled = false;
      for (const [im, a, d, w, h, x, y, e, f] of [...s ? [view(s)] : [], ...city && !kit.covers(plan.layers) ? [view(city)] : [], ...kit.parts(0, plan.layers, true).out]) g.drawImage(im, a, d, w, h, x, y, e, f);
      shrink(g.getImageData(0, 0, GW, GH).data, c);
    }
    // 縮小: 每一格從那一塊裡挑最多的顏色, 不混色, 才還是一格一格畫的樣子
    const many = new Uint16Array(4096);
    function shrink(d, c) {
      const o = c.createImageData(W, H), key = k => d[k] >> 4 << 8 | d[k + 1] >> 4 << 4 | d[k + 2] >> 4;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const y0 = Math.floor(y * GH / H), y1 = Math.floor((y + 1) * GH / H), x0 = Math.floor(x * GW / W), x1 = Math.floor((x + 1) * GW / W); let top = 0, win = 0, n = 0, r = 0, g = 0, b = 0;
        for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const v = key((j * GW + i) * 4); if (++many[v] > top) { top = many[v]; win = v; } }
        for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const k = (j * GW + i) * 4, v = key(k); many[v] = 0; if (v === win) { n++; r += d[k]; g += d[k + 1]; b += d[k + 2]; } }
        o.data.set([r / n, g / n, b / n, 255], (y * W + x) * 4);
      }
      c.putImageData(o, 0, 0);
    }
    // 一格畫面畫一張, 拉窗簾的時候才不會卡; 畫好了才夾上去, 不會先看到白紙
    const want = new Set(); let up = 0, busy = false;
    const queue = b => { const i = b.item; if (i?.shut == null && i) kit.prepare(kit.light(), { [i.s.kind]: i.s.id }).catch(() => {}); want.add(b); if (!busy) { busy = true; next(); } };   // 圖先一起載, 畫的時候再排隊
    // 先畫離現在看到的地方最近的: 沿著桿子滑很快的時候, 停下來的那一段先有
    async function next() {
      await new Promise(requestAnimationFrame); if (!box.isConnected) return;
      const mid = box.scrollLeft + box.clientWidth / 2, far = b => Math.abs(b.offsetLeft + b.offsetWidth / 2 - mid), b = [...want].reduce((m, b) => !m || far(b) < far(m) ? b : m, null);
      if (!b) { busy = false; return; }
      want.delete(b); try { await paint(b); } catch {} b.done = true; if (up) clip(b); next();
    }
    function clip(b) {
      if (b.classList.contains('in')) return; b.classList.add('in'); if (still) return;
      const x = (b.offsetLeft - box.scrollLeft) / box.clientWidth; if (x > -.3 && x < 1) b.animate([{ opacity: 0, translate: '0 -4px' }, { opacity: 1, translate: '0 0' }], { duration: 90, delay: performance.now() - up < 250 ? Math.max(0, x) * 200 : 0, easing: 'steps(3)', fill: 'backwards' });
    }
    function watch(rootMargin) {
      eye?.disconnect(); eye = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting && !e.target.seen) { e.target.seen = true; queue(e.target); } }, { root: box, rootMargin });
      for (const b of pins) if (!b.seen) eye.observe(b);
    }
    const edge = b => { const l = b.offsetLeft, r = l + b.offsetWidth; if (l < box.scrollLeft + 8) box.scrollLeft = l - 24; else if (r > box.scrollLeft + box.clientWidth - 8) box.scrollLeft = r - box.clientWidth + 24; };
    function focus(b, go = true) { rail?.stop(); for (const p of pins) p.tabIndex = p === b ? 0 : -1; if (go) { edge(b); b.focus({ preventScroll: true }); } }
    box.addEventListener('keydown', e => {
      moved = false;   // 剛剛拖過的不算數, Enter 要挑得到
      const i = pins.indexOf(document.activeElement), n = pins.length - 1, to = { ArrowDown: i + 1, ArrowUp: i - 1, ArrowRight: i + rows, ArrowLeft: i - rows, PageDown: i + 3 * rows, PageUp: i - 3 * rows, Home: 0, End: n }[e.key];
      if (i < 0 || to == null) return;
      e.preventDefault(); if (to >= 0 && to <= n) focus(pins[to]); else if (to > n && Math.floor(i / rows) < Math.floor(n / rows) || /^Page/.test(e.key)) focus(pins[to < 0 ? 0 : n]);
    });
    // 滑鼠: 拖著走, 放手照桿子的摩擦力滑到停 (手指用瀏覽器自己的捲動)
    box.addEventListener('pointerdown', e => { cancelAnimationFrame(raf); rail?.stop(); moved = false; if (e.pointerType === 'mouse' && !e.button) held = { x: e.clientX, left: box.scrollLeft, log: [] }; });
    const drag = e => {
      if (!held) return; const d = e.clientX - held.x, t = performance.now();
      if (!moved && Math.abs(d) < 4) return;
      if (!moved) { moved = true; hush(); }
      box.scrollLeft = held.left - d; held.log.push([t, e.clientX]); while (t - held.log[0][0] > 90) held.log.shift();
    };
    const drop = () => {
      if (!held) return; const { log } = held, t = performance.now(), a = log[0], b = log.at(-1); held = null; if (!moved) return;
      const k = canvas.getBoundingClientRect().width / GW, v = log.length > 1 && t - b[0] < 60 && b[0] > a[0] ? -(b[1] - a[1]) / (b[0] - a[0]) * 1000 : 0, dir = Math.sign(v), x0 = box.scrollLeft, acc = DRAG * k, dur = Math.abs(v) / acc;
      if (!v || still) return;
      const go = n => { const u = Math.min(dur, (n - t) / 1000); box.scrollLeft = x0 + v * u - dir * acc * u * u / 2; if (u < dur) raf = requestAnimationFrame(go); }; raf = requestAnimationFrame(go);
    };
    // 放不下的時候, 桿子上的夾子帶著小圖走: 亮的是現在看得到的那一段, 黃的是正在掛的那張。跟小圖重複, 不念給讀螢幕的聽
    let rail = null, strip = null;
    const see = () => rail?.see(box.scrollLeft / box.scrollWidth, (box.scrollLeft + box.clientWidth) / box.scrollWidth);
    function ride() {
      if (box.scrollWidth <= box.clientWidth + 1) return;
      const all = drape.spots().map(x => (x - x0) / wide), k0 = all.findIndex(f => f > 0), at = all.filter(f => f > 0 && f < 1);   // 手機只看得到一段桿子
      strip = el('div', 'rm-rail', { 'aria-hidden': 'true' }); strip.style.cssText = `--x:${x0};--w:${wide}`; box.after(strip);
      let used = !!kit.stored().rail;   // 用過夾子沒
      rail = Rail({ el: strip, at, still, go: f => { if (!used) { used = true; kit.save({ rail: 1 }); } cancelAnimationFrame(raf); box.scrollLeft = f * (box.scrollWidth - box.clientWidth); }, draw: ({ on, at: low }) => {
        const here = pins.filter(b => b.getAttribute('aria-pressed') === 'true').map(b => rail.near((b.offsetLeft + b.offsetWidth / 2) / box.scrollWidth));
        drape.clips(all.map((_, i) => i < k0 || i >= k0 + at.length ? null : { tone: here.includes(i - k0) ? 'here' : on[i - k0] ? 'on' : '', low: i - k0 === low }));
      } });
      box.addEventListener('scroll', see, { passive: true }); box.addEventListener('scroll', () => watch('0px 100%'), { once: true, passive: true }); see();   // 一開始捲, 前後一整段就先畫
      if (!used) setTimeout(() => rail.run(1100), 350);   // 還沒用過: 小圖夾好之後, 亮的那一段沿著桿子跑一趟
    }
    addEventListener('pointermove', drag); addEventListener('pointerup', drop); addEventListener('pointercancel', drop);
    box.addEventListener('wheel', e => { rail?.stop(); if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); box.scrollLeft += e.deltaY; } cancelAnimationFrame(raf); }, { passive: false });
    return {
      box, moved: () => moved, has: e => box.contains(e) || !!strip?.contains(e),
      // 還在拉的時候先排好、先畫; 拉上了從左到右很快地夾上去 (全部 .3 秒內), 焦點在正在掛的那張
      lay() {
        mark(); const on = pins.find(b => b.getAttribute('aria-pressed') === 'true') ?? pins[0];
        if (on.offsetLeft + on.offsetWidth > box.clientWidth) box.scrollLeft = on.offsetLeft - box.clientWidth / 2 + on.offsetWidth / 2;   // 第一眼就看得到的不用捲, 每次打開都從同一個地方開始
        this.light = kit.light(); this.on = on;
        watch('0px 80px');
      },
      start() { up = performance.now(); ride(); box.classList.remove('off'); for (const b of pins) if (b.done) clip(b); focus(this.on, false); this.on.focus({ preventScroll: true }); },
      shown() { mark(); if (this.light !== kit.light()) { this.light = kit.light(); for (const b of pins) if (b.seen) queue(b); } },
      end() { eye?.disconnect(); cancelAnimationFrame(raf); rail?.end(); strip?.remove(); drape.clips(null); removeEventListener('pointermove', drag); removeEventListener('pointerup', drop); removeEventListener('pointercancel', drop); },
    };
  }

  /* ---------- 拉上、拉開 ---------- */
  // 小圖夾在看得到的那一段布上 (手機放不下整片窗)
  const seen = move => { const c = drape.canvas.getBoundingClientRect(), s = c.width / 244, x = c.left - move, l = Math.max(9.5, -x / s), r = Math.min(234.5, (innerWidth - x) / s); return { l, w: r - l }; };   // move: 房間還要往左捲多少
  const press = e => { down = !!now?.has(e.target); };   // 從裡面拖出來放手的, 不算點外面
  // 點了小圖以外的地方 (布也算): 不換了。那一下只管拉開, 不會順便點到房間裡的東西
  const away = e => {
    if (e.target.closest?.('.rm-pin, .rm-rail, .rm-snd') || down && !(now?.box.contains(e.target) && !now.moved())) return;
    if (pan.contains(e.target)) { e.preventDefault(); e.stopPropagation(); }
    close();
  };
  const esc = e => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  const turned = () => { if (innerWidth !== wide) close(); };   // 手機轉了方向: 小圖的大小要重排, 先拉開
  const listen = on => { const f = on ? addEventListener : removeEventListener; wide = innerWidth; f('resize', turned); f('pointerdown', press, true); f('click', away, true); f('keydown', esc); };
  async function open(t) {
    const my = ++turn, r = canvas.getBoundingClientRect(); if (!stage.classList.contains('picking')) x0 = pan.scrollLeft;
    const from = pan.scrollLeft, x1 = Math.max(0, Math.min(pan.scrollWidth - pan.clientWidth, from + r.left + r.width / 2 - innerWidth / 2));   // 手機: 一邊拉上, 一邊移到窗的正中間
    kit.set(t); hideTip(); spot.setAttribute('aria-expanded', 'true'); stage.classList.add('picking'); down = false; listen(true);
    const pulled = drape.pull(1, 600, p => { pan.scrollLeft = from + (x1 - from) * p; });
    try {
      const items = await shelf(); if (my !== turn) return;
      const { l, w } = seen(x1 - pan.scrollLeft); now = prints(items, 118 + l, w); now.box.classList.add('off'); now.box.style.cssText += `;--x:${118 + l};--w:${w}`; stage.append(now.box); now.lay();
      kit.watch(() => now?.shown()); await pulled; if (my === turn) now.start();
    } catch (e) { if (my === turn) close(); throw e; }
  }
  // 手機放不下整扇窗: 換完停在窗和剛才點的那片窗簾都看得到的地方, 想再換不用找。沒換就回到原來的位置
  const beside = () => { const r = stage.getBoundingClientRect(), s = r.width / 480, l = pan.scrollLeft + r.left + 130 * s, e = l + 220 * s - innerWidth; return Math.abs(x0 - l) < Math.abs(x0 - e) ? l : e; };
  // h: 換成這樣掛; 沒給就是不換。窗外先換好才拉開
  async function close(h) {
    const my = ++turn, w = now; now = null; listen(false); hush(); kit.watch(null);
    if (w) { w.end(); w.box.classList.add('off'); setTimeout(() => w.box.remove(), still ? 0 : 220); }
    spot.setAttribute('aria-expanded', 'false');
    if (h) await Promise.race([kit.put(h).catch(() => {}), new Promise(ok => setTimeout(ok, 1500))]);
    if (my !== turn) return;
    const from = pan.scrollLeft, to = h ? beside() : x0; await drape.pull(0, h ? 700 : 600, p => { pan.scrollLeft = from + (to - from) * p; });
    if (my !== turn) return;
    stage.classList.remove('picking'); const at = document.activeElement; if (at === document.body || stage.contains(at)) { spot.focus({ preventScroll: true }); hideTip(); }
  }
  return { open };
};
