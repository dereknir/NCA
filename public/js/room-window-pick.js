/* room-window-pick.js — 點右邊的窗簾, 挑窗外掛什麼 (點了才載; 畫窗外的是 room-window.js)
 *
 * 集滿一首歌的小物, 那首歌的窗景就能掛; 解鎖過的歌記在 got, 之後那首歌多了小物也不收回 (扭蛋頁集滿的當下就記, 這裡再補一次)。
 * 兩種挑法, 網址 ?pick= 換著試:
 *   a  直接在窗裡左右拖: 上面是天色、中間是遠景 (和整片的)、窗台那條是天氣、窗邊的東西、玻璃。第一張是原本的窗外, 頭尾相接。
 *      手走多少它走多少; 放手照那一刻的速度算會滑到哪一張 (跟紗簾同一個摩擦力), 停在那張。點兩邊的箭頭也換, 點中間就是選好了。還沒集滿的是一片拉上的窗簾。
 *   b  小圖夾在窗簾桿上, 左右塞進窗簾後面, 橫著捲。點哪張換哪張, 再點一次拿下來。
 * 挑了就存。再點窗簾、點房間別的地方、Esc 都是挑好了。
 */
window.RoomWindowPick = ({ kit, stage, pan, spot, sky, room, tag, hideTip }) => {
  const { canvas, still } = kit, GW = 352, GH = 208, X0 = 304, Y0 = 40, DRAG = .35 * 980 * 2, FREE = 'kyomo-sky', q = new URLSearchParams(location.search);
  const ALL = q.get('own') === 'all', WAY = q.get('pick') === 'a' ? 'a' : 'b';   // 試看用: ?own=all 全部能掛, ?pick= 換挑法
  const mod = (i, n) => (i % n + n) % n, el = (t, c, a = {}) => { const e = document.createElement(t); e.className = c; for (const k in a) e.setAttribute(k, a[k]); return e; };
  let now = null, down = false, bye = 0;   // now = 開著的那一種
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

  /* ---------- a: 在窗裡滑 ---------- */
  function slideWay(items) {
    const box = el('div', 'rm-slide', { role: 'group', 'aria-label': '窗景', style: '--x:152;--y:20;--w:176;--h:104' }), base = {};
    const tracks = [['天色', 0, 33, ['sky']], ['遠景', 33, 36, ['far', 'special']], ['窗邊', 69, 25, ['weather', 'near', 'glass']]].map(([name, top, h, kinds]) => {
      const mine = items.filter(i => kinds.includes(i.s.kind)), list = [null, ...mine.filter(i => i.shut == null), ...mine.filter(i => i.shut != null)];
      const e = el('div', 'rm-band', { role: 'slider', tabindex: 0, 'aria-label': name, 'aria-valuemin': 0, 'aria-valuemax': list.length - 1, style: `top:${top}%;height:${h}%` }), sign = el('div', 'rm-shut');
      box.append(e, sign);
      return { name, kinds, list, e, sign, pos: 0, to: 0, anim: null, nudge: 0 };
    });
    let raf = 0, timer = 0, held = null, dead = false, spun = 0;
    const at = (tr, i) => tr.list[mod(i, tr.list.length)];
    const home = (tr, h) => { const id = tr.kinds.includes('special') && h.special || tr.kinds.map(k => h[k]).find(Boolean); return Math.max(0, tr.list.findIndex(i => i && i.s.id === id)); };
    const where = (tr, t) => {   // 現在在第幾張 (有小數)
      if (tr.anim) { const { a, b, t0 } = tr.anim, u = (t - t0) / 1000, k = Math.exp(-11 * u); tr.pos = tr.to + (a + b * u) * k; if (k * (Math.abs(a) + Math.abs(b) * u) < .0012) { tr.pos = tr.to; tr.anim = null; } }
      const u = tr.nudge && (t - tr.nudge) / 520; if (u >= 1) tr.nudge = 0;
      return tr.pos + (u > 0 && u < 1 ? .075 * Math.sin(Math.PI * u) ** 2 : 0);
    };
    // 圖: 現在這種光的; 前後一張先載好
    const img = name => { const g = name && base[name]; if (g) return g.complete ? g.img : null; if (name) { const c = base[name] = { complete: false }; kit.pic(name).then(i => { c.complete = true; c.img = i; draw(); }); } return null; };
    const room3 = (key, src) => { const c = base[key]; if (c?.src === src) return c.img; base[key] = { src, img: c?.img }; kit.load(src).then(i => { if (i && base[key].src === src) { base[key].img = i; draw(); } }); return c?.img; };
    const near = (tr, r = 1) => { const t = kit.light(); for (let d = -r; d <= r; d++) { const s = at(tr, Math.round(tr.to) + d); if (s && s.shut == null) { img(s.s.t[t]); img(s.s.front?.[t]); } } };

    function draw(time) {
      if (dead) return;
      cancelAnimationFrame(raf); clearTimeout(timer);
      const t = time ?? performance.now(), l = kit.light(), g = { sky: room3('sky', sky()), city: room3('city', kit.city(l)), room: room3('room', room()) }, out = []; let next = Infinity, moving = false;
      // 這一條現在看得到的一兩張: [第幾張的東西, 往右推幾格]
      const panes = tr => { const p = where(tr, t), i = Math.floor(p), dx = Math.round((i - p) * GW); moving ||= !!(tr.anim || tr.nudge); return dx ? [[at(tr, i), dx], [at(tr, i + 1), dx + GW]] : [[at(tr, i), 0]]; };
      const [S, F, N] = tracks.map(panes), push = (parts, dx) => { for (const [a, b, c, d, e, x, y, w, h] of parts) out.push([a, b, c, d, e, x + dx, y, w, h]); };
      const scene = (s, name, dx) => { const i = img(name); if (i) { const r = kit.parts(t, [{ s: name === s.t[l] ? s : undefined, img: i }]); next = Math.min(next, r.next); push(r.out, dx); } };
      const own = i => i && i.shut == null ? i.s : null;
      for (const [i, dx] of S) { if (g.sky) push([view(g.sky)], dx); if (own(i)) scene(i.s, i.s.t[l], dx); }
      for (const [i, dx] of F) { const s = own(i); if (s?.kind === 'special') continue; if (s?.t[l]) scene(s, s.t[l], dx); else if (g.city) push([view(g.city)], dx); }
      for (const [i, dx] of S) if (own(i)) scene(i.s, i.s.front?.[l], dx);
      for (const [i, dx] of N) if (own(i)) scene(i.s, i.s.t[l], dx);
      for (const [i, dx] of F) if (own(i)?.kind === 'special') scene(i.s, i.s.t[l], dx);   // 整片的蓋在最上面
      tracks.forEach((tr, k) => {   // 還沒集滿的: 窗簾拉上, 字跟著布走
        const shut = [S, F, N][k].filter(([i]) => i?.shut != null); let on = null;
        for (const [i, dx] of shut) { if (g.room) push(cloth(g.room, GW, GH), dx); if (!on || Math.abs(dx) < Math.abs(on[1])) on = [i, dx]; }
        tr.sign.classList.toggle('on', !!on);
        if (on) { if (tr.sign.dataset.id !== on[0].s.id) { tr.sign.dataset.id = on[0].s.id; const b = document.createElement('b'), n = document.createElement('span'); n.lang = 'ja'; n.textContent = on[0].s.title; b.textContent = on[0].shut; tr.sign.replaceChildren(n, b); } tr.sign.style.transform = `translate(-50%, -50%) translateX(${on[1] / GW * box.clientWidth}px)`; }
      });
      const k = kit.fine() ? 2 : 1, c = canvas.getContext('2d');
      if (canvas.width !== GW * k) { canvas.width = GW * k; canvas.height = GH * k; }
      kit.paint(c, out, k); canvas.classList.add('on');
      if (moving) raf = requestAnimationFrame(draw); else if (next < Infinity) timer = setTimeout(() => { raf = requestAnimationFrame(draw); }, Math.max(0, next - 8));
    }

    const speak = tr => { const i = at(tr, tr.to); tr.e.classList.toggle('one', tr.list.length < 2); tr.e.setAttribute('aria-valuenow', mod(tr.to, tr.list.length)); tr.e.setAttribute('aria-valuetext', i ? i.text + when(i) : '原本的窗外'); };
    // 整片的停著的時候, 別層看不到: 只留一條, 整扇窗都是它
    const whole = () => box.classList.toggle('whole', at(tracks[1], tracks[1].to)?.s.kind === 'special' && at(tracks[1], tracks[1].to).shut == null);
    // 停在第 to 張。拉上的窗簾不能掛, 掛著的照舊
    function rest(tr, to, v = 0) {
      tr.to = to; tr.nudge = 0; speak(tr); near(tr, 2); whole();
      if (still || tr.pos === to && !v) { tr.pos = to; tr.anim = null; } else { const a = tr.pos - to; tr.anim = { a, b: v + 11 * a, t0: performance.now() }; }
      const i = at(tr, to); name(tr);
      if (i?.shut == null) {
        const h = { ...window.__hung() };
        for (const k of tr.kinds) delete h[k];
        if (i) h[i.s.kind] = i.s.id;
        kit.put(h).catch(() => {});
      }
      draw();
    }
    const name = tr => {
      const i = at(tr, tr.to);
      if (!i || i.shut != null) return hush();
      label({ getBoundingClientRect: () => { const r = box.getBoundingClientRect(), l = Math.max(0, r.left); return { left: l, width: Math.min(innerWidth, r.right) - l, bottom: r.top + 4 }; } }, i.s.title + when(i));
    };
    const px = () => box.clientWidth / GW;
    for (const tr of tracks) {
      const e = tr.e; speak(tr);
      e.addEventListener('pointerdown', ev => {
        if (held || ev.button > 0) return;
        where(tr, performance.now()); tr.anim = null; tr.nudge = 0;
        held = { id: ev.pointerId, tr, x: ev.clientX, pos: tr.pos, from: Math.round(tr.pos), log: [], far: 0 };
        e.setPointerCapture(ev.pointerId); e.classList.add('drag'); near(tr, 2);
      });
      e.addEventListener('pointermove', ev => {
        if (held?.id !== ev.pointerId) return;
        const d = ev.clientX - held.x, t = performance.now(); held.far = Math.max(held.far, Math.abs(d));
        if (held.far < 4 || tr.list.length < 2) return;
        tr.pos = held.pos - d / px() / GW; held.log.push([t, tr.pos]); while (t - held.log[0][0] > 90) held.log.shift();
        const i = Math.floor(tr.pos); for (const n of [i - 1, i, i + 1, i + 2]) { const s = at(tr, n); if (s && s.shut == null) { img(s.s.t[kit.light()]); img(s.s.front?.[kit.light()]); } }
        draw();
      });
      const up = ev => {
        if (held?.id !== ev.pointerId) return;
        const { log, from, far } = held, t = performance.now(), a = log[0], b = log.at(-1); held = null; e.classList.remove('drag');
        if (tr.list.length < 2) return;
        if (far < 4) {   // 點一下: 兩邊的箭頭是上一張、下一張, 中間就是選好了
          const r = box.getBoundingClientRect(), l = Math.max(0, r.left), w = Math.min(innerWidth, r.right) - l;
          const u = (ev.clientX - l) / w, d = ev.type !== 'pointerup' ? 0 : u < .25 ? -1 : u > .75 ? 1 : 0;
          if (!d && ev.type === 'pointerup' && tr.pos === tr.to) return close();
          return rest(tr, from + d);
        }
        // 放手那一刻的速度 (張/秒), 照摩擦力會再滑多遠 → 停在最近的那張。拖過兩成、或輕輕一甩, 至少換一張; 一次最多六張
        const dt = log.length > 1 && t - b[0] < 60 ? (b[0] - a[0]) / 1000 : 0, v = dt > .005 ? (b[1] - a[1]) / dt : 0, g = v * GW, d = tr.pos - from;
        let to = Math.round(tr.pos + Math.sign(g) * g * g / (2 * DRAG) / GW);
        if (to === from && (Math.abs(g) > 120 && Math.sign(g) === Math.sign(d) || Math.abs(d) > .2 && Math.abs(g) < 120)) to = from + Math.sign(d);
        rest(tr, Math.max(Math.ceil(tr.pos) - 6, Math.min(Math.floor(tr.pos) + 6, to)), Math.max(-12, Math.min(12, v)));
      };
      e.addEventListener('pointerup', up); e.addEventListener('pointercancel', up);
      e.addEventListener('keydown', ev => {
        const n = tr.list.length, i = mod(tr.to, n), to = { ArrowRight: tr.to + 1, ArrowUp: tr.to + 1, ArrowLeft: tr.to - 1, ArrowDown: tr.to - 1, PageDown: tr.to + 5, PageUp: tr.to - 5, Home: tr.to - i, End: tr.to - i + n - 1 }[ev.key];
        if (to == null) return;
        ev.preventDefault(); if (n > 1) rest(tr, to);
      });
      e.addEventListener('wheel', ev => {   // 滾輪、觸控板: 一格一張
        ev.preventDefault(); const d = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY, t = performance.now();
        if (Math.abs(d) < 4 || t - spun < 260 || tr.list.length < 2) return;
        spun = t; rest(tr, tr.to + Math.sign(d));
      }, { passive: false });
      e.addEventListener('focus', () => name(tr));
      e.addEventListener('pointerenter', ev => { if (ev.pointerType === 'mouse' && !still && !held && !tr.anim && !tr.nudge && tr.list.length > 1) { tr.nudge = performance.now(); near(tr); draw(); } });   // 滑到哪條, 那一層晃一下
    }
    return {
      box, all: true,
      start() {
        const h = window.__hung(), t = performance.now();
        tracks.forEach((tr, k) => { tr.pos = tr.to = home(tr, h); speak(tr); near(tr); if (!still && tr.list.length > 1) tr.nudge = t + 250 + k * 170; });
        whole(); draw(); return tracks[1].e;
      },
      shown() { for (const tr of tracks) near(tr); draw(); },   // 天光換了
      end() { dead = true; cancelAnimationFrame(raf); clearTimeout(timer); },
    };
  }

  /* ---------- b: 夾在窗簾桿上 ---------- */
  function pinWay(items) {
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
      box, all: false,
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
  // 窗有多少在畫面外面 (手機): 箭頭、字、那排小圖都放在看得到的那一段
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
    now = (WAY === 'b' ? pinWay : slideWay)(items); stage.append(now.box); stage.classList.add('picking'); spot.setAttribute('aria-expanded', 'true'); hideTip();
    // 手機放不下整片窗: 捲到窗盡量在中間, 但剛點的那片窗簾 (再點一次就是挑好了) 要留在畫面上
    const r = canvas.getBoundingClientRect(), left = from?.dataset.k === 'curtain-l', c = (left ? from : spot).getBoundingClientRect(), mid = r.left + r.width / 2 - innerWidth / 2;
    pan.scrollLeft += left ? Math.min(mid, c.left + c.width * .3) : Math.max(mid, c.left + c.width * .7 - innerWidth);
    frame();
    kit.lend(now); now.start().focus({ preventScroll: true });
    down = false; addEventListener('pointerdown', press, true); addEventListener('click', away, true); addEventListener('keydown', esc);
  }
  function close(back = true) {
    const w = now; now = null; w.end(); w.box.remove(); stage.classList.remove('picking'); hush(); spot.setAttribute('aria-expanded', 'false');
    removeEventListener('pointerdown', press, true); removeEventListener('click', away, true); removeEventListener('keydown', esc);
    kit.lend(null); kit.refresh().catch(() => {});
    if (back) { spot.focus({ preventScroll: true }); hideTip(); }
  }
  return { open, close, on: () => !!now };
};
