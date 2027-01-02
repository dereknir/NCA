/* universe.js — 全站的選單: 一張太陽系的星圖, 每一顆是一頁
   由 site-shell.js 在第一次用到的時候載 (連同 /css/universe.css、/js/universe-data.js), 平常的頁不載。
   - 資料: window.__universeData (src/pages/js/universe-data.js.ts): 每一站的名字、網址、分組、位置, 和圖在 /img/universe/planets.webp 的哪一格
   - 圖有兩份, 一格切成 2×2 個點的, 和 2.5×2.5 的 (-25), 照螢幕選一份; 位置和大小還是用一格 (C) 算
   - 圖都是元素的背景: 斷線抓不到的時候名字照樣看得到、點得到
   - 打開 / 關掉 / 出發各在 document 上發 universe:open、universe:close、universe:go, 開著的時候 <html> 有 universe-on
   - 換頁以後那一頁要不要播降落, 看 sessionStorage 的 gd-land (目的地的路徑) */
(function start() {
  if (window.__universe) return;
  // 兩支同時載, 誰先到都可以: 這支先到就等資料那支來叫
  const DATA = window.__universeData;
  if (!DATA) { window.__universeStart = start; return; }

  const H = document.documentElement, { file } = DATA;   // file: 這張圖照螢幕要抓哪一份
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, coarse = matchMedia('(pointer: coarse)').matches;
  const norm = p => p.replace(/\/index\.html$/, '').replace(/\/+$/, '') || '/';
  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

  const ART = DATA.art, STATIONS = DATA.stations;
  // 轉一圈幾秒: 氣體行星快、岩石慢。小行星、太空站、火衛一不轉
  const TURN = { jupiter: 60, saturn: 64, neptune: 76, uranus: 78, earth: 96, mars: 98, venus: 140, mercury: 180, moon: 200 };
  const LOOP = { comet: 2.8, star: 4.8 };            // 彗星的尾巴、星星閃一輪幾秒
  const FLY = 560;   // 拉近那一段 (和 universe.css 的 .go 一樣長)

  let U, map, sky, dots, orbits, sun, ship, comet, star, phone;
  let C = 4, P = 2, sp = false, tuck = false, W = 0, V = 0;   // 一格幾 px、圖上的一點幾 px、直的一排 (手機)、演出名稱收著、畫面大小
  let center = [0, 0], shipAt = [0, 0];
  const pos = new Map();                             // 每一站的中心
  let state = 'shut', cur = null, hot = null, from = null, shut = [], timer = 0, signed = false, settled = false, label = '';

  /* ---------- 現在在哪一頁 ---------- */
  const here = href => norm(location.pathname) === norm(href);
  const locate = () => {
    const path = norm(location.pathname) + '/';
    return STATIONS.flatMap(b => [b.href, ...b.under].map(p => ({ b, at: norm(p) + '/' }))).filter(x => path.startsWith(x.at))
      .sort((p, q) => q.at.length - p.at.length)[0]?.b || null;
  };

  /* ---------- 圖 ---------- */
  // 大張裡的一格。位置、大小照現在一格幾 px 算
  function sprite(el, name) {
    const [x, y, w, h] = ART.at[name], [sw, sh] = ART.sheet;
    el.style.cssText += `;width:${w * C}px;height:${h * C}px;background:url(${file('planets')}) ${-x * C}px ${-y * C}px/${sw * C}px ${sh * C}px no-repeat;animation:none`;
  }
  const small = id => sp && (id === 'jupiter' || id === 'saturn') ? id + '-sp' : id;   // 手機的木星、土星另外畫了小的
  const picture = url => { const i = new Image(); i.src = url; return i.decode(); };

  // 自轉: 一條圖一格一格換, 第一格跟大張裡的一樣, 換上去看不出來。打開的動畫停好以後才抓; 減少動態、開了節省數據的不抓
  const strips = {};
  // 換格的 @keyframes 放在選單裡面: 換頁的時候跟著選單一起走, 重新建一個就再放一次
  const reels = () => U.reels ||= new Promise((ok, no) => {
    const l = make('link'), mine = U; l.rel = 'stylesheet'; l.href = '/css/universe-spin.css';
    l.onload = ok; l.onerror = () => { mine.reels = null; l.remove(); no(); }; U.append(l);
  });
  function spin() {
    settled = true;
    map.querySelectorAll('.uv-sign').forEach(e => { e.style.animationPlayState = 'running'; });
    if (still || state !== 'open' || navigator.connection?.saveData) return;
    for (const b of STATIONS) {
      if (!TURN[b.id]) continue;
      const name = small(b.id), src = file(`spin-${name}`);
      Promise.all([strips[src] ||= picture(src).catch(e => { delete strips[src]; throw e; }), reels()]).then(() => {
        const el = b.link.querySelector('.uv-ball');
        if (src !== file(`spin-${small(b.id)}`) || el.dataset.turning === src + C) return;
        el.dataset.turning = src + C;
        const [, , w, h] = ART.at[name], [cols, rows] = ART.grid[name];
        el.style.background = `url(${src}) 0 0/${w * cols * C}px ${h * rows * C}px no-repeat`;
        el.style.setProperty('--w', `${w * C}px`); el.style.setProperty('--h', `${h * C}px`);
        el.style.animation = `uv-spin-${name} ${TURN[b.id]}s infinite`;
      }, () => {});
    }
  }

  // 彗星和亮星: 大小各一條, 四條疊在同一張圖裡, 也是一格一格換, 打開的動畫停好以後才動。回傳 [寬, 高, 頭的中心 x, y], 單位 px
  function strip(el, name, little) {
    const [y, w, h, n, hx, hy] = ART.signs[little ? `${name}-sp` : name], [sw, sh] = ART.signs.sheet;
    box(el, { width: `${w * C}px`, height: `${h * C}px`, background: `url(${file('signs')}) 0 ${-y * C}px/${sw * C}px ${sh * C}px no-repeat`, animation: `uv-turn ${LOOP[name]}s steps(${n}) infinite ${settled ? 'running' : 'paused'}` });
    el.style.setProperty('--turn', `${-w * n * C}px`);
    return [w * C, h * C, (hx + .5) * C, (hy + .5) * C];
  }

  /* ---------- 建起來 ---------- */
  function build() {
    U = make('nav'); U.id = 'universe'; U.setAttribute('aria-label', '全站');
    map = make('div', 'uv-map'); orbits = make('canvas'); sun = make('i', 'uv-sun'); ship = make('i', 'uv-ship');
    sky = make('div', 'uv-sky'); dots = make('canvas'); sky.append(dots);
    U.append(sky, map); map.append(orbits, sun);
    STATIONS.forEach(addStation);
    map.append(ship);
    comet = star = phone = null; signed = false;
    // 觸控裝置多一支 N247i: 圖跟每一頁左下角那顆一樣, 自己放在右下角, 不算在哪一顆星球底下
    if (coarse) {
      phone = make('button', 'uv-phone'); phone.type = 'button'; phone.innerHTML = window.__shellUniverse?.icon || ''; phone.append(make('span', '', 'N247i'));
      phone.addEventListener('click', () => { close(); window.__shellUniverse?.phone(); }); map.append(phone);
    }
    // 有角落的頁: 右上角的小太陽系會換成叉。沒有角落的 (房間) 自己放一個, 同一個位置、同一張圖
    const corner = document.querySelector('.sh-corner');
    if (corner) U.style.setProperty('--uv-z', (parseInt(getComputedStyle(document.querySelector('.sh-hd') || corner).zIndex) || 50) - 1);
    else {
      const x = make('button', 'uv-x'); x.type = 'button'; x.setAttribute('aria-label', '關閉');
      x.append(make('i')); x.addEventListener('click', () => close()); U.append(x);
    }
    U.addEventListener('click', e => { if (e.target === U || e.target === map || e.target.matches('.uv-sky')) close(); });
    document.body.append(U);
    signs();
  }

  function addStation(b) {
    const a = b.link = make('a', 'uv-at'); a.href = b.href; a.dataset.id = b.id;
    if (b.id === 'belt') for (const [x, y, i] of DATA.belt) { const s = make('i', 'uv-ball'); Object.assign(s.dataset, { x, y, i }); a.append(s); }
    else a.append(make('i', 'uv-ball'));
    a.append(make('i', 'uv-hit'), make('span', '', b.name));
    const point = () => { if (state === 'open') { hot = b; draw(); } }, leave = () => { if (state === 'open') { hot = null; draw(); } };
    a.addEventListener('mouseenter', point); a.addEventListener('focus', point);
    a.addEventListener('mouseleave', leave); a.addEventListener('blur', leave);
    a.addEventListener('click', e => travel(e, b, b.href));
    map.append(a);   // 底下的頁 (公演史、留席…) 不列: 各自在那一頁裡進去
  }
  const travel = (e, b, href) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); go(b, href); };

  /* ---------- 下一場 (彗星) 和 N 年前的今天 (亮星: 看到的星光是好幾年前出發的) ----------
     只是資訊, 不是入口: 年表、Live 演出在自己的星球進去。亮星走得到 (tabIndex), 鍵盤才看得到名稱; 彗星靠旁邊的月曆 */
  // 名稱收著的時候 (.tuck) 滑過去才出現; 離開以後等一下才收, 斜著滑到月曆也點得到
  let tipTimer;
  const showTip = e => { clearTimeout(tipTimer); for (const o of [comet, star]) o?.classList.toggle('on', o === e); };
  const hideTip = () => { clearTimeout(tipTimer); tipTimer = setTimeout(() => showTip(null), 420); };
  // 演出都在日本, 日期照日本時間
  const today = () => new Date(Date.now() + 324e5).toISOString().slice(0, 10);
  let events = null;
  const loadEvents = () => events ||= fetch('/live/events.json').then(r => r.ok ? r.json() : Promise.reject(r.status)).catch(() => (events = null));

  async function signs() {
    const mine = U, list = await loadEvents();
    if (!Array.isArray(list) || signed || mine !== U) return;
    signed = true;
    const now = today(), days = d => Math.round((Date.parse(d) - Date.parse(now)) / 864e5);
    const next = list.filter(e => e.d >= now).sort((p, q) => p.d < q.d ? -1 : 1)[0];
    // 只公告日期範圍的 (t) 不算; 同一天有好幾場就照今天是一年的第幾天輪流
    const past = list.filter(e => !e.t && e.d.slice(5) === now.slice(5) && e.d < now && e.d.slice(0, 4) < now.slice(0, 4));
    const then = past[Math.round((Date.parse(now) - Date.UTC(+now.slice(0, 4), 0, 0)) / 864e5) % past.length];
    if (!next && !then) return;
    const when = next && (days(next.d) ? `${days(next.d)} 天後` : '今天'), ago = then && `${now.slice(0, 4) - then.d.slice(0, 4)} 年前的今天`;
    // 圖和名稱的字型小檔這時候才抓: 等到了再放上去, 不會先空著、先閃一下別的字
    // 滑過去才看得到的那幾個字: 哪一天、在哪裡 (場地後面括號裡的縣市, 沒有括號就是整句)
    const more = next && [next.t?.replace(/^\d{4}\./, '').replaceAll('.', '/') || `${+next.d.slice(5, 7)}/${+next.d.slice(8)}`, next.s?.match(/（([^（）]+)）$/)?.[1] || next.s].filter(Boolean).join('・');
    const text = ['下一場', when, next?.n, more, ago, then?.n].join('');
    await Promise.race([Promise.allSettled([picture(file('signs')), ...['UV-ZH', 'UV-JA'].map(f => document.fonts.load(`12px ${f}`, text))]), new Promise(r => setTimeout(r, 3000))]);
    if (mine !== U) return;
    const line = (a, b) => { const s = make('span'), n = make('span', 'uv-name', `　${b}`); n.lang = 'ja'; s.append(make('span', 'uv-when', a), n); return s; };
    const reveal = e => { e.addEventListener('mouseenter', () => showTip(e)); e.addEventListener('mouseleave', hideTip); };
    if (next) {
      comet = make('div', 'uv-comet'); comet.dataset.when = when; reveal(comet);
      const what = make('div'), cal = make('button', 'uv-cal'); what.append(make('i', 'uv-sign'), line(when, next.n)); what.lastChild.lastChild.append(make('span', 'uv-where', `　${more}`));
      cal.type = 'button'; cal.setAttribute('aria-label', '加入行事曆'); cal.append(make('i')); cal.addEventListener('click', () => calendar(next));
      comet.append(what, cal); map.append(comet);
    }
    if (then) {
      star = make('div', 'uv-star'); star.tabIndex = 0; star.setAttribute('role', 'group'); star.setAttribute('aria-label', `${ago} ${then.n}`); reveal(star); star.append(make('i', 'uv-sign'), line(ago, then.n));
      sun.before(star);
    }
    if (state !== 'shut') layout();
  }

  // 內容跟年表、出演足跡的「加入行事曆」同一種寫法 (live/timeline.template.html 的 icsFor), 多一行場地。還沒定哪一天的 (t) 放在第一天, 名稱後面接著公告的寫法
  // UID 三個地方算出來要一樣 (日期 + 官方消息的編號, 沒有官方消息的用名稱): 同一場再加一次是更新, 不會多一筆
  function calendar(e) {
    const day = e.d.replace(/-/g, ''), plain = s => s.replace(/[,;\\]/g, ' ');
    const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//nishina-fan//timeline//JA', 'BEGIN:VEVENT', `UID:${day}-${(e.u || '').match(/\/news\/(\d+)/)?.[1] || encodeURIComponent(e.n)}@nishina-fan`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`,
      `DTSTART;VALUE=DATE:${day}`, `SUMMARY:${plain(e.t ? `${e.n} ${e.t}` : e.n)}`,
      ...(e.s ? [`LOCATION:${plain(e.s)}`] : []), ...(e.u ? [`URL:${e.u}`] : []), 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const a = make('a'); a.download = `nishina-${day}.ics`; a.href = URL.createObjectURL(new Blob([body], { type: 'text/calendar' }));
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  /* ---------- 排版 ---------- */
  const snap = n => { const d = devicePixelRatio || 1; return Math.round(n * d) / d; };   // 對齊螢幕的點: 放大 125% 的螢幕, 整數的 px 不一定是整數個點
  const px = n => `${snap(n)}px`, box = (el, s) => { for (const k in s) el.style[k] = s[k]; };
  const wide = b => b.id === 'belt' ? 20 : ART.at[b.id][2] - 1, tall = b => b.id === 'belt' ? 45 : ART.at[b.id][3] - 1;   // 圖的框湊成雙數格, 比星球大一格

  function layout() {
    U.classList.remove('tall'); W = U.clientWidth; V = U.clientHeight;
    // 矮的畫面 (手機橫放) 照橫的排、東西小一半; 窄的畫面改成直的一排, 太陽在最上面
    const low = V < 560; sp = W < (low ? 600 : 820); C = sp || low ? 2 : 4;
    // 有滑鼠的橫排: 演出名稱平常收著, 畫面才不會太多字。直的一排、用手指的、高對比的照樣全部寫出來
    tuck = !sp && matchMedia('(hover: hover) and (forced-colors: none)').matches;
    U.classList.toggle('sp', sp); U.classList.toggle('low', low); U.classList.toggle('tuck', tuck);
    // 直的一排放不下 (放很大的視窗): 名字會疊在一起, 改成固定的高度, 整張可以往下捲
    const top = 168, rows = v => (v - top - 24) / 11.4;
    if (sp && rows(V) < 18) { U.classList.add('tall'); W = U.clientWidth; V = Math.ceil(top + 24 * 11.4 + 24); }
    map.style.height = U.matches('.tall') ? `${V}px` : '';
    sky.style.backgroundImage = `url(${file('sky')})`; sun.style.backgroundImage = `url(${file('sun')})`;
    P = C / (file('sun').includes('-25') ? 2.5 : 2); orbits.width = Math.ceil(W / P); orbits.height = Math.ceil(V / P);
    box(orbits, { width: `${orbits.width * P}px`, height: `${orbits.height * P}px` });
    // 橫的排法變窄, 太陽就往左收: 跟水星至少隔這麼遠, 年表、完整 Live 才不會壓在太陽上
    center = sp ? [W * .5, W < 600 ? -100 : -40] : [Math.min(-30, Math.round(STATIONS.find(b => b.id === 'mercury').at[0] / 1440 * W) - 71 * C), V * .53];
    const D = 150 * C;
    box(sun, { width: `${D}px`, height: `${D}px`, left: px(center[0] - D / 2), top: px(center[1] - D / 2) });
    const gap = Math.min(62, rows(V)), narrow = W < 350;
    STATIONS.forEach((b, row) => {
      const dip = b.id === 'saturn' && !low && W < 1160 ? 36 : 0;   // 窄的時候土星低一點, 環不壓到海王星的名字
      const x = sp ? (narrow ? (b.satellite ? 92 : 54) : b.satellite ? 118 : 74) : snap(b.at[0] / 1440 * W), y = snap(sp ? top + row * gap : b.at[1] / 900 * V + dip);
      pos.set(b.id, [x, y]);
      place(b, x, y, gap, narrow);
    });
    // N247i: 手機跟最後一站同一列, 大一點的畫面在角落
    if (phone) box(phone, sp && W < 600 ? { top: `${pos.get(STATIONS.at(-1).id)[1]}px`, bottom: 'auto', transform: 'translateY(-50%)' } : { top: 'auto', bottom: '8px', transform: 'none' });
    placeSigns(); placeShip();
    draw(); starry(); if (settled) spin();
  }

  function place(b, x, y, gap, narrow) {
    const w = wide(b) * C, saturn = b.id === 'saturn', r = (saturn ? 25 : tall(b)) * C / 2;   // 土星斜著的環不算
    box(b.link, { left: `${x}px`, top: `${y}px` });
    b.link.querySelectorAll('.uv-ball').forEach((s, i) => {
      delete s.dataset.turning;
      sprite(s, b.id === 'belt' ? `belt${s.dataset.i}` : small(b.id));
      if (b.id === 'belt') box(s, { left: `${s.dataset.x * C / 4}px`, top: `${s.dataset.y * C / 4}px`, display: sp && ![0, 1, 3].includes(i) ? 'none' : '' });
    });
    // 名字: 橫的擺在星球底下 (衛星擺上面或右邊), 直的一排全部在右邊對齊
    const mid = { left: '0', transform: 'translateX(-50%)' };
    box(b.link.lastChild, sp ? { left: `${narrow ? (b.satellite ? 20 : 58) : b.satellite ? 34 : 78}px`, top: '-8px', transform: 'none' }
      : b.label === 'right' ? { left: `${w / 2 + 10}px`, top: '-8px', transform: 'none' }
      : { ...mid, top: `${b.label === 'above' ? -r - 24 : r + (saturn ? 10 : 8)}px` });
    // 按得到的範圍: 橫的至少 48px 但不蓋到隔壁那顆, 直的整列都是
    const near = Math.min(...STATIONS.filter(o => o !== b).map(o => Math.hypot((o.at[0] - b.at[0]) / 1440 * W, (o.at[1] - b.at[1]) / 900 * V)));
    const s = Math.max(Math.min(48, near * .92), saturn ? 55 * C : w + 8);
    box(b.link.querySelector('.uv-hit'), sp ? { width: `${W - x + 32}px`, height: `${gap}px`, left: `${(W - x - 8) / 2 - 20}px`, borderRadius: '0' }
      : { width: `${s}px`, height: `${saturn ? 32.5 * C : b.id === 'belt' ? 47.5 * C : s}px`, left: '0', borderRadius: '50%' });
  }

  /* 每一站佔的地方: [中心 x, 中心 y, 半寬, 半高, 哪一顆]。名字是一條字、N247i 是一塊, 沒有最後那一格 */
  const taken = () => [...(phone ? [[phone.offsetLeft + phone.offsetWidth / 2, phone.offsetTop + phone.offsetHeight / 2, phone.offsetWidth / 2, phone.offsetHeight / 2]] : []), ...STATIONS.flatMap(b => {
    const [x, y] = pos.get(b.id), name = b.link.lastChild, half = name.offsetWidth / 2;
    return [
      b.id === 'belt' ? [x + C, y - 3 * C, 9 * C, 23 * C, b] : [x, y, wide(b) * C / 2, tall(b) * C / 2, b],
      [sp || b.label === 'right' ? x + name.offsetLeft + half : x, y + name.offsetTop + 8, half, 8],
    ];
  })];
  // 下一場、N 年前的今天的圖和字: [左, 上, 右, 下]
  const edges = (e, x = 0, y = 0) => [e.offsetLeft + x, e.offsetTop + y, e.offsetLeft + x + e.offsetWidth, e.offsetTop + y + e.offsetHeight];
  const cometBoxes = () => comet ? [edges(comet), edges(comet.querySelector('.uv-sign'), comet.offsetLeft, comet.offsetTop)] : [];
  const starBoxes = () => star ? [...star.children].map(e => edges(e)) : [];

  // 沒有標題區的頁 (房間) 還沒載過
  let asking = false;
  function loadStars() {
    if (asking) return;
    asking = true;
    const s = make('script'); s.src = '/js/stars.js'; s.onload = () => { asking = false; if (state === 'open' && window.__stars) starry(); }; s.onerror = () => { asking = false; s.remove(); }; document.head.append(s);
  }
  // 天上的星星跟每一頁標題區的是同一套 (stars.js), 連光暈都不碰到星球、字和角落; 字的左右也跟標題區一樣多留一點, 緊跟在後面的一顆讀起來像句點。拿不到就沒有星星, 其他照常
  function starry() {
    if (!window.__stars) return loadStars();
    const words = ([l, t, r, b]) => [l - 24, t, r + 24, b];
    const all = [[...center, 75 * C, 75 * C, sun], ...taken()].map(([x, y, w, h, ball]) => { const q = [x - w, y - h, x + w, y + h]; return ball ? q : words(q); }).concat([...cometBoxes(), ...starBoxes()].map(words),
      [...document.querySelectorAll('.sh-corner > a')].map(a => edges(a, 0, -scrollY)), [...U.querySelectorAll('.uv-x')].map(e => edges(e)));
    dots.hidden = false;
    // 往下捲的時候天空不動, 字從星星上面經過: 那幾欄整條空著
    window.__stars.fill(dots, U.clientWidth, U.clientHeight, 47, all.map(([l, t, r, b]) => U.matches('.tall') ? [l - 4, 0, r + 4, V] : [l - 4, t - 4, r + 4, b + 4]), U);
  }

  // 船停在現在這一站旁邊的空處: 先試右上, 會碰到別的東西或畫面的邊就換下一個位置; 太擠就靠近一點再試一輪。不在任何一站的頁停在下面中間
  // 直的一排停在左邊; 不在任何一站的停在兩顆衛星左邊的空位
  function placeShip() {
    const c = cur ? pos.get(cur.id) : null;
    if (sp) {
      const out = cur && { saturn: 88, jupiter: 46 }[cur.id], [, y] = pos.get('orbit'), [, z] = pos.get('moon');
      shipAt = c ? [Math.max(12, c[0] - (out || wide(cur) * C) / 2 - 14), c[1] - (W < 350 && cur.id === 'saturn' ? 14 : 0)] : [W < 350 ? 40 : 56, (y + z) / 2];
    } else {
      const w = c && wide(cur) * C / 2 + 22, h = c && tall(cur) * C / 2 + 6, up = h + 4 * C;
      const spots = c ? [[w, -h], [w, 0], [-w, -h], [-w, 0], [0, -up], [w, h], [-w, h], [0, up]].map(([x, y]) => [c[0] + x, c[1] + y]) : [[W / 2, V * .9]];
      const things = [[...center, 65 * C, 65 * C, sun], ...taken(), ...[...cometBoxes(), ...starBoxes()].map(([l, u, r, d]) => [(l + r) / 2, (u + d) / 2, (r - l) / 2, (d - u) / 2])];
      // 星球是圓的, 照橢圓算: 框的四個角是空的
      const free = gap => ([x, y]) => x > 5 * C && x < W - 5 * C && !things.some(([tx, ty, tw, th, ball]) => {
        const far = ball === cur ? 2 : ball ? gap * 2 : gap, p = Math.abs(x - tx) / (tw + 3.5 * C + far), q = Math.abs(y - ty) / (th + 4 * C + far);
        return ball ? p * p + q * q < 1 : p < 1 && q < 1;
      });
      shipAt = spots.find(free(2 * C)) || spots.find(free(2)) || spots[0];
    }
    sprite(ship, 'ship'); steer(shipAt, 0); aim(c || [W / 2, V / 2]);
  }
  const steer = ([x, y], angle) => { ship.style.transform = `translate(${px(x - 4 * C)},${px(y - 4 * C)}) rotate(${angle}rad)`; };
  const aim = ([x, y]) => { map.style.setProperty('--ox', `${x}px`); map.style.setProperty('--oy', `${y}px`); };   // 放大縮小的中心

  // 橫的: 圖在字的上面, 跟星球一樣。直的一排: 圖在字的左邊, 亮星那行疊在彗星上面, 兩行的字對齊
  // 名稱收著的時候也照整行的長度排: 出現的時候什麼都不用移, 也不會碰到別的東西
  function placeSigns() {
    const slim = W < 600, mid = Math.round(W * .5 - 60);
    // 直的一排: 一行放得下就靠中間, 放不下往左讓出位置 (最左到 edge: 圖不出畫面, 平板上也不碰年表)
    const lean = (el, edge) => { const put = x => box(el, { left: `${x}px`, maxWidth: `${W - x - 8}px` }); put(edge); put(Math.min(mid, Math.max(edge, W - 8 - el.offsetWidth))); };
    if (comet) {
      comet.querySelector('.uv-when').textContent = `${tuck ? '下一場　' : ''}${comet.dataset.when}`;
      const pic = comet.querySelector('.uv-sign'), [, , hx, hy] = strip(pic, 'comet', sp), r = (sp ? 3.5 : 4.5) * C;
      if (sp) {
        lean(comet, slim ? Math.ceil(hx + r) + 14 : 236);
        // 手機離第一站遠一點, 才不像年表底下的說明; 名稱折成兩行就往下一點, 上面那行才不會頂到角落
        comet.style.top = `${slim ? Math.min(112, 136 - comet.offsetHeight) : 148 - comet.offsetHeight}px`;
        box(pic, { left: `${-8 - r - hx}px`, top: `${8 - hy}px` });
      } else {
        const x = Math.round(W * (C === 2 ? .5 : .46) - 6.5 * C);   // 手機橫放的放中間: 左邊亮星那行才放得下名稱
        box(comet, { left: `${x}px`, maxWidth: `${W - x - 8}px`, top: px(Math.max(V * .15 + 6.5 * C, 12 + r + hy)) });
        // 很矮的手機橫放, 月曆會疊到星球: 整行往左讓開, 點星球才不會變成下載行事曆
        // 用版面的座標算: 選單打開時整張圖在放大, 量畫面上的位置會差很多
        const cal = comet.querySelector('.uv-cal'), over = () => {
          const l = comet.offsetLeft + cal.offsetLeft, u = comet.offsetTop + cal.offsetTop, r = l + cal.offsetWidth, d = u + cal.offsetHeight;
          return Math.max(0, ...STATIONS.filter(b => b.id !== 'belt').map(b => {
            const [bx, by] = pos.get(b.id), R = wide(b) * C / 2 + 1, dy = Math.max(0, u - by, by - d), half = dy < R ? Math.sqrt(R * R - dy * dy) : 0;
            return half && l < bx + half && r > bx - half ? Math.ceil(r - bx + half) : 0;
          }));
        };
        if (C === 2 && cal) for (let i = 0, by, left = x; i < 3 && (by = over()); i++) comet.style.left = `${left -= by}px`;
        box(pic, { left: `${2.5 * C - hx}px`, top: `${-8 - r - hy}px` });
      }
    }
    if (!star) return;
    const [pic, text] = star.children, [w, h] = strip(pic, 'star', C === 2);
    if (sp) {
      if (!slim) box(text, { left: `${Math.round(W * .5) + 136}px`, maxWidth: `${W / 2 - 148}px` });   // 寬一點的太陽比較低: 放到太陽右邊
      else if (comet && text.offsetWidth <= W - comet.offsetLeft - 8) box(text, { left: `${comet.offsetLeft}px`, maxWidth: `${W - comet.offsetLeft - 8}px` });
      else lean(text, comet ? comet.offsetLeft : w + 14);
      const top = (slim ? Math.min(92, comet ? comet.offsetTop - 16 : 92) : 96) - text.offsetHeight;
      text.style.top = `${top}px`; box(pic, { left: `${text.offsetLeft - 8 - w}px`, top: `${top + (text.offsetHeight - h) / 2}px` });
      return;
    }
    const meets = (l, u, r, d) => starBoxes().some(b => b[0] < r && b[2] > l && b[1] < d && b[3] > u);
    const put = (left, wide) => {
      let bottom = Math.round(center[1]) - 43 * C;
      const words = tuck ? text.firstChild : text;   // 圖在看得到的那幾個字的正上方
      const lay = () => { const top = bottom - text.offsetHeight; text.style.top = `${top}px`; box(pic, { left: px(left + words.offsetWidth / 2 - w / 2), top: `${top - 2 - h}px` }); };
      box(text, { left: `${left}px`, maxWidth: `${wide}px` }); lay();
      // 碰到星球或名字就移到它們上面。移了也沒有更高 (樣式不見了, 怎麼擺都不動) 就停, 不然會一直算下去
      const over = () => Math.min(...taken().filter(([x, y, tw, th]) => meets(x - tw - 4, y - th - 2, x + tw + 4, y + th + 2)).map(([, y, , th]) => y - th - 6));
      for (let up; (up = over()) < bottom;) { bottom = up; lay(); }
    };
    // 碰到彗星才縮窄; 很矮的畫面會頂到左上角的窗, 就讓到它右邊
    const start = Math.round(center[0]) + 62 * C + 8, near = cometBoxes(), room = left => Math.min(300, ...near.map(b => b[0] - 12 - left));
    put(start, 300);
    if (near.some(([l, u, , d]) => meets(l - 12, u - 4, W, d + 4))) put(start, room(start));
    const home = document.querySelector('.sh-corner-home')?.getBoundingClientRect(), beside = home && Math.ceil(home.right) + 10;
    if (home && meets(0, 0, home.right + 4, home.bottom + 4)) put(beside, room(beside));
  }

  /* ---------- 軌道、航線 ---------- */
  // willReadFrequently: 畫布留在一般的記憶體, 不自成一層。自成一層的話, 疊在它上面的小船也要另外一層, WebKit 放大的時候拿原本大小的圖去拉, 船和航線就糊了
  function draw() {
    const g = orbits.getContext('2d', { willReadFrequently: true }), dot = (x, y, s) => g.fillRect(Math.round(x / P), Math.round(y / P), s, s);
    g.clearRect(0, 0, orbits.width, orbits.height);
    if (!sp) for (const b of STATIONS) {
      if (b.satellite) continue;
      const [x, y] = pos.get(b.id), r = Math.hypot(x - center[0], y - center[1]), n = Math.round(r * 2.7 / (C * 2.4));
      g.fillStyle = hot === b ? 'rgba(232,201,74,.75)' : 'rgba(110,130,190,.42)';
      for (let i = 0; i < n; i++) { const t = -1.35 + 2.7 * i / n; dot(center[0] + Math.cos(t) * r, center[1] + Math.sin(t) * r, 1); }
    }
    if (hot && hot !== cur) { g.fillStyle = '#e8c94a'; route(shipAt, pos.get(hot.id)).forEach(([x, y], i) => { if (i && i % (3 * C) === 0) dot(x, y, 2); }); }
  }
  // 從船到星球的弧線, 大約一點 1px
  function route([ax, ay], [bx, by]) {
    const d = Math.hypot(bx - ax, by - ay), n = Math.max(12, Math.round(d)), mx = (ax + bx) / 2, my = (ay + by) / 2 - d * .16;
    return Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [u * u * ax + 2 * u * t * mx + t * t * bx, u * u * ay + 2 * u * t * my + t * t * by]; });
  }

  /* ---------- 打開、關掉 ---------- */
  // 右上角的小太陽系: 名稱和展開的狀態跟著換
  function doors(open) {
    const corner = document.querySelector('.sh-corner-uni');
    if (!corner) return;
    corner.setAttribute('aria-expanded', open);
    if (open) label = corner.getAttribute('aria-label');
    if (label) corner.setAttribute('aria-label', open ? '關閉' : label);
  }
  const tell = (name, detail) => document.dispatchEvent(new CustomEvent(`universe:${name}`, { detail }));

  function open({ keyboard = false } = {}) {
    if (state !== 'shut') return;
    if (!U?.isConnected) build();
    else if (!signed) signs();   // 上次沒抓到演出資料: 再試一次
    state = 'wait';
    const detail = { keyboard, delay: 0 };
    const bar = innerWidth - H.clientWidth;
    H.classList.add('universe-on');
    if (bar > 0) H.style.scrollbarGutter = 'stable';   // 捲軸收起來, 位置留著: 右上角的叉不會移動
    tell('open', detail);
    from = document.activeElement;
    // 底下的內容讀不到、按不到; 角落照常 (再按一次就關掉), 指令列也是 (觸控裝置只有一顆 N247i, 選單裡有一樣的一支, 收起來)
    shut = [...document.body.children].filter(e => e !== U && !e.matches('.sh-corner, .sh-cli, script, style') && !e.inert);
    shut.forEach(e => { e.inert = true; });
    doors(true);
    timer = setTimeout(show, still ? 0 : detail.delay, keyboard);
    if (still || !detail.delay) { clearTimeout(timer); show(keyboard); }
  }
  function show(keyboard) {
    state = 'open'; hot = null;
    cur = locate() || (norm(location.pathname) === '/' ? STATIONS.find(b => b.id === 'earth') : null);
    for (const b of STATIONS) {
      const at = b === cur && norm(location.pathname) !== '/';
      b.link.classList.toggle('here', at);
      if (at) b.link.setAttribute('aria-current', here(b.href) ? 'page' : 'true'); else b.link.removeAttribute('aria-current');
    }
    U.classList.remove('go'); layout();
    // 視窗矮到要捲的時候, 現在這一站在畫面裡。只捲到停好以後捲得到的地方, 不用捲的就是 0: 打開的那一下整張放大 6 倍, 多捲的停好以後會彈回來 (Safari 是一次跳回來)
    U.scrollTop = cur && U.matches('.tall') ? Math.min(V - U.clientHeight, pos.get(cur.id)[1] - U.clientHeight / 2) : 0;
    void U.offsetWidth;
    U.classList.add('on');
    timer = setTimeout(spin, 800);
    if (keyboard) (cur || STATIONS[0]).link.focus({ preventScroll: true });
  }

  // 把頁面還回去 (關掉、換頁以後又回到這一頁)
  function release() {
    clearTimeout(timer); clearTimeout(tipTimer); state = 'shut'; hot = null; settled = false;
    H.classList.remove('universe-on'); H.style.scrollbarGutter = '';
    U?.classList.remove('on'); showTip(null);
    setTimeout(() => { if (state === 'shut' && dots) dots.hidden = true; }, 500);   // 藏起來的星星就不閃了 (stars.js)
    shut.forEach(e => { e.inert = false; }); shut = [];
    doors(false);
  }
  function close() {
    if (state !== 'open' && state !== 'wait') return;
    const inside = U.contains(document.activeElement) || document.activeElement === document.body;
    tell('close'); release();
    if (inside && from?.isConnected) from.focus({ preventScroll: true });
  }

  /* ---------- 出發 ---------- */
  function go(b, href) {
    if (state !== 'open') return;
    const to = new URL(href, location);
    if (norm(to.pathname) === norm(location.pathname) && (to.search === location.search || !to.search)) return close();   // 已經在這一頁
    state = 'go'; hot = b; draw();
    tell('go', { href });
    try { sessionStorage.setItem('gd-land', to.pathname); sessionStorage.removeItem('gd-via'); } catch {}   // 開船去的: 從房間帶東西沒帶成的記號不算
    if (!document.querySelector('script[type=speculationrules]')) { const l = make('link'); l.rel = 'prefetch'; l.href = href; document.head.append(l); }
    const path = route(shipAt, pos.get(b.id)), long = still ? 0 : Math.min(900, 380 + path.length * .55), t0 = performance.now();
    const step = t => {
      if (state !== 'go') return;
      const k = long ? Math.max(0, Math.min(1, (t - t0) / long)) : 1, ease = k < .5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2;
      const i = Math.min(path.length - 2, Math.floor(ease * (path.length - 1))), [x, y] = path[i], [nx, ny] = path[i + 1];
      steer(path[i], Math.round((Math.atan2(ny - y, nx - x) + Math.PI / 2) / (Math.PI / 8)) * Math.PI / 8);   // 一次轉 1/16 圈, 像素的邊才不會糊
      if (k < 1) return requestAnimationFrame(step);
      dive(b);
      setTimeout(() => { if (state === 'go') location.href = href; }, still ? 0 : FLY);
      setTimeout(() => { if (state === 'go') { tell('close'); release(); } }, 20000);   // 一直換不過去: 把這一頁還回來, 船也降回來
    };
    requestAnimationFrame(step);
  }
  // 往那顆星球拉近, 畫面暗下來, 背景的星星從那裡往外散
  function dive(b) {
    map.style.transition = 'none'; aim(pos.get(b.id)); void map.offsetWidth; map.style.transition = '';
    U.classList.add('go');
    if (!still) streak(pos.get(b.id));
  }
  function streak([cx, cy]) {
    const cv = make('canvas', 'uv-streak'), g = cv.getContext('2d'), far = Math.hypot(W, V), t0 = performance.now();
    cv.width = Math.ceil(W / P); cv.height = Math.ceil(V / P); box(cv, { width: `${cv.width * P}px`, height: `${cv.height * P}px` }); map.before(cv);   // 在星球後面
    const stars = Array.from({ length: Math.min(90, Math.round(W * V / 9000)) }, (_, i) => ({ a: i * 2.39996, r: far * (.06 + .5 * ((i * 37) % 90) / 90), s: .5 + ((i * 53) % 90) / 90, c: i % 3 ? '#56628e' : '#9aa7cc' }));
    const frame = t => {
      const k = Math.min(1, Math.max(0, (t - t0) / FLY));
      if (!cv.isConnected || state !== 'go') { cv.remove(); return; }
      g.clearRect(0, 0, cv.width, cv.height);
      const end = s => s.r + far * s.s * Math.max(0, k - .16) ** 2;
      // 快換頁的時候大部分都飛出畫面了: 剩沒幾條就整批收掉, 不留一條孤單的橫在畫面上
      if (k > .3 && stars.filter(s => { const x = cx + Math.cos(s.a) * end(s), y = cy + Math.sin(s.a) * end(s); return x > 0 && x < W && y > 0 && y < V; }).length < stars.length / 8) { cv.remove(); return; }
      for (const s of stars) {
        const head = s.r + far * s.s * k * k, tail = end(s), n = Math.max(1, Math.round((head - tail) / P));
        g.fillStyle = s.c;
        for (let i = 0; i <= n; i++) { const r = tail + (head - tail) * i / n; g.fillRect(Math.round((cx + Math.cos(s.a) * r) / P), Math.round((cy + Math.sin(s.a) * r) / P), 2, 2); }
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  /* ---------- 鍵盤、滑鼠、換頁 ---------- */
  // 排在最前面接 (capture): 開著的時候, 底下那一頁自己的快捷鍵都不動
  addEventListener('keydown', e => {
    if (state === 'shut' || document.querySelector('dialog:modal, .sh-cli.open')) return;
    if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
    const k = e.key.toLowerCase(), b = !e.shiftKey && STATIONS.find(o => o.key.toLowerCase() === k);
    if (k === '/' || k === '?') return close();     // 指令列、快捷鍵說明: 先收起來, 接著照常打開
    if (k === 'escape' || k === DATA.key.toLowerCase()) { if (!e.repeat) { e.preventDefault(); close(); } }
    else if (b) { e.preventDefault(); go(b, b.href); }
    else if (k === 'tab') return;
    e.stopImmediatePropagation();
  }, true);
  document.addEventListener('click', e => { if (state !== 'shut' && e.target.closest?.('.sh-cli')) close(); }, true);
  addEventListener('resize', () => { if (state === 'open') layout(); });
  // 按上一頁回來, 瀏覽器把離開時的畫面原封不動放回來: 收起來
  addEventListener('pageshow', e => { if (e.persisted && state !== 'shut') { U.style.transition = 'none'; release(); U.classList.remove('go'); void U.offsetWidth; U.style.transition = ''; } });
  document.addEventListener('astro:before-swap', () => { if (state !== 'shut') release(); });

  window.__universe = {
    open, close,
    toggle: opt => state === 'shut' ? open(opt) : close(),
    get state() { return state; },
    // 還沒按下去之前先準備好: 元素、第一眼看得到的圖
    warm: () => { if (U?.isConnected) return; build(); for (const f of [...['sky', 'sun', 'planets'].map(file), '/icons/x.webp']) picture(f).catch(() => {}); },
  };
})();
