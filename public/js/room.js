/* room.js — 首頁的房間 (樣式 /css/room.css, 圖 /img/room/*.webp, 熱區座標寫在 RoomScene.astro)
 *
 * 房間的圖是 960×540 的像素畫, 座標用 480×270 的單位寫 (一個單位兩格)。依畫面算一個倍率 --s (一個單位佔幾 px), 對齊螢幕實體像素;
 * 一個單位佔到單數個實體像素的時候 (例如 1440×900 的一般螢幕是 3), 兩格分不平均, 會一格寬一格窄。
 * 直的螢幕塞不下就照高度放大、左右滑著看, 一開始停在手機那邊。
 * 熱區: 滑鼠滑過去四個角框起來, 名牌只寫點了會去哪; 觸控直接點就進去。
 * 手機 = 把網頁版 N247i 拿起來 (疊一層, 闔上就放回去); 電腦 = 指令列; しっぽ 點了會晃; 檯燈可以開關。
 * 海報 = 今日の一曲的封面 (跟 N247i 待受同一首), 每張白天、夜裡各畫好一張 (/img/room/posters/); 月曆是這個月, 今天塗黃, 圈下一場;
 * 書櫃上的鬧鐘是現在幾點 (2:47 / 14:47 會變粉紅)。
 * 天色: 照東京現在的太陽高度換白天 / 薄明 / 傍晚 / 晚上的房間和開場的外牆, 窗外的天空 (照東京灣直播抄的) 太陽高度一格換一套;
 * 凌晨 2:47 那一分鐘是原本那片夜空。第一張是 RoomScene 開頭那段 script 決定的, 這裡每 15 秒再看一次。
 * 海報跟月曆白天、夜裡各一套顏色, 薄明和傍晚是白天那套壓上那時候的光。流星只有晚上才有。
 * 開場: 站在一樓的屋頂上, 二樓我房間的窗開著一條縫;
 * 把外面那扇窗往右拉開 (拖、甩、點、Enter), 窗照真的拉窗滑 (跟手、摩擦、撞到窗框), 開到底停一下就直接切到房間裡。鏡頭不動, 沒有特效; Esc 直接進去。
 * 右下角的喇叭: 自己合成的 lo-fi, 隔著玻璃是悶的, 窗拉開一點清楚一點; 外面有風, 偶爾遠遠的平交道跟電車。
 */
