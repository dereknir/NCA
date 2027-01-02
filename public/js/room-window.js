/* room-window.js — 掛在窗外的風景 (圖和清單在 /img/room/win/; 有掛東西、或要挑的時候才載這支)
 *
 * 玻璃是一整片 352×208 格 (房間圖的 x 304、y 40 起)。全部畫在一張 canvas 上, 夾在天空和房間圖中間, 由後往前:
 *   天色 → 原本那排大樓, 或掛的遠景 → 天色自己帶的近景 (front, 例如電線桿) → 天氣 → 窗邊的東西 → 玻璃。「整片」的那種一張換掉全部。
 * 每張窗景四種天光各一張 (白天 d / 薄明 h / 傍晚 k / 晚上 n), 沒有那種光的圖就照房間原本的樣子。只載掛著的、現在這種光的。
 * 會動的: loop 一直輪; once 疊在上面, 隔一陣子放一輪; pull 可以拉, 一個位置一格 (百葉窗、紗簾)。
 *   百葉窗放手就停在那裡, 拉繩的卡榫會咬住; 紗簾照放手時的速度滑出去, 被軌道的摩擦力等減速到停。
 * 減少動態的時候 loop 停在代表的那一格, once 不放, 紗簾放手不滑。
 * 點右邊的窗簾挑 (pick): 集滿一首歌的小物, 那首歌的窗景就能掛; 解鎖過的記在 got, 之後那首歌多了小物也不收回。
 * 存檔 nishina-window: { v: 1, hang: { 哪一層: 代號 }, pos: { 代號: 拉到哪 }, got: [代號] }, 別的欄位照留。
 */
