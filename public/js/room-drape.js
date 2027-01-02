/* room-drape.js — 把房間的窗簾拉上、拉開 (點了窗簾、或有一幕要演的時候才載)
 *
 * 平常看到的窗簾是畫在房間圖上的。要動的時候才有一張 canvas 蓋在房間圖上面, 一格跟圖的一格一樣大 (488×290 格, 從房間的 (118, 5) 起, 一個單位兩格)。
 * 左右各一片, 外側那邊不動。一片十二道褶: 收著的時候看得到六道, 另外六道夾在中間 (寬度是 0), 拉上的時候一道一道從靠窗的那邊攤開。
 * 每一格都重新算在哪道褶的哪裡, 不是把圖拉寬。布的顏色是房間圖上同一塊布的色階, 深淺照褶的剖面挑。
 * 手拉的是上面的環, 下襬晚 LAG 秒才到; 到了就停, 不晃。
 * 小圖多到放不下的時候, 桿子上的環夾著夾子帶小圖走 (clips): 另外一張只有桿子那一條的 canvas, 換顏色不用重算整片布。
 * 電腦和檯燈在窗簾前面: FRONT 是它們的輪廓, 那幾格不畫。
 */
(() => {
  const W = 488, H = 290, OX = 118, OY = 5, N = 12, LAG = .06, END = { L: 243, R: 237 };   // END: 拉上的時候兩片各到哪裡 (單位); 右邊那片疊在前面
  // 同一塊布從暗到亮 (每階差 .05, 從 .10 起): 白天和夜裡一樣, 薄明 h、傍晚 k 各一條
  const ROW = {
    d: '0d0b1a110f231913291b16301e1833201b36221e3d2520402823432b264630274d30274d332a51332a51362d5438305c38305c3b335f3b335f3e36623e366240396a40396a40396a433c6e433c6e463f71463f71463f714c40794c4079',
    h: '0e0b1f13102719152f1c1734211c3d241f412721462721462a244a2d264f302953332c58332c58362e5d362e5d3931623c34673c34673f376b3f376b423970423970453c75453c75453c75483f7a483f7a4b427f4b427f4b427f4f4585',
    k: '0f0c1e14102619152f1c18331f1a37221d3b251f402722442a25492d274d2d274d302a52332d56332d56362f5b362f5b3932603d35653d3565403869403869403869433a6e433a6e463d73463d734940784940784940784c437d4c437d',
  };
  ROW.n = ROW.d;
  // 夾子: 看得到的那一段 (亮、暗面)、其他的 (亮、暗面)、正在掛的那張 (黃框的黃 --gold、暗面)
  const CLIP = { d: ['f6f2ff', 'cfc9ed', '8f88b4', '6f6994', 'e8c94a', 'b08c2c'], h: ['ddd6f8', 'aca4d4', '7d77a2', '625c86', 'd9b944', 'a3832a'], k: ['d2ccfa', '9c95d0', '726c98', '59537e', 'd0b043', '9a7c2a'], n: ['cbc5f8', '938cc8', '6b6591', '534d78', 'c9a93c', '927526'] }, CH = 18;
  const FRONT = 'data:image/webp;base64,UklGRsIAAABXRUJQVlA4TLUAAAAvlcEOEAoIbhs5kvb/356A2QlVtRdNIKL/E5CGv8qZGVTQCVDU9ilr75S2cYrbNfXtmRI3TJG7pdCtUuo+KXeTFLxFSt6hVCwdVvIGKXp7lP3ff79YOPB/Ew4eP4d/S/DGkeMTYXXhrdPmtMPmxJPm1IMGyWlMGSRbOYEZgySxTD4EkCUkiVPOFyQJZOmkwwVZQj4GkCSQdacdLMgSsu7EYwVJAtkeP8gSsu3UI7VMEshOJ58oAA==';
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
  const bell = (x, m, s) => Math.exp(-(((x - m) / s) ** 2));

  /* ---------- 布 ---------- */
  // 收著的六道褶 (跟房間圖上的一樣): 下襬的邊界、每道鼓多高。拉上之後每一道下襬佔幾份、最鼓的地方在哪、鼓多高
  const PANEL = {
    L: { foot: [127.4, 133.4, 135.8, 142.6, 144.8, 149.6, 152.4], bulge: [1, .42, 1.12, .5, .92, .72], sway: 0,
      part: [1.12, .78, 1.2, .9, .84, 1.22, .8, 1.16, .96, .76, 1.2, 1.06], peak: [.5, .6, .46, .56, .62, .48, .58, .5, .44, .6, .52, .56], rise: [.95, .62, 1, .74, .7, 1, .6, .96, .8, .64, 1, .86] },
    R: { foot: [127.6, 130.2, 136.6, 139, 145.4, 147.8, 152.4], bulge: [.46, 1.06, .44, 1.14, .52, .98], sway: 1.9,
      part: [.82, 1.18, .94, .8, 1.24, .9, 1.14, .78, 1.02, 1.2, .84, 1.14], peak: [.58, .48, .54, .62, .47, .56, .5, .6, .52, .46, .6, .54], rise: [.66, 1, .8, .62, 1, .72, .94, .6, .84, 1, .68, .92] },
  };
  const LU = 96;
  for (const [side, p] of Object.entries(PANEL)) {
    const wide = (side === 'L' ? END.L : 480 - END.R) - 128, sum = p.part.reduce((a, b) => a + b);
    p.w = Array.from({ length: N }, (_, k) => ({ top: [k % 2 ? 0 : 4, wide / N], foot: [k % 2 ? 0 : p.foot[k / 2 + 1] - p.foot[k / 2], wide * p.part[k] / sum] }));
    // 每道褶的剖面 (左到右 LU 點): 收著的深, 拉上的淺而寬; 上面被環捏住的那一段另外一條
    p.look = p.w.map((_, k) => {
      const B = k % 2 ? .42 : p.bulge[k / 2], c = p.peak[k], r = p.rise[k], t = Array.from({ length: 4 }, () => new Float32Array(LU));
      for (let i = 0; i < LU; i++) {
        const u = (i + .5) / LU, q = u < .6 ? ss(-.12, .6, u) : 1 - .82 * ss(.66, 1.04, u);
        t[0][i] = .2 + (.66 + .36 * B) * q ** 1.4;
        t[1][i] = .4 + .46 * bell(u, .5, .17) + .16 * bell(u, .78, .1) - .14 * bell(u, .24, .1);
        const o = u < c ? ss(-.1, c, u) : 1 - .9 * ss(c + .1, 1.03, u);   // 光從窗那邊來: 鼓起來的那一面慢慢亮, 過了頂很快收進下一道的谷
        t[2][i] = .42 + (.33 + .2 * r) * o ** 1.25 - .1 * bell(u, c - .3, .07) * r + .05 * bell(u, c - .2, .06) * r;
        t[3][i] = .56 + .3 * bell(u, .5, .13) + .12 * bell(u, .64, .07) - .16 * bell(u, .38, .06) - .1 * ss(.8, 1, u) - .08 * ss(.16, 0, u);
      }
      return t;
    });
  }
  /** 每一列、每一道褶攤開了多少 (0–1) → 整張布的格子。light: 哪一種光; front: 擋在前面的格子 */
  function weave(E, light, front, out) {
    out.fill(0);
    const row = ROW[light], pal = new Uint32Array(31).map((_, i) => { const v = parseInt(row.slice(i * 6, i * 6 + 6), 16); return 0xff000000 | (v & 255) << 16 | (v >> 8 & 255) << 8 | v >> 16; });
    const dim = light === 'h' || light === 'k', thru = { d: .1, h: .07, k: .03, n: 0 }[light], ed = new Float32Array(N + 1);
    for (const side of 'LR') {
      const p = PANEL[side], left = side === 'L', at = left ? 0 : N;
      for (let y = 6; y < H; y++) {
        const Y = OY + (y + .5) / 2, e = y * 2 * N + at, t = ss(13, 118, Y) * .82 + .18 * ss(90, 144, Y), wob = .35 * Math.sin(Y * .043 + p.sway) * ss(24, 60, Y) * (1 - ss(100, 140, Y));
        let x = mix(128, p.foot[0], t), open = 0; ed[0] = x;
        for (let k = 0; k < N; k++) {
          const w = p.w[k], v = E[e + k]; x += mix(mix(w.top[0], w.foot[0], t), mix(w.top[1], w.foot[1], t), v); open += v / N;
          ed[k + 1] = x + (k < N - 1 ? mix(wob * (1 + .3 * Math.sin(k * 2.1)), 1.1 * Math.sin(Y * .031 + k * 1.7 + p.sway) * ss(20, 70, Y), v) : 0);
        }
        const head = Y < 11.5 ? .94 : Y < 13.5 ? .97 : 1, w0 = ss(12, 30, Y), w1 = ss(12, 54, Y), a = 1 - w0, b = 1 - w1, lead = ed[N], back = thru * open * ss(15, 25, Y) * (1 - ss(117, 129, Y));
        for (let k = 0; k < N; k++) {
          const u0 = ed[k], u1 = ed[k + 1], wide = Math.max(u1 - u0, .001);
          const v = E[e + k], [deep, pinch, soft, gather] = p.look[k];
          // 布頭在兩個環中間垂下來一點; 下襬每道褶的底是圓的
          for (let i = Math.ceil((u0 - OX) * 2 - .5), n = (u1 - OX) * 2 - .5; i < n; i++) {
            const U = OX + (i + .5) / 2, u = (U - u0) / wide, c = clamp(u * LU | 0, 0, LU - 1), px = left ? i : W - 1 - i, cell = y * W + px;
            if (px < 0 || px >= W) continue;
            const sag = U > 154 && Math.abs(u - .5) > .3 ? v * .5 : 0, low = mix(143.3 + 1.3 * Math.sqrt(clamp(1 - ((u - .55) / .62) ** 2)), 144.6 + Math.round(p.rise[k]) * .5 * (Math.abs(u - p.peak[k]) < .34), v);
            if (Y < 8 + sag || Y > low || front[cell]) continue;
            let s = mix(deep[c] * w0 + pinch[c] * a, soft[c] * w1 + gather[c] * b, v) * head;
            // 從環下面斜斜往下拉的細褶, 到一半散掉
            if (v > .2) { const d = (u - .5 - (k % 3 - 1) * .14 * ss(12, 70, Y)) * wide, f = v * ss(13, 20, Y) * (1 - ss(40 + k * 13 % 50, 74 + k * 17 % 46, Y)); if (d > -.5 && d < 0) s *= 1 - .16 * f; else if (d >= 0 && d < .5) s *= 1 + .1 * f; }
            if (Y < 8.5 + sag) s *= 1.3; else if (Y > 11 && Y < 11.5) s *= .74;                                  // 布頭折回來的那一段
            if (Y > low - 5.5) s *= Math.abs(Y - (low - 5.5)) < .26 ? .74 : 1.06; if (Y > low - .5) s *= .66;    // 下襬的折邊
            // 靠窗那一側的布邊: 一道車線、一條亮邊; 右邊那片疊在左邊那片前面
            if (open > .15) { const g = lead - U; if (g < .5) s *= 1.16; else if (g > 2.5 && g < 3) s *= .8; }
            if (dim) s *= mix(.60 + .62 * ss(128, 152, U), .84 + .12 * ss(128, 190, U), open) / 1.174;             // 薄明、傍晚: 離窗越遠越暗
            s += back * ss(149, 157, U) * (1 - .5 * soft[c]);                             // 窗外的光從布後面透過來一點
            out[cell] = pal[clamp(Math.round(s * 20) - 2, 0, 30)];
          }
        }
        // 右邊那片的布邊落在左邊那片上的影子
        if (!left) for (let j = 0; j < 4; j++) { const q = y * W + W - 1 - Math.ceil((lead - OX) * 2 - .5) - j; if (out[q] >>> 24 === 255 && q % W < W / 2 + 12) out[q] = shade(out[q], [.7, .8, .88, .95][j]); }
        // 下襬落在牆上的影子
        if (Y > 143.5 && Y < 149) { const f = [.34, .26, .18, .11, .05][clamp((Y - 144) | 0, 0, 4)] * 255 | 0; for (let i = 18; i < (lead - OX) * 2; i++) { const q = y * W + (left ? i : W - 1 - i); if (!out[q] && !front[q]) out[q] = (f << 24 | 0x24 << 16 | 0x0c << 8 | 0x12) >>> 0; } }
      }
    }
    return out;
  }
  const shade = (c, f) => (0xff000000 | ((c >> 16 & 255) * f) << 16 | ((c >> 8 & 255) * f) << 8 | (c & 255) * f) >>> 0;
  // 第 k 個環掛在哪 (單位): 夾在中間那六道的環, 收著的時候躲在旁邊那個後面; 兩片疊起來的地方, 最裡面那兩個各讓開一點, 整排才勻
  function rings(E) {
    const out = [], y = 8;
    for (const side of 'LR') { const p = PANEL[side], e = y * 2 * N + (side === 'L' ? 0 : N); let x = 128, last = 0; for (let k = 0; k < N; k++) { const v = E[e + k], w = mix(...p.w[k].top, v), c = x + w / 2, r = (k % 2 ? mix(last, c, Math.min(1, v * 2)) : c) - (k === N - 1 ? 1.95 * v : 0); last = c; x += w; out.push(side === 'L' ? r : 480 - r); } }
    return out;
  }

  /* ---------- 拉 ---------- */
  const ease = t => t * t * t * (10 - 15 * t + 6 * t * t);   // 手拉過去再停下來: 起頭和停住都是慢慢的, 不彈
  const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
  /** under: 布蓋在哪個元素上面。look(): 現在是哪一種光、房間用哪張圖 (桿子和環照抄那張圖上的)。fine(): 一格不是整數個點, 放大兩倍畫讓瀏覽器平均縮小 */
  async function create({ under, still, fine, look }) {
    const small = document.createElement('canvas'), g = small.getContext('2d'), canvas = document.createElement('canvas'), E = new Float32Array(H * 2 * N), from = new Float32Array(E.length), front = new Uint8Array(W * H);
    small.width = W; small.height = H; canvas.className = 'rm-cv rm-drape'; canvas.style.cssText = `--x:${OX};--y:${OY};--w:${W / 2};--h:${H / 2}`; canvas.setAttribute('aria-hidden', 'true');
    const px = new ImageData(W, H), cells = new Uint32Array(px.data.buffer); let room, src = '', raf = 0, drawn = 0, end = null, list = null;
    const bare = document.createElement('canvas'), rod = document.createElement('canvas'); bare.width = W; bare.height = CH; rod.className = 'rm-cv rm-clips'; rod.style.cssText = `--x:${OX};--y:${OY};--w:${W / 2};--h:${CH / 2}`; rod.setAttribute('aria-hidden', 'true');
    const [cut] = await Promise.all([load(FRONT), relight()]);
    g.drawImage(cut, 64, 230); g.getImageData(0, 0, W, H).data.forEach((v, i) => { if (i % 4 === 3 && v) front[i >> 2] = 1; });
    async function relight(now) { const u = look().room; if (now && canvas.isConnected) paint(); if (u === src) return; const i = await load(u); if (look().room === u) { room = i; src = u; if (canvas.isConnected) paint(); } }
    function paint() {
      const q = fine() ? 2 : 1, c = canvas.getContext('2d');
      weave(E, look().light, front, cells); g.imageSmoothingEnabled = false; g.putImageData(px, 0, 0);
      copy(g, 320, 11, 52, 5, 256); copy(g, 588, 11, 52, 5, 652);   // 圖上的環先用旁邊的桿子蓋掉, 再掛到新的位置: 環、落在桿子上的影子、勾著布頭的勾子
      const b = bare.getContext('2d'); b.clearRect(0, 0, W, CH); b.drawImage(small, 0, 0);
      for (const r of rings(E)) { const x = Math.round((r - .5) * 2); ring(g, x); copy(g, 259, 17, 1, 3, x); }
      if (list) hang();
      if (canvas.width !== W * q) { canvas.width = W * q; canvas.height = H * q; }
      c.imageSmoothingEnabled = false; c.clearRect(0, 0, W * q, H * q); c.drawImage(small, 0, 0, W * q, H * q); canvas.classList.add('on');
    }
    const copy = (c, x, y, w, h, dx, dy = y) => { const f = room.naturalWidth / 960; c.drawImage(room, x * f, y * f, w * f, h * f, dx - OX * 2, dy - OY * 2, w, h); };
    const ring = (c, x) => { copy(c, 259, 11, 2, 6, x); copy(c, 261, 12, 1, 4, x + 2); };
    // 環下面夾著夾子: 兩格寬的脖子、六格寬的身體, 右半邊是暗面; 指著的往下沉兩格
    const pole = document.createElement('canvas'); pole.width = W; pole.height = CH;
    function hang() {
      const c = pole.getContext('2d'), o = rod.getContext('2d'), q = fine() ? 2 : 1, tone = CLIP[look().light], box = (i, x, y, w, h) => { c.fillStyle = '#' + tone[i]; c.fillRect(x - OX * 2, y - OY * 2, w, h); };
      c.imageSmoothingEnabled = false; c.clearRect(0, 0, W, CH); c.drawImage(bare, 0, 0);
      spots().forEach((r, k) => {
        const x = Math.round((r - .5) * 2), s = list[k], t = { on: 0, here: 4 }[s?.tone] ?? 2, d = s?.low ? 2 : 0;
        ring(c, x); if (!s) return copy(c, 259, 17, 1, 3, x);
        box(t, x, 12, 1, 5 + d); box(t + 1, x + 1, 12, 1, 5 + d); box(t, x - 1, 17 + d, 2, 1); box(t + 1, x + 1, 17 + d, 2, 1); box(t, x - 2, 18 + d, 3, 6); box(t + 1, x + 1, 18 + d, 3, 6); box(t + 1, x - 2, 23 + d, 3, 1);
      });
      if (rod.width !== W * q) { rod.width = W * q; rod.height = CH * q; }
      o.imageSmoothingEnabled = false; o.clearRect(0, 0, W * q, CH * q); o.drawImage(pole, 0, 0, W * q, CH * q); rod.classList.add('on'); if (!rod.isConnected) canvas.after(rod);
    }
    /** 每個環掛在哪 (單位), 由左到右 */
    const spots = () => rings(E).sort((a, b) => a - b);
    /** 由左到右每個夾子的樣子: { tone: 'on' 亮的、'here' 正在掛的那張、其他是暗的, low: 往下沉 }; 那一格是空的就照平常的環。沒給就全部收起來 */
    function clips(l) { list = l; if (l) hang(); else rod.remove(); }
    /** 拉到 to (1 拉上、0 拉開), 花 ms。step(0–1): 同一個步調要跟著動的。拉到一半可以改拉回去, 從現在的樣子接著走 */
    function pull(to, ms, step) {
      cancelAnimationFrame(raf); end?.(false); from.set(E); drawn = 1;
      if (!canvas.isConnected) under.after(canvas);
      const last = ok => { end = null; if (!to) setTimeout(() => { if (!end) drawn = 0; }, 300); E.fill(to); step?.(1); if (to) paint(); else canvas.remove(); ok(true); };
      return new Promise(ok => {
        if (still || !ms) return last(ok);
        const t0 = performance.now(), T = ms / 1000 - LAG; end = ok;
        const go = now => {
          const t = (now - t0) / 1000; step?.(ease(clamp(t / T))); if (t >= ms / 1000) return last(ok);
          for (let y = 0; y < H; y++) {
            const p = ease(clamp((t - LAG * clamp((y - 6) / 276)) / T)) * 1.7;
            for (let k = 0; k < N; k++) { const v = clamp(p - .7 * (N - 1 - k) / (N - 1)), e = y * 2 * N + k; E[e] = mix(from[e], to, v); E[e + N] = mix(from[e + N], to, v); }   // 靠窗的那幾道先動, 一道帶一道
          }
          paint(); raf = requestAnimationFrame(go);
        };
        raf = requestAnimationFrame(go);
      });
    }
    return { canvas, pull, relight, spots, clips, drawn: () => drawn };   // drawn: 拉上了、或還在拉 (剛停下來的那一下也算)
  }

  window.RoomDrape = { W, H, N, weave, rings, FRONT, create };
})();
