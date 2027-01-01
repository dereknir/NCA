/* sweep.js — 一次掃過: 整片天往前轉剛好一個畫面, 舊的星從一邊出去, 小物的星從另一邊鬆鬆地進來, 天慢下來的同時聚攏。
   這裡管轉到幾成 (x 從 0 到 1)、每顆星這時候在天球的哪裡。每顆星都在畫面外面搬家, 看得到的時候只跟著天走。
   往回走就是 x 變小, 同一條路。不想等的時候 (close) 天就地停下來, 近的星直接過去, 遠的原地暗下去、在新的地方亮起來。 */
import { RAD, arc, between, clamp, dot, smooth, unit } from './math.js';

/** 剛進畫面的小物散開成幾倍大 (多出來的部分) */
const LOOSE = 3;
/** 加速占幾成時間、慢下來占幾成 */
const UP = .32, DOWN = .52, FULL = 1 - (UP + DOWN) / 2;
/** 找搬家時間的時候, 整段路看幾個地方 */
const STEPS = 49;
/** 收尾的時候, 離目標這麼近的直接過去 */
const CLOSE = 22 * RAD;
/** 搬家的時間分幾格畫面算完才出發: 擠在同一格, 慢的手機會頓一下 */
const PARTS = 4;

/** 轉 angle (弧度) 要 T 秒的話, 最快每秒幾度; 反過來算也一樣 */
export const pace = (angle, T) => angle / RAD / FULL / T;
const looseAt = q => 1 + LOOSE * (1 - q) ** 1.25;

