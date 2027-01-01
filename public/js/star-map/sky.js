/* sky.js — 星空: 每顆星在哪裡、多亮, 鏡頭怎麼走。step(dt) 把時間往前推一格, paint(dt) 才畫。
   三層: 整片天空 → 聚起來 (一首歌的星排成它的小物) → 望遠鏡 (湊近一句)。聚和散一次只動一樣, 中途改主意也不會跳。 */
import { DETAIL, F, M, TURN } from './data.js';
import { CLOUDS } from './gl.js';
import { FLAT, ZENITH, makeCamera } from './camera.js';
import { makeSweep, pace } from './sweep.js';
import { Glide, PI, RAD, apply, arc, between, clamp, cross, dot, flip, hash, mix, mul, near, rotation, smooth, square, swing, turnOf, unit } from './math.js';

const TINT = [[.70, .78, 1], [.973, .969, 1], [1, .85, .69]], GOLD = [1, .83, .42], TRAIL = [.76, .83, 1];
/** 天自己繞著哪裡轉 (世界), 往哪一邊 */
const POLE = M.map(r => r[2] * TURN);
/** 銀道座標。天王星的自轉軸 (赤經 257.31、赤緯 −15.18) 是真的, 銀河就在真的位置 */
const GALACTIC = [[-.0548755604, -.8734370902, -.4838350155], [.4941094279, -.44482963, .7469822445], [-.867666149, -.1980763734, .4559837762]];