(() => {
  const GW = 352, GH = 208, X0 = 304, Y0 = 40, KINDS = ['sky', 'far', 'weather', 'near', 'glass'], DIR = '/img/room/win/', KEY = 'nishina-window';
  // 布掛在軌道的滑輪上, 讓它停下來的是動摩擦: 減速度 = μg, 跟速度無關。玻璃寬 1.76 公尺, 一格 0.5 公分; 塑膠滑輪在鋁軌裡 μ 約 0.35
  const DRAG = .35 * 980 * 2, VMAX = 1800;   // 格/秒²、格/秒 (手甩不出比 9 公尺/秒更快的)
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), between = ([a, b]) => a + Math.random() * (b - a);

  function stored() {
    try { const s = JSON.parse(localStorage.getItem(KEY)); if (s?.v === 1) return s; } catch {}
    return { v: 1 };
  }
  const save = patch => { try { localStorage.setItem(KEY, JSON.stringify({ ...stored(), ...patch })); } catch {} };
  const json = url => fetch(url).then(r => r.ok ? r.json() : Promise.reject(r.status));
  let listP = null;
  const list = () => listP ||= json(DIR + 'scenes.json').then(j => new Map(j.scenes.map(s => [s.id, s]))).catch(e => { listP = null; throw e; });

  /* ---------- 解鎖 ---------- */
  const FREE = 'kyomo-sky';   // 一開始就送的那張
  const ALL = /[?&]own=all\b/.test(location.search);   // 試看用: 網址加 ?own=all 就全部能掛
  // 每首歌收了幾件、總共幾件, 和現在能掛的。新集滿的記進 got。小物的清單載不到, 就只有以前解鎖過的
  async function unlocked() {
    const [all, objs] = await Promise.all([list(), json('/gacha/objects.json').then(j => j.objects).catch(() => [])]), n = new Map();
    let own = {}; try { own = JSON.parse(localStorage.getItem('nishina-gacha-objects'))?.own ?? {}; } catch {}
    for (const o of objs) { const c = n.get(o.song) ?? n.set(o.song, [0, 0]).get(o.song); c[0] += own[o.id] > 0; c[1]++; }
    const was = Array.isArray(stored().got) ? stored().got : [], got = new Set(was);
    for (const s of all.values()) { const c = n.get(s.song); if (c && c[0] === c[1]) got.add(s.id); }
    if (got.size > was.length) save({ got: [...got] });
    return { count: n, can: s => ALL || s.id === FREE || got.has(s.id) };
  }

  /** canvas: 夾在天空和房間圖中間的那張。city(光): 原本那排大樓的網址。fine(): 一格不是整數個點, 放大兩倍畫讓瀏覽器平均縮小。
   *  before: 把手放在誰前面 (月亮的前面, 月亮才永遠點得到)。cover(要不要): 原本那排大樓被換掉、或改由這裡畫。asleep(): 現在看不到窗, 先不動。changed(): 窗外換好了 */
  function create({ canvas, city, fine, still, before, cover, asleep, changed }) {
    const ctx = canvas.getContext('2d'), imgs = new Map(), turn = new Map(), t0 = performance.now();
    let light = '', gen = 0, layers = [], names = [], shown = '', timer = 0, raf = 0, handle = null, held = null, glide = null;
    let pos = { ...stored().pos };

    const load = src => imgs.get(src) || imgs.set(src, new Promise(ok => {
      const i = new Image(); i.onload = () => ok(i); i.onerror = () => { imgs.delete(src); ok(null); }; i.src = src;
    })).get(src);
    const pic = name => name ? load(`${DIR}${name}.webp`) : null;

    /* ---------- 現在這種光要畫哪幾層 ---------- */
    // 先把圖載好, 換的時候跟房間的圖同一刻換 (show)。載不到的那一層當作沒掛
    async function prepare(t, h = window.__hung()) {
      const all = await list(), get = k => { const s = all.get(h[k]); return s?.kind === k && (s.t[t] || s.front?.[t]) ? s : null; };
      const whole = get('special'), on = whole ? [whole] : KINDS.map(get).filter(Boolean);
      const got = await Promise.all(on.map(async s => { const [img, front] = await Promise.all([pic(s.t[t]), pic(s.front?.[t])]); return { s, img, front }; }));
      const sky = got.find(l => l.s.kind === 'sky'), far = got.find(l => l.s.kind === 'far' && l.img), out = [];
      if (sky?.img) out.push(sky);
      if (sky?.img && !far) { const img = await load(city(t)); if (img) out.push({ city: true, img }); }
      if (far) out.push(far);
      if (sky?.front) out.push({ img: sky.front });
      return { t, names: on.map(s => s.name), layers: out.concat(got.filter(l => l !== sky && l !== far && l.img)) };
    }
    const covers = ls => ls.some(l => /^(sky|far|special)$/.test(l.s?.kind));
    function show(plan) {
      const other = light !== plan.t; light = plan.t; layers = plan.layers; names = plan.names; gen++;
      const now = performance.now();
      for (const l of layers) if (l.s?.once?.t[light] && !still) {
        if (!turn.has(l.s.id)) turn.set(l.s.id, now + between([5, 9]) * 1000);
        pic(l.s.once.t[light]).then(i => { l.once = i; tick(); });   // 不擋第一眼, 到了才排進去
      }
      cover(covers(layers));
      if (glide && !layers.some(l => l.s === glide.s)) glide = null;
      syncHandle(); tick(); changed(); mark();
      if (other) for (const b of tiles) if (b.seen) preview(b);
    }
    async function refresh(t = light) {
      light = t; const my = ++gen, plan = await prepare(t);
      if (my === gen) show(plan);
    }
    // 掛上去, 已經掛著就拿下來。「整片」的掛著的時候別層先留著不畫, 拿下來就回來; 改挑別層 = 不要整片的了
    function hang({ kind, id }) {
      const h = { ...window.__hung() };
      if (seen(h).includes(id)) delete h[kind];
      else { h[kind] = id; if (kind !== 'special') delete h.special; }
      save({ hang: h }); mark(); return refresh();
    }
    const seen = h => h.special ? [h.special] : KINDS.map(k => h[k]);   // 看得到的那幾張
    addEventListener('storage', e => { if (e.key === KEY) { pos = { ...stored().pos }; refresh().catch(() => {}); } });

    /* ---------- 畫 ---------- */
    const cut = (img, { box: [x, y, w, h], cols }, i) => [img, i % cols * w, Math.floor(i / cols) * h, w, h, x, y, w, h];
    // 這一刻每一層畫哪張圖的哪一塊, 和多久以後會換
    function parts(now, ls = layers, quiet = still) {
      const out = []; let next = Infinity;
      for (const { s, img, city, once } of ls) {
        if (city) { const f = img.naturalWidth / 960; out.push([img, X0 * f, Y0 * f, GW * f, GH * f, 0, 0, GW, GH]); }   // 房間那張 960×540 的 (或放大兩倍的), 只取玻璃那一塊
        else if (s?.pull) out.push(cut(img, s.pull, nearest(s)));
        else if (s?.loop) {
          const { ms, n, still: at } = s.loop, u = now - t0;
          out.push(cut(img, s.loop, quiet ? at : Math.floor(u / ms) % n));
          if (!quiet) next = Math.min(next, ms - u % ms);
        } else out.push([img, 0, 0, GW, GH, 0, 0, GW, GH]);
        if (once) {
          const { ms, n, every } = s.once; let from = turn.get(s.id);
          if (now >= from + ms * n) turn.set(s.id, from = now + between(every) * 1000);
          if (now >= from) { out.push(cut(once, s.once, Math.floor((now - from) / ms))); next = Math.min(next, ms - (now - from) % ms); }
          else next = Math.min(next, from - now);
        }
      }
      return { out, next };
    }
    function paint(c, out, q) {
      c.imageSmoothingEnabled = false; c.clearRect(0, 0, GW * q, GH * q);
      for (const [img, a, b, w0, h0, x, y, w, h] of out) c.drawImage(img, a, b, w0, h0, x * q, y * q, w * q, h * q);
    }
    function tick(at) {
      clearTimeout(timer); cancelAnimationFrame(raf);
      const now = at ?? performance.now();
      if (glide) slide(now);
      const { out, next } = parts(now), q = fine() ? 2 : 1, key = q + out.map(p => p[0].src + p[1] + ',' + p[2]).join();
      if (key !== shown) {   // 格子有變才重畫
        shown = key;
        if (canvas.width !== GW * q) { canvas.width = GW * q; canvas.height = GH * q; }
        paint(ctx, out, q); canvas.classList.toggle('on', out.length > 0);
      }
      const ms = asleep() ? 500 : glide ? 0 : next, again = () => { raf = requestAnimationFrame(tick); };
      if (next < Infinity || glide) ms > 20 ? timer = setTimeout(again, ms - 8) : again();
    }

    /* ---------- 可以拉的: 百葉窗 (上下)、紗簾 (左右) ---------- */
    const puller = () => layers.find(l => l.s?.pull)?.s;
    const ends = ({ pull: { handle: h } }) => [Math.min(h[0], h.at(-1)), Math.max(h[0], h.at(-1))];
    const where = s => Number.isFinite(pos[s.id]) ? clamp(pos[s.id], ...ends(s)) : s.pull.handle[s.pull.start];
    function nearest(s) { const h = s.pull.handle, v = where(s); let b = 0; h.forEach((x, i) => { if (Math.abs(x - v) < Math.abs(h[b] - v)) b = i; }); return b; }
    function move(s, v) { pos[s.id] = clamp(v, ...ends(s)); placeHandle(s); }
    function rest(s) { if (!s.pull.glide) move(s, s.pull.handle[nearest(s)]); save({ pos }); }
    function syncHandle() {
      const s = puller();
      if (handle?.dataset.id !== s?.id) { handle?.remove(); handle = null; held = null; }
      if (!s) return;
      if (!handle) {
        const y = s.pull.axis === 'y';
        handle = document.createElement('div'); handle.className = 'rm-pull'; handle.tabIndex = 0;
        handle.dataset.id = s.id; handle.dataset.axis = s.pull.axis;
        for (const [k, v] of Object.entries({ role: 'slider', 'aria-orientation': y ? 'vertical' : 'horizontal', 'aria-label': s.name, 'aria-valuemin': 0, 'aria-valuemax': 100 })) handle.setAttribute(k, v);
        handle.addEventListener('pointerdown', down); handle.addEventListener('pointermove', drag);
        handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up); handle.addEventListener('keydown', keys);
        before.before(handle);
      }
      placeHandle(s);
    }
    // 點擊範圍: 畫出來的下軌、簾子前緣兩邊各多 5 公分, 螢幕上至少 24px
    function placeHandle(s) {
      const { axis, handle: h, box: [x, y, w, t] } = s.pull, i = nearest(s), core = axis === 'y' ? 6 : 4;
      const pad = Math.max(10, Math.ceil((24 / (canvas.getBoundingClientRect().width / GW || 1) - core) / 2)), a = clamp(h[i] - pad, 0, (axis === 'y' ? GH : GW) - core - 2 * pad), len = core + 2 * pad;
      const at = axis === 'y' ? [x, a, w, len] : [a, y, len, t];
      ['x', 'y', 'w', 'h'].forEach((k, n) => handle.style.setProperty('--' + k, at[n] / 2 + [X0 / 2, Y0 / 2, 0, 0][n]));
      const pct = Math.round(i / (h.length - 1) * 100);
      handle.setAttribute('aria-valuenow', pct); handle.setAttribute('aria-valuetext', `${axis === 'y' ? '放下' : '拉開'} ${pct}%`);
    }
    new ResizeObserver(() => { const s = puller(); if (s && handle) placeHandle(s); }).observe(canvas);
    const spot = (e, s) => { const r = canvas.getBoundingClientRect(); return s.pull.axis === 'y' ? (e.clientY - r.top) / r.height * GH : (e.clientX - r.left) / r.width * GW; };
    function down(e) {
      const s = puller(); if (held || e.button > 0) return;
      e.preventDefault(); glide = null;
      held = { id: e.pointerId, s, off: spot(e, s) - where(s), last: [] };   // 抓在哪裡就從哪裡帶著走
      handle.setPointerCapture(e.pointerId); handle.classList.add('drag'); handle.focus({ preventScroll: true });
    }
    function drag(e) {
      if (e.pointerId !== held?.id) return;
      const p = spot(e, held.s), now = performance.now();
      held.last.push([now, p]); while (now - held.last[0][0] > 90) held.last.shift();
      move(held.s, p - held.off); tick();
    }
    function up(e) {
      if (e.pointerId !== held?.id) return;
      const { s, last } = held, now = performance.now(); held = null; handle.classList.remove('drag');
      // 放手那一刻的速度: 最後 90ms 的平均; 放手前手已經停住 (60ms 沒動) 就是 0
      const a = last[0], b = last.at(-1), dt = last.length > 1 && now - b[0] < 60 ? (b[0] - a[0]) / 1000 : 0, v = dt > .005 ? clamp((b[1] - a[1]) / dt, -VMAX, VMAX) : 0;
      if (s.pull.glide && !still && e.type === 'pointerup' && v) { glide = { s, v, from: where(s), t: null }; return tick(); }
      rest(s); tick();
    }
    // 滑出去: 等減速, v²/2a 之後停; 撞到軌道盡頭布擠在一起, 不反彈
    function slide(now) {
      const g = glide, dir = Math.sign(g.v), dur = Math.abs(g.v) / DRAG, u = Math.min(dur, Math.max(0, now - (g.t ??= now)) / 1000), x = g.from + g.v * u - dir * DRAG * u * u / 2;
      const [lo, hi] = ends(g.s); move(g.s, x);
      if (u >= dur || x <= lo && dir < 0 || x >= hi && dir > 0) { glide = null; rest(g.s); }
    }
    function keys(e) {
      const s = puller(), h = s.pull.handle, n = h.length - 1, d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, PageDown: 3, PageUp: -3 }[e.key];
      const to = d ? nearest(s) + d * Math.ceil(n / 15) * Math.sign(h[n] - h[0]) : e.key === 'Home' ? 0 : e.key === 'End' ? n : null;
      if (to == null) return;
      e.preventDefault(); glide = null; move(s, h[clamp(to, 0, n)]); rest(s); tick();
    }

    /* ---------- 挑: 面板 (<dialog class="rm-wn">) 開在窗的旁邊, 窄的畫面開在窗的下面, 窗一直看得到 ---------- */
    let tiles = [], eye = null;
    const mark = () => { const on = seen(window.__hung()); for (const b of tiles) if (b.scene) b.setAttribute('aria-pressed', on.includes(b.scene.id)); };
    // 小圖: 現在這種光掛上去的樣子, 後面墊的天空和大樓是 CSS
    async function preview(b) {
      const t = light, c = b.firstChild, { layers: ls } = await prepare(t, { [b.scene.kind]: b.scene.id });
      if (t !== light) return;
      c.width = GW; c.height = GH; paint(c.getContext('2d'), parts(0, ls, true).out, 1);
      c.classList.toggle('cover', covers(ls)); c.classList.add('on');
    }
    async function pick(dlg, t) {
      const [all, { count, can }] = await Promise.all([list(), unlocked()]), box = dlg.querySelector('.rm-wn-list'), shut = new Set();
      light ||= t;
      const tile = (s, label, title) => {
        const b = document.createElement('button'), name = document.createElement('span');
        b.type = 'button'; b.className = 'rm-wn-b'; b.setAttribute('aria-label', label); name.lang = 'ja'; name.textContent = title; b.scene = s;
        b.append(document.createElement(s ? 'canvas' : 'i'), name); return b;
      };
      const open = [], locked = [];
      for (const s of all.values()) {
        if (can(s)) { const b = tile(s, `${s.name}　${s.title}`, s.title); b.onclick = () => hang(s).catch(() => {}); open.push(b); }
        else if (!shut.has(s.song)) {   // 還沒集滿的歌: 一格拉上的窗簾, 寫收了幾件
          shut.add(s.song); const n = count.get(s.song)?.join('/') ?? '', b = tile(null, `${s.title} ${n}`.trim(), s.title);
          b.disabled = true; b.firstChild.textContent = n; locked.push(b);
        }
      }
      tiles = [...open, ...locked]; box.replaceChildren(...tiles); mark();
      if (!dlg.open) { dlg.showModal(); dlg.focus(); }
      beside(dlg); box.scrollTop = 0;
      eye?.disconnect(); eye = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting && !e.target.seen) { e.target.seen = true; preview(e.target).catch(() => {}); } }, { root: box, rootMargin: '80px' });
      for (const b of open) eye.observe(b);
    }
    // 放在窗簾右邊, 放不下一欄寬就放在窗的下面; 先把房間捲到窗看得到最多的地方
    function beside(dlg) {
      const pan = canvas.closest('.rm-pan'), w = innerWidth, h = innerHeight, g = canvas.getBoundingClientRect(), side = w - g.width >= 220;
      pan.scrollLeft += side ? Math.max(0, g.right - (w - 232)) || Math.min(0, g.left) : g.left + g.width / 2 - w / 2;
      const r = canvas.getBoundingClientRect(), k = r.width / 176;
      const top = side ? 0 : Math.round(r.bottom + 4 * k), left = side ? Math.round(Math.max(w - 400, r.right + Math.min(26 * k, Math.max(4, w - 220 - r.right)))) : 0;
      dlg.style.inset = `${top}px 0 auto ${left}px`; dlg.style.maxHeight = h - top + 'px';
    }
    addEventListener('resize', () => { const d = document.querySelector('.rm-wn[open]'); if (d) requestAnimationFrame(() => beside(d)); });

    return { prepare, show, refresh, pick, names: () => names, bare: () => layers.every(l => l.s?.kind === 'far') };
  }

  window.RoomWindow = { create };
})();
