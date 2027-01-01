/* tower.js — 右下角的小塔: 一樓站在火箭旁、二樓躺著看星空、頂樓的玻璃罩裡放著正在看的那首歌。人在哪一層, 燈就亮在哪一層 */
/**
 * 會動的全部是進度 (燈多亮、二樓的星出來幾顆、星飛上去多少、指著的那層醒了多少), 往哪邊都走得回去,
 * 所以走到一半改按別層不用等, 也不會跳。塔、牌子、人都是 tower.webp 裡現成的, 縮小的小物在 small.webp。
 */
const W = 48, LADDER = 39, STAND = 29, CHAIR = 10, BESIDE = 19, SEAT = 31;
/** 每一層站的地方 (由下往上)、整座多高、在圖上從哪裡開始。大的和小的 (名字寫在牌子上) 各一份 */
const PLANS = [{ feet: [101, 69, 38], h: 112, from: 0 }, { feet: [127, 82, 38], h: 150, from: 112 }], DECK = 43;   // 二樓的天從第 43 格開始
/** 人的姿勢在圖上第幾格。前面的寬 13, 躺椅上的寬 26 */
const POSES = Object.fromEntries('stand up crouch hop standL upL crouchL hopL climb1 climb2 sit sitdown'.split(' ').map((n, i) => [n, [240 + i * 13, 0, 13]])
  .concat('perch seat lean flat lie peek'.split(' ').map((n, i) => [n, [240 + i * 26, 16, 26]])));
const LYING = 'perch seat lean flat lie'.split(' '), LONG = [.12, .14, .13, .1];   // 坐上躺椅到躺平, 各停多久
/** 二樓的星: x、y、大小 */
const STARS = [[2, 4, 1], [6, 7, 3], [4, 12, 1], [10, 2, 1], [11, 11, 1], [13, 6, 1], [16, 14, 2], [17, 1, 1], [19, 7, 4], [22, 3, 1], [23, 12, 1], [25, 8, 1], [26, 2, 2], [28, 11, 3], [30, 5, 1], [30, 15, 1], [31, 1, 1], [8, 15, 1], [14, 3, 2], [21, 16, 1]];
const DUST = ['', '#39446f', '#7d8ab4', '#dbe3f8', '#ffffff'], GOLD = ['#7a5628', '#ffd46b', '#ffffff'];
/** 小物的顏色, 1 到 8。暗的是還沒有星落上去的 */
const DIM = ['#0d1126', '#10152f', '#141a3a', '#19214a', '#202a5a', '#1a234b', '#1e2853', '#36457f'], LIT = ['#1b2452', '#2a3a7e', '#3f58aa', '#5f7dd0', '#93acf0', '#4761b4', '#7088da', '#a3b8f6'], WOKEN = '#7e95dc';
const FULL = 1.72, BEAT = 3.2, GLINT = .9;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, ease = x => (x = clamp(x, 0, 1), x * x * (3 - 2 * x)), rand = (x, y) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };
const LATE = STARS.map((_, i) => .15 + .9 * rand(i, 3));

