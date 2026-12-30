/* site-shell.js — 全站外殼的行為 (樣式在 /css/site-shell.css)
   - 頁首: Astro 頁由 BaseLayout 直接輸出; 靜態頁放一個空的 <header data-sh-header>, 這裡依 /site-index.json 補上
   - hero: 星空 + 右側像素行星 (data-planet), 歌曲頁改畫封面馬賽克 (data-cover)
   - 指令列: 按 / 叫出, 搜歌名 / 頁面 / 指令
   - 單鍵換頁: 選單上的 [T] [K] …, 輸入框裡、按著修飾鍵、或有 overlay 開著時不觸發
   - 按 ? (或頁尾狀態列的 ?): 鍵盤快捷鍵說明, 從選單設定自己長出來, 不用另外維護
   - 宇宙選單 (/js/universe.js): 右上角的小太陽系、頁首的組名、手機的「選單」、按 O 都打開它, 第一次用到才載
   冪等: DOMContentLoaded 跟 astro:page-load (翻譯頁圈內的 ClientRouter 換頁) 都會呼叫 init */
(() => {
  if (window.__shell) return;
  window.__shell = true;

  // 不擋畫面的外部 CSS (Google Fonts): 先用 media="print" 下載, 這裡換回 all 套用
  document.querySelectorAll('link[data-async-css]').forEach(l => { l.media = 'all'; });

  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const norm = p => (p.replace(/\/index\.html$/, '').replace(/\/+$/, '') || '/');

  let indexP = null;
  // 抓不到 (失敗、或 30 秒都不回) 就當沒有, 下次換頁再抓一次。init() 自己只等 8 秒, 見下面
  let indexLate = false;
  const loadIndex = () => indexP ||= (() => {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 30000);
    return fetch('/site-index.json', { signal: ac.signal }).then(r => r.json())
      .finally(() => clearTimeout(t)).catch(() => (indexP = null));
  })();

  // 歌詞全文 (/lyrics-index.json): 指令列真的開始搜的時候才抓, 抓到之前照樣先列歌名、頁面
  let lyrP = null, LYR = null;
  const loadLyrics = () => lyrP ||= fetch('/lyrics-index.json').then(r => r.json()).then(d => {
    const fold = x => x.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
    LYR = { songs: d.songs, lines: d.lines.map(([si, li, ja, zh, ro]) => ({ si, li, ja, zh, ro, f: [fold(ja), fold(zh), fold(ro)] })), fold };
    return LYR;
  }).catch(() => null);
  // 一句歌詞裡符合的那段前後各留一點, 太長就截; 符合的字用 <mark>
  const snippet = (text, q) => {
    const i = text.normalize('NFKC').toLowerCase().indexOf(q);
    if (i < 0) return esc(text);
    const a = Math.max(0, i - 14), b = Math.min(text.length, i + q.length + 14);
    return (a ? '…' : '') + esc(text.slice(a, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>' + esc(text.slice(i + q.length, b)) + (b < text.length ? '…' : '');
  };
  function lyricHits(raw) {
    if (!LYR) return [];
    const q = LYR.fold(raw);
    const latin = /^[a-z0-9 '-]+$/.test(q);
    if (!q || (latin && q.length < 3)) return [];   // 羅馬拼音少於 3 個字母太多雜訊
    const out = [], perSong = new Map();
    for (const L of LYR.lines) {
      const hit = L.f[0].includes(q) ? 0 : L.f[1].includes(q) ? 1 : latin && L.f[2].includes(q) ? 2 : -1;
      if (hit < 0) continue;
      const text = [L.ja, L.zh, L.ro][hit];
      const done = perSong.get(L.si) || new Set();
      if (done.size >= 2 || done.has(text)) continue;   // 一首歌最多兩句、副歌重複的同一句只列一次
      done.add(text); perSong.set(L.si, done);
      const [id, title] = LYR.songs[L.si];
      out.push({ html: snippet(text, q), ja: hit !== 1, t: title, href: `/translations/${id}/#L${L.li + 1}`, lyric: true });
      if (out.length >= 8) break;
    }
    return out;
  }

  const allItems = idx => idx.groups.flatMap(g => g.items.map(it => ({ ...it, group: g.name })));
  // 目前頁面屬於哪個選單項: 路徑前綴最長者 (/live/timeline 算 Live); also = 選單上不另外列、算在這一項裡的清單頁 (留席算完整 Live)
  const currentItem = idx => {
    const here = norm(location.pathname);
    return allItems(idx).flatMap(it => [it, ...(it.also || [])].map(x => ({ it, at: norm(x.href) }))).filter(x => here === x.at || here.startsWith(x.at + '/'))
      .sort((a, b) => b.at.length - a.at.length)[0]?.it || null;
  };

  function headerHTML(idx, cur) {
    const groups = idx.groups.map((g, gi) => `<div class="sh-grp${cur && cur.group === g.name ? ' on' : ''}">
      <button type="button" aria-expanded="false" aria-controls="sh-menu-${gi}">${esc(g.name)}</button><div class="sh-menu" id="sh-menu-${gi}">${g.items.map(it =>
        `<a href="${it.href}"${cur && cur.href === it.href ? ' class="cur" aria-current="page"' : ''}><kbd>[${it.key}]</kbd>${esc(it.name)}${(idx.planets[it.planet] || {}).icon || ''}</a>`).join('')}</div></div>`).join('');
    return `<div class="sh-wrap"><span class="sh-dock"></span>
      <button class="sh-burger" type="button" aria-expanded="false" aria-controls="sh-nav">選單</button><nav class="sh-nav" id="sh-nav" aria-label="全站">${groups}</nav></div><div class="sh-prog"></div>`;
  }

  // 掛在 document / window 上的監聽: ClientRouter 換頁會換掉頁首、指令列, 舊的那批跟著拆掉, 不會越疊越多
  const scope = {};
  const fresh = k => { scope[k]?.abort(); return (scope[k] = new AbortController()).signal; };

  // 頁首: 每組是一顆展開按鈕 (aria-expanded) + 一串連結。滑鼠滑過去照樣會開 (CSS :hover);
  // 鍵盤是按 Enter / 空白鍵開, Esc 關回按鈕上, Tab 離開那組就收起來
  function wireHeader(hd) {
    if (hd.dataset.wired || !hd.querySelector('.sh-burger')) return;   // 空的頁首 (靜態頁還沒補上) 先不綁, 補上了再來
    hd.dataset.wired = '1';
    const signal = fresh('header');
    const nav = hd.querySelector('.sh-nav'), burger = hd.querySelector('.sh-burger');
    const setGrp = (g, open) => { g.classList.toggle('open', open); g.querySelector(':scope > button').setAttribute('aria-expanded', open); };
    const closeGrps = except => hd.querySelectorAll('.sh-grp.open').forEach(g => { if (g !== except) setGrp(g, false); });
    const setNav = open => { nav.classList.toggle('open', open); burger.setAttribute('aria-expanded', open); };
    burger?.addEventListener('click', () => setNav(!nav.classList.contains('open')));
    // 選單先收起來, 焦點放回按鈕上: 手機關掉的時候會回到這裡
    addPhoneItem(nav, () => {
      (burger.offsetParent ? burger : nav.querySelector('.sh-grp.open > button'))?.focus({ preventScroll: true });
      setNav(false); closeGrps();
    });
    hd.querySelectorAll('.sh-grp > button').forEach(b => b.addEventListener('click', () => {
      if (nav.classList.contains('open')) return;   // 手機選單攤開的時候每組都是展開的, 組名只是標題
      const g = b.parentElement;
      closeGrps(g);
      setGrp(g, !g.classList.contains('open'));
    }));
    hd.addEventListener('focusout', e => {
      const g = e.target.closest('.sh-grp');
      if (g && !g.contains(e.relatedTarget)) setGrp(g, false);
    });
    hd.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      const g = e.target.closest('.sh-grp.open');
      if (g) { e.stopPropagation(); setGrp(g, false); g.querySelector(':scope > button').focus(); }
      else if (nav.classList.contains('open')) { e.stopPropagation(); setNav(false); burger.focus(); }
    });
    // 點頁首外面: 開著的組、手機選單都收起來
    document.addEventListener('click', e => {
      if (hd.contains(e.target)) return;
      closeGrps();
      if (nav.classList.contains('open')) setNav(false);
    }, { signal });
  }

  /* ---------- 畫圖 ---------- */
  // rAF 迴圈: 滾出畫面、切到別的分頁就整個停掉 (不是空轉), 回來再接著跑; 元素離開 DOM (換頁) 就收工。
  // fps: 像素畫一秒十幾格就夠了, 不用每一幀都重畫
  function loop(el, frame, fps = 60) {
    frame(0);
    if (still) return;
    const gap = 1000 / fps, ac = new AbortController();
    let raf = 0, last = -1e9, vis = true;
    const stop = () => { if (raf) cancelAnimationFrame(raf); raf = 0; };
    const f = t => {
      raf = 0;
      if (!el.isConnected) { ac.abort(); io.disconnect(); return; }
      if (t - last >= gap) { last = t; frame(t); }
      raf = requestAnimationFrame(f);
    };
    const run = () => { if (!raf && vis && !document.hidden && el.isConnected) raf = requestAnimationFrame(f); };
    const io = new IntersectionObserver(es => { vis = es[0].isIntersecting; vis ? run() : stop(); });
    io.observe(el);
    document.addEventListener('visibilitychange', () => document.hidden ? stop() : run(), { signal: ac.signal });
    run();
  }

  function starfield(bg, seed) {
    const c = document.createElement('canvas');
    bg.append(c);
    // 寬固定 320 格, 高照 hero 比例算 — 手機 hero 又窄又高, 固定 120 會把星星拉成直線
    // 收成一行的 (播放頁) 又寬又矮, 照同一個算法星星會被壓成一條橫線: 改成一格 2 px
    const bw = bg.clientWidth || 320, bh = bg.clientHeight || 120, line = bg.closest('.sh-hero--line') && bh / bw < .18;
    const W = c.width = line ? Math.round(bw / 2) : 320, H = c.height = line ? Math.round(bh / 2) : Math.max(60, Math.round(W * bh / bw));
    const g = c.getContext('2d');
    let s = (seed * 9301 | 0) % 2147483646 + 1;
    const r = () => (s = s * 16807 % 2147483647) / 2147483647;
    const st = Array.from({ length: line ? 32 : Math.round(90 * H / 120) }, () => ({ x: r() * W | 0, y: r() * H | 0, p: r() * 6.28, b: r() < .15 }));
    const draw = t => {
      g.clearRect(0, 0, W, H);
      for (const p of st) {
        if (p.off) continue;
        const a = still ? .7 : .35 + .65 * Math.abs(Math.sin(t / 900 + p.p));
        g.fillStyle = p.b ? `rgba(232,201,74,${a})` : `rgba(205,214,238,${a})`;
        g.fillRect(p.x, p.y, 1, 1);
      }
    };
    // 落在字上的星星不畫: 跟字一樣亮, 疊上去像多出來的標點 (「1,025」的 0 上多一點)。
    // 量標題區裡每一段字、每顆按鈕實際佔的範圍 (多留一格), 換算成畫布的格子; 字型到了、標題區大小變了再量一次
    const hero = bg.parentElement;
    const mask = () => {
      const b = bg.getBoundingClientRect();
      if (!b.width || !b.height) return;
      const sx = W / b.width, sy = H / b.height, boxes = [], rg = document.createRange();
      const add = q => { if (q.width && q.height) boxes.push([(q.left - b.left) * sx - 1, (q.top - b.top) * sy - 1, (q.right - b.left) * sx + 1, (q.bottom - b.top) * sy + 1]); };
      const inner = hero.querySelector('.sh-hero-inner') || hero;
      const tw = document.createTreeWalker(inner, NodeFilter.SHOW_TEXT);
      for (let n; (n = tw.nextNode());) {
        if (!n.nodeValue.trim()) continue;
        rg.selectNodeContents(n);
        for (const q of rg.getClientRects()) add(q);
      }
      inner.querySelectorAll('.sh-btn, .sh-chip, .sh-tag, .sh-cover, button, input, select, img').forEach(el => add(el.getBoundingClientRect()));
      for (const p of st) p.off = boxes.some(m => p.x >= m[0] && p.x < m[2] && p.y >= m[1] && p.y < m[3]);
      if (still) draw(0);
    };
    mask();
    document.fonts?.ready.then(() => c.isConnected && mask());
    if ('ResizeObserver' in window) new ResizeObserver(() => c.isConnected && mask()).observe(hero);
    loop(c, draw, 20);
  }

  function mosaic(bg, src) {
    const c = document.createElement('canvas');
    c.width = c.height = 24;
    bg.append(c);
    const im = new Image();
    im.onload = () => c.getContext('2d').drawImage(im, 0, 0, 24, 24);
    im.src = src;
  }

  // 48×48 像素行星: 四階 Bayer 抖色 + 依類型的紋理 (氣態帶 / 岩石坑 / 海陸 / 土星環 / 小行星帶)
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) >>> 0; h = (h ^ (h >>> 13)) * 1274126177 >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const vnoise = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  function orb(hero, planet) {
    const c = document.createElement('canvas');
    c.className = 'sh-orb';
    c.setAttribute('aria-hidden', 'true');
    hero.append(c);
    const N = c.width = c.height = 48, g = c.getContext('2d'), pal = planet.palette, kind = planet.kind;
    const ring = kind === 'ring', R = ring ? 15 : 20, img = g.createImageData(N, N);
    const put = (x, y, col) => { const i = (y * N + x) * 4; img.data[i] = col[0]; img.data[i + 1] = col[1]; img.data[i + 2] = col[2]; img.data[i + 3] = 255; };
    const rocks = [[14, 30, 7], [31, 17, 9], [36, 34, 5], [22, 12, 4]];
    loop(c, t => {
      img.data.fill(0);
      const rot = t / 7000;
      if (kind === 'belt') {
        for (const [cx, cy, rr] of rocks) for (let y = cy - rr; y <= cy + rr; y++) for (let x = cx - rr; x <= cx + rr; x++) {
          const dx = (x - cx) / rr, dy = (y - cy) / rr, wob = .75 + .3 * vnoise(Math.atan2(dy, dx) * 2 + cx, cy);
          if (dx * dx + dy * dy > wob * wob || x < 0 || y < 0 || x >= N || y >= N) continue;
          const lit = .6 - .5 * dx - .4 * dy + vnoise(x * .5 + rot * 6, y * .5) * .4 + BAYER[(y % 4) * 4 + x % 4] / 40;
          put(x, y, pal[Math.max(0, Math.min(4, 4 - Math.floor(lit * 3.2)))]);
        }
        g.putImageData(img, 0, 0);
        return;
      }
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const dx = (x - 24 + .5) / R, dy = (y - 24 + .5) / R, d = dx * dx + dy * dy;
        if (d > 1) continue;
        const z = Math.sqrt(1 - d), lon = Math.atan2(dx, z) + rot, lat = Math.asin(dy);
        let lit = Math.max(0, -.5 * dx - .45 * dy + .75 * z);
        let tex = 0, land = false;
        if (kind === 'gas' || ring) tex = Math.sin(lat * 9 + vnoise(lon * 2, lat * 3) * 2) * .5 + vnoise(lon * 4, lat * 12) * .3 - .15;
        else if (kind === 'wet') { const n = vnoise(lon * 2.6 + 9, lat * 3) * .7 + vnoise(lon * 6, lat * 6) * .3; land = n > .55; tex = land ? .1 : -.05; }
        else if (kind === 'star') tex = vnoise(lon * 5, lat * 5 + rot * 4) * .4;
        else tex = vnoise(lon * 5, lat * 5) * .5 - .25 - (vnoise(lon * 11 + 3, lat * 11) > .78 ? .35 : 0);
        if (kind === 'star') lit = .55 + z * .5;
        const v = lit * 1.05 + tex * .35 + BAYER[(y % 4) * 4 + x % 4] / 16 * .28 - .14;
        let i = v > .85 ? 0 : v > .6 ? 1 : v > .38 ? 2 : v > .18 ? 3 : 4;
        if (kind === 'wet') i = land ? (v > .5 ? 2 : 3) : (v > .62 ? 0 : v > .3 ? 1 : 4);
        put(x, y, pal[i]);
      }
      if (ring) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const dx = (x - 24 + .5), dy = (y - 24 + .5) * 3.2 + dx * .35, e = Math.sqrt(dx * dx + dy * dy);
        if (e < 18 || e > 23.5 || (e > 20.2 && e < 20.9)) continue;
        const front = dy > 0 || Math.hypot((x - 24 + .5) / R, (y - 24 + .5) / R) > 1;
        if (front) put(x, y, pal[(BAYER[(y % 4) * 4 + x % 4] > 8 ? 1 : 2) + (e > 21.5 ? 1 : 0)]);
      }
      g.putImageData(img, 0, 0);
    }, 15);
  }

  /* ---------- 用到才載的樣式和程式 (N247i、宇宙選單) ---------- */
  // 兩種都到了才算好 (跟 room.js 的 loadPhone 一樣, 說明在那裡): 回 200 但不是樣式 / 程式的也當失敗。失敗或 8 秒沒回就 reject, 下次再叫重抓一份
  // 幾支程式各自執行, 不排順序 (async = false 的話, 卡住的那一支會連重抓的也一起擋住)
  function lazy(css, srcs, ready) {
    const cssOk = () => [...document.styleSheets].some(ss => { try { return ss.href && ss.href.includes(css) && ss.cssRules.length > 0; } catch (e) { return false; } });
    let p = null, tries = 0;
    return () => p && (!ready() || cssOk()) ? p : (p = new Promise((res, rej) => {
      const q = tries ? `?r=${tries}` : '', added = [];
      let left = 1 + srcs.length, link = document.querySelector(`link[href^="${css}"]`), done = false;
      const t = setTimeout(() => { tries++; fail(new Error('timeout')); }, 8000);
      const ok = () => { if (!done && --left === 0) { done = true; clearTimeout(t); ready() ? res() : rej(p = null); } };
      const fail = e => { if (done) return; done = true; clearTimeout(t); p = null; if (!ready()) added.forEach(x => x.remove()); if (!cssOk()) link?.remove(); rej(e); };
      if (cssOk()) ok();
      else {
        if (!link) { link = document.createElement('link'); link.rel = 'stylesheet'; link.href = css + q; document.head.append(link); }
        link.addEventListener('load', () => cssOk() ? ok() : fail(new Error('not css'))); link.addEventListener('error', fail);
      }
      if (ready()) return srcs.forEach(ok);
      for (const src of srcs) { const s = document.createElement('script'); s.src = src + q; s.onload = ok; s.onerror = fail; added.push(s); document.head.append(s); }
    }));
  }

  /* ---------- 宇宙選單 ---------- */
  // 這些都打開它 (N247i 裡的「宇宙」由手機自己開: 第一下只是選到)。沒有 JS 就照連結去 /galaxy/。載不到 (斷線) 的時候: 頁首的組名打開底下的清單; 手機沒有那一排, 從角落打開同一份清單, 不換頁
  const root = document.documentElement;
  const DOOR = 'a[href="/galaxy/"], .sh-burger, .sh-nav .sh-grp > button';
  const door = e => { const n = e.target.closest?.(DOOR); return n && !n.closest('#universe, .n2') && !(n.matches('button') && root.classList.contains('universe-off')) ? n : null; };
  const fetchUniverse = lazy('/css/universe.css', ['/js/universe-data.js', '/js/universe.js'], () => window.__universe);
  // 第一眼看得到的圖跟程式一起抓, 不等程式跑起來才開始
  const loadUniverse = () => { if (!window.__universe) for (const f of ['sky', 'sun', 'planets']) new Image().src = `/img/universe/${f}.webp`; return fetchUniverse(); };
  let uniBusy = false;
  function openUniverse(opt, orElse) {
    if (uniBusy) return;
    uniBusy = true;
    const slow = setTimeout(() => root.classList.add('universe-wait'), 150);
    loadUniverse().then(() => { noList(); window.__universe.toggle(opt); }, orElse).finally(() => { uniBusy = false; clearTimeout(slow); root.classList.remove('universe-wait'); });
  }
  // 載得到了: 手機攤開的清單收起來, 入口換回宇宙選單
  const noList = () => { if (document.querySelector('.sh-nav.open')) document.querySelector('.sh-burger').click(); root.classList.remove('universe-off'); };
  const listOr = go => () => {
    const burger = innerWidth <= 860 && document.querySelector('.sh-hd .sh-burger');
    if (!burger) return go();
    root.classList.add('universe-off'); burger.click();
  };
  // 房間自己就是一張選單: 載不到就留在房間
  const goUniverse = keyboard => openUniverse({ keyboard }, listOr(() => { if (norm(location.pathname) !== '/') location.href = '/galaxy/'; }));
  window.__shellUniverse = { open: goUniverse, phone: () => openPhone(() => window.__shellCli?.open()) };
  // 游標滑到、手指碰到、鍵盤走到就先載
  for (const type of ['pointerover', 'pointerdown', 'focusin']) document.addEventListener(type, e => { if (door(e)) loadUniverse().then(() => window.__universe.warm(), () => {}); }, { passive: true });
  // 用鍵盤按的 (打開以後焦點要進選單): Firefox 在連結上按 Enter 的 detail 是 1, 所以也看有沒有真的按下去過
  let pressed = false;
  document.addEventListener('pointerdown', () => { pressed = true; }, { capture: true, passive: true });
  document.addEventListener('keydown', () => { pressed = false; }, true);
  document.addEventListener('click', e => {
    const n = door(e);
    if (!n || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const keyboard = !e.detail || !pressed;
    if (!keyboard) n.blur();   // 滑鼠、手指點的不留焦點: 不然之後碰到任何一個鍵, 焦點的線就跑出來
    openUniverse({ group: n.closest('.sh-grp') ? n.textContent.trim() : '', keyboard }, n.matches('a')
      ? listOr(() => { if (norm(location.pathname) !== '/') location.href = n.href; })
      : () => { root.classList.add('universe-off'); n.click(); });   // 清單出不出現在 site-shell.css
  }, true);
  addEventListener('online', () => { if (!document.querySelector('.sh-nav.open')) root.classList.remove('universe-off'); });   // 正在看清單的不收
  // 舊網址 /galaxy/ 轉到 /?universe: 網址先還原, 再打開選單
  {
    const u = new URL(location.href);
    if (u.searchParams.has('universe')) {
      u.searchParams.delete('universe'); history.replaceState(history.state, '', u);
      addEventListener('DOMContentLoaded', () => openUniverse({}, () => {}));
    }
  }

  /* ---------- N247i (觸控裝置的指令列按鈕) ---------- */
  // 12×16 的小折疊機, 像素畫成 SVG
  const PHONE_ICON = '<svg class="sh-cli-phone" viewBox="0 0 12 16" width="12" height="16" shape-rendering="crispEdges" aria-hidden="true">'
    + '<rect x="1" y="0" width="10" height="16" fill="#3b335f"/><rect x="2" y="1" width="8" height="14" fill="#c9c3e6"/>'
    + '<rect x="3" y="2" width="6" height="5" fill="#0b1022"/><rect x="4" y="3" width="2" height="1" fill="#e8c94a"/>'
    + '<rect x="2" y="8" width="8" height="1" fill="#3b335f"/>'
    + '<rect x="3" y="10" width="2" height="1" fill="#3b335f"/><rect x="7" y="10" width="2" height="1" fill="#3b335f"/>'
    + '<rect x="3" y="12" width="2" height="1" fill="#3b335f"/><rect x="7" y="12" width="2" height="1" fill="#3b335f"/></svg>';
  const loadPhone = lazy('/css/n247i.css', ['/js/n247i.js'], () => window.N247i);

  // 手機還在載的時候 (最多等 8 秒) 再按不要再排一次: 不然載好時一次開出兩支疊在一起
  let phoneBusy = false;
  function openPhone(orElse) {
    if (phoneBusy) return;
    phoneBusy = true;
    loadPhone().then(() => window.N247i.overlay()).catch(orElse).finally(() => { phoneBusy = false; });
  }
  // 觸控裝置的選單: 「遊樂」最後多一行 N247i (左下的按鈕往下捲時會收起來, 從這裡隨時打得開)
  function addPhoneItem(nav, before) {
    const menu = matchMedia('(pointer: coarse)').matches && nav.querySelector('a[href="/gacha/"]')?.parentElement;
    if (!menu) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'sh-n2'; b.textContent = 'N247i';
    b.addEventListener('click', () => { before(); openPhone(() => window.__shellCli?.open()); });
    menu.append(b);
  }

  /* ---------- 指令列 ---------- */
  function buildCli(idx) {
    if (document.querySelector('.sh-cli')) return;
    const box = document.createElement('div');
    box.className = 'sh-cli';
    box.setAttribute('role', 'search');   // 指令列就是全站搜尋: 給它一個 search 區塊
    box.setAttribute('aria-label', '指令列');
    // 觸控裝置沒有實體鍵盤, 指令列按鈕換成像素ガラケー N247i (打開直接是 MENU, 左鍵「検索」再回到指令列)
    const coarse = matchMedia('(pointer: coarse)').matches;
    // aria-label 要把畫面上看得到的字原樣包進去 (用語音控制的人是照著畫面念的, WCAG 2.5.3), 用途補在後面。
    // span 之間的空白在 flex 裡不佔位置, 只是讓念出來的字跟 label 對得上
    const pillHTML = coarse
      ? `<button type="button" class="sh-cli-pill sh-cli-pill--phone" aria-label="N247i MENU (打開選單)">${PHONE_ICON}<span>N247i</span> <span class="hint">MENU</span></button>`
      : `<button type="button" class="sh-cli-pill" aria-label="guest@nishina > 按 / 搜歌名、歌詞、跳頁 (打開指令列)"><span class="k" aria-hidden="true">/</span><span>guest@nishina</span> <span class="gt">&gt;</span> <span class="hint">按 / 搜歌名、歌詞、跳頁</span></button>`;
    // 輸入框是 combobox: 下面的結果是它的 listbox, 方向鍵選到哪一個由 aria-activedescendant 告訴讀螢幕
    box.innerHTML = `${pillHTML}
      <div class="sh-cli-panel"><div class="sh-wrap"><div class="sh-cli-out" id="sh-cli-out" role="listbox" aria-label="搜尋結果"></div>
      <label class="sh-cli-line"><span class="u">guest@nishina</span><span class="gt">&gt;</span><input type="text" role="combobox" aria-expanded="false" aria-controls="sh-cli-out" aria-autocomplete="list" autocomplete="off" spellcheck="false" placeholder="/help" aria-label="指令列"><span class="sh-cli-keys" aria-hidden="true"><kbd>↑↓</kbd> 選 <kbd>↵</kbd> 開</span><button class="esc sh-x" type="button" aria-label="關閉">esc</button></label></div></div>`;
    document.body.append(box);
    const pill = box.querySelector('.sh-cli-pill'), out = box.querySelector('.sh-cli-out'), input = box.querySelector('input');
    let hits = [], sel = 0, back = null;
    const signal = fresh('cli');
    // 觸控裝置: N247i 鈕浮在內文上面。往下捲 (在讀) 的時候退到畫面外, 往上捲再回來; 焦點在它身上、指令列開著的時候不退 (樣式那邊擋)
    if (coarse) {
      const top = () => Math.min(Math.max(0, scrollY), Math.max(0, document.documentElement.scrollHeight - innerHeight));   // 夾住 iOS 的回彈
      let last = top(), turn = last;
      // 停在頁首會蓋到字或按鈕的話, 在頁首就不出來; 往下捲再往上捲照樣會出現。
      // 看的是按鈕那一塊底下有什麼: 每 8px 取一點, 小到一個字的連結也不會從兩點中間漏掉
      const covers = () => {
        const r = box.getBoundingClientRect(), rg = document.createRange(), seen = new Set();
        if (!r.width) return false;   // 這一頁不放按鈕
        const over = q => q.right > r.left && q.left < r.right && q.bottom > r.top && q.top < r.bottom;
        const nx = Math.ceil(r.width / 8), ny = Math.ceil(r.height / 8);
        for (let a = 0; a <= nx; a++) for (let b = 0; b <= ny; b++)
          for (const el of document.elementsFromPoint(r.left + 1 + (r.width - 2) * a / nx, r.top + 1 + (r.height - 2) * b / ny)) {
            if (seen.has(el) || box.contains(el)) continue;
            seen.add(el);
            if (el.matches('a, button, input, select, summary, label, [role=button]')) return true;
            for (const n of el.childNodes) if (n.nodeType === 3 && n.nodeValue.trim()) { rg.selectNodeContents(n); if ([...rg.getClientRects()].some(over)) return true; }
          }
        return false;
      };
      const rest = () => {
        // 指令列、手機、說明開著的時候, 按鈕底下的不是這一頁的內容, 先不看
        if (!box.isConnected || top() >= 8 || box.classList.contains('open') || document.querySelector(':modal')) return;
        if (covers()) box.dataset.away = ''; else delete box.dataset.away;
      };
      requestAnimationFrame(rest);
      addEventListener('load', rest, { signal });
      addEventListener('resize', rest, { signal });
      document.fonts?.ready.then(rest);
      document.addEventListener('animationend', e => { if (e.target.classList?.contains('fade-in')) rest(); }, { signal });   // 內容淡入時會往上移 20px, 停下來再看一次
      // 頁面的高度變了 (資料載好、分頁切換、收合展開), 底下的東西就不一樣了。body 有最小高度, 短的頁面裡面變了它不一定跟著變, 所以每一塊都看;
      // 按鈕自己這塊也在裡面: 指令列關起來的時候會重看一次
      const ro = new ResizeObserver(rest);
      for (const el of [document.body, ...document.body.children]) ro.observe(el);
      signal.addEventListener('abort', () => ro.disconnect());
      addEventListener('scroll', () => {
        const y = top(), dir = Math.sign(y - last);
        if (dir && dir !== Math.sign(last - turn)) turn = last;   // 換方向: 從這裡重新算捲了多遠
        if (y < 8) rest();
        else if (y - turn > 24) box.dataset.away = '';
        else if (turn - y > 24) delete box.dataset.away;
        last = y;
      }, { passive: true, signal });
    }

    const items = [...allItems(idx).flatMap(it => [it, ...(it.also || []), ...(it.sub || [])]), idx.universe];
    // 頁面指令就是整段路徑 (/live、/live/full 各一個); 同一個路徑只留第一個
    const seen = new Set();
    const cmds = [
      ...items.map(it => ({ k: norm(it.href), t: it.name, href: it.href })).filter(c => !seen.has(c.k) && seen.add(c.k)),
      { k: '/random', t: '隨機一首歌', run: () => { const s = idx.songs[Math.random() * idx.songs.length | 0]; location.href = '/translations/' + s.id; } },
      { k: '/home', t: '首頁', href: '/' },
      { k: '/top', t: '回到頁首', run: () => { close(); scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' }); } },
      { k: '/help', t: '列出所有指令', run: () => { input.value = '/'; render(); } },
      { k: '/keys', t: '鍵盤快捷鍵 (也可以直接按 ?)', run: () => { close(); window.__shellHelp?.open(); } },
    ];
    const search = q => {
      if (q.startsWith('/')) {
        const hit = cmds.filter(c => c.k.startsWith(q.toLowerCase()));
        if (hit.length || q === '/') return hit;
        q = q.slice(1);   // 「/わをん」沒有對應指令 → 當歌名搜
      }
      const w = q.toLowerCase();
      const songs = idx.songs.filter(s => s.title.toLowerCase().includes(w) || s.id.includes(w))
        .slice(0, 8).map(s => ({ k: s.title, t: s.album, href: '/translations/' + s.id, ja: true }));
      const pages = items.filter(it => it.name.toLowerCase().includes(w)).map(it => ({ k: it.name, t: '頁面', href: it.href }));
      // 歌詞全文: 歌名之後列「唱到它的句子」(第一次搜的時候去抓索引, 抓到再重畫一次)
      if (!LYR) loadLyrics().then(d => { if (d && box.classList.contains('open')) render(); });
      const lyr = lyricHits(q);
      // 在翻譯頁搜, 歌排最前面; 其他頁照原本: 頁面 → 歌 → 歌詞
      const here = norm(location.pathname);
      if (here.startsWith('/translations')) return [...songs, ...lyr, ...pages];
      return [...pages, ...songs, ...lyr];
    };
    function render() {
      const q = input.value.trim();
      if (!q) { out.replaceChildren(); hits = []; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); return; }
      hits = search(q);
      sel = Math.min(sel, Math.max(0, hits.length - 1));
      out.innerHTML = hits.length
        ? hits.map((h, i) => `<a href="${h.href || '#'}" id="sh-cli-o${i}" data-i="${i}" role="option" aria-selected="${i === sel}" class="${[i === sel ? 'sel' : '', h.lyric ? 'lyr' : ''].join(' ').trim()}"><span${h.ja ? ' lang="ja"' : ''}>${h.html ?? esc(h.k)}</span><span>${h.lyric ? '♪ ' : ''}${esc(h.t)}</span></a>`).join('')
        : `<div class="none" role="status">command not found: ${esc(q)}　試試 /help</div>`;
      input.setAttribute('aria-expanded', String(hits.length > 0));
      if (hits.length) input.setAttribute('aria-activedescendant', 'sh-cli-o' + sel); else input.removeAttribute('aria-activedescendant');
      out.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
    }
    const go = h => { if (!h) return; if (h.run) h.run(); else if (h.href === idx.universe.href) goUniverse(true); else location.href = h.href; };
    function open(seed = '') {
      // 關掉的時候焦點回到打開前的地方 (膠囊按鈕、或按 / 之前停的那個)
      if (!box.classList.contains('open')) back = document.activeElement !== document.body ? document.activeElement : null;
      box.classList.add('open');
      input.value = seed;
      sel = 0;
      render();
      input.focus();
    }
    function close(restore = true) {
      if (!box.classList.contains('open')) return;
      box.classList.remove('open'); input.value = ''; render(); input.blur();
      if (restore && back?.isConnected) back.focus({ preventScroll: true });
      back = null;
    }
    const tap = () => coarse ? openPhone(() => open()) : open();
    pill.addEventListener('click', tap);
    box.querySelector('.esc').addEventListener('click', () => close());
    input.addEventListener('input', () => { sel = 0; render(); });
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (hits.length) { sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length; render(); }
      } else if (e.key === 'Enter') { e.preventDefault(); go(hits[sel]); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    });
    out.addEventListener('click', e => {
      const a = e.target.closest('a[data-i]');
      const h = a && hits[+a.dataset.i];
      if (h && h.run) { e.preventDefault(); h.run(); }
    });
    // 點外面關掉: 焦點留在點下去的地方, 不拉回去
    document.addEventListener('pointerdown', e => { if (!box.contains(e.target)) close(false); }, { signal });
    document.addEventListener('universe:open', () => close(), { signal });
    window.__shellCli = { open };
  }

  /* ---------- 快捷鍵說明 (按 ?) ---------- */
  // 跳頁那幾組直接從選單來 (跟頁首同一份); 這一頁自己標出來。用 <dialog>: Esc 關、焦點留在裡面都是瀏覽器做的
  function buildHelp(idx) {
    if (document.querySelector('.sh-help')) return;
    const here = norm(location.pathname);
    const k = s => `<kbd>${esc(s)}</kbd>`;
    const row = (keys, what) => `<div class="row"><dt>${keys}</dt><dd>${what}</dd></div>`;
    const groups = idx.groups.map(g => `<section><h2>${esc(g.name)}</h2><dl>${g.items.map(it =>
      row(k(it.key), esc(it.name) + (norm(it.href) === here ? ' <i>這頁</i>' : ''))).join('')}</dl></section>`).join('');
    // 這一頁自己的鍵 (例如翻譯頁的 B / R / H), 頁面放在 window.__shellPageKeys, 打開的時候才讀
    const pageKeys = () => { const pk = window.__shellPageKeys; return pk ? `<section class="pg"><h2>${esc(pk.name)}</h2><dl>${pk.rows.map(([key, what]) => row(k(key), esc(what))).join('')}</dl></section>` : ''; };
    const d = document.createElement('dialog');
    d.className = 'sh-help';
    d.setAttribute('aria-label', '鍵盤快捷鍵');
    d.innerHTML = `<div class="sh-help-hd"><span><span class="u">guest@nishina</span>:<span class="pa">~</span> $ man keys</span>
        <button type="button" class="x sh-x" aria-label="關閉">esc</button></div>
      <div class="sh-help-grid">${groups}<!--page-->
        <section><h2>指令列</h2><dl>${row(k('/'), '打開, 搜歌名、跳頁')}${row(k('↑') + k('↓'), '選')}${row(k('Enter'), '前往')}${row(k('Esc'), '關掉')}</dl></section>
        <section><h2>其他</h2><dl>${row(k(idx.universe.key), esc(idx.universe.name))}${row(k('?'), '這份說明')}${row(k('Esc'), '關掉跳出來的東西')}</dl></section>
      </div>
      <p class="sh-help-ft">在輸入框裡打字、或按著 ⌘ / Ctrl 的時候不會觸發</p>`;
    document.body.append(d);
    d.querySelector('.x').addEventListener('click', () => d.close());
    d.addEventListener('click', e => { if (e.target === d) d.close(); });   // 點旁邊的暗處關掉
    const grid = d.querySelector('.sh-help-grid'), base = grid.innerHTML;
    // 按鍵框裡的字是置中的: 框比字多出來的寬度是奇數 (7px 寬的字放進 8px) 就落在 .5px 上, 像素字會糊 → 那幾顆改靠左, 偏半格看不出來。
    // 按鍵框左右的 padding 加起來是偶數, 所以直接看 clientWidth 減字寬。像素字到了才量得準, 晚到的話到了再量一次
    const crisp = () => { const r = document.createRange(); for (const kb of d.querySelectorAll('kbd')) { r.selectNodeContents(kb); kb.style.justifyItems = Math.round(kb.clientWidth - r.getBoundingClientRect().width) % 2 ? 'start' : ''; } };
    window.__shellHelp = { open: () => { if (d.open) return; grid.innerHTML = base.replace('<!--page-->', pageKeys()); d.showModal(); crisp(); document.fonts.ready.then(crisp); } };
  }

  // 單鍵: / 開指令列, 字母換頁。輸入中 / 修飾鍵 / 有對話框 (LiveStage、目錄抽屜、N247i) 開著時不動
  function wireKeys(idx) {
    const byKey = Object.fromEntries(allItems(idx).map(it => [it.key.toLowerCase(), it.href]));
    addEventListener('keydown', e => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      const t = e.target;
      if (t.isContentEditable || (t.closest && t.closest('input, textarea, select'))) return;
      if (window.__shellNoKeys || document.querySelector('dialog:modal')) return;   // 嵌在 N247i 電視裡的完整 Live 不吃站上的快捷鍵
      if (e.key === '/') { e.preventDefault(); window.__shellCli?.open(); return; }
      if (e.key === '?') { e.preventDefault(); window.__shellHelp?.open(); return; }
      if (!e.shiftKey && !e.repeat && e.key.toLowerCase() === idx.universe.key.toLowerCase()) { e.preventDefault(); goUniverse(true); return; }
      const href = !e.shiftKey && byKey[e.key.toLowerCase()];
      if (href && norm(href) !== norm(location.pathname)) location.href = href;
    });
  }

  /* ---------- 頁首和兩個角落的收放 (樣式在 site-shell.css) ----------
     頁首那排字平常收著, 游標移到最上面、鍵盤走到、往上捲、宇宙選單打開才出現 (<html> 的 hd-on)。
     內容會從角落底下經過的頁, 往下捲角落也收起來, 往上捲一點就回來 (hd-away); 不會經過的一直放著 (hd-stay) */
  // 不算內容的: 外殼、地面、停在頁首底下跟著一起動的那幾條
  const NOT_CONTENT = '.sh-corner,.sh-hd,.sh-hero-bg,.sh-cli,.sh-skip,.gd-scene,.gd-front,.gd-spot,.lid,.toc-btn,.wv-stick,#gd-hand,.astro-route-announcer,dialog,script,style,noscript';
  const SOLID = 'a,button,input,select,textarea,summary,img,video,iframe,canvas,svg,[role=button]';
  // 這一頁在這個寬度, 看得到的字、圖、按鈕、有框或有底的塊有沒有伸進兩個角落那兩欄。整條滿版的底不算
  function under(home, uni) {
    const root = document.documentElement, V = innerWidth, L = home.offsetLeft + home.offsetWidth - 8, R = uni.offsetLeft + 8;
    const end = root.scrollHeight - innerHeight + 56;   // 再下面的捲不到角落那裡
    const out = (a, b) => b > a && (a < L || b > R);
    if (end < 96) return false;
    for (const e of document.body.querySelectorAll('*')) {
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height || !out(r.left, r.right) || r.right <= 0 || r.left >= V || r.top + scrollY > end) continue;
      const words = [...e.childNodes].filter(n => n.nodeType === 3 && n.data.trim()), full = r.width >= V - 2;
      if (full && !words.length || e.closest(NOT_CONTENT)) continue;
      const s = getComputedStyle(e), boxed = e.matches(SOLID) || parseFloat(s.borderLeftWidth) + parseFloat(s.borderRightWidth) > 0 || s.boxShadow !== 'none' || s.backgroundImage !== 'none' || !/, 0\)$|^transparent$/.test(s.backgroundColor);
      const spans = boxed && !full ? [[r.left, r.right]] : [];
      for (const n of words) { const g = document.createRange(); g.selectNodeContents(n); for (const q of g.getClientRects()) if (q.width > 1) spans.push([q.left, q.right]); }
      if (!spans.some(q => out(...q))) continue;
      // 被外層裁掉的、釘在畫面上的、看不見的不算
      let lo = 0, hi = V, seen = s.visibility !== 'hidden';
      for (let x = e; seen && x && x !== document.body; x = x.parentElement) {
        const c = getComputedStyle(x);
        if (c.position === 'fixed') seen = false;
        else if (x !== e && c.overflowX !== 'visible') { const q = x.getBoundingClientRect(); lo = Math.max(lo, q.left); hi = Math.min(hi, q.right); }
      }
      if (seen && spans.some(([a, b]) => out(Math.max(a, lo), Math.min(b, hi)))) return true;
    }
    return false;
  }
  function wireRoll() {
    const box = document.querySelector('.sh-corner'), hd = document.querySelector('.sh-hd');
    if (!box || !hd || box.dataset.wired) return;
    box.dataset.wired = '1';
    const signal = fresh('roll'), quiet = { passive: true, signal }, root = document.documentElement, [home, uni] = box.children;
    let over = false, up = false, stay = null, y0 = scrollY, t, mt;
    // 角落收起來的時候鍵盤走到角落 (或「目錄」): 整排先出來
    const byKey = () => root.classList.contains('hd-away') && !!document.querySelector('.sh-corner :focus-visible, .toc-btn:focus-visible');
    const show = () => over || up || byKey() || hd.contains(document.activeElement) || root.classList.contains('universe-on');
    const set = ms => { clearTimeout(t); t = setTimeout(() => root.classList.toggle('hd-on', show()), ms); };
    const peek = v => { if (v !== over) { over = v; set(v ? 50 : 380); } };
    document.addEventListener('pointermove', e => { if (e.pointerType !== 'touch') peek(e.clientY < (over ? 72 : 56) || over && hd.contains(e.target)); }, quiet);
    root.addEventListener('mouseleave', () => peek(false), { signal });
    // 平板沒有游標: 點一下最上面, 出來 3 秒
    document.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch' || innerWidth <= 860 || e.clientY >= 56 || box.contains(e.target)) return;
      peek(true); setTimeout(() => peek(false), 3000);
    }, quiet);
    document.addEventListener('focusin', e => { if (hd.contains(e.target) || e.target.closest('.sh-corner, .toc-btn') && byKey()) set(0); }, { signal });
    document.addEventListener('focusout', e => { if (e.target.closest?.('.sh-hd, .sh-corner, .toc-btn')) set(120); }, { signal });
    document.addEventListener('universe:open', () => set(0), { signal });
    document.addEventListener('universe:close', () => set(380), { signal });

    const roll = () => {
      const y = scrollY, d = y - y0;
      if (stay || y < 40 || root.matches('.gd-carry, .gd-show, .gd-fly')) { up = !stay && y >= 40; root.classList.remove('hd-away'); }
      else if (Math.abs(d) < 8) return;
      else { up = d < 0; root.classList.toggle('hd-away', d > 0); }
      y0 = y; set(0);
    };
    addEventListener('scroll', roll, quiet);
    const later = () => { clearTimeout(mt); mt = setTimeout(measure, 160); };
    function measure() {
      if (root.matches('.gd-carry, .gd-show, .gd-fly, .gd-leave, .universe-on')) return later();   // 地面還在動, 停了再量
      const now = !under(home, uni);   // stay 一開始是 null: 第一次量完一定往下走, 停在頁面中間打開的才會收
      if (now === stay) return;
      stay = now; root.classList.toggle('hd-stay', stay);
      if (stay) return roll();
      y0 = scrollY;
      if (y0 >= 40 && !up) { root.classList.add('hd-away'); set(0); }
    }
    addEventListener('resize', later, { signal });
    addEventListener('load', later, { signal });
    addEventListener('pageshow', e => { if (e.persisted) { roll(); set(0); } }, { signal });
    const ro = new ResizeObserver(later);
    ro.observe(document.body);
    signal.addEventListener('abort', () => { ro.disconnect(); clearTimeout(mt); clearTimeout(t); });
    document.fonts?.ready.then(later);
  }

  /* 左上的窗: 地面沉下去, 小窗飛去變成房間的窗 (ground.js; 沒有地面的頁, 碰到那扇窗的時候才載)。載不到、不要動畫的直接去房間 */
  let groundP = null;
  const loadGround = () => window.__ground ? Promise.resolve() : groundP ||= new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = '/js/ground.js'; s.onload = ok; s.onerror = () => { groundP = null; s.remove(); no(); };
    document.head.append(s);
  });
  const homeLink = e => e.target.closest?.('.sh-corner-home');
  for (const type of ['pointerover', 'focusin', 'touchstart']) document.addEventListener(type, e => { if (!still && homeLink(e)) loadGround().catch(() => {}); }, { passive: true });
  document.addEventListener('click', e => {
    const link = homeLink(e);
    if (!link || still || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    Promise.race([loadGround(), new Promise((_, no) => setTimeout(no, 1500))]).then(() => window.__ground.byWindow(link)).catch(() => { location.href = '/'; });
  }, true);
  // 滑鼠、手指點的不留焦點, 之後按鍵盤才不會突然跳出一個框 (鍵盤按的 detail 是 0)
  document.addEventListener('click', e => { if (e.detail) e.target.closest?.('.sh-corner a, .gd-spot')?.blur(); }, true);

  /* ---------- init ---------- */
  async function init() {
    const hero = document.querySelector('[data-sh-hero]');
    let hd = document.querySelector('[data-sh-header]');
    // 靜態頁的頁首是空的, 選單資料抓到才補上。抓不到也還有兩個角落 (回房間、去宇宙)
    wireRoll();
    // 頁首已經在 HTML 裡的頁先綁按鈕, 不等選單資料 (它卡住的時候「選單」不能跟著按不動)
    const hd0 = hd?.children.length ? hd : document.querySelector('.sh-hd');
    if (hd0?.querySelector('.sh-burger')) wireHeader(hd0);
    // 最多等 8 秒就先往下走 (星空照畫); 資料晚到再跑一次把指令列、快捷鍵補上
    const got = await Promise.race([loadIndex(), new Promise(r => setTimeout(r, 8000))]);
    if (got === undefined && !indexLate) {
      indexLate = true;
      loadIndex().then(i => { indexLate = false; if (i) init(); });
    }
    const idx = got || null;
    if (idx && hd && !hd.querySelector('.sh-burger')) {
      hd.innerHTML = headerHTML(idx, currentItem(idx));
    }
    hd = hd || document.querySelector('.sh-hd');
    if (hd) wireHeader(hd);

    const cur = idx && currentItem(idx);
    const pkey = hero?.dataset.planet || cur?.planet;
    const planet = hero?.dataset.palette ? { palette: JSON.parse(hero.dataset.palette), kind: hero.dataset.kind }
      : idx && pkey ? idx.planets[pkey] : null;
    if (planet) document.documentElement.style.setProperty('--sh-accent', planet.palette[0].join(' '));

    // 歌曲頁的歌名有打字機入場, 這時候去讀畫面上的字只讀得到打到一半的 (「plum」讀成「p」): 先用頁面給的完整標題
    const title = (hero?.dataset.title || hero?.querySelector('.sh-title')?.textContent || '').trim();
    const dock = hd?.querySelector('.sh-dock');
    if (dock && title && !dock.textContent) dock.innerHTML = `／ <b>${esc(title)}</b>`;

    if (hero && !hero.dataset.drawn) {
      hero.dataset.drawn = '1';
      const bg = hero.querySelector('.sh-hero-bg');
      if (hero.dataset.cover) mosaic(bg, hero.dataset.cover);
      else starfield(bg, pkey ? pkey.length * 7.3 : 3);
    }
    // 行星不跟星空綁在一起: 靜態頁的配色要靠選單資料, 資料 8 秒後才到的話星空已經畫了, 行星這時候補
    if (hero && planet && !hero.dataset.cover && hero.dataset.orb !== 'off' && !hero.querySelector('.sh-orb')) orb(hero, planet);
    if (idx) { buildCli(idx); buildHelp(idx); }   // ClientRouter 換頁會換掉 body, 指令列、說明要重建 (自己防重複)
    if (idx && !window.__shellKeys) {
      window.__shellKeys = true;
      wireKeys(idx);
    }
  }

  // 加到主畫面 + 斷線時看過的頁還打得開 (規則見 /sw.js); 本機 astro dev 不註冊, 免得改了程式還吃到舊快取
  if ('serviceWorker' in navigator && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname) || window.__swTest) {
    // 第一次來 sw 還沒接手, 這頁用到的都沒存; 接手後再要一次 (走瀏覽器快取) 讓 sw 存起來。
    // 開了「節省數據」的不做; 接手時還在下載的 (還沒有 resource 紀錄) 下載完再補
    const first = !navigator.serviceWorker?.controller && !navigator.connection?.saveData;
    const keep = /^\/(_astro|css|js|fonts|icons)\//;
    const warm = t => {
      const done = new Set();
      const get = n => {
        let u; try { u = new URL(n, location); } catch { return; }
        const p = u.pathname;
        if (u.origin === location.origin && (p === location.pathname || keep.test(p)) && !done.has(p) && done.size < 60) done.add(p), fetch(p).catch(() => {});
      };
      get(location.pathname);
      for (const r of performance.getEntriesByType('resource')) get(r.name);
      try { new PerformanceObserver(l => l.getEntries().forEach(r => r.startTime < t && get(r.name))).observe({ type: 'resource' }); } catch {}
    };
    addEventListener('load', () => {
      const sw = navigator.serviceWorker;
      if (!sw) return;
      if (first) sw.addEventListener('controllerchange', () => { const t = performance.now(); (window.requestIdleCallback || setTimeout)(() => warm(t)); }, { once: true });
      sw.register('/sw.js').catch(() => {});
    });
  }

  // 每頁自己的字型小檔 (build 時 page-fonts.mjs 加的; <style data-page-font> = 粉圓, <style data-page-px> = 像素字):
  // ClientRouter 先換 head 再換 body, 中間舊頁的字對上新頁的小檔 (沒收那些字) 會去抓共用切片 (oh-02 ~30KB) / 全站大檔 (~100KB)。
  // 換頁前把舊頁的宣告塞進新頁 (內容一樣的 <style> ClientRouter 會原地留著), 換完再拿掉。沒有小檔的頁什麼都不做
  const PAGE_FONT = ['data-page-font', 'data-page-px'];
  document.addEventListener('astro:before-swap', e => {
    const head = e.newDocument.head;
    PAGE_FONT.forEach(attr => {
      const mine = head.querySelector('style[' + attr + ']');
      document.querySelectorAll('head style[' + attr + ']').forEach(s => {
        if (mine && mine.textContent === s.textContent) return;   // 兩頁小檔一樣: 本來就會留著
        s.setAttribute('data-page-font-old', '');
        head.insertBefore(s.cloneNode(true), mine);   // 放在新頁的前面 → 兩邊都有的字以新頁為準
      });
    });
  });
  document.addEventListener('astro:after-swap', () => document.querySelectorAll('style[data-page-font-old]').forEach(s => s.remove()));

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  /* ---------- 流量統計 (GoatCounter) ----------
     GC_CODE 是 goatcounter.com 的站台代號, 空著 = 完全不追蹤 (不載入任何東西)。
     填了之後: 每一頁自動記一次瀏覽 (翻譯頁圈內 ClientRouter 換頁也算, 自己換網址的頁用 window.ncaView()); 其他地方用 window.ncaTrack('事件名') 記事件。
     事件名不能用 / 開頭, 也不能帶數值。GoatCounter 同一個人同一個名字 8 小時內只算一次, 要計量就把單位放進名字
     (完整 Live 聽滿第 n 分鐘送 listen-<歌>-<n>, 各分鐘人數加起來就是總分鐘數)。統計面板讀的是 /api/stats (api/stats.js)。
     GoatCounter 不存 IP、不用 cookie; 本機 (localhost)、開了「不要追蹤」的瀏覽器一律不送。count.js 還沒載完前的事件先排隊。 */
  const GC_CODE = 'derekk';   // https://derekk.goatcounter.com (代號本來就會出現在計數網址裡, 不是秘密; 讀統計的 key 只放在 Vercel 環境變數)
  const gcQueue = [];
  // 只記正式網站: 本機、Vercel 的預覽網址 (develop / review 分支, 都是 *.vercel.app) 不記; 以後換成自己的網域也會記
  const gcHost = location.hostname, gcLive = gcHost === 'nca-red.vercel.app' || !/(^|\.)vercel\.app$|^(localhost|127\.0\.0\.1)$/.test(gcHost);
  const gcOff = !GC_CODE || navigator.doNotTrack === '1' || !gcLive;
  window.ncaTrack = (name) => {
    if (gcOff || !name) return;
    if (window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: String(name).replace(/^\/+/, ''), title: String(name), event: true });
    else gcQueue.push(name);
  };
  // 不重新載入就換了網址的 (翻譯頁圈內換頁、完整 Live 和留席互換) 自己記一次瀏覽。count.js 還沒載完就不用: 它載好的時候會記當時的網址
  window.ncaView = () => { if (!gcOff && window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: location.pathname }); };
  if (!gcOff && !window.__gcLoaded) {
    window.__gcLoaded = true;
    const s = document.createElement('script');
    s.async = true; s.src = 'https://gc.zgo.at/count.js';
    s.dataset.goatcounter = `https://${GC_CODE}.goatcounter.com/count`;
    s.onload = () => { for (const n of gcQueue.splice(0)) window.ncaTrack(n); };
    document.head.appendChild(s);
    let first = true;
    document.addEventListener('astro:page-load', () => {          // 第一次 count.js 自己會記; 之後的軟換頁補記
      if (first) { first = false; return; }
      window.ncaView();
    });
  }

  document.addEventListener('astro:page-load', init);
})();