(() => {
  const root = document.querySelector('[data-room]');
  if (!root) return;
  const pan = root.querySelector('.rm-pan'), stage = root.querySelector('.rm-stage'), tip = root.querySelector('.rm-tip');
  const shippo = stage.querySelector('.rm-shippo'), html = document.documentElement, sun = window.__room;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const W = 480, H = 270, PHONE_X = 242;
  const v = (el, k) => +el.style.getPropertyValue('--' + k);

  /* ---------- 倍率 ---------- */
  let s = 1, panned = false, cur = null;   // cur: 現在亮名牌的熱區
  function fit() {
    const dpr = devicePixelRatio || 1, cw = pan.clientWidth, ch = pan.clientHeight;
    let k = cw < ch ? ch / H : Math.min(cw / W, ch / H);
    k = Math.max(1, Math.floor(k * dpr)) / dpr;
    s = k; stage.style.setProperty('--s', k);
    if (!panned && W * k > cw) { pan.scrollLeft = PHONE_X * k - cw / 2; panned = true; }
    if (cur) place(cur);
  }
  fit();
  addEventListener('resize', fit);

  /* ---------- 名牌 ---------- */
  function place(el) {
    const x = v(el, 'x') + v(el, 'w') / 2, y = v(el, 'y'), below = y < 40;
    tip.classList.toggle('below', below);
    tip.style.top = (below ? y + v(el, 'h') : y) * s + 'px';
    const half = tip.offsetWidth / 2 + 4;
    tip.style.left = Math.min(Math.max(x * s, half), W * s - half) + 'px';
  }
  function showTip(el) {
    if (cur && cur !== el) cur.classList.remove('on');
    cur = el; el.classList.add('on');
    tip.textContent = el.dataset.sub;
    planet(el.dataset.planet);
    if (!el.dataset.sub) return tip.classList.remove('show');   // しっぽ 只框不寫
    place(el); tip.classList.add('show');
  }
  // 名牌前面那顆星球: 圖到了才放。圖有兩份 (ground.css), 一格 2px
  function planet(name) {
    tip.classList.remove('planet');
    if (!name) return;
    const i = new Image(), who = cur, fine = matchMedia(JSON.parse(document.getElementById('rm-carry').textContent).fine).matches, k = fine ? .8 : 1;
    i.onload = () => {
      if (cur !== who) return;
      tip.style.setProperty('--pw', i.naturalWidth * k + 'px'); tip.style.setProperty('--ph', i.naturalHeight * k + 'px'); tip.style.setProperty('--planet', `url(${i.src})`);
      tip.classList.add('planet'); place(who);
    };
    i.src = `/img/ground/planets/${name}${fine ? '-25' : ''}.webp`;
  }
  function hideTip() { if (cur) cur.classList.remove('on'); cur = null; tip.classList.remove('show'); }

  /* ---------- 點了之後 ---------- */
  const ACTS = { phone: pickUp, cli: () => window.__shellCli?.open(), shippo: swing, lamp: () => setLamp(!want.on), stats: openStats, view: openView, none() {} };
  stage.querySelectorAll('.rm-hs').forEach(el => {
    const over = () => { showTip(el); if (el.dataset.act === 'shippo') swing(); if (el.dataset.act === 'view') sway(el); };
    el.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') { if (spotOf(e) === pressed) el.addEventListener('pointermove', over, { once: true }); else over(); } });   // 按完滑鼠沒動、是底下換了 (窗簾拉開): 動了才寫
    el.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && cur === el) hideTip(); });
    el.addEventListener('focus', () => showTip(el));
    el.addEventListener('blur', () => { if (cur === el) hideTip(); });
    el.addEventListener('click', e => {
      const act = el.dataset.act;
      if (!act) { if ('carry' in el.dataset && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) { e.preventDefault(); take(el); } return; }
      e.preventDefault();
      ACTS[act](el);
    });
  });
  const spotOf = e => e.screenX + ',' + e.screenY; let pressed = '';   // 上一次按在哪裡
  document.addEventListener('pointerdown', e => { pressed = spotOf(e); if (cur && !e.target.closest('.rm-hs')) hideTip(); });

  // 連結: 帶著那件東西過去 (room-carry.js)。那支滑到東西上、碰到螢幕、或閒下來才載; 載不到就直接換頁
  let carryP = null;
  const script = src => new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = src; sc.onload = ok; sc.onerror = no; document.head.append(sc); });
  const loadCarry = () => window.__roomCarry ? Promise.resolve() : carryP ||= script('/js/room-carry.js').catch(e => { carryP = null; throw e; });
  const readyCarry = () => loadCarry().catch(() => {});
  // 海報要等今天那首歌挑好、封面貼好 (picked) 才知道帶什麼、去哪; 挑不到就不帶東西, 直接去完整 Live
  function take(el) {
    hideTip();
    const late = new Promise((_, no) => setTimeout(no, 2000)), known = el.dataset.k === 'poster' && picked.then(song => song || Promise.reject());
    Promise.race([Promise.all([loadCarry(), known]), late]).then(() => window.__roomCarry.take(el)).catch(() => { location.href = el.href; });
  }
  stage.addEventListener('pointerover', readyCarry, { once: true });
  addEventListener('touchstart', readyCarry, { once: true, passive: true });
  addEventListener('load', () => (window.requestIdleCallback || setTimeout)(readyCarry));

  function swing() {
    shippo.classList.remove('swing'); void shippo.offsetWidth; shippo.classList.add('swing');
  }
  shippo.addEventListener('animationend', () => shippo.classList.remove('swing'));

  /* ---------- 天色、檯燈: 換之前先把那一套圖載好, 換的時候才不會閃一下 ---------- */
  const bg = stage.querySelector('.rm-bg'), lampSpot = stage.querySelector('[data-k="lamp"]');
  // 薄明、傍晚早上也有一次 (天空那套 r 開頭的是早上), 說法不一樣
  const WHEN = { d: ['白天', '藍天和城市'], h: ['日落後', '還亮著的天和城市'], k: ['傍晚', '傍晚的天和月亮'], n: ['夜裡', '月亮和城市'] };
  const DAWN = { h: ['日出前', '已經亮了的天和城市'], k: ['清晨', '快要亮的天和月亮'] };
  let set = html.dataset.rmSet || 'n', lampOn = html.dataset.rmLamp !== 'off', want = { s: set, on: lampOn, k: html.dataset.rmSky || 'a0' };
  // low = 先備著的 (另一盞燈), 不跟眼前要的圖搶頻寬
  const load = (src, pri) => new Promise(ok => { const i = new Image(); if (pri) i.fetchPriority = pri; i.onload = i.onerror = ok; i.src = src; });
  // 窗外那幾張只有開場看得到, 已經在房間裡就不載
  const OUTSIDE = ['out', 'outsky', 'sash', 'frame'];
  const ready = (st, on, k, pri) => Promise.all([load(sun.city(st), pri), ...Object.entries(sun.urls(st, on, k))
    .filter(([n]) => html.classList.contains('rm-intro') || !OUTSIDE.includes(n)).map(([, u]) => load(u, pri))]);
  function change(w) {
    want = w;
    Promise.all([ready(w.s, w.on, w.k), hung && pick(hung, tone(w.s)).catch(() => {}), win?.prepare(w.s).catch(() => {})])
      .then(([, , view]) => { if (want === w) { sun.paint(w.s, w.on, w.k); if (view) win.show(view); set = w.s; lampOn = w.on; dress(); } });
  }
  function go(st, on, k) {
    if (st !== want.s || on !== want.on || k !== want.k) change({ s: st, on, k });
  }
  // 視窗變大變小、拖到另一台螢幕: 一格變成整數個點、或變得不是整數, 就換另一套圖
  function regrid() {
    const dpr = devicePixelRatio || 1;
    if (sun.grid(s * dpr / 2, Math.max(pan.clientWidth / 480, pan.clientHeight / 400) * dpr / 2)) change({ ...want });
  }
  addEventListener('resize', regrid);   // 排在 fit 後面, s 已經是新的
  function setLamp(on) {
    try { sessionStorage.setItem(sun.lampKey(want.s), on ? 'on' : 'off'); } catch {}
    go(want.s, on, want.k);
  }
  // 圖以外跟著換的: 檯燈的名牌、讀螢幕用的說明、白天夜裡不一樣的海報跟月曆
  function dress() {
    lampSpot.dataset.sub = lampOn ? '關燈' : '開燈';
    if (cur === lampSpot) showTip(lampSpot);
    const [when, out] = want.k[0] === 'r' && DAWN[set] || WHEN[set];
    const view = win?.names() ?? [];
    bg.setAttribute('aria-label', `${when}的房間：書桌上有${lampOn ? '亮著的' : ''}檯燈、插在充電座上的折疊手機、CRT 電腦和收音機，窗開著，外面是${view.length ? view.join('、') : out}`);
    paintPoster(); drawCal(); tickClock(); drape?.relight(true).catch(() => {});
    ready(set, !lampOn, want.k, 'low');   // 另一盞燈的圖先載好, 開關的時候馬上換
  }
  // 掛在窗外的風景: 有掛才載。載不到就放回原本那排大樓
  let win = null, winP = null;
  const bare = () => html.classList.remove('rm-hung');
  const loadWin = () => winP ||= script('/js/room-window.js').then(() => {
    win = RoomWindow.create({ canvas: stage.querySelector('.rm-win'), city: sun.city, fine: () => sun.soft.in, still, before: stage.querySelector('[data-k="moon"]'),
      cover: on => html.classList.toggle('rm-hung', on), asleep: () => html.classList.contains('rm-intro'), changed: dress });
  }).catch(e => { winP = null; throw e; });
  const fresh = window.__due(set);
  if (!fresh.length && Object.keys(window.__hung()).length) loadWin().then(() => win.refresh(set)).catch(bare);
  // 拉得動的窗簾 (room-drape.js): 點了、或剛集滿一首歌才載
  let drape = null, drapeP = null;
  const loadDrape = () => drapeP ||= script('/js/room-drape.js').then(() => RoomDrape.create({ under: bg, still, fine: () => sun.soft.in, look: () => ({ light: set, room: sun.urls(set, lampOn, want.k).room }) }))
    .then(d => { drape = d; }).catch(e => { drapeP = null; throw e; });
  // 點窗簾: 拉上, 挑窗景 (room-window-pick.js)
  const viewSpot = stage.querySelector('[data-k="curtain"]');
  let picker = null, pickP = null;
  const loadPick = () => pickP ||= Promise.all([loadWin(), loadDrape(), window.RoomWindowPick || script('/js/room-window-pick.js'), window.Rail || script('/js/rail.js')]).then(() => {
    picker = RoomWindowPick({ kit: win.kit, drape, stage, pan, spot: viewSpot, sky: () => sun.urls(set, lampOn, want.k).sky, room: () => sun.urls(set, lampOn, want.k).room, tag, hideTip });
  }).catch(e => { pickP = null; throw e; });
  function openView() {
    hideTip();
    loadPick().then(() => picker.open(set)).catch(() => say('窗景載入失敗，請再試一次', 5000, viewSpot));
  }
  // 滑鼠移到窗簾: 布輕輕晃一下就停。把房間圖上的布一列一列挪一兩格, 中間挪最多, 上下不動; 不用多載東西
  let swayRaf = 0;
  function sway(el) {
    if (still || drape?.drawn() || stage.classList.contains('picking')) return;
    const left = el.dataset.k === 'curtain-l', c = stage.querySelector('.rm-sway') || Object.assign(document.createElement('canvas'), { className: 'rm-cv rm-sway' }), x = c.getContext('2d'), i = new Image(), Y0 = 24, HH = 210, WW = 56;
    cancelAnimationFrame(swayRaf);
    i.onload = () => {
      const f = i.naturalWidth / 960, q = sun.soft.in ? 2 : 1, x0 = left ? 256 : 656, t0 = performance.now();
      c.style.cssText = `--x:${(x0 - 4) / 2};--y:${Y0 / 2};--w:${WW / 2};--h:${HH / 2}`; c.width = WW * q; c.height = HH * q; c.classList.add('on'); bg.after(c);
      const go = t => {
        const u = (t - t0) / 900; if (u >= 1 || stage.classList.contains('picking')) return c.remove();   // 還在晃就點了: 收掉, 不疊在拉動的布上
        x.clearRect(0, 0, c.width, c.height);
        for (let y = 0; y < HH; y++) { const d = Math.round(2.2 * Math.sin(Math.PI * y / HH) ** 2 * Math.sin(2 * Math.PI * (u * 1.25 - y / HH * .25)) * (1 - u) ** 1.5) * (left ? 1 : -1); if (d) x.drawImage(i, x0 * f, (Y0 + y) * f, 48 * f, f, (4 + d) * q, y * q, 48 * q, q); }
        swayRaf = requestAnimationFrame(go);
      };
      swayRaf = requestAnimationFrame(go);
    };
    i.src = sun.urls(set, lampOn, want.k).room;
  }
  // 剛集滿一首歌, 第一次回到房間: 窗簾是拉上的, 停一下自己慢慢拉開, 窗外就是新的那張。一首歌只演一次, 演過就從 due 拿掉
  async function premiere(fresh) {
    const hang = { ...window.__hung() }, over = () => html.classList.remove('rm-due'), calm = ms => new Promise(ok => setTimeout(ok, ms));
    if (fresh.some(d => d.id.endsWith('-far'))) delete hang.near;   // 換遠景: 原本掛著的近景一起拿下來
    for (const { id } of fresh) { const kind = id.split('-').pop(); hang[kind] = id; if (kind !== 'special') delete hang.special; }
    try {
      await Promise.race([Promise.all([loadWin(), loadDrape()]), calm(4000).then(() => Promise.reject())]);
      win.kit.set(set); const was = win.kit.stored(), done = fresh.map(d => d.song); win.kit.save({ due: (was.due || []).filter(d => !done.includes(d.song)) });
      if (still) return void await win.kit.put(hang);
      stage.classList.add('picking'); await drape.pull(1, 0); over();
      await Promise.all([win.kit.put(hang), inRoom, new Promise(ok => { const look = () => html.classList.contains('gd-back') ? setTimeout(look, 100) : ok(); look(); })]);   // 從別頁帶東西回來的: 等它放好
      const x0 = pan.scrollLeft, r = bg.getBoundingClientRect(), x1 = x0 + r.left + 130 * s;   // 手機放不下整扇窗: 畫面跟著左邊那片走一點, 停下來的時候窗和收好的窗簾都看得到
      await calm(700); await drape.pull(0, 1500, p => { pan.scrollLeft = x0 + (x1 - x0) * p; });
    } catch { if (win) win.refresh(set).catch(bare); drape?.pull(0, 0); } finally { over(); stage.classList.remove('picking'); }
  }
  // 挑的時候用的名牌: 同一塊, 放在 el 下面
  function tag(el, text) {
    const a = el.getBoundingClientRect(), b = stage.getBoundingClientRect();
    if (cur) hideTip();
    tip.classList.remove('planet'); tip.classList.add('below', 'show'); tip.textContent = text;
    const half = tip.offsetWidth / 2 + 4, lo = Math.max(0, -b.left) + half, hi = Math.min(W * s, innerWidth - b.left) - half;
    tip.style.top = a.bottom - b.top + 'px'; tip.style.left = Math.min(Math.max(a.left + a.width / 2 - b.left, lo), hi) + 'px';
  }

  // 每 15 秒看一次天色 (天亮天黑的時候天空幾分鐘就換一套)
  setInterval(() => { const n = sun.now(); go(n.s, sun.lamp(n.s), n.k); }, sun.speed > 1 ? 250 : 15000);

  /* ---------- 海報、月曆 (跟 N247i 待受畫面用同一份資料) ---------- */
  const jst = () => new Date(Date.now() + 9 * 36e5);
  const today = jst().toISOString().slice(0, 10), jstDay = Math.floor((Date.now() + 9 * 36e5) / 864e5);

  // 三塊畫布都用格子的座標畫; 房間換成先放大兩倍的圖時, 畫布也放大兩倍 (改大小會清空, 所以每次都整張重畫)
  function sheet(c, w, h) {
    const q = sun.soft.in ? 2 : 1, x = c.getContext('2d');
    if (c.width !== w * q) { c.width = w * q; c.height = h * q; }
    x.setTransform(q, 0, 0, q, 0, 0); x.imageSmoothingEnabled = false; x.clearRect(0, 0, w, h);
    return x;
  }

  // 薄明、傍晚的光: 海報和月曆用白天的顏色乘上這個。數字是房間的圖上月曆那張紙的顏色除以白天的, 換了 room-h / room-k 要跟著改
  const LIGHT = { h: [199, 198, 211], k: [165, 164, 181] };
  const tone = st => st === 'n' ? 'n' : 'd';   // 用白天還是夜裡那一套

  // 海報: 今日の一曲的封面。每張封面白天、夜裡各畫好一張 (132×132, 一點就是一格), 照現在的天色貼,
  // 換天色之前跟房間的圖一起載好 (change)。沒有封面、載不到 → 貼備用的 /img/room/poster-{d,n}.webp
  const PN = 132, SPARE = '/img/room/poster', wall = stage.querySelector('.rm-poster');
  const art = {};      // 網址 → 載好的圖 (Promise)
  let hung = null;     // 掛著哪一張 (網址不含 -d.webp / -n.webp)
  const pick = (name, t) => {
    const src = `${name}-${t}.webp`;
    return art[src] ||= new Promise((ok, no) => {
      const i = new Image();
      i.onload = () => ok(i); i.onerror = () => { delete art[src]; no(); }; i.src = src;
    });
  };
  function drawPoster(song) {
    const spot = stage.querySelector('[data-k="poster"]');
    spot.href = song.page; spot.dataset.sub = `${song.title} · ${song.kind}`;
    spot.setAttribute('aria-label', `今日の一曲：${song.title} 的${song.kind}`);
    return hang(song.poster);
  }
  function hang(name) { hung = name || SPARE; return paintPoster(); }
  function paintPoster() {
    const name = hung, t = tone(set);
    if (!name) return;
    return pick(name, t).then(i => {
      if (name !== hung || t !== tone(set)) return;   // 等圖的時候換了別張
      const x = sheet(wall, PN, PN); x.drawImage(i, 0, 0);
      if (LIGHT[set]) { x.globalCompositeOperation = 'multiply'; x.fillStyle = `rgb(${LIGHT[set]})`; x.fillRect(0, 0, PN, PN); x.globalCompositeOperation = 'source-over'; }
      wall.classList.add('on');
    }, () => { if (name === hung && name !== SPARE) return hang(); });
  }

  // 月曆: 畫這個月 (88×108 格)。今天塗黃、過去的日子變淡、下一場用粉紅筆圈起來。
  // 只畫字和線: 粉紅的月份欄、紙的底色在房間的圖上, 跟著房間換
  const INK = {
    n: { head: '#ece8ff', day: '#5a3a48', sun: '#b8441f', sat: '#36589c', past: '#84765f', line: '#8f8270', dots: '#ab9e85', today: '#e8c94a', ring: '#d9507a' },
    d: { head: '#ffffff', day: '#75606a', sun: '#d1592e', sat: '#5079bd', past: '#a59a84', line: '#b5a98f', dots: '#cfc7ae', today: '#f0d45c', ring: '#e0557f' },
  };
  for (const [st, by] of Object.entries(LIGHT))
    INK[st] = Object.fromEntries(Object.entries(INK.d).map(([k, hex]) => [k, `rgb(${by.map((v, i) => Math.round(parseInt(hex.slice(i * 2 + 1, i * 2 + 3), 16) * v / 255))})`]));
  // 月份的字母 5×7, 放大兩倍, 斜的筆畫中間補一格才不會一階一階的 (big)
  const FONT = { A: '14171731171717', B: '30171730171730', C: '14171616161714', D: '30171717171730', E: '31161630161631', F: '31161630161616',
    G: '14171623171715', J: '07020202021812', L: '16161616161631', M: '17272121171717', N: '17172521191717', O: '14171717171714', P: '30171730161616',
    R: '30171730201817', S: '15161614010130', T: '31040404040404', U: '17171717171714', V: '17171717171004', Y: '17171004040404' };
  // 日期和年份的數字 4×7、星期的字母 (最寬 5 格), 一個十六進位數字是一列
  const NUM = ['6999996', '2622227', '691248f', 'e11611e', '26aaf22', 'f8e1196', '68e9996', 'f112244', '6996996', '6997116'];
  const WEEK = [[4, 7, 8, 6, 1, 14], [5, 17, 27, 21, 17, 17], [5, 31, 4, 4, 4, 4], [5, 17, 17, 21, 27, 17], [5, 31, 4, 4, 4, 4], [4, 15, 8, 14, 8, 8], [4, 7, 8, 6, 1, 14]];
  const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  let next = null;   // 下一場
  function drawCal() {
    const c = stage.querySelector('.rm-cal'), x = sheet(c, 88, 108), ink = INK[set];
    const box = (px, py, w, h, col) => { x.fillStyle = ink[col]; x.fillRect(px, py, w, h); };
    const bits = (row, w, px, py, col) => { for (let b = 0; b < w; b++) if (row >> (w - 1 - b) & 1) box(px + b, py, 1, 1, col); };
    const num = (n, px, py, col) => [...String(n)].forEach((ch, i) => [...NUM[ch]].forEach((r, j) => bits(parseInt(r, 16), 4, px + i * 5, py + j, col)));
    const big = (ch, px, py, col) => {
      const on = (a, b) => b >= 0 && b < 7 && a >= 0 && a < 5 ? +FONT[ch].slice(b * 2, b * 2 + 2) >> (4 - a) & 1 : 0;
      for (let b = 0; b < 7; b++) for (let a = 0; a < 5; a++) {
        const me = on(a, b), u = on(a, b - 1), d = on(a, b + 1), l = on(a - 1, b), r = on(a + 1, b);
        [[l, u, d, r], [u, r, l, d], [d, l, r, u], [r, d, u, l]].forEach(([p, q, p2, q2], i) => {
          if (me || (p && q && !p2 && !q2)) box(px + a * 2 + (i & 1), py + b * 2 + (i >> 1), 1, 1, col);
        });
      }
    };
    const d = jst(), y = d.getUTCFullYear(), m = d.getUTCMonth(), t = d.getUTCDate();
    const start = new Date(Date.UTC(y, m, 1)).getUTCDay(), days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const weeks = Math.ceil((start + days) / 7), rowH = weeks > 5 ? 12 : 14, top = 34;
    [...MON[m]].forEach((ch, i) => big(ch, 5 + i * 12, 3, 'head'));
    num(y, 63, 10, 'head');
    const tone = i => i === 0 ? 'sun' : i === 6 ? 'sat' : 'day';
    WEEK.forEach(([w, ...rows], i) => rows.forEach((r, j) => bits(r, w, 6 + 12 * i, 25 + j, tone(i))));
    box(2, 32, 84, 1, 'line');
    for (let r = 1; r < weeks; r++) for (let px = 2; px < 86; px += 2) box(px, top - 1 + rowH * r, 1, 1, 'dots');
    const nd = next && +next.date.slice(0, 4) === y && +next.date.slice(5, 7) === m + 1 ? +next.date.slice(8) : 0;
    for (let day = 1; day <= days; day++) {
      const n = start + day - 1, col = n % 7, cx = 2 + 12 * col, cy = top + rowH * Math.floor(n / 7) + (rowH >> 1) - 4;   // 這一欄的左邊、數字的上緣
      if (day === t) { box(cx + 1, cy - 2, 9, 11, 'today'); box(cx, cy - 1, 11, 9, 'today'); }
      num(day, cx + (day > 9 ? 1 : 4), cy, day < t ? 'past' : day === nd ? 'day' : tone(col));   // 圈起來的那天用深色: 紅字配粉紅的圈讀不清楚
      if (day === nd) for (let a = 0; a < 420; a += 3) {   // 筆圈: 從左上起筆, 繞完一圈多一點, 尾巴往上甩出去
        const g = (a - 140) * Math.PI / 180, k = a > 350 ? 1 + (a - 350) / 170 : 1;
        box(Math.round(cx + 5 + 6 * k * Math.cos(g)), Math.round(cy + 3 + 5.4 * k * Math.sin(g)), 1, 1, 'ring');
      }
    }
    c.classList.add('on');
  }

  const picked = fetch('/n247i.json').then(r => r.json()).then(async d => {
    next = (d.upcoming || []).find(e => e.date >= today) || null;
    const cal = stage.querySelector('[data-k="calendar"]');
    if (next) cal.dataset.sub = `Live 演出 · 下一場 ${+next.date.slice(5, 7)}/${+next.date.slice(8)}`;
    drawCal();
    const song = d.songs.length ? d.songs[jstDay % d.songs.length] : null;   // N247i 的今日の一曲也是這樣挑
    if (!song) return void hang();
    await drawPoster(song);
    return song;
  }).catch(() => { if (!hung) hang(); });

  /* ---------- 書櫃上的鬧鐘: 黑底綠字, 跟著現在的時間走 ---------- */
  // 數字怎麼畫在 clock.js (年表頁的鬧鐘也用); 那支沒載到就只是一塊暗的面板
  const clock = stage.querySelector('.rm-clock');
  function tickClock() {
    const cx = sheet(clock, 50, 16);
    if (!window.paintClock) return;
    paintClock(cx);
    clock.classList.add('on');
  }
  setInterval(tickClock, 1000);
  dress();
  regrid();   // 開頭那段 script 是用畫面大小估的, 這裡用量到的再對一次

  /* 直的螢幕一開始提示可以左右滑, 滑過就不用了 (一開始停到手機那邊也算一次捲動, 要跟那個位置比) */
  const from = pan.scrollLeft;
  const slid = () => {
    if (Math.abs(pan.scrollLeft - from) < 8) return;
    root.querySelector('.rm-swipe')?.remove(); pan.removeEventListener('scroll', slid);
  };
  pan.addEventListener('scroll', slid, { passive: true });

  /* ---------- 拿起手機 ---------- */
  // N247i 的程式跟樣式第一眼用不到: 滑到手機上、或真的拿起來的時候才載
  // 程式跟樣式都到了才算好 (樣式沒到會拿起一支沒排版的手機)。失敗、或 8 秒沒回就放棄, 壞的那支拿掉, 再點一次會重抓
  const PHONE_CSS = '/css/n247i.css';
  // 樣式真的到了才算 (回 404 / 500 的時候瀏覽器也會掛一張空的進 styleSheets, 只看 href 會以為到了, 再按就開出沒排版的手機)
  const phoneCssOk = () => [...document.styleSheets].some(ss => { try { return ss.href && ss.href.includes(PHONE_CSS) && ss.cssRules.length > 0; } catch (e) { return false; } });
  // 卡住的那次請求瀏覽器不會放掉 (同一個網址再加一支 <script> 會黏在它後面一起等), 所以等太久之後再抓要換個網址 (?r=1)。sw 存快取只看路徑, 不受影響
  let phoneP = null, phoneTry = 0;
  function loadPhone() {
    return phoneP || (phoneP = new Promise((res, rej) => {
      let left = 2, sc = null, link = document.querySelector(`link[href^="${PHONE_CSS}"]`);
      const q = phoneTry ? `?r=${phoneTry}` : '';
      const t = setTimeout(() => { phoneTry++; fail(new Error('timeout')); }, 8000);
      let done = false;   // 收攤 (成功 / 失敗 / 等太久) 之後晚到的 load / error 不再管, 不然會把下一次正在抓的那份 phoneP 清掉
      const ok = () => { if (done) return; if (--left === 0) { done = true; clearTimeout(t); res(); } };
      const fail = e => { if (done) return; done = true; clearTimeout(t); phoneP = null; if (!window.N247i) sc?.remove(); if (!phoneCssOk()) link?.remove(); rej(e); };
      if (phoneCssOk()) ok();
      else {
        if (!link) { link = document.createElement('link'); link.rel = 'stylesheet'; link.href = PHONE_CSS + q; document.head.append(link); }
        // 回 200 卻不是樣式 (被導到 wifi 登入頁 / 代理回 HTML、空檔): 瀏覽器照樣發 load, 但規則是空的, 一樣當失敗;
        // 不然當成載好了, 拿起手機那邊 phoneCssOk 又不過, 會一直重叫自己把整頁卡死
        link.addEventListener('load', () => phoneCssOk() ? ok() : fail(new Error('not css'))); link.addEventListener('error', fail);
      }
      if (window.N247i) ok();
      // 程式那一半也一樣: 回 200 但不是程式 (HTML / 空檔) 也會發 load, 沒有 window.N247i 就當失敗, 不然會一直重叫自己
      else { sc = document.createElement('script'); sc.src = '/js/n247i.js' + q; sc.onload = () => window.N247i ? ok() : fail(new Error('not js')); sc.onerror = fail; document.head.append(sc); }
    }));
  }
  const phoneSpot = stage.querySelector('[data-k="phone"]');
  phoneSpot?.addEventListener('pointerenter', () => loadPhone().catch(() => {}), { once: true });
  // 手機旁邊的小字 (跟滑過去的提示同一個框): 載入中、載不進來
  const say = (text, ms, by = phoneSpot) => {
    if (!by) return;
    tip.classList.remove('planet'); tip.textContent = text; place(by); tip.classList.add('show');
    if (ms) setTimeout(() => { if (tip.textContent === text) hideTip(); }, ms);
  };
  function pickUp() {
    if (document.querySelector('.rm-pick')) return;
    if (!window.N247i || !phoneCssOk()) {
      say('載入中…');
      loadPhone().then(pickUp, () => say('手機載入失敗，請再試一次', 5000));
      return;
    }
    hideTip();
    // <dialog> (showModal): 背後的房間點不到、Tab 不會跑出去, 放下手機時焦點回到書桌上的手機
    const wrap = document.createElement('dialog'); wrap.className = 'rm-pick';
    wrap.setAttribute('aria-label', '拿起來的 N247i'); wrap.tabIndex = -1;
    const host = document.createElement('div');
    const put = document.createElement('button'); put.type = 'button'; put.className = 'rm-pick-x'; put.textContent = '放下';
    wrap.append(host, put); document.body.append(wrap);
    wrap.showModal();
    const prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';

    const phone = N247i.mount(host);
    // 畫面放不下掀開的手機時縮按鍵, 螢幕不縮 (phone.fit)。「放下」在右上角: 畫面窄到它會碰到手機, 手機就排在它下面;
    // 那樣高度不夠的話, 「放下」改成直的、擺在手機右邊的空位, 上面的高度讓給手機
    const fitPhone = () => {
      put.classList.remove('side');
      const b = put.getBoundingClientRect(), edge = (innerWidth + host.offsetWidth) / 2, under = edge + 8 > b.left ? Math.ceil(b.bottom) + 6 : 0;
      const fit = top => { wrap.style.paddingTop = top ? top + 'px' : ''; return phone.fit(innerHeight - (top || 8) - 8, innerWidth - 24, top ? 0 : 8); };
      if (!fit(under) && under && innerWidth - edge >= 46) { put.classList.add('side'); fit(0); }
    };
    let done = false;
    const close = () => {
      if (done) return; done = true;
      watch.disconnect(); removeEventListener('resize', fitPhone);
      wrap.close(); wrap.remove();
      document.documentElement.style.overflow = prevOverflow;
      const u = new URL(location.href);
      if (u.searchParams.has('n2')) { u.searchParams.delete('n2'); history.replaceState(history.state, '', u); }
    };
    // 手機自己闔上 (待受畫面按 Esc / 外殼的闔上) 就放回桌上
    const watch = new MutationObserver(() => { if (phone.isOpen()) fitPhone(); else setTimeout(close, 150); });
    watch.observe(phone.root, { attributes: true, attributeFilter: ['class'] });
    wrap.addEventListener('click', e => { if (e.target === wrap) close(); });
    put.addEventListener('click', close);
    wrap.addEventListener('cancel', e => { e.preventDefault(); close(); });   // 手機沒接走的 Esc (例如焦點在「放下」上)
    if (!phone.isOpen()) phone.open();
    wrap.focus();   // 焦點放在這層上, 按鍵直接給手機
    fitPhone(); addEventListener('resize', fitPhone);
  }
  /* ---------- 放大鏡: 「本週 NCA」 ----------
     /api/stats (Vercel Function, 讀 GoatCounter, CDN 快取一小時) 給這 7 天的: 完整 Live 聽最久的 5 首 (分鐘)、
     歌詞頁前 5、成長最多的一首、國家和來源網站 (百分比)。歌名從 RoomScene 塞進來的 #rm-songs 查。
     本機 (astro preview 沒有 /api) 可以加 ?stats=demo 看假資料的樣子。 */
  const statsDlg = document.querySelector('.rm-stats');
  let statsData = null;
  const SONG = (() => { try { return JSON.parse(document.getElementById('rm-songs')?.textContent || '{}'); } catch { return {}; } })();
  const mmdd = iso => { const d = new Date(new Date(iso).getTime() + 9 * 36e5); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
  const hrs = m => m >= 60 ? `${Math.floor(m / 60)} 小時${m % 60 ? ` ${m % 60} 分` : ''}` : `${m} 分鐘`;
  const DEMO = { ok: true, range: { start: '2026-12-15T03:00:00Z', end: '2026-12-22T03:00:00Z' },
    listen: [{ song: 'nishina-plum', min: 412 }, { song: 'nishina-1999', min: 260 }, { song: 'nishina-centi', min: 95 }, { song: 'nishina-bugs', min: 61 }, { song: 'nishina-weekly', min: 34 }],
    lyrics: [{ song: 'nishina-plum', n: 80 }, { song: 'nishina-nekoze', n: 41 }, { song: 'nishina-1999', n: 30 }, { song: 'nishina-u-plus', n: 22 }, { song: 'nishina-inaho', n: 15 }],
    rising: { song: 'nishina-yonagi', now: 12, before: 2 },
    countries: [{ name: '台灣', pct: 71 }, { name: '日本', pct: 12 }, { name: '香港', pct: 8 }, { name: '馬來西亞', pct: 4 }, { name: '美國', pct: 3 }, { name: '其他', pct: 2 }],
    refs: [{ name: 'X', pct: 38 }, { name: 'Threads', pct: 24 }, { name: 'Google', pct: 17 }, { name: '直接造訪', pct: 12 }, { name: 'PTT', pct: 5 }, { name: '其他', pct: 4 }] };
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function songItem(id, href, value) {
    const li = el('li'), t = el('span', 't'), a = el('a', null, SONG[id] || id);
    a.href = href; a.lang = 'ja'; t.append(a); li.append(t);
    if (value) li.append(el('span', 'v', value));
    return li;
  }
  function shareList(rows) {
    const ol = el('ul', 'share');   // 百分比不排名次
    for (const r of rows) {
      const li = el('li'), bar = el('span', 'bar'), fill = el('i');
      fill.style.width = Math.max(2, r.pct) + '%'; bar.append(fill);
      li.append(el('span', 't', r.name), bar, el('span', 'v', r.pct + '%')); ol.append(li);
    }
    return ol;
  }
  function renderStats(d) {
    const body = statsDlg.querySelector('[data-st=body]'), when = statsDlg.querySelector('[data-st=when]');
    body.textContent = '';
    if (!d || !d.ok) {
      when.textContent = '';
      body.append(el('p', 'msg', d && d.reason === 'not-configured' ? '尚無統計資料。' : d === null ? '載入中…' : '目前無法取得統計資料。'));
      return;
    }
    when.textContent = `${mmdd(d.range.start)} – ${mmdd(d.range.end)}（最近 7 天）`;
    const sec = (title, node) => { body.append(el('h3', null, title), node); };
    const none = el('p', 'empty', '本週尚無資料');
    if (d.listen.length) { const ol = el('ol'); d.listen.forEach(r => ol.append(songItem(r.song, `/live/full/${r.song}/`, hrs(r.min)))); sec('完整 Live 收聽時間', ol); }
    else sec('完整 Live 收聽時間', none.cloneNode(true));
    if (d.lyrics.length) { const ol = el('ol'); d.lyrics.forEach(r => ol.append(songItem(r.song, `/translations/${r.song}/`))); sec('歌詞瀏覽排行', ol); }
    else sec('歌詞瀏覽排行', none.cloneNode(true));
    if (d.rising) {
      const p = el('p', 'rise'), a = el('a', null, SONG[d.rising.song] || d.rising.song);
      a.href = `/translations/${d.rising.song}/`; a.lang = 'ja';
      p.append('本週成長最多：', a, d.rising.before ? `（上週的 ${Math.round(d.rising.now / d.rising.before)} 倍）` : '（上週無人瀏覽）');
      body.append(p);
    }
    const cols = el('div', 'rm-st-cols'), c1 = el('div'), c2 = el('div');
    c1.append(el('h3', null, '訪客地區'), d.countries.length ? shareList(d.countries) : none.cloneNode(true));
    c2.append(el('h3', null, '來源網站'), d.refs.length ? shareList(d.refs) : none.cloneNode(true));
    cols.append(c1, c2); body.append(cols);
  }
  async function loadStats() {
    if (new URLSearchParams(location.search).get('stats') === 'demo') return DEMO;
    try {
      const r = await fetch('/api/stats', { headers: { Accept: 'application/json' } });
      const j = await r.json().catch(() => ({ ok: false }));
      return j && typeof j === 'object' ? j : { ok: false };
    } catch { return { ok: false }; }
  }
  function openStats() {
    if (!statsDlg || statsDlg.open) return;
    hideTip();
    renderStats(statsData);
    statsDlg.showModal();
    statsDlg.focus();   // 焦點放在面板本身, 不會一打開就框住「闔上」; Tab 再到裡面的連結和按鈕
    if (!statsData || !statsData.ok) loadStats().then(d => { statsData = d; if (statsDlg.open) renderStats(d); });
  }
  if (statsDlg) {
    const closeStats = () => statsDlg.close();
    statsDlg.querySelector('.rm-st-x').addEventListener('click', closeStats);
    statsDlg.addEventListener('click', e => { if (e.target === statsDlg) closeStats(); });
    statsDlg.addEventListener('close', () => stage.querySelector('[data-k="loupe"]')?.focus({ preventScroll: true }));
  }

  // 分享出去的 ?n2=uta/<id> 這種連結: 直接拿起手機, 讓手機自己開到那一頁
  if (new URLSearchParams(location.search).has('n2')) pickUp();

  /* ---------- 窗外的流星 (晚上才有) ---------- */
  if (!still) {
    const pane = stage.querySelector('.rm-sky');
    const shoot = () => {
      setTimeout(shoot, 7000 + Math.random() * 11000);
      if (set !== 'n' || win?.bare() === false) return;   // 掛了天色、窗簾那種的, 不從它前面劃過去
      const st = document.createElement('i');
      const x0 = 18 + Math.random() * (v(pane, 'w') - 18), y0 = Math.random() * v(pane, 'h') * .45;
      st.style.left = x0 * s + 'px'; st.style.top = y0 * s + 'px';
      pane.append(st);
      st.animate([{ translate: '0 0', opacity: 1 }, { translate: `${-26 * s}px ${13 * s}px`, opacity: 0 }],
        { duration: 700, easing: 'steps(9)' }).onfinish = () => st.remove();
    };
    setTimeout(shoot, 2500);
  }

  /* ---------- 聲音: 自己合成的 lo-fi。隔著玻璃是悶的 (低通), 窗拉開一點清楚一點, 進了房間才清楚 ---------- */
  const lofi = (() => {
    let ac = null, bus, lp, noise, long, amb, far, windG, rollG, on = false, step = 0, nextT = 0, timer = 0, nextTrain = 0, ajar = 0;
    let inside = !html.classList.contains('rm-intro');
    const SIX = 60 / 74 / 4, hz = m => 440 * 2 ** ((m - 69) / 12);
    const CH = [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]];   // Fmaj7 → Em7 → Dm7 → Cmaj7, 一個和弦一小節
    const BASS = [41, 40, 38, 36];
    const _ = null, MEL = [
      [72, _, _, 69, _, _, 67, _, 69, _, _, _, 64, _, _, _],
      [67, _, _, 64, _, _, 62, _, 64, _, 67, _, _, _, _, _],
      [65, _, _, 64, _, _, 62, _, 60, _, _, 62, _, _, _, _],
      [64, _, _, _, 62, _, 60, _, 59, _, _, _, 55, _, _, _]];
    const MUFFLED = 380, AJAR = 2200, OPEN = 12000;
    function build() {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 1.1; lp.frequency.value = inside ? OPEN : MUFFLED + (AJAR - MUFFLED) * ajar;
      const master = ac.createGain(); master.gain.value = .55;
      bus = ac.createGain(); bus.connect(lp).connect(master).connect(ac.destination);
      noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      long = ac.createBuffer(1, ac.sampleRate * 4, ac.sampleRate);
      const l = long.getChannelData(0); for (let i = 0, b = 0; i < l.length; i++) { b = b * .97 + (Math.random() * 2 - 1) * .3; l[i] = b; }
      // 唱片的沙沙聲: 很稀的爆點
      const cb = ac.createBuffer(1, ac.sampleRate * 3, ac.sampleRate), c = cb.getChannelData(0);
      for (let i = 0; i < c.length; i++) c[i] = Math.random() < .0007 ? (Math.random() - .5) * 1.4 : (Math.random() - .5) * .02;
      const crackle = ac.createBufferSource(), cg = ac.createGain();
      crackle.buffer = cb; crackle.loop = true; cg.gain.value = .12; crackle.connect(cg).connect(bus); crackle.start();
      // 外面的聲音 (不被玻璃悶住): 風, 遠遠的平交道跟電車
      amb = ac.createGain(); amb.connect(ac.destination);
      far = ac.createBiquadFilter(); far.type = 'lowpass'; far.frequency.value = 1500; far.connect(amb);
      const ws = ac.createBufferSource(), wf = ac.createBiquadFilter();
      ws.buffer = long; ws.loop = true; wf.type = 'bandpass'; wf.frequency.value = 420; wf.Q.value = .6;
      windG = ac.createGain(); windG.gain.value = inside ? .012 : .02;
      ws.connect(wf).connect(windG).connect(amb); ws.start();
      // 拉窗: 拉窗的滾輪在軌道上「ゴロゴロ」, 音量跟著速度
      const rs = ac.createBufferSource(), rf = ac.createBiquadFilter();
      rs.buffer = long; rs.loop = true; rf.type = 'bandpass'; rf.frequency.value = 850; rf.Q.value = 2.2;
      rollG = ac.createGain(); rollG.gain.value = 0; rs.connect(rf).connect(rollG).connect(ac.destination); rs.start();
      nextTrain = ac.currentTime + 18;
    }
    function env(t, vol, a, len) { const g = ac.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + len); g.connect(bus); return g; }
    function keys(t, m, len, vol) {   // 電鋼琴: 正弦加一點點高八度的三角波, 每個音隨機偏一點點, 像舊錄音帶
      const g = env(t, vol, .012, len), o = ac.createOscillator(), o2 = ac.createOscillator(), g2 = ac.createGain();
      o.frequency.value = hz(m); o.detune.value = (Math.random() - .5) * 14;
      o2.type = 'triangle'; o2.frequency.value = hz(m) * 2; g2.gain.value = .12;
      o.connect(g); o2.connect(g2).connect(g); o.start(t); o2.start(t); o.stop(t + len); o2.stop(t + len);
    }
    function bass(t, m, len) { const g = env(t, .2, .01, len), o = ac.createOscillator(); o.frequency.value = hz(m); o.connect(g); o.start(t); o.stop(t + len); }
    function kick(t) {
      const g = env(t, .7, .004, .32), o = ac.createOscillator();
      o.frequency.setValueAtTime(115, t); o.frequency.exponentialRampToValueAtTime(42, t + .12); o.connect(g); o.start(t); o.stop(t + .34);
    }
    function hiss(t, type, f, vol, len, to = bus) {
      const src = ac.createBufferSource(), fl = ac.createBiquadFilter(), g = ac.createGain();
      src.buffer = noise; fl.type = type; fl.frequency.value = f;
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + len);
      src.connect(fl).connect(g).connect(to); src.start(t, Math.random() * .5); src.stop(t + len + .02);
    }
    function play(n, t) {
      const bar = n >> 4, i = n & 15;
      if (i & 1) t += SIX * .22;   // 搖擺: 反拍晚一點點
      if (i === 0) { CH[bar].forEach(m => keys(t, m, SIX * 15, .045)); bass(t, BASS[bar], SIX * 6); }
      if (i === 10) bass(t, BASS[bar] + 7, SIX * 3);
      if (MEL[bar][i] != null && step % 128 < 64) keys(t, MEL[bar][i], SIX * 5, .055);   // 旋律一輪有一輪沒有, 聽久了不會膩
      if (i === 0 || i === 7 || i === 10) kick(t);
      if (i === 4 || i === 12) hiss(t, 'bandpass', 1800, .22, .16);
      if (!(i & 1)) hiss(t, 'highpass', 7000, i % 4 ? .025 : .045, .04);
    }
    function bell(t, vol) {   // 平交道的鐘「カンカン」
      for (const [f, g0] of [[700, 1], [1050, .55], [1400, .22]]) {
        const o = ac.createOscillator(), g = ac.createGain();
        o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * g0, t + .005); g.gain.exponentialRampToValueAtTime(.0001, t + .32);
        o.connect(g).connect(far); o.start(t); o.stop(t + .35);
      }
    }
    function train(t) {   // 鐘響一陣, 電車轟轟地過去, 鐵軌接縫「タタン」
      for (let i = 0; i < 14; i++) bell(t + i * .46, .004 + .018 * Math.sin(Math.PI * (i + .5) / 14));
      const t0 = t + 4.5, src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
      src.buffer = long; src.loop = true; f.type = 'lowpass'; f.frequency.value = 170;
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(.09, t0 + 2.5); g.gain.linearRampToValueAtTime(0, t0 + 6.5);
      src.connect(f).connect(g).connect(amb); src.start(t0); src.stop(t0 + 6.6);
      for (let j = 0; j < 7; j++) { const tt = t0 + .8 + j * .78; hiss(tt, 'lowpass', 220, .05, .07, amb); hiss(tt + .14, 'lowpass', 220, .04, .07, amb); }
    }
    function tick() {
      while (nextT < ac.currentTime + .15) { play(step % 64, nextT); step++; nextT += SIX; }
      if (ac.currentTime > nextTrain) { train(ac.currentTime + .1); nextTrain = ac.currentTime + 80 + Math.random() * 40; }
    }
    const ok = () => on && ac;
    return {
      toggle() {
        on = !on;
        if (on) { if (!ac) build(); ac.resume(); nextT = ac.currentTime + .08; timer = setInterval(tick, 25); }
        else { clearInterval(timer); ac.suspend(); }
        return on;
      },
      setOpen(f) { ajar = f; if (ac && !inside) lp.frequency.setTargetAtTime(MUFFLED + (AJAR - MUFFLED) * f, ac.currentTime, .05); },
      roll(vel) { if (ok()) rollG.gain.setTargetAtTime(Math.min(.1, vel * .045), ac.currentTime, .03); },
      stop() {   // 撞到窗框「コトン」
        if (!ok()) return;
        const t = ac.currentTime; rollG.gain.setTargetAtTime(0, t, .02);
        hiss(t, 'lowpass', 300, .16, .07, ac.destination); hiss(t, 'bandpass', 900, .05, .04, ac.destination);
      },
      inside() { inside = true; if (ac) { lp.frequency.setTargetAtTime(OPEN, ac.currentTime, .3); windG.gain.setTargetAtTime(.012, ac.currentTime, .6); } },
    };
  })();
  const snd = root.querySelector('.rm-snd');
  snd.addEventListener('click', () => snd.setAttribute('aria-pressed', lofi.toggle()));

  /* ---------- 開場: 站在一樓的屋頂上, 二樓我房間的窗開著一條縫 ---------- */
  const out = root.querySelector('.rm-out');
  let entered; const inRoom = new Promise(ok => { entered = ok; });
  const land = () => { if (location.hash === '#curtain') viewSpot.focus({ preventScroll: fresh.length > 0 }); };   // 從扭蛋頁「解鎖窗景」過來: 停在窗簾, 名牌亮著; 演過那一幕的, 手機留在窗戶
  if (html.classList.contains('rm-intro')) intro(); else { out.remove(); entered(); if (!fresh.length || still) land(); }
  if (fresh.length) premiere(fresh).then(() => { if (!still) land(); });
  addEventListener('pageshow', e => { if (e.persisted && window.__due(set).length) location.reload(); });   // 按上一頁回來, 瀏覽器留著的還是集滿之前的房間
  function intro() {
    const OW = 480, OH = 400;
    const ostage = out.querySelector('.rm-out-stage'), sash = out.querySelector('.rm-ol-sash'), grab = out.querySelector('.rm-grab');
    const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
    let state = 'out', k = 1;
    pan.inert = true;   // 還站在窗外, Tab 不會跑到房間裡的東西上

    // 窗外的圖蓋滿畫面, 窗在正中間 (直的手機也是)
    function layout() {
      const r = root.getBoundingClientRect();
      k = Math.max(r.width / OW, r.height / OH);
      const ox = clamp(r.width / 2 - 240 * k, r.width - OW * k, 0), oy = clamp(r.height / 2 - 200 * k, r.height - OH * k, 0);
      out.style.setProperty('--k', k); ostage.style.translate = `${ox}px ${oy}px`;
      placeSash();
    }

    // 窗往右拉: 8 = 原本開著的縫, 72 = 開了一半, 人進得去 (原圖像素; 64px 的行程 ≈ 0.85m, 1px ≈ 13mm)。照真的拉窗算:
    // 這個大小的拉窗 13–15kg, 開了縫之後推著走只要 7–14N (毛刷的摩擦為主, 跟窗多重沒什麼關係) → 放手之後是乾摩擦在減速:
    // 每秒扣掉固定的速度 (AF), 速度直直往下掉、突然停住, 沒有慢慢靠上去的尾巴, 也不會倒退, 停在哪就在哪。
    // 拖的時候窗被手抓著, 就在手指那裡; 點一下 = 手從縫裡往右推一把 (TP 秒, 力慢慢加上去再收掉) 就放開讓它滑,
    // 推多大力看窗本來開多少, 讓它撞到窗框的時候都是 VHIT; 窗框沒有緩衝, 放開的窗彈回 E 倍的速度 (一格左右) 就停在那。
    // 每一段動作都是時間的公式 (不是一格一格累加), 畫面 30、60、120Hz 走出來都一樣; 窗一律整格整格移動, 跟房間的像素一樣。
    const X0 = 8, X1 = 72, AF = 55, VREL = 130, TP = .32, VHIT = 48, E = .2, HOLD = .3;   // px、px/s²、px/s、秒
    let x = X0, v = 0, seg = null, held = false, recoil = null, now = 0, restAt = null, shown = -1, heard = X0;
    const run = (g, t) => { g.t0 = t; seg = g; };
    // 沒有手: 乾摩擦, 速度直直往下掉; 撞到右邊窗框 → hit; 左邊那頭 (縫的位置) 直接停
    function free(x0, v0) {
      const dir = Math.sign(v0), edge = dir > 0 ? X1 : X0, disc = v0 * v0 - 2 * AF * Math.abs(edge - x0), reach = disc >= 0;
      const dur = (Math.abs(v0) - (reach ? Math.sqrt(disc) : 0)) / AF;
      return { dur, x: u => x0 + v0 * u - dir * AF * u * u / 2, v: u => v0 - dir * AF * u,
        done(t) { if (reach) { x = edge; hit(Math.abs(v0) - AF * dur, false, t, dir); } else v = 0; } };
    }
    // 撞到窗框: 一下子的事, 沒有變形也不會震; 放開的窗彈回 E 倍的速度 (最多 14 px/s), 彈不到半格就看起來是直接停; 手還在上面的直接停
    function hit(vc, hand, t, dir = 1) {
      if (vc > 15) lofi.stop();
      v = 0;
      if (dir < 0 || hand) return;
      const vb = Math.min(E * vc, 14);
      if (vb * vb / (2 * AF) >= .5) { recoil = t; run(free(X1, -vb), t); }
    }
    // 推一把: TP 秒裡力從 0 長上來再收掉 (0.1 秒最用力), 手放開讓它滑
    function push(x0) {
      const b = .6 * AF * TP, vr = -b + Math.sqrt(b * b + VHIT ** 2 + 2 * AF * (X1 - x0));
      const px = u => { const r = u / TP; return x0 + vr * TP * (2 * r ** 3 - 2 * r ** 4 + .6 * r ** 5); };
      const pv = u => { const r = u / TP; return vr * (6 * r ** 2 - 8 * r ** 3 + 3 * r ** 4); };
      let dur = TP, early = false;
      if (px(TP) > X1) { let lo = 0, hi = TP; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (px(m) < X1) lo = m; else hi = m; } dur = hi; early = true; }
      return { dur, hand: true, x: px, v: pv, done(t) { if (early) { x = X1; hit(pv(dur), true, t); } else run(free(px(TP), vr), t); } };
    }
    function advance(t) {
      while (seg && t >= seg.t0 + seg.dur) { const g = seg; x = g.x(g.dur); v = g.v(g.dur); seg = null; g.done(g.t0 + g.dur); }
      if (seg) { const u = Math.max(0, t - seg.t0); x = seg.x(u); v = seg.v(u); }
      now = t;
    }
    // 整格整格畫: 四捨五入; 撞到的那一下先停在 72 (最少 25ms), 之後是彈回的那格 (最多回到 71)
    const pos = () => { const R = Math.floor(x + .5); return recoil == null ? R : now < recoil + .025 ? X1 : Math.min(X1 - 1, R); };
    const placeSash = () => {
      const dpr = devicePixelRatio || 1;
      shown = pos(); sash.style.translate = Math.round(shown * k * dpr) / dpr + 'px 0';
      lofi.setOpen((shown - X0) / (X1 - X0));   // 窗拉開一點, 裡面的音樂清楚一點
    };

    // 進去: 鏡頭不動。窗開到底、停穩了 (手放開、彈完) 再停一下, 直接切到房間裡 (房間裡的窗就是剛剛拉開的樣子)
    // 點一下 / Enter: 推一把。手正在推、已經開了、還在滑而且自己就會到底的, 不理; 滑到一半會停的, 手接住從那裡再推
    function tap(t) {
      if (state !== 'out') return;
      if (still) return enterRoom();
      advance(t);
      if (held || seg?.hand || x >= X1 - 2 || (seg && v > 0 && v * v / (2 * AF) >= X1 - x)) return;
      v = 0; recoil = null; run(push(x), t);
    }
    function enterRoom() {
      if (state === 'in') return;
      state = 'in';
      try { sessionStorage.setItem('rm-intro', '1'); } catch {}
      removeEventListener('resize', layout); removeEventListener('keydown', onKey);
      lofi.inside();
      out.remove(); html.classList.remove('rm-intro'); pan.inert = false; entered();
    }

    // 拖、往右甩、點一下、Enter 都會拉開; Esc 直接進去。只認第一根手指, 滑鼠只認左鍵; 手指點下去本來就會滑一點, 觸控的「點」放寬
    // 事件發生的那一刻 (跟畫面的時間同一個鐘; 鐘對不上的瀏覽器就用現在)
    const at = e => { const t = e.timeStamp / 1000; return Math.abs(t - performance.now() / 1000) > 5 ? performance.now() / 1000 : Math.max(now, t); };
    // 放手時的速度: 最近 100ms 的位置用二次曲線最小平方擬合, 取最後一點的斜率; 最後一次移動離放手超過 40ms 就當作停了;
    // 點太少、時間太短的不直接除 (剛按下去那一下會算出很誇張的速度)
    function releaseV(pts, tUp) {
      const end = pts[pts.length - 1];
      if (tUp - end[0] > .04) return 0;
      const p = pts.filter(([t]) => end[0] - t <= .1);
      if (p.length < 2) return 0;
      const span = end[0] - p[0][0];
      if (p.length < 4 || span < .03) return (end[1] - p[0][1]) / Math.max(.04, span);
      const S = [0, 0, 0, 0, 0], B = [0, 0, 0];
      for (const [t, px] of p) { const u = t - end[0]; let w = 1; for (let i = 0; i < 5; i++) { S[i] += w; if (i < 3) B[i] += px * w; w *= u; } }
      const det = (a, b, c, d, e, f, g, h, i) => a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
      const D = det(S[0], S[1], S[2], S[1], S[2], S[3], S[2], S[3], S[4]);
      return D ? det(S[0], B[0], S[2], S[1], B[1], S[3], S[2], B[2], S[4]) / D : 0;   // 原圖像素 / 秒
    }
    const slop = e => e.pointerType === 'mouse' ? 6 : e.pointerType === 'pen' ? 10 : 14;
    let drag = null;
    grab.addEventListener('pointerdown', e => {
      if (state !== 'out' || drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
      advance(at(e)); seg = null; v = 0; recoil = null; held = true;   // 手把窗接住
      drag = { id: e.pointerId, cx: e.clientX, cy: e.clientY, x0: x, moved: 0, pts: [[e.timeStamp / 1000, x]],
        slop: slop(e) };
      grab.setPointerCapture(e.pointerId); grab.classList.add('drag');
    });
    grab.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      const evs = e.getCoalescedEvents?.();
      for (const ev of evs?.length ? evs : [e]) {
        drag.moved = Math.max(drag.moved, Math.hypot(ev.clientX - drag.cx, ev.clientY - drag.cy));
        const to = drag.x0 + (ev.clientX - drag.cx) / k, t = ev.timeStamp / 1000, prev = drag.pts[drag.pts.length - 1];
        if (to !== prev[1]) { drag.pts.push([t, to]); if (drag.pts.length > 60) drag.pts.shift(); }
        const nx = clamp(to, X0, X1);   // 窗就在手指那裡; 碰到兩頭就停在那, 手指可以再往外跑
        if (nx === X1 && x < X1 && t > prev[0] && (to - prev[1]) / (t - prev[0]) > 15) lofi.stop();
        x = nx;
      }
      placeSash();
    });
    function lift(e, cancel) {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag, t = at(e); drag = null; held = false; now = t; grab.classList.remove('drag');
      if (!cancel && d.moved < d.slop) return tap(t);   // 沒怎麼動 = 點一下 (按多久都一樣)
      // 放手: 帶著手指最後的速度滑 (最快 VREL); 停在兩頭的就不動
      let vr = cancel || x >= X1 || x <= X0 ? 0 : clamp(releaseV(d.pts.map(([tt, px]) => [tt, clamp(px, X0, X1)]), e.timeStamp / 1000), -VREL, VREL);
      if (still) { if (vr > 0 && vr * vr / (2 * AF) >= X1 - x) enterRoom(); }   // 不要動畫的: 甩得到底的直接進去, 其他停在放手的地方
      else if (vr) run(free(x, vr), t);
    }
    grab.addEventListener('pointerup', e => lift(e, false));
    grab.addEventListener('pointercancel', e => lift(e, true));
    grab.addEventListener('click', e => { if (e.detail === 0) tap(at(e)); });   // 鍵盤按的
    // 點窗旁邊的牆: 手伸過去推一把。只認「點」(放寬的量跟窗上一樣), 在牆上拖不動窗
    const near = out.querySelector('.rm-near');
    let np = null;
    near.addEventListener('pointerdown', e => { np = e.pointerType === 'mouse' && e.button !== 0 ? null : { id: e.pointerId, cx: e.clientX, cy: e.clientY, slop: slop(e) }; });
    near.addEventListener('pointerup', e => { const d = np; np = null; if (d && d.id === e.pointerId && Math.hypot(e.clientX - d.cx, e.clientY - d.cy) < d.slop) tap(at(e)); });
    near.addEventListener('pointercancel', () => { np = null; });
    const onKey = e => {
      if (e.target.closest?.('.rm-snd')) return;
      if ((e.key === 'Enter' || e.key === ' ') && state === 'out') { e.preventDefault(); tap(at(e)); }
      else if (e.key === 'Escape' && state !== 'in') { e.preventDefault(); enterRoom(); }
    };

    let last = performance.now();
    function frame(ts) {
      if (state === 'in') return;
      const t = ts / 1000, dt = Math.min(50, ts - last); last = ts;
      if (held) now = t; else advance(t);
      lofi.roll(Math.abs(x - heard) * 16 / Math.max(1, dt)); heard = x;   // 滾輪在軌道上的聲音跟著窗的速度
      if (pos() !== shown) placeSash();
      if (!held && !seg && x >= X1 - 2) { if (restAt == null) restAt = t; else if (t - restAt >= HOLD) return enterRoom(); }
      else restAt = null;
      requestAnimationFrame(frame);
    }
    layout();
    addEventListener('resize', layout);
    addEventListener('keydown', onKey);
    grab.focus({ preventScroll: true });
    requestAnimationFrame(frame);
  }
})();