// ---------- 人怎麼走: 一段一段 [幾秒, q => 姿勢和位置]。從他現在的地方接著走 ----------
/** 這裡重力小, 走路是一下一下地跳 */
function walk(from, to, y) {
  const n = Math.round(Math.abs(to - from) / 10) || 1;
  return from === to ? [] : [[.19 * n, q => { const u = q * n % 1, fly = u > .15 && u < .85; return { pose: (fly ? 'hop' : 'crouch') + (to < from ? 'L' : ''), x: Math.round(from + (to - from) * q), y: y - (fly ? u > .3 && u < .7 ? 2 : 1 : 0) }; }]];
}
const climb = (from, to) => from === to ? [] : [[.2 + Math.abs(to - from) * .013, q => { const y = Math.round(from + (to - from) * (1 - (1 - q) ** 1.5 * (1 - .2 * q))); return { pose: (y >> 2) % 2 ? 'climb1' : 'climb2', x: LADDER, y, rung: true }; }]];
const hold = (pose, x, y, time) => [time, () => ({ pose, x, y })];
function route(now, to, feet) {
  const at = now.rung ? -1 : feet.reduce((a, y, n) => Math.abs(y - now.y) < Math.abs(feet[a] - now.y) ? n : a, 0), y = feet[to], lain = LYING.indexOf(now.pose), legs = [];
  let x = now.x;
  if (at !== to) {
    if (lain >= 0) { for (let i = lain - 1; i >= 0; i--) legs.push(hold(LYING[i], CHAIR, now.y, LONG[i])); x = BESIDE; }
    if (at >= 0) legs.push(...walk(x, LADDER, feet[at]));
    legs.push(...climb(now.rung ? now.y : feet[at], y)); x = LADDER;
  }
  if (to === 0) legs.push(...walk(x, STAND, y));
  else if (to === 2) legs.push(...walk(x, SEAT, y), hold('crouchL', SEAT, y, .14));
  else { if (at !== to || lain < 0) legs.push(...walk(x, BESIDE, y)); for (let i = at === to && lain >= 0 ? lain : 0; i < 4; i++) legs.push(hold(LYING[i], CHAIR, y, LONG[i] * 1.25)); }
  return legs;
}
const rest = (n, feet) => ({ pose: ['standL', 'lie', 'sit'][n], x: [STAND, CHAIR, SEAT - 1][n], y: feet[n] });

/**
 * @param {HTMLElement} bed 三個按鈕, 照地面、星空、星座排
 * @param {any[]} songs
 */
