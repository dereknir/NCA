/* stars.js — 頁首和扭蛋頁天上的星星。site-shell.js 在有星空的頁才載; 扭蛋頁自己寫在 head 裡 */
(() => {
  if (window.__stars) return;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // 一秒醒七次, 像素的閃這樣就夠了。滾出畫面、切到別的分頁就整個停掉, 回來再接著跑; 元素離開 DOM (換頁) 就收工
  function loop(el, step) {
    if (still) return;
    const ac = new AbortController();
    let timer = 0, vis = true;
    const turn = () => {
      clearInterval(timer);
      if (!el.isConnected) { ac.abort(); io.disconnect(); return; }
      if (vis && !document.hidden) timer = setInterval(() => el.isConnected ? step() : turn(), 143);
    };
    const io = new IntersectionObserver(es => { vis = es[0].isIntersecting; turn(); });
    io.observe(el);
    document.addEventListener('visibilitychange', turn, { signal: ac.signal });
  }

  // 星星跟歌詞星圖的是同一套: 白色的核心, 外圈帶一點顏色, 大小分七級。一顆星寫成幾組四個數字: 往右幾格、往下幾格、多亮、多白 (0 到 9),
  // 上下左右和斜的都對稱, 只寫八分之一
  const STARS = '0091 00941020 009910411110 0099107411412020 009910981174205121303010 00991099119820852162223030403130321040205010 009910991199209921862252307431513230331040514130422043105040512052106030611070208010'.split(' ').map(k => k.match(/..../g).map(n => [...n].map(Number)));
  const HUES = [[140, 161, 255], [226, 232, 255], [255, 197, 143], [255, 156, 99]], TILE = 28;
  function star(g, x, y, k, hue, light) {
    for (const [a, b, v, w] of STARS[k]) {
      g.fillStyle = `rgba(${HUES[hue].map(c => Math.round(c + (255 - c) * w / 9))},${(v / 9 * light).toFixed(2)})`;
      for (const at of new Set([[a, b], [b, a]].flatMap(([p, q]) => [[p, q], [-p, q], [p, -q], [-p, -q]]).map(String))) { const [p, q] = at.split(','); g.fillRect(x + +p, y + +q, 1, 1); }
    }
  }
  // 擋在星星前面的: 星球、崖、地面、船。只露出一半的星像缺了一角, 所以碰到它們邊緣的不畫; 整顆在後面的照樣畫著 (地面沉下去的時候看得到)
  const FRONT = '.gd-sky, .gd-body, .gd-land, .gd-hull, .gd-thing, .gd-prop, .gd-open, .gd-fit', shapes = new Map();
  const load = url => { const i = new Image(); shapes.set(url, null); i.src = url; return i.decode().then(() => { shapes.set(url, i); }, () => {}); };
  /** 每一格有沒有擋住。圖還沒到的先當成沒有, 到了叫 again @param {Element[]} front @param {HTMLCanvasElement} c */
  function covered(front, c, cell, again) {
    const m = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }), g = m.getContext('2d', { willReadFrequently: true }), late = [];
    for (const e of front) {
      const url = getComputedStyle(e).backgroundImage.match(/url\("?(.*?)"?\)/)?.[1], im = shapes.get(url);
      if (!url || !e.offsetParent) continue;
      if (!im) { if (im === undefined) late.push(load(url)); continue; }
      let x = 0, y = 0;
      for (let q = e; q && q !== c.offsetParent; q = q.offsetParent) { x += q.offsetLeft; y += q.offsetTop; }
      const w = e.offsetWidth / cell;
      for (const k of innerWidth > 2560 && e.matches('.gd-land') ? [-1, 0, 1] : [0]) {   // 很寬的螢幕, 地面兩邊接著左右相反的同一張 (ground.css)
        g.setTransform(k ? -1 : 1, 0, 0, 1, x / cell + k * w + (k ? w : 0), y / cell); g.drawImage(im, 0, 0, w, e.offsetHeight / cell);
      }
    }
    if (late.length) Promise.all(late).then(again);
    return g.getImageData(0, 0, c.width, c.height).data;
  }

  // 視窗拖到另一種倍率的螢幕: 大小可能沒變, 格子還是要照新的螢幕點重算。別的程式 (星圖、扭蛋機) 聽 resize 就好
  const skies = new Map();
  (function watch() {
    matchMedia(`(resolution:${devicePixelRatio}dppx)`).addEventListener('change', () => { watch(); for (const [c, again] of [...skies]) if (c.isConnected) again(); else skies.delete(c); dispatchEvent(new Event('resize')); }, { once: true });
  })();

  /**
   * 在 w × h (px) 的畫布上撒星星。blocked 是不放的地方 [左, 上, 右, 下], 星星連光暈都不碰到; box 是風景放在哪裡面。大小變了就再叫一次
   * 一格跟星圖一樣大: 電腦是 2 px 以內最大的整數個螢幕點, 手機 1 px。位置跟著固定的方格走: 視窗拉寬只是多露出幾顆, 原來的不動
   */
  function sprinkle(c, w, h, seed, blocked, box) {
    const dp = devicePixelRatio || 1, cell = innerWidth > 860 && innerHeight > 500 ? Math.max(1, Math.floor(2 * dp)) / dp : 1, W = Math.floor(w / cell), H = Math.floor(h / cell), list = [];
    c.width = W; c.height = H; c.style.width = `${W * cell}px`; c.style.height = `${H * cell}px`;
    const g = c.getContext('2d'), mine = c.turn = (c.turn || 0) + 1, solid = covered([...box.querySelectorAll(FRONT)], c, cell, () => { if (c.isConnected && c.turn === mine) sprinkle(c, w, h, seed, blocked, box); });
    const cut = (x, y, far) => {
      let hit = 0, all = 0;
      for (let b = Math.max(0, y - far); b <= Math.min(H - 1, y + far); b++) for (let a = Math.max(0, x - far); a <= Math.min(W - 1, x + far); a++) { all++; hit += solid[(b * W + a) * 4 + 3] > 9; }
      return hit && hit < all;
    };
    for (let v = 0; v * TILE < H; v++) for (let u = 0; u * TILE < W; u++) {
      let s = (u * 7919 + v * 104729 + Math.round(seed * 10) * 1299709) % 2147483646 + 1;
      const r = () => (s = s * 16807 % 2147483647) / 2147483647; r(); r();
      if (r() > .27) continue;
      const x = u * TILE + (r() * TILE | 0), y = v * TILE + (r() * TILE | 0), size = r(), k = [.5, .76, .9, .965, .99, .997].filter(t => size > t).length, tone = r(), far = [0, 1, 1, 2, 3, 5, 8][k];
      const [l, t, e, b] = [x - far, y - far, x + far + 1, y + far + 1].map(n => n * cell);
      if (l < 0 || t < 0 || e > W * cell || b > H * cell || blocked.some(q => l < q[2] && e > q[0] && t < q[3] && b > q[1]) || cut(x, y, far + 1)) continue;
      const one = { x, y, k, far, hue: [.55, .8, .93].filter(t => tone > t).length, light: k ? .75 + .25 * r() : .35 + .5 * r() };
      list.push(one); star(g, x, y, k, one.hue, one.light);
    }
    skies.set(c, () => sprinkle(c, w, h, seed, blocked, box));
    const first = !c.stars;
    c.stars = { list, lit: [] };
    if (first) twinkle(c, g);
  }

  // 閃: 一次一兩顆, 暗下去是換小一號再換回來。只重畫那一小塊, 其他的畫一次就好
  function twinkle(c, g) {
    let turn = 0;
    loop(c, () => {
      const { list, lit } = c.stars, p = list[turn * 31 % list.length], alone = q => q === p || Math.abs(q.x - p.x) > q.far + p.far || Math.abs(q.y - p.y) > q.far + p.far;
      if (!(turn++ % 9) && p && p.k && p.k < 5 && list.every(alone)) lit.push({ p, n: 0 });
      c.stars.lit = lit.filter(l => {
        const { p } = l, less = [1, 1, 2, 2, 1, 1, 0][l.n++];
        g.clearRect(p.x - p.far, p.y - p.far, 2 * p.far + 1, 2 * p.far + 1); star(g, p.x, p.y, Math.max(0, p.k - less), p.hue, p.light * (less > p.k ? .5 : 1));
        return less;
      });
    });
  }

  function starfield(bg, seed) {
    const c = document.createElement('canvas'), hero = bg.parentElement;
    bg.append(c);
    let was = '';
    // 不跟字疊在一起: 一樣亮, 疊上去像多出來的標點 (「1,025」的 0 上多一點)。緊跟在一行字左右的也不放: 標題後面多一顆, 讀起來像句點。
    // 量標題區裡每一段字、每顆按鈕實際佔的範圍; 字型到了、標題區大小變了再量一次
    const lay = () => {
      const b = bg.getBoundingClientRect(), boxes = [], rg = document.createRange();
      if (!b.width || !b.height) return;
      const add = (q, side = 0) => { if (q.width && q.height) boxes.push([q.left - side - b.left - 2, q.top - b.top - 2, q.right + side - b.left + 2, q.bottom - b.top + 2].map(Math.round)); };
      const inner = hero.querySelector('.sh-hero-inner') || hero;
      const tw = document.createTreeWalker(inner, NodeFilter.SHOW_TEXT);
      for (let n; (n = tw.nextNode());) {
        if (!n.nodeValue.trim()) continue;
        rg.selectNodeContents(n);
        for (const q of rg.getClientRects()) add(q, 28);
      }
      inner.querySelectorAll('.sh-btn, .sh-chip, .sh-tag, .sh-cover, .lr, button, input, select, img').forEach(el => add(el.getBoundingClientRect()));
      // 左上的窗和「西窗」、右上的圖示周圍也不放。它們釘在畫面上 (往下捲還會收上去), 用排版的位置算: 捲到最上面的時候會在哪裡
      document.querySelectorAll('.sh-corner > a').forEach(a => { const x = a.offsetLeft, y = a.offsetTop - scrollY; add({ left: x, right: x + a.offsetWidth, top: y, bottom: y + a.offsetHeight, width: a.offsetWidth, height: a.offsetHeight }); });
      // 有整片天色的頁 (火星、金星、地球), 那張圖蓋在星星上面: 壓在它上緣的會只剩半顆, 從上緣往下都不放
      const air = bg.querySelector('.gd-air');
      if (air) boxes.push([0, air.offsetTop, b.width, b.height].map(Math.round));
      const key = [b.width, b.height, devicePixelRatio, ...boxes].join();
      if (key === was) return;
      was = key; sprinkle(c, b.width, b.height, seed, boxes, hero);
    };
    lay();
    document.fonts?.ready.then(() => c.isConnected && lay());
    if ('ResizeObserver' in window) new ResizeObserver(() => c.isConnected && lay()).observe(hero);
  }

  window.__stars = { hero: starfield, fill: sprinkle };
})();