/** @param {{ gl: any, data: any, start: number, style: number, first: boolean, still: boolean, ground: { move(x: number, y: number, standing: boolean, flat: boolean): boolean } }} o */
export function makeSky({ gl, data, start, style, first, still, ground }) {
  const { songs, lines, echo } = data, N = lines.length, cam = makeCamera();
  const dome = new Float64Array(N * 3), home = new Float64Array(N * 3), from = new Float64Array(N * 3);   // 散著的、聚起來的、流過去的起點
  const now = new Float64Array(N * 3), world = new Float64Array(N * 3);                                  // 現在在天球的哪裡、在世界的哪裡
  const X = new Float32Array(N), Y = new Float32Array(N), seen = new Float32Array(N);                     // 畫面上的位置 (px)、看得多清楚
  const gild = new Float32Array(N), calm = new Float32Array(N).fill(1), hit = new Float32Array(N), cut = new Uint8Array(N);
  const stars = new Float32Array(N * 4), starColour = new Float32Array(N * 4), path = new Float32Array(N * 4), pathColour = new Float32Array(N * 4);
  const segments = new Float32Array(6400), segmentColour = new Float32Array(6400);
  lines.forEach((l, i) => dome.set(l.dome, i * 3));
  /** 聚的演法: 3 是一次掃過; 1 (天先轉一段再聚)、2 (天不轉) 留著比較 */
  const SWEEP = style === 3, sweep = makeSweep({ now, home, songOf: lines.map(l => l.song) });
  let turnFirst = style === 1;
  const at = (list, i) => [list[i * 3], list[i * 3 + 1], list[i * 3 + 2]];
  const glide = (g, dt) => still ? g.set(g.to) : g.step(dt);

  // ---------- 天空轉到哪裡 ----------
  // O 是天球 → 世界。躺著的時候頭不動, 動的都是天: 自己慢慢轉、被手推、把要看的轉到正中間, 都是轉 O
  const times = (w, k) => w.map(x => x * k), size = w => Math.hypot(...w), level = a => mul(M, rotation([0, 0, a]));
  let O = M, last = M, sway = [0, 0, 0], coast = [0, 0, 0], omega = 0, clock = 0, then = 0;   // then 是 O 現在這個樣子的時間; 現在每秒怎麼轉、放掉以後剩下的、自己轉的
  const turnBy = w => { O = square(mul(rotation(w), O)); };
  /** 一開始是幾點: 第一句亮著的那顆星在頭頂附近 */
  const noon = (() => { const open = unit(SWEEP ? [.15, .22, 1] : turnFirst ? [.25, .33, 1] : [-.17, .13, 1]); let best = -2, a = 0; for (let k = 0; k < 360; k += 2) { const v = dot(apply(level(k * RAD), lines[start].dome), open); if (v > best) { best = v; a = k * RAD; } } O = level(a); stir(start, open); return a; })();
  /** 散著的星整個轉一下, 讓第 i 顆在世界的 to 那個方向 */
  function stir(i, to) { const B = rotation(swing(at(dome, i), apply(flip(O), to))); for (let j = 0; j < N; j++) dome.set(apply(B, at(dome, j)), j * 3); }
  const galaxy = (() => {
    const r = 257.311 * RAD, d = -15.175 * RAD, z = [Math.cos(d) * Math.cos(r), Math.cos(d) * Math.sin(r), Math.sin(d)], a = unit(cross([0, 0, 1], z)), b = cross(z, a), t = (SWEEP ? 32 : 40) * RAD + noon;
    const x = a.map((v, i) => v * Math.cos(t) + b[i] * Math.sin(t)), axes = [x, cross(z, x), z];
    return axes.flatMap(axis => GALACTIC.map(g => dot(g, axis)));
  })();
  /** 不轉了, 慢慢停下來 */
  function halt() { if (lens.to) return; coast = sway; omega = 0; auto = fling = null; }
  /** 慢慢停下來以後, 天會是什麼樣子 */
  const stop = () => mul(rotation(times(coast, .3)), O);

  // ---------- 背景的小星 ----------
  const dust = [];   // 留一份: 顯示卡把畫面收走又還回來的時候要重放
  const stardust = (batch, data, most) => { dust[batch] = [data, most]; gl.stardust(batch, data, most); };
  {
    const out = [], toGalaxy = c => [0, 1, 2].map(r => galaxy[r] * c[0] + galaxy[3 + r] * c[1] + galaxy[6 + r] * c[2]);
    let k = 1;
    const random = () => hash(k++ * 1.37 + .11);
    while (out.length < 90000) {
      const z = 2 * random() - 1, a = random() * 2 * PI, r = Math.sqrt(1 - z * z), c = [r * Math.cos(a), r * Math.sin(a), z], g = toGalaxy(c), b = Math.asin(g[2]) / RAD, l = Math.atan2(g[1], g[0]) / RAD;
      if (random() > .15 + 1.9 * gl.glow(l, b)) continue;   // 銀河越亮的地方越多
      const m = 6.9 + Math.log10(random() * .9996 + .0004) * 1.15;   // 越亮的越少: 亮一等, 少成七分之一
      out.push([...c, m, .16 + .62 * clamp((6.9 - m) / 2.6, 0, 1) ** .8, random()]);
    }
    stardust(0, new Float32Array(out.sort((a, b) => a[3] - b[3]).flat()), 2600);
  }
  /** 望遠鏡裡比較亮的幾顆伴星 (不是歌詞): 句子少的地方也像一個星團。x、y 是離主星幾度 (東、北), m 是星等 */
  const mates = id => Array.from({ length: 9 }, (_, i) => {
    const h = j => hash(id * 31.7 + i * 7.3 + j * 1.9 + .5), r = .55 + 2.9 * h(1) ** .8, a = 2 * PI * h(2);
    return { x: r * Math.cos(a), y: r * Math.sin(a), m: 4.7 + 2.1 * (i / 9) + .5 * h(3), tint: h(4) * .84 };
  });
  /** 主星在的那一小片天: 往東、往北是哪個方向 */
  const patch = id => { const c = at(now, id), east = unit(cross([0, 0, 1], c)); return { c, east, north: cross(c, east) }; };
  let haze = { id: -1, list: [] };
  let fieldAt = null;   // 這一批是繞著哪裡撒的
  /** 望遠鏡裡才看得到的星, 越暗越多; 同一句每次都一樣 */
  function deepField(batch, id) {
    const { c, east, north } = patch(id), many = 16000, faintest = 11.2, close = mates(id), out = new Float32Array((many + close.length) * 6);
    let o = 0, k = id * 7919 + 1;
    fieldAt = c; haze.id = -1;
    const random = () => hash(k++ * .731 + .3);
    const put = (x, y, m, light, tint) => {
      const a = c[0] + x * east[0] + y * north[0], b = c[1] + x * east[1] + y * north[1], d = c[2] + x * east[2] + y * north[2], l = Math.hypot(a, b, d);
      out[o] = a / l; out[o + 1] = b / l; out[o + 2] = d / l; out[o + 3] = m; out[o + 4] = light; out[o + 5] = tint; o += 6;
    };
    for (const s of close) put(Math.tan(s.x * RAD), Math.tan(s.y * RAD), s.m, 1, s.tint);
    for (let i = 0; i < many; i++) {
      const r = Math.tan(Math.sqrt(random()) * 5.4 * RAD), a = random() * 2 * PI, m = faintest + Math.log10(random() * .995 + .005) / .42;
      put(r * Math.cos(a), r * Math.sin(a), m, mix(.24, 1, clamp((faintest - m) / 3.6, 0, 1) ** 1.25), random());
    }
    stardust(batch, out);
  }
  /** 哪幾顆星有雲氣: 主星一定有, 再來是圓裡的歌詞星, 越亮越濃越大, 不夠就用伴星補。散的方向都差不多, 像被同一陣風吹 */
  function clouds(id) {
    if (haze.id === id) return haze.list;
    const { c, east, north } = patch(id), list = [], wind = (id % 97) * 1.7;
    const one = (x, y, light, size, warm, h) => { const to = wind + (h - .5) * 2.6; return { cloud: [x, y, light, size], drift: [warm, Math.cos(to), Math.sin(to), .25 + .35 * hash(h * 97)] }; };
    for (let i = 0; i < N; i++) {
      const v = at(now, i), h = hash(i + 9), { mag, song } = lines[i];
      if (i !== id && dot(c, v) > Math.cos(3.6 * RAD)) list.push(one(dot(v, east) / RAD, dot(v, north) / RAD, [0, .3, .5, .75, .95, 1.1][mag] * (.75 + .4 * h), .2 + .075 * mag, songs[song].tint === 2 ? .35 : 0, h));
    }
    mates(id).slice(0, 7).forEach((s, i) => { const h = hash(id + i * 3.3); list.push(one(s.x, s.y, .62 * (.6 + .7 * h) * (1 - i * .06), .34 - i * .02, 0, h)); });
    list.sort((a, b) => b.cloud[2] - a.cloud[2]);
    haze = { id, list: [one(0, 0, 1.05, .5, 1, hash(id + 9)), ...list.slice(0, CLOUDS - 1)] };
    return haze.list;
  }

  // ---------- 小物放在哪裡 ----------
  // 空位鋪滿整片天。小物比空位少: 看不到的會換到快看得到的地方, 推到哪裡都有
  const slots = data.slots, MIDDLE = slots.filter(p => p.dec === 22);
  let spots = slots.map(p => p.c);   // 每個空位現在在天球的哪裡
  /** 現在的畫面: 中間、右、上在天球的哪裡 */
  const facing = () => { const B = flip(O), { look, right, up } = cam.view; return { c: apply(B, look), r: apply(B, right), u: apply(B, up) }; };
  /** 從 a 直直走到 c: 小物這樣擺, 從 a 看過去就是正的, 轉過去也不用歪頭 */
  const beside = (a, c) => { const R = rotation(swing(a.c, c)); return { c, r: apply(R, a.r), u: apply(R, a.u) }; };
  /** 天要轉成什麼樣子, 這個小物才在正中間, 而且是正的 */
  const upright = ({ c, r, u }) => mul(FLAT, [r, u, c]);
  /** later: 星先過去, 圖晚一點才換地方 */
  function settle(S, slot, spot, later) {
    const { r, u, c } = S.spot = spot;
    S.slot = slot; if (!later) S.frame = spot;
    for (const i of S.ids) { const [a, b] = lines[i].grid, q = a * a + b * b; for (let j = 0; j < 3; j++) home[i * 3 + j] = (2 * a * r[j] + 2 * b * u[j] + (1 - q) * c[j]) / (1 + q); }
  }
  songs.forEach(S => { S.far = 2 * Math.atan(Math.max(...S.ids.map(i => Math.hypot(...lines[i].grid)))) + .5 * RAD; settle(S, S.home, S.home); S.met = -S.k; S.fresh = 1; S.show = S.light = S.wave = S.hide = S.late = 0; });
  /** 小物有沒有一部分在畫面裡 */
  function inSight(S) {
    const { right, up, look } = cam.view, d = apply(O, S.frame.c), q = 2 * cam.focal / Math.max(1 + dot(d, look), 1e-3), r = Math.hypot(S.w, S.h) / 2 * cam.lying + 8 * cam.lying;
    return dot(d, look) > 0 && Math.abs(dot(d, right) * q) < cam.W / 2 + r && Math.abs(dot(d, up) * q) < cam.H / 2 + r;
  }
  /** 主角放中圈, 兩邊的才是正的: 自己不在中圈的, 跟最近的那一首換 */
  const centre = S => SWEEP ? MIDDLE.reduce((a, b) => Math.abs(near((b.ra - S.home.ra) * RAD)) < Math.abs(near((a.ra - S.home.ra) * RAD)) ? b : a) : S.home;
  /** 天轉成 end 的時候第 k 首在正中間; 其他的由近到遠補滿四周, 能待在自己位置的就待著。kept 是看得到的, 不動 */
  function seat(k, end, kept = new Set(), later = false) {
    const goal = centre(songs[k]), wide = Math.min(cam.reach() + 14 * RAD, 82 * RAD), own = new Set(songs.map(s => s.home)), still = songs.filter(s => kept.has(s.k)).map(s => s.frame.c);
    const psi = mul(flip(end), upright(goal)), main = { c: apply(psi, goal.c), r: apply(psi, goal.r), u: apply(psi, goal.u) };
    spots = slots.map(p => apply(psi, p.c));
    const far = p => { const d = between(p.c, goal.c); return d < wide ? d : d + (own.has(p) ? 4 : 8); };
    const free = new Set(slots.filter((p, i) => p !== goal && still.every(c => between(c, spots[i]) > 17 * RAD)).sort((a, b) => far(a) - far(b)).slice(0, songs.length - 1 - kept.size)), put = (s, p) => { settle(s, p, p === goal ? main : beside(main, spots[slots.indexOf(p)]), later); s.fresh = 1; free.delete(p); };
    put(songs[k], goal);
    const rest = songs.filter(s => { if (s.k === k || kept.has(s.k)) return false; if (!free.has(s.home)) return true; put(s, s.home); return false; });
    for (const s of rest) { const [p] = free; if (p) put(s, p); }
  }
  /** 天球上的這個方向在畫面外面多遠 (弧度, 小於 0 是在裡面)。湊近看的時候也照沒有拉近的畫面算 */
  function outside(c) {
    const { right, up, look } = cam.view, d = apply(O, c), z = dot(d, look), q = 2 / (1 + z);
    return z < -.5 ? 9 : Math.max(Math.abs(dot(d, right)) * q - cam.W / 2 / cam.focal, Math.abs(dot(d, up)) * q - cam.H / 2 / cam.focal);
  }
  const NEAR = 9 * RAD;   // 位置離畫面不到這麼遠: 快看得到了, 要先補上
  /** 小物放在 c 的話整個都在畫面外面: 中心離畫面比自己最遠的那顆星還遠。越靠邊的東西畫得越大, 要乘回去 */
  const gone = (s, c = s.frame.c) => outside(c) > s.far * 2 / (1 + Math.max(dot(apply(O, c), cam.view.look), -.5));
  /**
   * 看不到的小物悄悄搬到快看得到的位置, 最久沒看到的先來: 往哪裡推都會輪到每一首。
   * 從同一邊回來的是往回推, 還是原來那一首; 從對面回來的是繞了一圈, 換沒看過的
   */
  function surround() {
    const at = facing(), { right, up } = cam.view, v = size(sway), half = Math.sin(2 * Math.atan(Math.min(cam.W, cam.H) / 4 / cam.focal) * .85), soon = [], spare = [];
    const steady = gathered && others.x === 1 && !sweep.on && songs.every(s => s.wave > .99);   // 還在浮出來的時候不換
    const side = c => { const w = apply(O, c); return [dot(w, right), dot(w, up)]; };
    for (const s of songs) {
      const d = outside(s.frame.c);
      if (s.named ?? d < -5 * RAD) s.met = clock;   // 名字出現過才算看到: 只在邊邊露一點的不算
      const hidden = gone(s); if (!hidden) s.side = side(s.frame.c);
      if (!hidden || s.k === heading) continue;
      const straight = beside(at, s.frame.c);
      if (dot(straight.u, s.frame.u) < .99) settle(s, s.slot, straight);   // 從別的方向走過來的時候也是正的
      if (s.k !== hero && s.k !== song) spare.push({ d, s });
    }
    spare.sort((a, b) => a.s.met - b.s.met);
    spots.forEach((c, i) => {
      const d = outside(c); if (d > 20 * RAD) return;
      const old = songs.find(s => dot(s.frame.c, c) > .956), [x, y] = side(c), aside = v > .03 && Math.abs(dot(sway, apply(O, c))) > half * v;   // aside: 照現在推的方向, 只會從畫面邊邊擦過去
      if (!old || steady && gone(old) && !aside && old.met > 0 && (!old.side || old.side[0] * x + old.side[1] * y < 0)) soon.push({ d, i, old, aside });
    });
    soon.sort((a, b) => a.d - b.d);
    for (const { d, i, old, aside } of soon) {
      const n = aside ? spare.length - 1 : spare.findIndex(e => d < NEAR || e.s === old || e.d > d + 5 * RAD);   // 剛看過的才放邊邊。自己也快看得到的不搬, 不要換來換去
      if (n < 0 || aside && d > NEAR && spare[n].d < d + 5 * RAD) continue;
      const [{ s }] = spare.splice(n, 1);
      if (old) {
        const m = spare.findIndex(e => e.s === old);
        if (s !== old && m < 0) { spare.splice(n, 0, { d, s }); continue; }
        if (s !== old) { if (!gone(old, s.frame.c)) old.fresh = old.show = 0; settle(old, s.slot, beside(at, s.frame.c)); old.side = null; spare.splice(m, 1); }
      }
      if (s !== old) { settle(s, slots[i], beside(at, spots[i])); s.fresh = s.show = 0; }
      s.side = side(s.frame.c);
    }
  }

  // ---------- 聚和散 ----------
  // 聚: 這首歌的星亮起來 → 整片天往前轉一個畫面, 小物的星從旁邊進來、邊慢下來邊聚攏 (sweep.js) → 連線 → 圖 → 其他小物由近到遠浮出來
  // 散: 圖和線先淡掉 → 星沿原路回去 → 其他星亮回來。天留在轉完的位置
  // 比較用的兩種: 天先轉一段 (1) 或不轉 (2), 這首歌的星流到中間 (flow), 其他小物在原地浮出來 (others)
  const flow = new Glide(0, 3.2), line = new Glide(0, .8), ink = new Glide(0, .4), art = new Glide(0, 1.2), others = new Glide(0, 2.1), dim = new Glide(0, .8), milk = new Glide(0, .9), rest = new Glide(SWEEP ? 0 : 1, 1.2), acts = [flow, line, ink, art, others, dim, milk];
  let gathered = false, song = lines[start].song, hero = -1, next = -1, slip = 0, since = 0, turned = false, seated = false, rush = null, tidy = 0, heading = -1;
  let veil = 1, veilTo = 1, behind = null;
  const bare = () => !flow.x && !art.x && !others.x && !ink.x && !slip && !sweep.on && songs.every(s => !s.wave);
  const busy = () => gathered ? sweep.on || others.x < 1 || rest.x < 1 || next >= 0 || !!auto?.seat : !bare();
  const fade = job => { veilTo = 0; behind = job; };   // 減少動態: 暗一下, 換好再亮

  function begin(k) {
    const midway = gathered && turned && !seated;
    gathered = true; hero = k; next = -1; seated = false;
    if (SWEEP) { rest.set(0); songs.forEach(s => { s.late = 1; }); turned = seated = true; return ready(-1, .25); }
    if (midway) seat(k, auto ? mul(rotation(auto.to(auto.O)), auto.O) : O);   // 天已經在轉: 只換目的地
    else { since = 0; turned = false; }
  }
  /** 直接擺好, 不演 */
  function finish(k) {
    sweep.end(); wish = -1; quit = false; rest.set(1);
    auto = fling = null; coast = [0, 0, 0]; seat(k, O);
    songs.forEach(s => { s.fresh = s.wave = s.show = 1; s.light = s.late = 0; });
    gathered = turned = seated = true; hero = k; next = -1; rush = null; songs[k].light = 1;
    acts.forEach(a => a.set(1)); slip = 1; launch();
  }
  function clearAll() {
    sweep.end(); wish = -1; quit = false; if (SWEEP) rest.set(0);
    gathered = false; hero = next = -1; rush = null; slip = 0; acts.forEach(a => a.set(0)); songs.forEach(s => { s.light = s.wave = s.show = 0; });
  }
  /** 把第 k 首轉到正中間、轉正。T 是幾秒; pick 是快到了才換它當主角 (推過去的) */
  function turnFor(k, T, pick = false) {
    const to = P => turnOf(mul(upright(songs[k].frame), flip(P)));
    heading = k; aim(to, T || Math.min(.8 + size(to(O)) / RAD / 45, 3.4)); Object.assign(auto, { seat: true, pick });
  }
  /** 推到、或從望遠鏡退回到別首面前: 換它當主角 */
  function take(k) { pickSong(k); hero = k; next = -1; launch(); }
  /** 換到很遠的那一首: 它還看不到, 先悄悄搬到就在畫面外面的位置, 不用轉半個天空 */
  function fetch(k) {
    const S = songs[k], now = facing(), edge = cam.reach() + 9 * RAD, d = between(S.frame.c, now.c);
    if (d < edge + 15 * RAD) return;
    const [slot, way] = slots.map((p, i) => [p, between(spots[i], now.c)]).filter(([, a]) => a > edge && a < d - 15 * RAD).sort((a, b) => a[1] - b[1])[0] ?? [];
    if (!way) return;
    const other = songs.find(s => s.slot === slot);
    if (other) { if (other.k === hero) return; settle(other, S.slot, S.frame); }
    settle(S, slot, beside(now, spots[slots.indexOf(slot)]));
  }

  // ---------- 掃 ----------
  // sweep.js 管星在哪裡, 這裡管什麼時候開始、停在哪裡、中途改主意怎麼收
  let staying = new Set(), places = null, lead = 0, prior = -1, was = -1, quit = false, wish = -1, brisk = false, swapped = false, hasty = false, ebb = 1;
  /** 小物都排好了, 圖也都在 (或都還沒開始畫): 這時候才能換主角 */
  const settled = () => flow.x === 1 && others.x === 1 && (rest.x === 1 && art.x === 1 || !rest.x && !art.x && !ink.x);
  /** 剛好一個畫面: 對角到對角幾度 */
  const picture = () => 4 * Math.atan(Math.hypot(cam.W, cam.H) / (4 * cam.focal));
  function ready(from, wait) { prior = from; lead = wait; quit = hasty = false; wish = heading = -1; rush = places = null; brisk = false; halt(); sweep.begin(); }
  /** 已經聚好, 要換的那首看不到: 往前掃一個畫面, 它從前面進來。看得到的小物不動, 跟著天出去 */
  function sweepOn(k) {
    staying = new Set(songs.filter(s => inSight(s)).map(s => s.k));
    songs.forEach(s => { s.late = rest.x && staying.has(s.k) ? 0 : 1; if (!staying.has(s.k)) s.show = 0; });
    ready(hero, .2); hero = k;
    for (const a of [line, ink, art, rest]) a.set(0);
  }
  /** 出發。軸固定在世界上, 不管天被推成什麼樣子, 看起來都是往同一邊掃 */
  function setOff() {
    const { W, H, focal, view } = cam, whole = picture() * (first || prior >= 0 ? 1 : .88), O0 = O, back = flip(O0), end = x => mul(rotation(times(POLE, whole * x)), O0);
    coast = [0, 0, 0];
    if (prior < 0) staying = new Set(); else places = { spots, at: songs.map(s => [s.slot, s.frame]) };
    seat(hero, end(1), staying);
    /** 轉了 x 的時候, 畫面的右、上、前在天球的哪個方向 */
    const eyes = x => { const B = flip(end(x)); return [view.right, view.up, view.look].map(d => apply(B, d)); };
    const gold = focus, seconds = first ? Math.max(8, pace(whole, 25)) : Math.max(3.5, pace(whole, 55)), from = seen[gold] > .3 && X[gold] > 0 && X[gold] < W && Y[gold] > 0 && Y[gold] < H ? apply(eyes(0), at(now, gold)) : null;
    sweep.plan({ angle: whole, axis: apply(back, POLE), seconds, middle: songs.map(s => s.frame.c), stay: staying, view: eyes, f: focal, W, H, margin: 8 * cam.lying });
    if (from && lines[gold].song === hero) sweep.hold(gold, from, apply(eyes(1), at(home, gold)));
    brisk = !first; first = false; drag = null;   // 看過一次以後, 一樣的動作快一點
  }
  /** 天就地停下來, 剩下的不到一秒收完。forward: 收成主角那首; 不然就回到散著的樣子 */
  function shut(forward) {
    coast = coast.map((v, i) => v + POLE[i] * sweep.rate); swapped = false;
    const gold = seen[focus] > .3 ? focus : -1;
    if (!forward) return sweep.close(i => at(dome, i), .5, false, gold);
    seat(hero, stop(), new Set(), true);   // 圖等暗下去才換地方
    sweep.close(i => at(home, i), .55, true, gold);
  }
  /** 星流到一半 (正在散、或散到一半又接回去) 不想等: 跟掃到一半一樣收 */
  function cutShort(forward) {
    const x = flow.x, dark = Math.abs(1 - 2 * slip);
    halt(); sweep.begin(); prior = -1; quit = hasty = false; rush = null; flow.set(forward ? x : 0);
    for (const i of songs[hero].ids) if (cut[i]) sweep.glow[i] = dark;
    shut(forward);
  }
  /** 沒有換成: 小物放回原來的位置, 原來那首還是主角 */
  function restore(k) {
    hero = k; for (const a of [line, ink, art]) a.set(1);
    if (places) { ({ spots } = places); songs.forEach((s, i) => settle(s, ...places.at[i])); places = null; }
  }
  /** 掃到一半不想等 */
  function wrapUp() {
    if (sweep.closing) return;
    if (sweep.to && sweep.x > .9) { hasty = true; return; }   // 只剩一點點: 加快走完就好
    if (!sweep.to && prior >= 0) { restore(prior); prior = -1; }
    shut(gathered);
  }
  /** 掃到一半改變主意: 前半段沿原路退回去, 後半段先收完 */
  function change() {
    if (sweep.closing || !sweep.to) return;
    if (sweep.x >= .5) return wrapUp();
    sweep.to = 0;
    if (prior < 0) gathered = quit = false; else if (next < 0) { song = prior; focus = was; }
  }
  /** 掃的途中又點了一首 */
  function regather(k) {
    const same = k === hero && sweep.to && (!sweep.closing || sweep.closing.forward);
    if (same && next < 0 && !quit) return void hurry();
    quit = false; next = same || k === prior && !sweep.to ? -1 : k;
    if (k === hero && !sweep.to && !sweep.closing) { sweep.to = 1; gathered = true; next = -1; }   // 退到一半又要同一首: 再往前走
    else if (!same) change();
  }
  function arrive() {
    const { closing } = sweep, forward = closing ? closing.forward : sweep.x === 1, origin = prior, out = quit, star = wish;
    sweep.end(); prior = wish = -1; quit = false;
    if (forward) { flow.set(1); others.set(1); slip = 1; songs.forEach(s => { s.wave = 1; }); launch(); if (hasty) rush = { t: 0, all: 2.6, T: .5 }; }
    else if (origin >= 0) { restore(origin); rest.set(1); }
    hasty = false;
    if (star >= 0) scope(star); else if (out) scatter(); else advance();
  }
  function sweeping(dt) {
    if (!sweep.moving && !sweep.closing) {
      if (!sweep.to) return arrive();
      if ((lead -= dt) < 0 && lens.x < .02 && lying.x === 1 && size(coast) < .02) setOff();   // 天停了才算得準
      return;
    }
    if (hasty) sweep.haste = Math.min(2.5, sweep.haste + dt * 9);
    turnBy(times(POLE, sweep.step(dt)));
    const c = sweep.closing;
    if (c?.forward && c.e >= .5 && !swapped) {
      swapped = true; songs.forEach(s => { s.late = 1; s.frame = s.spot; });
      for (const a of [line, ink, art, rest]) a.set(0);
      if (next < 0 && !quit && wish < 0) rush = { t: 0, all: 2.8, T: .6 };
    }
    ebb = c?.forward && !swapped ? clamp(1 - c.e * 2.6, 0, 1) : 1;
    if (c ? c.e === 1 : sweep.x === sweep.to) arrive();
  }
  /** 手上的收完了: 換下一首。看得到的直接轉過去, 看不到的再往前掃一次 */
  function advance() {
    if (next === hero && gathered) next = -1;
    if (next < 0) return;
    if (!gathered) { if (bare()) begin(next); return; }
    if (sweep.on || !settled()) return;
    const k = next; next = -1;
    if (heading !== k && inSight(songs[k])) turnFor(k);
    if (heading === k) { hero = k; launch(); } else if (!lens.to) sweepOn(k); else song = hero;
  }
  /** 散開以後金色那顆要在看得到的地方。這時候沒有一顆星在散著的位置, 所以那一層可以整個先轉好 */
  function strew() { const now = O; O = stop(); stir(focus, cam.toWorld(cam.unproject(cam.W * .6, cam.H * .64))); O = now; }

  // ---------- 選一首、散開、不想等 ----------
  function gather(k) {
    wish = -1;
    if (lens.to) leave(true);
    pickSong(k); zoomTo(1);
    if (still) return fade(() => finish(k));
    if (sweep.on) return regather(k);
    if (gathered && k === hero && next < 0) {
      if (flow.x === 1 && !lens.to && (auto?.seat ? heading !== k : between(apply(O, songs[k].frame.c), ZENITH) > 3 * RAD)) turnFor(k); else if (busy()) hurry();
      return;
    }
    if (!gathered && k === hero && !bare()) { gathered = turned = seated = true; next = -1; rush = null; return turnFor(k); }   // 散到一半又要聚同一首: 原路接回去
    if (gathered ? !flow.x : bare()) return begin(k);
    if (SWEEP) { next = k; if (gathered) { heading = -1; if (inSight(songs[k])) turnFor(k); if (settled()) return advance(); } }
    else if (gathered) { next = k === hero ? -1 : k; if (next >= 0) fetch(k); turnFor(k); if (others.x === 1) return; }   // 直接轉過去, 手上這首在路上收完
    else next = k;
    if (busy()) hurry();
  }
  function scatter() {
    zoomTo(1); next = -1;
    if (still) return fade(clearAll);
    if (sweep.on) { if (quit) hurry(); else { quit = true; change(); } return; }
    halt(); gathered = false; rush = null; heading = -1;
    if (SWEEP && !rising && slip === 1 && songs.every(s => s.wave > .99)) { strew(); launch(); }
  }
  /** 聚的時候最亮的那句當主角 */
  function pickSong(k) { if (hero >= 0 && lines[focus]?.song === hero) was = focus; song = k; if (focus < 0 || lines[focus].song !== k) focus = songs[k].brightest; }
  /** 不想等: 剩下的不到一秒收完。天還在轉的就地停下來, 小物改放到現在面前 */
  function hurry() {
    if (lying.to && lying.x < 1) { lying.T = Math.min(lying.T, 1.1); awake = true; return true; }
    if (!busy()) return false;
    if (sweep.on) { wrapUp(); return true; }
    if (rush) return true;
    if (SWEEP && !lens.to && !gathered) { rush = { t: 0, all: 1.4, T: .45, cut: true }; return true; }   // 圖先淡掉, 剩下的交給 cutShort
    if (SWEEP && !lens.to && flow.x < 1) { cutShort(true); return true; }
    if (gathered && seated && others.x === 1 && rest.x === 1) { if (!lens.to && auto?.seat && auto.T - clock + auto.t > 1.1) turnFor(heading, .95, auto.pick); return true; }
    if (gathered && !seated) {
      halt(); seat(hero, stop()); turned = seated = true; launch();
    }
    rush = { t: 0, all: gathered ? (1 - flow.x) * 3.2 + (1 - line.x) * .6 + (1 - art.x) * .6 + (1 - others.x) * 2.1 + (1 - rest.x) * 1.4 : .5 + flow.x * 2.4, T: .8 };
    return true;
  }
  /** 流過去的起點: 太遠的改從畫面外一點點進來, 不用飛半個天空 */
  function launch() {
    const S = songs[hero], centre = S.frame.c, far = 65 * RAD;
    for (const i of S.ids) { const a = at(dome, i), d = between(a, centre); cut[i] = d > far ? 1 : 0; from.set(d > far ? arc(centre, a, far / d) : a, i * 3); }
  }
  function direct(dt) {
    if (still && sweep.on) { if (gathered) finish(hero); else clearAll(); }
    if (veil !== veilTo) { veil = clamp(veil + (veilTo ? dt / .5 : -dt / .3), 0, 1); if (!veil && behind) { behind(); behind = null; veilTo = 1; } }
    if (coast.some(v => v)) { const k = .3 * (1 - Math.exp(-dt / .3)); turnBy(times(coast, k)); coast = size(coast) < 5e-4 ? [0, 0, 0] : times(coast, Math.exp(-dt / .3)); }
    if (sweep.on) sweeping(dt);
    let span = brisk && gathered ? dt * 1.3 : dt;
    if (rush) {
      const run = x => x - Math.sin(2 * PI * x) / (2 * PI), a = Math.min(rush.t / rush.T, 1), b = Math.min((rush.t += dt) / rush.T, 1);
      span = Math.max(rush.all * (run(b) - run(a)), b < 1 ? dt : dt * 6);
      if (!busy()) rush = null;
    }
    for (let n = Math.ceil(span / .02), i = 0; i < n; i++) act(span / n);
    slip = still ? +(flow.x > 0) : clamp(slip + (flow.x > .01 && flow.to ? dt : flow.x > .04 ? 0 : -dt) / .4, 0, 1);
    if (rush?.cut && flow.x && !art.x && !ink.x && !others.x && songs.every(s => !s.wave)) cutShort(false);
    if (SWEEP) { if (!sweep.on) advance(); }
    else if (next >= 0) { if (gathered && others.x === 1 && songs.every(s => s.wave > .99)) { hero = next; next = -1; launch(); } else if (!gathered && bare()) begin(next); }
    if (gathered && !sweep.on && !hopping() && (others.x > 0 || art.x > .4) && (size(sway) > .03 || (tidy -= dt) < 0)) { tidy = .2; surround(); }
    const c = hero < 0 ? null : songs[hero].frame.c, most = dt / .3;   // 收得再快, 搬家的那一下也要先暗下去
    for (const s of songs) {
      const after = c ? Math.min(between(s.frame.c, c) / RAD / 70, 1) * .9 : 0;   // 離主角遠的晚一點
      s.fresh = still ? 1 : Math.min(1, s.fresh + dt / .7);
      s.wave += clamp((c ? clamp(others.x * 1.9 - after, 0, 1) : 0) - s.wave, -most, most);
      const show = s.fresh * (s.k === hero && (others.x < 1 || rest.x < 1) ? art.x : clamp(s.wave * 2 - 1, 0, 1) * (s.late ? clamp(rest.x * 1.9 - after, 0, 1) : 1));
      s.show = SWEEP && !still ? s.show + clamp(ebb * show - s.show, -dt / .12, dt / .12) : show;   // 收得再快, 圖也是浮出來的, 不是一下子出現
    }
  }
  function act(dt) {
    since += dt;
    if (gathered) {
      dim.to = milk.to = 1; dim.T = milk.T = .8;
      if (!turned && since > (turnFirst ? .5 : .2) && lens.x < .02) {
        turned = true;
        const w = times(POLE, turnFirst ? 45 * RAD : 0);
        seat(hero, mul(rotation(w), O));
        if (turnFirst) aim(() => w, 3.8);
        turnFirst = false;   // 天先轉的只有第一次
      }
      if (turned && !seated && (!auto || clock - auto.t > .9 * auto.T) && since > .9) { seated = true; launch(); }
      if (seated && !sweep.on) flow.to = 1;
      // 掃的時候, 天快停了就開始連線
      if (sweep.on ? sweep.to && (sweep.closing ? swapped && next < 0 && !quit : sweep.x > .955) : flow.x > .97) line.to = ink.to = 1;
      if (line.x > .72) art.to = 1;
      if (art.x > .5) { rest.to = 1; if (!sweep.on) others.to = 1; }
      flow.T = 3.2; ink.T = .4; art.T = 1.2; others.T = 2.1;
    } else if (hero >= 0) {
      ink.to = art.to = others.to = 0; ink.T = .5; art.T = .6; others.T = 1.2; rest.set(rest.x);
      if (ink.x) line.to = line.x; else line.set(0);
      if (rush?.cut) flow.set(flow.x); else if (art.x < .35 && ink.x < .35) flow.to = 0;
      flow.T = next >= 0 ? 1.5 : 2.2;
      if (flow.x < .4) { dim.to = 0; dim.T = 1; }
      if (flow.x < .12) { milk.to = 0; milk.T = 1.3; }
    }
    for (const a of acts) glide(a, dt);
    glide(rest, dt);
    for (const s of songs) s.light = clamp(s.light + (s.k === song && hero >= 0 && (gathered || flow.x > .25) ? dt : -dt) / .8, 0, 1);
  }

  // ---------- 鏡頭 ----------
  const lying = new Glide(0, 5.4), lens = new Glide(0, 2.7), hop = new Glide(0, 2);
  let rising = false, awake = false, adapt = 0, auto = null, fling = null, drag = null, eyed = null;
  let focus = start, scoped = -1, hopTo = -1, hopFrom = null, hopFar = 0, stay = 0, batch = 1, roam = false, hover = -1, litSong = -1, seek = 0, wanted = null;
  const down = () => lying.to === 1 && !rising, hopping = () => hop.to === 1;
  /** 天自己轉過去: 從現在的樣子、現在的速度開始。to(P) 是天在 P 的時候還要怎麼轉; how 是幾秒, 或是一個從 0 走到 1 的東西 */
  function aim(to, how) { if (still) how = () => 1; const T = typeof how === 'number' ? how : 0; auto = { O, v: sway, t: then, to, T, how, from: T ? 0 : how(), w: null }; coast = [0, 0, 0]; omega = 0; fling = null; }
  /** 剩下不到半圈的那一邊; 剛好差不多半圈的時候, 不要一下子換邊 */
  function closer(w) { const l = size(w); if (auto.w && l > 2 && dot(w, auto.w) < 0) w = times(w, 1 - 2 * PI / l); return auto.w = w; }
  /** 本來在轉的, 順著慢下來, 不會突然停住 */
  const follow = o => mul(rotation(times(o.v, .3 * (1 - Math.exp((o.t - clock) / .3)))), o.O);
  /** 把這顆星轉到正中間 */
  const toStar = i => P => swing(apply(P, at(now, i)), ZENITH);
  /** 站著的時候, 天繞著天王星的軸轉: 轉回最近的那個樣子 */
  const toStand = P => { const A = mul(flip(M), P); return turnOf(mul(level(Math.atan2(A[1][0] - A[0][1], A[0][0] + A[1][1])), flip(P))); };
  function zoomTo(z, time = .5) { cam.zoomTo = z; cam.zoomTime = time; }

  function lieDown(quick) {
    rising = false; lying.to = 1; lying.T = 5.4;
    if (quick) { lying.set(1); adapt = 1; }
  }
  /** 起身: 天轉回站著的樣子, 地面從下緣進來 */
  function standUp() {
    if (lens.to) leave(true);
    if (SWEEP) rising = true;   // 星回去的位置不用再挑, 馬上就看不到了
    if (sweep.on) { next = wish = -1; if (prior < 0 && !sweep.closing) { gathered = false; shut(false); } else if (gathered) { quit = true; wrapUp(); } }
    else if (gathered) scatter();
    rising = true; hover = -1;
  }

  function scope(i) {
    roam = false;
    if (lens.to && scoped >= 0 && i !== scoped) return jump(i);
    if (!gathered) next = -1;
    if (busy() || lying.x < 1) hurry();
    if (sweep.on) { wish = i; next = -1; quit = false; return true; }   // 星還在動: 收完馬上進去
    if (rush?.cut) rush = { t: 0, all: .5 + flow.x * 2.4, T: .8 };
    scoped = focus = i; stay = 0; batch = 1; hover = -1;
    const x0 = lens.x;
    deepField(1, i); stardust(2, new Float32Array(0));
    lens.T = 2.7; lens.to = 1;
    aim(toStar(i), x0 < .4 ? () => smooth(x0, x0 + (1 - x0) * .48, lens.x) : 1.2);
    return true;
  }
  /** 直接在望遠鏡裡打開 */
  function scopeNow(i) { step(0); turnBy(toStar(i)(O)); step(0); scope(i); lens.set(1); cam.near = 1; auto = null; step(0); }
  /** 離開望遠鏡。聚著的時候停在那顆星的小物; keep 是接著有別的事, 先不轉 */
  function leave(keep) {
    if (hopping()) {
      if (hop.x > .5) scoped = focus = hopTo;
      hop.set(0); hopTo = -1;
      if (cam.view.f < cam.base()) cam.zoom = cam.view.f / cam.focal;   // 換句的途中退得比原本遠: 從那裡接回去
      const wide = Math.log(cam.base()), deep = Math.log(cam.tele);
      lens.x = clamp((Math.log(cam.view.f) - wide) / (deep - wide), .001, 1); lens.v = 0;
    }
    roam = false; lens.to = 0; lens.T = 2.1;
    if (keep) return;
    if (!gathered || flow.x < 1) return;
    const k = lines[scoped].song, x0 = lens.x;
    if (k !== hero) take(k);
    turnFor(k);
    if (x0 > .5) Object.assign(auto, { T: 0, how: () => smooth(.15, 1, 1 - lens.x / x0) });   // 才剛湊近就反悔: 用時間算, 天不會一下子甩回去
  }
  /** 望遠鏡裡從這一句到另一句 */
  function jump(i) {
    if (i === scoped || hopping() || lens.x < 1) return false;
    roam = false; hopTo = i; batch = 3 - batch; deepField(batch, i);
    hopFar = between(at(now, scoped), at(now, i)); hopFrom = { O, v: sway, t: then };
    Object.assign(hop, { x: 0, v: 0, to: 1, T: clamp(1.5 + hopFar * 1.5, 1.7, 3.6) });
    auto = null;
    return true;
  }

  // ---------- 時間往前一格 ----------
  function step(dt) {
    clock += dt;
    if (rising && !sweep.on && lens.x < .12) {
      const d = size(toStand(O)) / RAD;
      if (!auto?.stand && d > .01) { aim(toStand, .9 + d / 45); auto.stand = true; }
      if (d < 70) { rising = false; lying.to = 0; lying.T = 5.4; }
    }
    glide(lying, dt); if (lying.x === lying.to) awake = false;
    cam.zoom *= Math.exp(Math.log(cam.zoomTo / cam.zoom) * (1 - Math.exp(-dt / cam.zoomTime)));
    direct(dt); glide(lens, dt); moveSky(dt);
    if (dt) sway = times(turnOf(mul(O, flip(last))), 1 / dt);   // 手推的也算
    last = O; then = clock;
    adapt = still ? lying.to : clamp(adapt + (lying.to ? (lying.x > .3 ? dt / (awake ? 1.5 : 7.5) : 0) : -dt / 2), 0, 1);
    seek += ((wanted ? 1 : 0) - seek) * (still ? 1 : 1 - Math.exp(-dt / .12)); if (!wanted && seek < .01) seek = 0;
    moveStars();
    // 聚到一半就湊近看的: 星到了新的位置, 背景跟著重撒 (這時候還看不到背景)
    const who = hopping() ? hopTo : scoped;
    if (lens.to && who >= 0 && !busy() && dot(at(now, who), fieldAt) < 1 - 1e-9) deepField(batch, who);
    moveHead(dt);
  }

  const flat = m => [0, 1, 2].flatMap(c => m.map(r => r[c]));
  /** 天這一格要轉多少: 換句、手推完的慣性、自動轉過去, 都沒有的時候自己慢慢轉 */
  function moveSky(dt) {
    const who = lens.to ? hopping() ? hopTo : scoped : -1, spot = who < 0 ? null : at(now, who);
    if (spot && eyed?.who === who && auto && between(spot, eyed.spot) > 2 * RAD) aim(auto.to, 1);   // 要看的那顆星搬了家: 慢慢跟過去
    eyed = spot && { who, spot };
    const idle = !auto && !drag && !fling && !sweep.on && !hopping();
    if (hopping()) {
      glide(hop, dt);
      const P = follow(hopFrom); O = square(mul(rotation(times(toStar(hopTo)(P), hop.x)), P));
      if (hop.x >= 1) { scoped = focus = hopTo; stay = Math.min(stay, 1.2); hop.set(0); hopTo = -1; }
    } else if (fling && !drag) {
      const v = size(fling.w), k = Math.max(0, v - fling.a * dt) / (v || 1);
      fling.w = times(fling.w, k); turnBy(times(fling.w, dt));
      if (size(fling.w) < 2e-3) fling = null;
    } else if (auto && !drag) {
      const { v, T } = auto, x = T ? Math.min((clock - auto.t) / T, 1) : auto.from < 1 ? clamp((auto.how() - auto.from) / (1 - auto.from), 0, 1) : 1;
      if (T) { const p = x * x * (3 - 2 * x), q = T * x * (1 - x) ** 2; O = square(mul(rotation(closer(auto.to(auto.O)).map((w, i) => w * p + v[i] * q)), auto.O)); }
      else { const P = follow(auto); O = square(mul(rotation(times(closer(auto.to(P)), x)), P)); }
      if (auto.pick && between(apply(O, songs[heading].frame.c), ZENITH) < 10 * RAD) { auto.pick = false; take(heading); }
      if (x === 1) auto = null;
    }
    // 聚好的時候漂得更慢, 主角也不會漂離中間太遠
    const drift = still ? 0 : lens.to ? 2 / cam.tele : gathered && flow.x === 1 && between(apply(O, songs[hero].frame.c), ZENITH) > 5 * RAD ? 0 : mix(.17, .055, dim.x) * RAD;
    omega = idle ? omega + (drift - omega) * (1 - Math.exp(-dt / .5)) : 0;
    if (omega) turnBy(O.map(r => r[2] * TURN * omega * dt));
  }
  function moveStars() {
    const x = flow.x, centre = hero < 0 ? null : songs[hero].frame.c;
    if (sweep.on) { for (let i = 0; i < N; i++) toWorld(i); return; }
    // 流過去: 先排成放大的小物, 再整個收攏進定位, 最後那一下才不會各走各的
    const come = 1 - (1 - x) ** 1.4, grow = 1 + 5 * (1 - x);
    for (let i = 0, j = 0; i < N; i++, j += 3) {
      const S = songs[lines[i].song], main = S.k === hero;
      let p = dome[j], q = dome[j + 1], r = dome[j + 2];
      if (main ? cut[i] ? slip >= .5 : x > 0 : S.wave >= .5) {
        p = home[j]; q = home[j + 1]; r = home[j + 2];
        if (main && x < 1) [p, q, r] = arc(at(from, i), arc(centre, [p, q, r], grow), come);
      }
      now[j] = p; now[j + 1] = q; now[j + 2] = r;
      toWorld(i);
    }
  }
  function toWorld(i) { const j = i * 3; for (let k = 0; k < 3; k++) world[j + k] = O[k][0] * now[j] + O[k][1] * now[j + 1] + O[k][2] * now[j + 2]; }

  let blur = 0;
  function moveHead(dt) {
    // 望遠鏡的圓關上、打開都有最快的速度: 換句換到一半離開, 圓也不會一下子不見
    const shut = hopping() ? 1 : lens.x; cam.near = still ? shut : cam.near + clamp(shut - cam.near, -dt / .6, dt / .6);
    const wide = Math.log(cam.base()), deep = Math.log(cam.tele);
    let f = Math.exp(mix(wide, deep, lens.x));
    blur = 0;
    if (hopping()) {
      stay *= Math.exp(-dt / 1.1);
      const h = hop.x, z = Math.sin(PI * h) ** 2;
      f = Math.exp(mix(deep, Math.log(clamp(1.5 * cam.radius / Math.max(hopFar, .02), cam.focal, cam.tele)), z));
      blur = 16 * smooth(.55, .8, h) * (1 - smooth(.86, 1, h));
    } else if (lens.x > 0) {
      blur = 22 * smooth(.48, .66, lens.x) * (1 - smooth(.76, 1, lens.x));
      if (lens.x === 1 && !drag) {
        if (auto) stay += dt;
        else if (!fling) settleScope(dt);
      }
    }
    if (still) blur = 0;
    // 站著的一格跟地面的圖一樣大, 躺好的一格由視窗決定: 焦距在抬頭的途中慢慢換過去, 格子等地面離開畫面以後才換
    const L = lying.x * lying.x * (3 - 2 * lying.x), { W, H, stand } = cam;
    f = Math.exp(mix(Math.log(F * stand), Math.log(f), smooth(.3, 1, L)));
    cam.look(L, f, (cam.phone ? -50 * stand : 0) * (1 - L), -(H / 2 - 26.5 * stand) * (1 - L));
    // 掃的時候, 金色那顆照畫面走, 不照天走
    const held = sweep.heldAt();
    if (held) { const w = cam.toWorld(held); now.set(apply(flip(O), w), sweep.held * 3); world.set(w, sweep.held * 3); }
    const [x, y] = cam.project([0, 1, 0]);
    away = ground.move(x - (W / 2 - (cam.phone ? 50 * stand : 0)), y - (H - 26.5 * stand), !lying.x, lying.x === 1);
    grid(lens.x > .5 && thrift > 1 ? cam.fine : cam.cell);
  }
  /** 停在望遠鏡裡: 停得越久看到越多; 拖到別的星上面就換成那一句, 沒拖遠的慢慢回到中間 */
  function settleScope(dt) {
    stay += dt;
    if (roam) {
      const i = middle();
      if (i < 0 || i === scoped) return;
      stay = Math.max(0, stay - dt) * Math.exp(-dt / .16);
      if (stay < .25) { scoped = focus = i; batch = 3 - batch; deepField(batch, i); stay = 0; }
    } else if (Math.hypot(X[scoped] - cam.W / 2, Y[scoped] - cam.H / 2) > cam.radius * .42) aim(toStar(scoped), 3.4);
  }
  function middle() { let best = -1, least = cam.radius * .8; for (let i = 0; i < N; i++) { const d = Math.hypot(X[i] - cam.W / 2, Y[i] - cam.H / 2); if (d < least) { least = d; best = i; } } return best; }

  // ---------- 畫 ----------
  let cell = 0, cols = 0, rows = 0, away = false, before = null, thrift = 0, title = [], box = [0, 0, 0, 0], boxTo = null, hush = 0, shown = [], corners = [];
  function grid(want) {
    if (want === cell) return;
    cell = want; before = null;
    cols = 2 * Math.ceil(cam.W / 2 / cell); rows = Math.ceil(cam.H / cell - 1e-6);
    gl.resize(cols, rows);
    const dp = devicePixelRatio || 1, { style } = gl.canvas;
    style.width = cols * cell + 'px'; style.height = rows * cell + 'px';
    style.left = Math.round((cam.W / 2 - cols * cell / 2) * dp) / dp + 'px'; style.top = Math.round((cam.H - rows * cell) * dp) / dp + 'px';
  }
  function resize(W, H) {
    const grown = Math.max(Math.abs(W / cam.W - 1), Math.abs(H / cam.H - 1)) > .12;
    cam.measure(W, H, devicePixelRatio || 1); cell = 0; before = null;
    if (sweep.on && grown) { if (gathered) finish(hero); else clearAll(); }   // 掃的路是照畫面大小算的, 差太多就直接擺好
  }

  /** 有按鈕的那幾個角, 從螢幕的角往外要暗到多遠。同一個角的按鈕算在一起 */
  function shades() {
    const list = new Map();
    for (const [x, y, w, h] of corners) {
      const a = x > cam.W / 2 ? cam.W : 0, b = y > cam.H / 2 ? cam.H : 0, far = list.get(a + ',' + b) || [a, b, 0, 0];
      list.set(a + ',' + b, [a, b, Math.max(far[2], Math.abs(x - a) + w), Math.max(far[3], Math.abs(y - b) + h)]);
    }
    return [...list.values()].map(([a, b, w, h]) => [a, b, w * 1.5 + Math.min(240, cam.W * .16), h * 1.5 + Math.min(200, cam.H * .17)]);
  }

  function paint(dt) {
    const { W, H, view } = cam, { f, look } = view, soon = t => still ? 1 : 1 - Math.exp(-dt / t);
    const deep = Math.log(f), close = lens.x > .55, flying = hopping();
    // 剛進望遠鏡就有幾百顆, 停越久越暗的也出來; 還沒對到焦的時候暗星本來就看不見
    const long = flying ? mix(stay, Math.min(stay, 1.2), smooth(.5, 1, hop.x)) : stay;
    const limit = lens.x > .5 ? 6.6 + Math.max(0, 1.3 * smooth(.76, 1, lens.x) + 3.5 * (1 - Math.exp(-long / 6)) - .3 * blur) : 2.3 + 4.3 * smooth(0, .86, adapt);
    const blend = [1, 0, 0, 0, 1, 0];
    // 底下那句歌詞的後面: 星和小物退開一點
    hush += ((boxTo ? 1 : 0) - hush) * soon(.25);
    if (boxTo) box = hush < .02 || !box[2] ? [...boxTo] : box.map((v, i) => v + (boxTo[i] - v) * soon(.15));
    const off = ([a, b, w, h], x, y) => Math.hypot(Math.max(Math.abs(x - a) - w, 0), Math.max(Math.abs(y - b) - h, 0)), settled = smooth(.5, 1, lying.x) * veil;
    const standing = 1 - smooth(.1, .6, lying.x);   // 站著的時候, 星星升到標題那裡也退開
    const quiet = (x, y) => (standing ? title.reduce((v, c) => Math.min(v, 1 - standing * (1 - smooth(4, 40, off(c, x, y)))), 1) : 1) * corners.reduce((v, c) => Math.min(v, 1 - settled * (1 - smooth(2, 30, off(c, x, y)))), 1 - hush * (1 - smooth(2, 30, off(box, x, y))));
    const clear = bare(), landing = sweep.closing?.forward ? smooth(.5, 1, sweep.closing.e) : 0;
    for (const s of songs) {
      const drawn = s.wave >= .5; s.shift = s.k !== hero && drawn !== s.drawn; s.drawn = drawn;   // 這一格從散著的搬進圖裡, 或搬出來
      s.dir = apply(O, s.frame.c);
      if (clear) { s.hide = 0; continue; }
      const [x, y, z] = cam.project(s.dir), e = f / F;
      const gap = Math.max(Math.abs(x - box[0]) - box[2] - s.w * e / 2, Math.abs(y + 10 - box[1]) - box[3] - s.h * e / 2 - 12);
      s.hide = still ? +(boxTo && z > 0 && gap < 8) : clamp(s.hide + (boxTo && z > 0 && gap < (s.hide ? 18 : 8) ? dt : -dt) / .35, 0, 1);   // 碰到字的整個退開, 不留一半
    }
    for (let i = 0, j = 0, k = 0; i < N; i++, j += 3, k += 4) {
      const d = at(world, i), z = dot(look, d), q = 2 * f / Math.max(1 + z, 1e-3), x = W / 2 + view.sx + dot(view.right, d) * q, y = H / 2 - view.sy - dot(view.up, d) * q;
      const o = lines[i], S = songs[o.song], main = S.k === hero, gold = i === focus || i === hopTo, moved = Math.abs(x - X[i]) + Math.abs(y - Y[i]);
      X[i] = x; Y[i] = y;
      const plain = z < -.8 ? 0 : clamp((limit - o.faint) / .7, 0, 1), hid = S.hide * (sweep.on && S.late ? smooth(.6, 1, sweep.x) : main ? smooth(.5, 1, flow.x) : S.wave >= .5 ? 1 : 0);
      const g = gild[i] = S.shift && moved > 90 ? 0 : clamp(gild[i] + (gold ? dt : -dt) / .35, 0, 1), lit = S.light;   // 金色那顆搬遠了: 從暗的再亮起來
      const c = calm[i] += (quiet(x, y) - calm[i]) * (still || moved > 90 ? 1 : 1 - Math.exp(-dt / .12 - moved / 12));
      const h = hit[i] += ((wanted?.has(i) ? 1 : 0) - hit[i]) * soon(.12);
      let v = plain * c * veil * (1 - .5 * hid);
      // 搬家的那一下是暗的, 望遠鏡裡也一樣; 其他歌比較暗只在望遠鏡外面
      const placed = main || S.wave < .5, there = Math.max(Math.abs(1 - 2 * S.wave), landing);
      v *= (main ? 1 : placed ? there : there * S.fresh) * mix(mix(placed ? 1 - (SWEEP ? .28 : .5) * dim.x : .72, 1, lit), 1, lens.x);
      if (g) v = mix(v, z < -.8 ? 0 : Math.max(plain, lying.x > .02 || adapt ? 1 : 0) * mix(c, 1, lens.x) * mix(main ? 1 : clamp(there * 1.6, 0, 1), 1, lens.x), g);
      if (seek) v = mix(v, mix(v * .2, z < -.8 ? 0 : 1, h), seek);
      if (sweep.on) v *= sweep.glow[i]; else if (main && cut[i]) v *= Math.abs(1 - 2 * slip);
      seen[i] = d[2] > .02 ? v : 0;

      const bright = gild[i] > .5, px = cols / 2 + (x - W / 2) / cell, py = (H - y) / cell, tint = TINT[S.tint];
      stars[k] = px; stars[k + 1] = py; stars[k + 2] = v * mix(mix(o.light, 1, lit), 1, g);
      stars[k + 3] = bright ? (close ? Math.max(4, o.mag) : 6) : i === hover || h > .5 ? Math.max(4, o.mag) : c < .6 || hid > .4 ? Math.min(1, o.mag) : lit && line.x < 1 ? Math.max(o.mag, Math.round(1 + 2 * lit * (1 - line.x))) : o.mag;
      for (let n = 0; n < 3; n++) starColour[k + n] = blend[n] = mix(tint[n], GOLD[n], g);
      starColour[k + 3] = bright ? 1 : 0;
      // 尾巴: 上一格畫面的位置到這一格
      const linked = before && !(sweep.on && sweep.jumped[i]);
      path[k] = linked ? before.xy[i * 2] : px; path[k + 1] = linked ? before.xy[i * 2 + 1] : py; path[k + 2] = px; path[k + 3] = py;
      const on = v > .02 && (flying || lit > .3 || (sweep.on || !flow.x) && o.mag > 2), w = flying || bright ? blend : TRAIL, t = flying ? v * (bright ? 1.1 : o.light * .8) : bright ? .85 : lit > .3 ? .42 * v : .55 * v;
      for (let n = 0; n < 3; n++) pathColour[k + n] = w[n] * t;
      pathColour[k + 3] = on ? 1 : 0;
    }

    // 望遠鏡裡所有的星照主星的格子對齊: 天漂的時候整片一起換格, 星和星之間不會忽遠忽近
    const star = i => [stars[i * 4], stars[i * 4 + 1]], snap = close && scoped >= 0 && !flying ? star(scoped) : [0, 0];
    if (close) for (let k = 0; k < N * 4; k += 4) for (const j of [0, 1]) stars[k + j] = Math.floor(snap[j]) + Math.floor(stars[k + j] - snap[j] + .5) + .5;

    // 線
    let count = 0;
    const put = (x0, y0, x1, y1, colour, dash) => { if (count >= 1600) return; segments.set([x0, y0, x1, y1], count * 4); segmentColour.set([...colour, dash], count * 4); count++; };
    const join = (i, j, colour, dash, gap0, gap1) => {
      const ax = stars[i * 4], ay = stars[i * 4 + 1], bx = stars[j * 4], by = stars[j * 4 + 1], d = Math.hypot(bx - ax, by - ay);
      if (d < gap0 + gap1 + .8) return;
      const ux = (bx - ax) / d, uy = (by - ay) / d;
      put(ax + ux * gap0, ay + uy * gap0, bx - ux * gap1, by - uy * gap1, colour, dash);
    };
    if (!clear && !flying) for (const s of songs) {
      const main = s.k === hero, drawn = main ? line.x : 1, show = veil * (main ? ink.x * ebb : s.show);
      if (show < .02 || drawn <= 0 || dot(s.dir, look) < -.3) continue;
      const k = (1 - .5 * lens.x) * (1 - s.hide) * show * (1 - .6 * seek), colour = (main || s.k === litSong ? [.46, .49, .68] : [.29, .355, .55]).map(v => v * k), n = s.ids.length, gap = i => close ? lines[i].mag > 3 ? 6 : 3.2 : [1, 2.6, 3.6, 4.6, 6, 7][lines[i].mag];
      for (let j = 1; j < n && j / n <= drawn; j++) join(s.ids[j - 1], s.ids[j], colour, 0, gap(s.ids[j - 1]), gap(s.ids[j]));
    }
    if (lens.x > .97 && scoped >= 0) {
      if (flying) join(scoped, hopTo, [.55, .5, .32], 6, 6, 6);
      else {   // 到別首歌的虛線: 從主星往外長
        const t = smooth(.4, 1.6, stay), x = stars[scoped * 4], y = stars[scoped * 4 + 1];
        if (t > 0) for (const { ux, uy, from: a, to: b } of shown) { const r0 = a / cell, r1 = mix(a, b, t) / cell; if (b > a) put(x + ux * r0, y - uy * r0, x + ux * r1, y - uy * r1, [.62, .56, .36], 6); }
      }
    }

    // 望遠鏡裡的雲氣: 對到焦才有, 進出和換句都是淡入淡出
    const main = flying && hop.x > .5 ? hopTo : scoped, clear1 = flying ? Math.max(1 - smooth(0, .16, hop.x), smooth(.86, 1, hop.x)) : smooth(.84, 1, lens.x);
    const mist = { id: -1, haze: 0, clouds: 0, seed: 0, cloud: new Float32Array(CLOUDS * 4), drift: new Float32Array(CLOUDS * 4), east: [1, 0, 0], north: [0, 1, 0] };
    if (lens.x > .3 && main >= 0) {   // 對到焦之前先算好
      const { east, north } = patch(main), list = clouds(main);
      Object.assign(mist, { id: main, haze: clear1 * mix(.7, 1, 1 - Math.exp(-long / 6)), clouds: list.length, seed: main % 97, east, north });
      list.forEach((c, k) => { mist.cloud.set(c.cloud, k * 4); mist.drift.set(c.drift, k * 4); });
    }

    // 四個角: 望遠鏡外面本來就是黑的, 不用再暗
    const shade = settled * (1 - smooth(.22, .68, cam.near));
    // 尾巴: 只有整片天在轉, 和星流過去的時候 (短、淡)
    const speed = sweep.on ? Math.abs(sweep.rate) / RAD : auto && gathered && !flow.x ? size(sway) / RAD : 0, flowing = Math.abs(flow.v) / flow.max;
    const tail = still || thrift > 1 ? 0 : flying ? .8 * smooth(.1, .5, Math.abs(hop.v) / hop.max) : Math.max(smooth(1, 9, speed), gathered ? .55 * smooth(.15, .7, flowing) : 0);
    const matrix = [0, 1, 2].flatMap(c => [view.right[c], view.up[c], look[c]]), sky = flat(O), mid = [cols / 2 + view.sx / cell, (H / 2 + view.sy) / cell], show = clear ? 0 : veil * (1 - smooth(.12, .42, lens.x));
    const lens0 = { view: matrix, sky, f: f / cell, mid };
    const cells = b => [cols / 2 + (b[0] - W / 2) / cell, (H - b[1]) / cell, b[2] / cell, b[3] / cell];
    gl.draw({
      cam: lens0, sky, before: before || lens0, dt,
      tail, fade: flying ? .1 : flow.x && !sweep.on ? .2 : .5, dustTail: flying && !thrift, path, pathColour,
      limit: limit + (SWEEP ? .45 * smooth(0, 1, adapt) * (1 - smooth(0, .4, lens.x)) : 0), dust: (1 - (SWEEP ? .1 : .5 - .1 * others.x) * dim.x * (1 - lens.x)) * (1 - .55 * seek), share: [1, .55, .35][thrift], deep: smooth(Math.log(cam.tele * .07), Math.log(cam.tele * .6), deep), soft: .2,
      focus: close ? 1 : 0, blur: blur / 2,
      galaxy, milky: smooth(.55, 1, adapt) * (1 - (SWEEP ? .38 : .6) * milk.x) * (1 - .72 * lens.x), mist, snap: main >= 0 && close ? star(main) : snap, grow: smooth(0, 12, long), unit: F * DETAIL,
      figures: show < .01 ? [] : songs.filter(s => s.show > .01 && dot(s.dir, look) > -.35).map(s => ({ ...s.frame, art: s.art, lit: s.k === song || s.k === litSong, show: smooth(0, 1, s.show) * (1 - s.hide) * show, level: mix(.62, 1, s.k === litSong ? 1 : smooth(0, 1, s.light)) * (1 - .45 * seek) })),
      lines: segments, lineColour: segmentColour, lineCount: count, stars, starColour,
      standing, ...standing && { keep: Array.from({ length: 8 }, (_, i) => cells([...title, ...corners][i] || [-9e3, -9e3, 0, 0])).flat() },
      box: cells(box), hush: hush * .75, edge: 28 / cell, corners: shade > .05 ? shades().map(b => ({ box: cells(b), hush: shade * .92 })) : [],
      radius: cam.near > .02 ? mix(Math.hypot(W, H) * .55, cam.radius, smooth(.22, .68, cam.near)) / cell : 0, hole: [cols / 2, H / 2 / cell],
    });
    const xy = before?.xy || new Float32Array(N * 2);
    for (let i = 0; i < N; i++) { xy[i * 2] = stars[i * 4]; xy[i * 2 + 1] = stars[i * 4 + 1]; }
    before = { ...lens0, xy };
  }

  // ---------- 手 ----------
  /** 這附近最近的星 @returns {number} 沒有就 −1 */
  function starAt(x, y, r) {
    let best = -1, least = r;
    for (let i = 0; i < N; i++) { if (seen[i] < .5) continue; const d = Math.hypot(X[i] - x, Y[i] - y) - (lines[i].mag > 2 ? 3 : 0); if (d < least) { least = d; best = i; } }
    return best;
  }
  function songAt(x, y) {
    if (SWEEP ? bare() : art.x < .5) return -1;
    const at = apply(flip(O), cam.toWorld(cam.unproject(x, y)));
    let best = -1, least = 1;
    for (const s of songs) {
      if (s.show < .5 || s.hide > .5) continue;
      const { c, r, u } = s.frame, z = 2 * F / Math.max(1 + dot(at, c), 1e-3), d = Math.max(Math.abs(dot(at, r)) * z / (s.w / 2 + 5), Math.abs(dot(at, u)) * z / (s.h / 2 + 5));   // 1 是剛好在圖的邊上
      if (dot(at, c) > 0 && d < least) { least = d; best = s.k; }
    }
    return best;
  }
  /** 亮著的小物上, 離這裡最近的那一句 */
  function lineAt(x, y) {
    let best = -1, least = 1e9;
    for (const i of songs[song].ids) { if (seen[i] < .5) continue; const d = Math.hypot(X[i] - x, Y[i] - y); if (d < least) { least = d; best = i; } }
    return best;
  }
  /** 按住的是天上的哪一點 */
  function hold(x, y) { const rested = gathered && !busy() && !fling; fling = null; coast = [0, 0, 0]; drag = sweep.on || lens.x > 0 && lens.x < 1 || hopping() ? null : { sky: apply(flip(O), cam.toWorld(cam.unproject(x, y))), trace: [], rested }; }
  /** 推: 按著的那一點天空一直在手指下面, 往哪裡都推得動 */
  function pull(x, y, t) {
    if (sweep.on) { hurry(); return false; }   // 還在掃: 先快點收完
    if (!drag) hold(x, y);   // 按下去的時候還在拉近: 等停好了, 從手指現在的位置開始推
    if (!drag || hopping() || lens.x > 0 && lens.x < 1) return false;
    auto = null; heading = -1; if (lens.x === 1) roam = true;
    turnBy(swing(apply(O, drag.sky), cam.toWorld(cam.unproject(x, y))));
    drag.trace.push([t, O]); while (drag.trace[0][0] < t - 90) drag.trace.shift();
    return true;
  }
  function release(t) {
    const held = !!drag, trace = drag?.trace, last = trace?.at(-1), rested = drag?.rested && !last;
    drag = null;
    if (rested) return;   // 停好了才按, 也沒有推: 什麼都不用收, 歌名的連結才點得到
    if (sweep.on || auto && !held) return;
    if (auto) { const { to, seat, pick, stand } = auto; aim(to, .7); return void Object.assign(auto, { seat, pick, stand }); }   // 按了一下沒有推: 接著轉
    let w = [0, 0, 0];
    if (!still && last && trace.length > 1 && t - last[0] < 60) { const [t0, O0] = trace[0]; w = times(turnOf(mul(last[1], flip(O0))), 1000 / Math.max(last[0] - t0, 8)); const v = size(w) || 1; w = times(w, 2.3 * Math.tanh(v / 2.3) / v); }
    const a = 1500 / cam.view.f, v = size(w);
    if (!gathered || lens.to || next >= 0) { if (v > 2e-3) fling = { w, a }; return; }
    if (flow.x < 1 || others.x < 1) return turnFor(hero);
    settleOn(w, v, a);
  }
  /** 聚好的時候放手: 算好順著滑會停在哪裡, 那裡最靠近中間的那首就停到正中間 */
  function settleOn(w, v, a) {
    const eye = apply(flip(mul(rotation(times(w, v / (2 * a))), O)), ZENITH), by = s => between(s.frame.c, eye);
    let S = songs.reduce((m, s) => by(s) < by(m) ? s : m);
    if (by(S) > 15 * RAD) {   // 那裡還空著: 先補一首看不到的過去
      const i = spots.reduce((m, c, j) => between(c, eye) < between(spots[m], eye) ? j : m, 0);
      const spare = songs.filter(s => s.k !== hero && gone(s)).sort((p, q) => p.met - q.met)[0];
      if (spare && gone(spare, spots[i])) { settle(spare, slots[i], beside(facing(), spots[i])); spare.show = 0; S = spare; }
    }
    sway = w;
    const d = size(turnOf(mul(upright(S.frame), flip(O))));
    turnFor(S.k, clamp(2.2 * d / Math.max(v, 1e-3), .5, Math.min(.7 + d / RAD / 45, 2.4)), S.k !== hero);
  }
  /** 鍵盤: 從這顆星往 (dx, dy) 那個方向, 最近的一顆 */
  function walk(i, dx, dy) {
    let best = -1, least = 1e9;
    for (let j = 0; j < N; j++) {
      if (j === i || seen[j] < .5) continue;
      const a = X[j] - X[i], b = Y[j] - Y[i], on = a * dx + b * dy, off = Math.abs(a * dy - b * dx);
      if (on > 3 && off < on * 1.2 && on + off * 2 < least) { least = on + off * 2; best = j; }
    }
    return best;
  }
  /** 天轉過去, 讓這顆星留在畫面裡面一點 */
  function lookAt(i) {
    if (sweep.on || drag) return;
    const mx = cam.W * .22, my = cam.H * .22;
    if (X[i] < mx || X[i] > cam.W - mx || Y[i] < my || Y[i] > cam.H - my) { heading = -1; aim(toStar(i), still ? () => 1 : .9); }
  }

  /** 顯示卡重新來過 */
  function revive(fresh) { gl = fresh; cell = 0; before = null; dust.forEach(([data, most], i) => gl.stardust(i, data, most)); }

  return {
    revive, cam, songs, lines, echo, X, Y, seen, step, paint, resize, lieDown, standUp, gather, scatter, scope, scopeNow, leave, hurry, starAt, songAt, lineAt, hold, pull, release, walk, lookAt, zoomTo, facing: d => apply(O, d),
    finish, busy, down, hopping, sweep,
    get lying() { return lying.x; }, get lens() { return lens.x; }, get inScope() { return lens.to === 1 || wish >= 0; }, get gathered() { return gathered && !quit; }, get rising() { return rising; },
    /** 聚好了、散好了的時候是 1、0 */
    get formed() { return gathered && !busy() ? 1 : bare() ? 0 : .5; }, get art() { return art.x; }, get bare() { return bare(); }, get veil() { return veil; }, get roam() { return roam; },
    get song() { return song; }, get hero() { return hero; }, get focus() { return focus; }, set focus(i) { focus = i; }, get scoped() { return wish >= 0 ? wish : scoped; }, get middle() { return middle(); },
    get still() { return still; }, set still(v) { still = v; }, get thrift() { return thrift; }, set thrift(v) { thrift = v; cell = 0; },
    set hover(i) { hover = i; }, get hover() { return hover; }, set litSong(k) { litSong = k; }, get litSong() { return litSong; }, set wanted(s) { wanted = s; }, set quiet(b) { boxTo = b; }, set corners(list) { corners = list; }, set title(list) { title = list; }, get corners() { return corners; }, set shown(list) { shown = list; },
  };
}