export async function makeTower(bed, songs) {
  const [tower, sheet] = await Promise.all(['tower', 'small'].map(async n => { const i = new Image(); i.src = `/img/star-map/${n}.webp`; await i.decode(); return i; }));
  const paper = document.createElement('canvas'), g = paper.getContext('2d'), cells = [...bed.querySelectorAll('button')]; paper.setAttribute('aria-hidden', 'true'); bed.prepend(paper);
  const body = document.createElement('canvas'), b = body.getContext('2d', { willReadFrequently: true }); body.width = body.height = 36;
  const lamp = [0, 0, 0], woke = [0, 0, 0];
  let plan = PLANS[0], level = -1, hover = -1, press = -1, deck = 0, flow = 0, turn = 1, legs = [], spent = 0, man = null, shown = -1, want = -1, gold = -1, clock = 0, fig = null, drawn = '', stale = true;
  cells.forEach((e, n) => {
    const on = (types, go) => types.split(' ').forEach(t => e.addEventListener(t, go)), off = () => { if (hover === n) hover = -1; press = -1; };
    on('pointerenter', p => { if (p.pointerType === 'mouse') hover = n; }); on('focus', () => { if (e.matches(':focus-visible')) hover = n; });
    on('pointerdown', () => { press = n; }); on('pointerup pointercancel', () => { press = -1; }); on('pointerleave blur', off);
  });
  const dot = (c, x, y, w = 1, h = 1) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  const cross = (c, x, y, r) => { dot(c, x - r, y, 2 * r + 1); dot(c, x, y - r, 1, 2 * r + 1); };

  /** 縮小的小物: 每一格是哪一階、哪一顆星落下來的時候亮。星太多放不下, 隔開一點挑十二顆 */
  function figure(k) {
    const { box: [x, y, w, h, q, cx, cy], stars: raw } = songs[k].small, stars = [];
    b.clearRect(0, 0, 36, 36); b.drawImage(sheet, k % 11 * 36, Math.floor(k / 11) * 36, w, h, 0, 0, w, h);
    const dots = b.getImageData(0, 0, w, h).data, tone = Uint8Array.from({ length: w * h }, (_, i) => Math.round(dots[i * 4] / 28)), when = new Float32Array(w * h);
    // 星照同樣的比例縮過來, 落在圖外面的靠到最近的一格
    const every = raw.map(([a, c]) => { const X = Math.floor((a + cx + .5) / q), Y = Math.floor((c + cy + .5) / q); let best = [X, Y], least = 1e9; tone.forEach((t, i) => { const d = Math.hypot(i % w - X, Math.floor(i / w) - Y); if (t && d < least) { least = d; best = [i % w, Math.floor(i / w)]; } }); return best; });
    for (const gap of [6, 4.5]) for (const s of every) if (stars.length < 12 && stars.every(t => Math.hypot(t[0] - s[0], t[1] - s[1]) >= gap)) stars.push(s);
    stars.sort((p, q) => every.indexOf(p) - every.indexOf(q));
    for (let i = 0; i < w * h; i++) {
      let d = 1e9, j = 0;
      stars.forEach((s, n) => { const e = Math.hypot(s[0] - i % w, s[1] - Math.floor(i / w)); if (e < d) { d = e; j = n; } });
      when[i] = (j + .6) / stars.length * .82 + Math.min(.18, d * .035);
    }
    return { k, x, y, w, h, tone, when, stars, every };
  }
  function paintBody(fill, near) {
    const key = `${fig.k} ${fill} ${near}`; if (key === drawn) return; drawn = key; b.clearRect(0, 0, 36, 36);
    for (let i = 0; i < fig.tone.length; i++) { const t = fig.tone[i]; if (!t) continue; const hit = fig.when[i] <= fill; b.fillStyle = hit ? LIT[t - 1] : t === 8 && fig.when[i] <= near ? WOKEN : DIM[t - 1]; b.fillRect(i % fig.w, Math.floor(i / fig.w), 1, 1); }
  }

  /** @param {{ level: number, song: number, line: number, small: boolean, still: boolean }} s line 是這首的第幾句, small 是小的那一種 */
  function step(dt, s) {
    if (plan !== PLANS[+s.small] || level < 0) {
      plan = PLANS[+s.small]; paper.width = W; paper.height = plan.h; legs = []; man = null; stale = true;
    }
    if (s.level !== level) { if (man && !s.still) { legs = route(man, s.level, plan.feet); spent = 0; } else man = null; level = s.level; stale = true; }
    if (s.song !== want) { want = s.song; if (shown < 0 || s.still) { shown = want; turn = 1; } stale = true; }
    if (s.line !== gold) { gold = s.line; stale = true; }
    // 一格一格往該去的地方走。都到了就不畫
    const to = (v, goal, up, down) => { const n = s.still ? goal : v < goal ? Math.min(goal, v + dt / up) : Math.max(goal, v - dt / down); if (n !== v) stale = true; return n; };
    for (let n = 0; n < 3; n++) {
      lamp[n] = to(lamp[n], +(n === level), .35, .12);
      const coming = n === level && (n === 2 ? flow < FULL : n === 1 ? deck < 1.05 : lamp[0] < 1);   // 剛按下去的那一層: 醒著等燈和星跟上來
      woke[n] = to(woke[n], +(press === n || hover === n && (n !== level || coming)), .55, .25);
    }
    deck = to(deck, level === 1 ? 1.05 : 0, 1, .6); flow = to(flow, level === 2 ? FULL : 0, 1, .7);
    turn = to(turn, +(shown === want), .45, .45); if (!turn && shown !== want) { shown = want; stale = true; }
    if (legs.length) { stale = true; spent += dt; while (legs.length && spent >= legs[0][0]) { spent -= legs[0][0]; legs.shift(); } }
    man = legs.length ? legs[0][1](spent / legs[0][0]) : rest(level, plan.feet);
    // 停下來以後, 三秒多才有一顆星閃一下
    const was = clock % BEAT < GLINT; clock = stale || s.still ? GLINT : clock + dt; if (clock % BEAT < GLINT !== was && !stale) { draw(true); return; }
    if (stale) { stale = false; draw(false); }
  }

  function draw(idle) {
    if (fig?.k !== shown) fig = figure(shown);
    const beat = Math.floor(clock / BEAT), blink = idle && clock % BEAT < GLINT ? Math.floor(rand(beat, 7) * 97) : -1, [ground, loft] = plan.feet, tall = plan === PLANS[1];
    g.clearRect(0, 0, W, plan.h);
    [[loft + 5, plan.h], [DECK, loft + 5], [0, DECK]].forEach(([y, end], n) => { const h = end - y; g.drawImage(tower, Math.round(4 * lamp[n]) * W, plan.from + y, W, h, 0, y, W, h); });
    if (woke[0]) {   // 指著地面: 火箭的窗亮起來, 天王星的邊由下往上亮
      const y = ground - 11, n = Math.ceil(14 * ease(woke[0])); dot('#8fbcff', 8, y, 2, 2); dot(DUST[3], 8, y);
      g.drawImage(tower, 350, 50 - n, 12, n, 16, ground - 1 - n, 12, n);
    }
    const spot = ([x, y]) => [5 + x, DECK + Math.round(y * (loft - DECK - 8) / 18) + 1];
    STARS.forEach((s, j) => {
      const [x, y] = spot(s), n = s[2]; let v = Math.max(deck > LATE[j] ? 3 : j % 3 ? 1 : 2, woke[1] > j / STARS.length ? (n > 1 ? 3 : 2) : 0);
      if (blink >= 0 && level !== 2 && blink % STARS.length === j) v = level === 1 ? (n > 1 ? 2 : 1) : v + 1;
      if (n > 3 && v > 2) cross(DUST[1], x, y, 2); if (n > 2 && v > 1) cross(DUST[v - 1], x, y, 1);
      dot(DUST[Math.min(4, v > 2 ? [2 + x % 2, 3, 4, 4][n - 1] : v)], x, y);
    });
    // 罩子裡的小物: 星一顆一顆落上去, 身體跟著亮
    const { stars, every } = fig, n = stars.length, fill = Math.min(clamp((flow - .7) / .9, 0, 1), turn), at = ([x, y]) => [fig.x + x, fig.y + y], chosen = at(every[gold] ?? every[0]);
    paintBody(Math.floor(fill * 10) / 10, Math.floor(woke[2] * 10) / 10);
    g.globalAlpha = turn < .13 ? .35 : turn < .27 ? .7 : 1; g.drawImage(body, 0, 0, fig.w, fig.h, fig.x, fig.y, fig.w, fig.h);
    stars.forEach((s, j) => { const [x, y] = at(s); dot(fill * n > j + .5 || woke[2] * n > j + .5 ? DUST[4] : '#b4c0e4', x, y); });
    g.globalAlpha = 1;
    if (fill === 1) { if (flow === FULL) cross(GOLD[0], ...chosen, 2); cross(GOLD[1], ...chosen, 1); dot(GOLD[2], ...chosen); }
    if (blink >= 0 && level === 2) { const p = at(stars[blink % n]); if (Math.hypot(p[0] - chosen[0], p[1] - chosen[1]) > 3) { cross(DUST[3], ...p, 1); dot(DUST[4], ...p); } }
    if (flow > 0 && flow < FULL) stars.forEach((s, j) => {   // 在路上的: 從二樓飛上來, 回頭也走同一條路
      const q = 1 - (.7 + .9 * (j + .5) / n - flow) / .75; if (q <= 0 || q >= 1) return;
      const a = spot(STARS[j * 7 % STARS.length]), c = at(s), way = e => [Math.round(a[0] + (c[0] - a[0]) * e + 3 * Math.sin(e * Math.PI) * (j % 2 ? 1 : -1)), Math.round(a[1] + (c[1] - a[1]) * e)], e = ease(q);
      dot(DUST[1], ...way(Math.max(0, e - .07))); dot(DUST[4], ...way(e));
    });
    if (tall) { const i = hover >= 0 ? hover : level; g.drawImage(tower, 240 + i * 36, 34, i ? 32 : 30, 17, i ? 6 : 9, [130, 87, 43][i], i ? 32 : 30, 17); }
    const look = hover >= 0 && hover !== level && !legs.length && woke[hover] > .5, [px, py, w] = POSES[look ? level === 2 ? 'sitdown' : level ? hover ? 'lie' : 'peek' : 'upL' : man.pose];   // 他看著滑鼠指的那一層
    g.drawImage(tower, px, py, w, 16, man.x - 1, man.y - 15, w, 16);
  }
  return { step };
}
