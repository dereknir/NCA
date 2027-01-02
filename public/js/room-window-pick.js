/* room-window-pick.js — 點右邊的窗簾, 挑窗外掛什麼 (點了才載; 畫窗外的是 room-window.js)
 *
 * 集滿一首歌的小物, 那首歌的窗景就能掛; 解鎖過的歌記在 got, 之後那首歌多了小物也不收回 (扭蛋頁集滿的當下就記, 這裡再補一次)。
 * 小圖夾在窗簾桿上, 左右塞進窗簾後面, 橫著捲。點哪張換哪張, 再點一次拿下來; 第一張是原本的窗外。
 * 挑了就存。再點窗簾、點房間別的地方、Esc 都是挑好了。
 */
window.RoomWindowPick = ({ kit, stage, pan, spot, sky, room, tag, hideTip }) => {
  const { canvas, still } = kit, GW = 352, GH = 208, X0 = 304, Y0 = 40, DRAG = .35 * 980 * 2, FREE = 'kyomo-sky';
  const ALL = /[?&]own=all\b/.test(location.search);   // 試看用: 網址加 ?own=all 全部能掛
  const el = (t, c, a = {}) => { const e = document.createElement(t); e.className = c; for (const k in a) e.setAttribute(k, a[k]); return e; };
  let now = null, down = false, bye = 0;   // now = 開著的那一排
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

  /* ---------- 夾在窗簾桿上的那一排 ---------- */
  function prints(items) {
    const box = el('div', 'rm-pins', { role: 'group', 'aria-label': '窗景', style: '--x:152;--y:5;--w:176;--h:26' }), row = el('div', ''), songs = new Set(), W = 52, H = 30;
    const KINDS = ['sky', 'far', 'special', 'weather', 'near', 'glass'], now0 = kit.light(), order = items.slice().sort((a, b) => (a.shut != null) - (b.shut != null) || !has(a.s, now0) - !has(b.s, now0) || KINDS.indexOf(a.s.kind) - KINDS.indexOf(b.s.kind));
    const pins = []; let held = null, raf = 0, moved = false, eye = null, quiet = true, wish = null;
    order.unshift(null);   // 第一張: 原本的窗外, 一次還原
    for (const i of order) {
      if (!i) { const b = el('button', 'rm-pin', { type: 'button', 'aria-label': '原本的窗外', tabindex: -1 }), c = document.createElement('canvas'); c.width = W; c.height = H; b.append(c); b.item = null; b.addEventListener('click', () => { if (moved) return; focus(b, false); hush(); kit.put({}).catch(() => {}); mark(); }); b.addEventListener('focus', hush); pins.push(b); row.append(b); continue; }
      if (i.shut != null) { if (songs.has(i.s.song)) continue; songs.add(i.s.song); }
      const b = el('button', 'rm-pin', { type: 'button', 'aria-label': i.text, tabindex: -1 }), c = document.createElement('canvas'); c.width = W; c.height = H; b.append(c); b.item = i;
      if (i.shut != null) { b.setAttribute('aria-disabled', 'true'); const n = document.createElement('span'); n.textContent = i.shut; b.append(n); }
      const say = hold => { if (quiet) wish = b; else label(b, i.s.title + when(i), hold === true); };
      b.addEventListener('click', () => { if (moved) return; focus(b, false); if (i.shut == null) hang(i.s); say(); });
      b.addEventListener('focus', () => { if (b.matches(':focus-visible')) say(); }); b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse' && !held) say(true); }); b.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hush(); });
      pins.push(b); row.append(b);
    }
    box.append(row);
    const mark = () => { const on = kit.seen(window.__hung()); for (const b of pins) if (b.item?.shut == null) b.setAttribute('aria-pressed', b.item ? on.includes(b.item.s.id) : !on.length); };
    // 掛上去, 已經掛著就拿下來; 改挑別層 = 不要整片的了
    function hang({ kind, id }) {
      const h = { ...window.__hung() };
      if (kit.seen(h).includes(id)) delete h[kind]; else { h[kind] = id; if (kind !== 'special') delete h.special; }
      kit.put(h).catch(() => {}); mark();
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
    function shrink(d, c) {
      const o = c.createImageData(W, H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const n = new Map(), y0 = Math.floor(y * GH / H), y1 = Math.floor((y + 1) * GH / H), x0 = Math.floor(x * GW / W), x1 = Math.floor((x + 1) * GW / W); let best = 0, rgb = 0;
        for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const k = (j * GW + i) * 4, v = d[k] >> 4 << 8 | d[k + 1] >> 4 << 4 | d[k + 2] >> 4, m = n.get(v) ?? [0, 0, 0, 0]; m[0]++; m[1] += d[k]; m[2] += d[k + 1]; m[3] += d[k + 2]; n.set(v, m); if (m[0] > best) { best = m[0]; rgb = m; } }
        const k = (y * W + x) * 4; o.data[k] = rgb[1] / rgb[0]; o.data[k + 1] = rgb[2] / rgb[0]; o.data[k + 2] = rgb[3] / rgb[0]; o.data[k + 3] = 255;
      }
      c.putImageData(o, 0, 0);
    }
    function focus(b, go = true) { for (const p of pins) p.tabIndex = p === b ? 0 : -1; if (go) { b.focus({ preventScroll: true }); const l = b.offsetLeft, r = l + b.offsetWidth; if (l < box.scrollLeft + 8) box.scrollLeft = l - 24; else if (r > box.scrollLeft + box.clientWidth - 8) box.scrollLeft = r - box.clientWidth + 24; if (!b.item) hush(); else if (!quiet) label(b, b.item.s.title + when(b.item)); } }
    box.addEventListener('keydown', e => {
      const i = pins.indexOf(document.activeElement), to = { ArrowRight: i + 1, ArrowLeft: i - 1, PageDown: i + 5, PageUp: i - 5, Home: 0, End: pins.length - 1 }[e.key];
      if (i < 0 || to == null) return;
      e.preventDefault(); focus(pins[Math.max(0, Math.min(pins.length - 1, to))]);
    });
    // 滑鼠: 拖著走, 放手照桿子的摩擦力滑到停 (手指用瀏覽器自己的捲動)
    box.addEventListener('pointerdown', e => { cancelAnimationFrame(raf); moved = false; if (e.pointerType === 'mouse' && !e.button) held = { x: e.clientX, left: box.scrollLeft, log: [] }; });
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
    addEventListener('pointermove', drag); addEventListener('pointerup', drop); addEventListener('pointercancel', drop);
    box.addEventListener('wheel', e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); box.scrollLeft += e.deltaY; } cancelAnimationFrame(raf); }, { passive: false });
    return {
      box,
      start() {
        mark(); const on = pins.find(b => b.getAttribute('aria-pressed') === 'true') ?? pins[0]; if (!on) return box;
        focus(on, false); box.scrollLeft = on.offsetLeft - box.clientWidth / 2 + on.offsetWidth / 2;
        eye = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting && !e.target.seen) { e.target.seen = true; paint(e.target).catch(() => {}); } }, { root: box, rootMargin: '0px 200px' });
        for (const b of pins) eye.observe(b);
        const calm = () => { quiet = false; if (wish) label(wish, wish.item.s.title + when(wish.item)); };   // 都停好了名牌才放得對
        if (still) requestAnimationFrame(calm); else row.animate([{ transform: `translateX(${box.clientWidth}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.15,.75,.3,1)' }).onfinish = calm;   // 從右邊那片窗簾後面拉出來
        return on;
      },
      shown() { mark(); if (this.light !== kit.light()) { this.light = kit.light(); for (const b of pins) if (b.seen) paint(b).catch(() => {}); } },
      end() { eye?.disconnect(); cancelAnimationFrame(raf); removeEventListener('pointermove', drag); removeEventListener('pointerup', drop); removeEventListener('pointercancel', drop); },
    };
  }

  /* ---------- 開、關 ---------- */
  // 窗有多少在畫面外面 (手機): 那排小圖放在看得到的那一段
  function frame() {
    if (!now) return; const r = canvas.getBoundingClientRect();
    now.box.style.setProperty('--l', Math.max(0, -r.left) + 'px'); now.box.style.setProperty('--r', Math.max(0, r.right - innerWidth) + 'px');
  }
  const press = e => { down = now.box.contains(e.target); };   // 從裡面拖出來放手的, 不算點外面
  const away = e => { if (!down && !now.box.contains(e.target) && !e.target.closest?.('[data-act="view"]')) close(false); };
  const esc = e => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  async function open(t, from) {
    kit.set(t); const items = await shelf();
    if (now) return;
    now = prints(items); stage.append(now.box); stage.classList.add('picking'); spot.setAttribute('aria-expanded', 'true'); hideTip();
    // 手機放不下整片窗: 捲到窗盡量在中間, 但剛點的那片窗簾 (再點一次就是挑好了) 要留在畫面上
    const r = canvas.getBoundingClientRect(), left = from?.dataset.k === 'curtain-l', c = (left ? from : spot).getBoundingClientRect(), mid = r.left + r.width / 2 - innerWidth / 2;
    pan.scrollLeft += left ? Math.min(mid, c.left + c.width * .3) : Math.max(mid, c.left + c.width * .7 - innerWidth);
    frame();
    kit.watch(() => now.shown()); now.start().focus({ preventScroll: true });
    down = false; addEventListener('pointerdown', press, true); addEventListener('click', away, true); addEventListener('keydown', esc);
  }
  function close(back = true) {
    const w = now; now = null; w.end(); w.box.remove(); stage.classList.remove('picking'); hush(); spot.setAttribute('aria-expanded', 'false');
    removeEventListener('pointerdown', press, true); removeEventListener('click', away, true); removeEventListener('keydown', esc);
    kit.watch(null);
    if (back) { spot.focus({ preventScroll: true }); hideTip(); }
  }
  return { open, close, on: () => !!now };
};