/** @param {{ now: Float64Array, home: Float64Array, songOf: number[] }} o now 是每顆星現在的位置 (天球), 掃的時候由這裡寫 */
export function makeSweep({ now, home, songOf }) {
  const N = songOf.length, from = new Float64Array(N * 3), goal = new Float64Array(N * 3), side = new Float64Array(N * 3), spread = new Float64Array(N);
  const when = new Float32Array(N), early = new Float32Array(N), late = new Float32Array(N), mode = new Uint8Array(N), turned = new Uint8Array(N);
  const RIDE = 0, STAY = 1, HELD = 2, FADE = 3;
  const old = new Uint8Array(STEPS), fresh = new Uint8Array(STEPS), spreadCos = new Float64Array(STEPS);
  let centres = [], axis = [0, 0, 1], T = 8, v = 0, held = null, ending = null, plot = null, todo = N;
  const S = {
    on: false, moving: false, x: 0, to: 1, angle: 0, held: -1, haste: 1,
    /** 這一格剛搬家的星: 尾巴不要連過去 */
    jumped: new Uint8Array(N),
    /** 原地暗下去、亮起來的星現在多亮 */
    glow: new Float32Array(N).fill(1),
    begin, plan, close, step, end, hold,
    get closing() { return ending; },
    /** 天現在每秒轉多少 (弧度) */
    get rate() { return S.moving && !ending ? S.angle * v * S.haste : 0; },
  };

  function begin() { Object.assign(S, { on: true, moving: false, x: 0, to: 1, held: -1, haste: 1 }); v = 0; ending = held = null; S.jumped.fill(0); S.glow.fill(1); }
  function end() { S.on = S.moving = false; S.held = -1; ending = held = null; todo = N; v = 0; S.haste = 1; }

  /** 天球上的位置繞著軸轉, 寫進 now */
  const put = (j, x, y, z, a) => {
    if (a) { const [p, q, r] = axis, c = Math.cos(a), s = Math.sin(a), t = (p * x + q * y + r * z) * (1 - c); [x, y, z] = [x * c + (q * z - r * y) * s + p * t, y * c + (r * x - p * z) * s + q * t, z * c + (p * y - q * x) * s + r * t]; }
    now[j] = x; now[j + 1] = y; now[j + 2] = z;
  };
  /** 還在舊的位置 / 已經在新的位置, 走到 q 的時候在哪裡 */
  const leaving = (i, j, q) => put(j, from[j], from[j + 1], from[j + 2], early[i] * q);
  const coming = (i, j, q, wide) => {
    const h = spread[i] * wide, c = Math.cos(h), s = Math.sin(h), m = centres[songOf[i]];
    put(j, m[0] * c + side[j] * s, m[1] * c + side[j + 1] * s, m[2] * c + side[j + 2] * s, -late[i] * (1 - q));
  };

  /**
   * 開始轉之前, 先算好每顆星在哪裡搬家 (step 一格算一份, 算完才轉)。
   * axis: 天繞著哪裡轉 (天球); middle: 每首歌的小物中心; stay: 看得到、整塊跟著天走的歌; view(q): 那時候畫面的右、上、前在天球的哪個方向
   * @param {{ angle: number, axis: number[], seconds: number, middle: number[][], stay: Set<number>, view(q: number): number[][], f: number, W: number, H: number, margin: number }} o
   */
  function plan({ angle, axis: a0, seconds, middle, stay, view, f, W, H, margin }) {
    S.angle = angle; axis = a0; T = seconds; centres = middle; S.moving = true; v = 0;
    from.set(now); early.fill(0); late.fill(0); turned.fill(0); mode.fill(RIDE);
    const eyes = Array.from({ length: STEPS }, (_, k) => view(k / (STEPS - 1)).flat()), a = W / 2 + margin, b = H / 2 + margin, last = STEPS - 1;
    for (let k = 0; k < STEPS; k++) spreadCos[k] = looseAt(k / last);
    const sees = (j, k) => { const e = eyes[k], x = now[j], y = now[j + 1], z = now[j + 2], d = e[6] * x + e[7] * y + e[8] * z; if (d < -.5) return 0; const g = 2 * f / (1 + d); return Math.abs((e[0] * x + e[1] * y + e[2] * z) * g) < a && Math.abs((e[3] * x + e[4] * y + e[5] * z) * g) < b ? 1 : 0; };
    todo = 0; plot = i => {
      const j = i * 3; if (mode[i] === HELD) return;
      const k = songOf[i], m = centres[k], h = [home[j], home[j + 1], home[j + 2]], d = clamp(dot(m, h), -1, 1);
      if (stay.has(k)) { mode[i] = STAY; return; }
      spread[i] = Math.acos(d); side.set(spread[i] > 1e-6 ? unit(h.map((x, r) => x - d * m[r])) : [0, 0, 0], j);
      // 第一個舊的、新的位置都在畫面外面的時候。沒有的話, 這顆早一點走、晚一點到
      const free = () => { for (let n = 0; n < STEPS; n++) if (!old[n] && !fresh[n]) return n; return -1; };
      const lookOld = () => { for (let n = 0; n < STEPS; n++) { leaving(i, j, n / last); old[n] = sees(j, n); } };
      const lookNew = () => { for (let n = 0; n < STEPS; n++) { coming(i, j, n / last, spreadCos[n]); fresh[n] = sees(j, n); } };
      lookOld(); lookNew();
      let n = free();
      for (let more = 6; n < 0 && more <= 180; more += 6) for (const [x, y] of old[0] ? [[more / 2, more / 2], [more, 0], [0, more], [more, more]] : [[0, more]]) {
        early[i] = x * RAD; late[i] = y * RAD; lookOld(); lookNew();
        if ((n = free()) >= 0) break;
      }
      if (n < 0) { early[i] = late[i] = 0; mode[i] = FADE; n = STEPS >> 1; }
      when[i] = n / last; now.set(from.subarray(j, j + 3), j);
    };
  }
  /** 金色那顆一路都在畫面裡: 在畫面上從 a 慢慢走到 b (鏡頭裡的方向) */
  function hold(i, a, b) { S.held = i; mode[i] = HELD; held = { a, b }; }
  /** 金色那顆現在在鏡頭裡的哪個方向 */
  S.heldAt = () => held && !ending ? arc(held.a, held.b, S.x) : null;

  /** 不到一秒收完。to(i) 是每顆星要停的地方; 天由外面停下來 */
  function close(to, seconds, forward, gold) {
    from.set(now); S.jumped.fill(0);
    for (let i = 0, j = 0; i < N; i++, j += 3) {
      const g = to(i), d = between([now[j], now[j + 1], now[j + 2]], g);
      goal.set(g, j); mode[i] = d < 1e-6 ? STAY : d < CLOSE || i === gold && d < 1.6 * CLOSE ? RIDE : FADE; turned[i] = 0;
    }
    todo = N; ending = { t: 0, T: seconds, e: 0, forward }; S.held = -1; held = null; v = 0; S.haste = 1;
  }

  /** 時間往前一格。回傳這一格天轉了多少 */
  function step(dt) {
    if (ending) { ending.e = Math.min(1, (ending.t += dt) / ending.T); settle(smooth(0, 1, ending.e), ending.e); return 0; }
    if (!S.moving) return 0;
    if (todo < N) { for (let n = N / PARTS; n-- > 0 && todo < N;) plot(todo++); return 0; }
    // 往前: 起步 UP、慢下來 DOWN 那麼久。往回: 最快每秒 25 度, 起步和停都是一秒左右
    const x0 = S.x, d = S.to - x0, top = S.to ? 1 / (FULL * T) : 25 * RAD / S.angle, up = S.to ? top / (UP * T) : top, down = S.to ? top / (DOWN * T) : top / 1.2;
    const want = Math.sign(d) * Math.min(top, Math.sqrt(2 * down * Math.abs(d))), k = dt * (want * v < 0 ? 2 : 1);
    v += S.to ? clamp(want - v, -3 * up * k, up * k) : clamp(want - v, -up * k, 3 * up * k);
    let x = S.x + v * dt * S.haste;
    if (d === 0 || (S.to - x) * d <= 0 || Math.abs(d) < 2e-5) { x = S.to; v = 0; }
    S.x = clamp(x, 0, 1); ride(S.x);
    return S.angle * (S.x - x0);
  }
  function ride(q) {
    const wide = looseAt(q);
    for (let i = 0, j = 0; i < N; i++, j += 3) {
      S.jumped[i] = 0;
      if (mode[i] === STAY || mode[i] === HELD) continue;
      const on = q >= when[i] ? 1 : 0;
      if (on !== turned[i]) { turned[i] = on; S.jumped[i] = 1; }
      if (on) coming(i, j, q, wide); else leaving(i, j, q);
      if (mode[i] === FADE) S.glow[i] = clamp(Math.abs(q - when[i]) * 14 - .25, 0, 1);
    }
  }
  function settle(m, e) {
    const glow = clamp(Math.abs(1 - 2 * e) * 1.3 - .3, 0, 1);
    for (let i = 0, j = 0; i < N; i++, j += 3) {
      S.jumped[i] = 0; if (mode[i] === STAY) { S.glow[i] = Math.max(S.glow[i], e); continue; }
      const a = [from[j], from[j + 1], from[j + 2]], b = [goal[j], goal[j + 1], goal[j + 2]];
      if (mode[i] === RIDE) { now.set(arc(a, b, m), j); S.glow[i] = Math.max(S.glow[i], e); continue; }
      const on = e >= .5 ? 1 : 0;
      if (on !== turned[i]) { turned[i] = on; S.jumped[i] = 1; }
      now.set(on ? b : a, j); S.glow[i] = on ? glow : Math.min(S.glow[i], glow);
    }
  }
  return S;
}
