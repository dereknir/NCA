/**
 * 沒有顯示卡的電腦怎麼轉箱子: 跟 turner.ts 同樣的格子、同樣的光, 不經過 WebGL, 直接把點畫進一張圖。
 * 軟體模擬的 WebGL 一個點要很久 (一張 200 毫秒以上), 這裡一張十幾到三十毫秒。用哪一種看量到的速度 (turner.ts 的 fast)。
 * 先全部畫一次, 只記每個像素是哪一件的哪一點; 再一個像素一個像素上色, 被擋住的就不用算。
 */
import { Turner, camera, pose, smooth, type Look, type Part, type Plan, type Put, type XY } from './turner';

/** rec: 一點四個數字, 放在一起讀才快: x y z (11、11、10 位)、(有哪幾面 | 影子, 正面的, 盤子的影子)、四個方向的材質、四個方向露在外面的面。small: 粗一倍的同一件 (step 2), 電腦慢的時候轉著用。list: 哪幾點在這個方向看得到 (四個方向不一樣的才有) */
interface Dots extends Omit<Part, 'over'> { rec: Uint32Array; over: Uint8Array[] | null; list: (Uint32Array | null)[]; tone: Uint8Array; to: Int32Array[]; two: Uint8Array[]; kinds2: ({ of: Uint16Array; all: Uint32Array } | null)[]; parts: number[][]; flats: { z: number; grid: Int32Array }[]; back: Int16Array[]; small?: Dots; step: number }
/** 這一張裡的一件: 從格子到畫布、到太陽那張圖都是一次式 (常數、X、Y、Z) */
interface Now { i: Put; m: Dots; n: number; soft: boolean; v: number; t: number; cs: XY; ka: number; spin: boolean; c: number[]; r: number[]; w: number[]; u: number[]; lut: Uint32Array; mode: 'rest' | 'front' | 'move'; home: XY }
const BIG = 2048, FAR = -1e9, HOLD = 120, CUT = 1 << 18, mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** 一段一段做的, 一次做完 */
const run = <T>(g: Generator<undefined, T>) => { for (;;) { const r = g.next(); if (r.done) return r.value; } };
/** 第 (x, y) 格轉 k 次: [常數, X, Y] 兩組 */
const quarter = (nx: number, ny: number, k: number) => k === 1 ? [[ny - 1, 0, -1], [0, 1, 0]] : k === 2 ? [[nx - 1, -1, 0], [ny - 1, 0, -1]] : k === 3 ? [[0, 0, 1], [nx - 1, -1, 0]] : [[0, 1, 0], [0, 0, 1]];

export class Plain extends Turner {
  private show!: Uint32Array<ArrayBuffer>; private was: { key: string; puts: string[] } | null = null; private dirty = new Uint8Array(0);      // show: 加上亮邊、真的拿去顯示的; dirty: 上一張改過的地方 (16×16 一格)
  /** 停著: 不動的那些, 每個像素是哪一件的哪一點、太陽看到的是哪一件, 留一份; 有幾件在動 (move: 幾張沒動了) 就只補那一塊。puts: 留的那一份裡, 每一件在哪裡 */
  private layer: { key: string; puts: string[]; move: Map<number, number>; rim: number; sun: boolean; deep: Float32Array; ix: Int32Array; who: Uint8Array; sunW: Float32Array; sunI: Uint8Array } | null = null;
  private f = 1; private w = 0; private h = 0; private rate = .5; private avg = 20; private latest: [number, Put[], number, Look] = [NaN, [], 1, {}]; private fine = NaN; private job: Generator | null = null; private soon = 0;   // 轉著的時候畫幾倍大 (停著一定是 1), 這一張幾乘幾; fine: 手停在哪個角度, 補的是完整的; job: 還沒補完
  private M = BIG; private reach = new Int32Array(9); private tiles = [new Float32Array(0), new Float32Array(0)]; private span = [0, 0]; private lit = false; private far = [new Float32Array(0), new Float32Array(0)]; private old: { key: string; M: number; angle: number; age: number; now: Pick<Now, 'c' | 'u' | 'w'>[] } | null = null;   // M: 太陽那張圖多大 (連著畫的時候用一半); reach: 附近九個點; tiles: 每 8×8 格最近的, 一眼看出這附近有沒有影子 (全部的、只算東西的)
  private g: CanvasRenderingContext2D; private out!: ImageData; private im: Uint32Array; private deep: Float32Array; private ix: Int32Array; private who: Uint8Array; private mask: Uint8Array;
  private sunW = new Float32Array(BIG * BIG); private sunI = new Uint8Array(BIG * BIG); private stamps: { w: number; on: Uint8Array } | null = null; private last: Put[] = []; private stars: boolean[] = [];
  constructor(cv: HTMLCanvasElement, plan: Plan) {
    super(cv, plan); const [W, H] = plan.size; this.g = cv.getContext('2d')!; this.im = new Uint32Array(W * H); this.show = new Uint32Array(W * H); this.size2(1);
    this.deep = new Float32Array(W * H); this.ix = new Int32Array(W * H); this.who = new Uint8Array(W * H); this.mask = new Uint8Array(W * H);
  }
  start() { this.items.clear(); }
  /** 這一張畫多大。畫布等畫好才換 (one 的最後), 顯示的大小不變 */
  private size2(f: number) { const [W, H] = this.plan.size, w = Math.round(W * f), h = Math.round(H * f); this.f = f; if (w === this.w && h === this.h) return; this.w = w; this.h = h; this.out = new ImageData(new Uint8ClampedArray(this.show.buffer, 0, w * h * 4), w, h); }
  get lost() { return false; }
  /** 轉著用的 (粗一倍的、四個方向的顏色), 打開之後空檔一件一件先做好, 第一下拖才不會卡 */
  warm(_: number, list: Put[]) { const jobs = [...new Set(list.map(i => i.id))].flatMap(id => [0, 1, 2, 3].map(k => () => { const m = this.items.get(id) as unknown as Dots | undefined; if (m) run(this.sorts(this.coarse(m), k)); })), next = () => { jobs.shift()?.(); if (jobs.length) window.setTimeout(next, 0); }; next(); }
  shadows(im: ImageBitmap) { const c = new OffscreenCanvas(im.width, im.height).getContext('2d')!; c.drawImage(im, 0, 0); const px = c.getImageData(0, 0, im.width, im.height).data, on = new Uint8Array(im.width * im.height); for (let i = 0; i < on.length; i++) on[i] = px[i * 4] > 127 ? 1 : 0; this.stamps = { w: im.width, on }; }

  protected upload(m: Part, bytes: Uint8Array) {
    this.was = null;
    const [, ny, nz] = m.shape, n = m.n, col = (i: number) => bytes.subarray(m.at + n * i, m.at + n * (i + 1)), lo = col(0), hi = col(1), mats = [2, 3, 4, 5].map(col), at = m.same ? 7 : 10, X = new Int16Array(n), Y = new Int16Array(n), Z = new Int16Array(n);
    for (let i = 0, key = 0, f = 0; i < n; i++) { const s = lo[i] | hi[i] << 8; key += s === 65535 ? m.far[f++] : s; const z = key % nz, r = (key - z) / nz, y = r % ny; X[i] = (r - y) / ny; Y[i] = y; Z[i] = z; }
    for (let k = 1; k < 4; k++) mats[k] = mats[k].map((x, i) => x ^ mats[0][i]); const to: Int32Array[] = [], two: Uint8Array[] = [];
    m.dup.forEach((dup, k) => { const d = new Set(dup); to[k] = new Int32Array(2048); two[k] = new Uint8Array(2048); for (let x = 0, p = 0; x < 2048; x++, p++) { to[k][x] = p; if (d.has(x)) { two[k][x] = 1; p++; } } });
    const order = this.sort(X, Y, Z, m.same ? col(6) : null, n, m.shape), go = (a: Uint8Array) => { const b = new Uint8Array(n); for (let i = 0; i < n; i++) b[i] = a[order.to[i]]; return b; };
    const op = (m.same ? [6, 6, 6, 6] : [6, 7, 8, 9]).map(col), bits = col(at), face = col(at + 1), level = m.lvl ? col(at + 2) : null, rec = new Uint32Array(n * 4);
    for (let j = 0, o = 0; j < n; j++, o += 4) { const i = order.to[j]; rec[o] = X[i] | Y[i] << 11 | Z[i] << 22; rec[o + 1] = bits[i] | face[i] << 8 | (level ? level[i] << 16 : 0); rec[o + 2] = mats[0][i] | mats[1][i] << 8 | mats[2][i] << 16 | mats[3][i] << 24; rec[o + 3] = op[0][i] | op[1][i] << 8 | op[2][i] << 16 | op[3][i] << 24; }
    const d: Dots = { ...m, step: 1, rec, list: [null, null, null, null], parts: order.parts, flats: order.flats, back: to.map((t, k) => { const b = new Int16Array(2600).fill(-1); for (let x = 0; x < (k & 1 ? ny : m.shape[0]); x++) { b[t[x]] = x; if (two[k][x]) b[t[x] + 1] = x; } return b; }), to, two, over: m.over ? [0, 1, 2, 3].map(k => go(col(at + 2 + k))) : null, tone: Uint8Array.from(m.pal.match(/../g)!, v => parseInt(v, 16)), pal: '', kinds2: [null, null, null, null] };
    return d as never;
  }
  /** 四個方向都一樣的: 照哪幾面露在外面排好, 一段一種, 背對鏡頭、背對太陽的整段跳過。一段是 [從哪裡, 到哪裡, 露哪幾面, 會不會在別的東西上留影子 (地板不會), 是不是大平面]; 大平面 (flats) 另外記每一格是第幾點 (也是 8×8 一塊), 畫的時候反過來問像素 */
  private sort(X: Int16Array, Y: Int16Array, Z: Int16Array, op: Uint8Array | null, n: number, [nx, ny, nz]: number[]) {
    const ty = (ny + 7) >> 3, tz = (nz + 7) >> 3, box = new Int32Array(((nx + 7) >> 3) * ty * tz + 1), tile = new Uint32Array(n), first = new Uint32Array(n); for (let i = 0; i < n; i++) box[(tile[i] = ((X[i] >> 3) * ty + (Y[i] >> 3)) * tz + (Z[i] >> 3)) + 1]++; for (let k = 1; k < box.length; k++) box[k] += box[k - 1]; for (let i = 0; i < n; i++) first[box[tile[i]]++] = i;      // 8×8×8 一小塊放在一起: 畫面上相鄰的, 記憶體裡也相鄰
    if (!op) return { to: first, parts: [[0, n, 0, 1, 0]], flats: [] };
    const tall = new Int32Array(1024), count = new Int32Array(129), to = new Uint32Array(n), key = new Uint8Array(n); let low = 0; for (let i = 0; i < n; i++) if (op[i] === 1) tall[Z[i]]++; for (let z = 0; z < 1024; z++) if (tall[z] > tall[low]) low = z;
    const big = [...tall.keys()].filter(z => tall[z] > 8000 && tall[z] > nx * ny * .3), level = new Int8Array(1024).fill(-1); big.sort((a, b) => b - a).forEach((z, k) => { level[z] = k; });      // 高的先畫, 低的被擋住就不用問
   
    for (let i = 0; i < n; i++) count[(key[i] = op[i] === 1 && level[Z[i]] >= 0 ? 64 + level[Z[i]] : (op[i] & 31) << 1 | (Z[i] > low || op[i] !== 1 ? 1 : 0)) + 1]++; for (let k = 0; k < 128; k++) count[k + 1] += count[k]; const parts: number[][] = []; for (let k = 0; k < 128; k++) if (count[k + 1] > count[k]) parts.push(k < 64 ? [count[k], count[k + 1], k >> 1, k & 1, 0] : [count[k], count[k + 1], 1, +(big[k - 64] > low), 1]);
    for (const i of first) to[count[key[i]]++] = i; const flats = big.map(z => ({ z, grid: new Int32Array(((nx + 7) >> 3) * ty * 64).fill(-1) })); for (let j = 0; j < n; j++) { const i = to[j], l = op[i] === 1 ? level[Z[i]] : -1; if (l >= 0) flats[l].grid[((X[i] >> 3) * ty + (Y[i] >> 3)) << 6 | (X[i] & 7) << 3 | (Y[i] & 7)] = j; } return { to, parts, flats };
  }

  /** 粗一倍的: 每 2×2×2 格, 每一個露在外面的面只留一點。點少了, 畫的時候記憶體才讀得快 */
  private coarse(m: Dots): Dots {
    if (m.small) return m.small; if (m.n < 4000 || m.clear) return m.small = m;      // 玻璃的框只有一格粗, 粗了會斷
    const { n, rec, same } = m, [nx, ny, nz] = m.shape, cy = (ny + 1) >> 1, cz = (nz + 1) >> 1, cell = new Uint8Array(((nx + 1) >> 1) * cy * cz), to = new Int32Array(n + 1);
    for (let k = 0; k < (same ? 1 : 4); k++) { if (k) cell.fill(0); for (const [j0, j1] of m.parts) for (let j = j0; j < j1; j++) { const J = j * 4, op = rec[J + 3] >> k * 8 & 31; if (!same && !(rec[J + 1] >> k & 1)) continue; const X = rec[J], c = (((X & 2047) >> 1) * cy + ((X >>> 11 & 2047) >> 1)) * cz + (X >>> 23); if (op & ~cell[c]) { cell[c] |= op; to[j] = 1; } } }
    let all = 0; for (let j = 0; j <= n; j++) { const on = to[j]; to[j] = on ? all : ~all; all += on; } const at = (j: number) => to[j] < 0 ? ~to[j] : to[j], thin = new Uint32Array(all * 4), over = m.over?.map(() => new Uint8Array(all)) ?? null;
    for (const [j0, j1, , , plane] of m.parts) for (let j = j0; j < j1; j++) { const i = to[j]; if (i < 0) continue; const J = j * 4, I = i * 4; thin[I] = rec[J] & (plane ? ~0x801 : ~0x400801); thin[I + 1] = rec[J + 1]; thin[I + 2] = rec[J + 2]; thin[I + 3] = rec[J + 3]; over?.forEach((o, k) => { o[i] = m.over![k][j]; }); }
    return m.small = { ...m, n: all, step: 2, rec: thin, over, list: [null, null, null, null], kinds2: [null, null, null, null], parts: m.parts.map(([a, b, ...c]) => [at(a), at(b), ...c]), flats: m.flats.map(({ z }, k) => {
      const ty = (cy + 7) >> 3, grid = new Int32Array((((nx + 1) >> 1) + 7 >> 3) * ty * 64).fill(-1), [j0, j1] = m.parts.filter(p => p[4])[k]; for (let j = j0; j < j1; j++) { const i = to[j]; if (i < 0) continue; const X = rec[j * 4], x = (X & 2047) >> 1, y = (X >>> 11 & 2047) >> 1; grid[((x >> 3) * ty + (y >> 3)) << 6 | (x & 7) << 3 | (y & 7)] = i; } return { z, grid };
    }) };
  }
  /** 第 k 個方向看得到哪幾點。null: 全部 */
  private seen(m: Dots, k: number) { if (m.same) return null; const was = m.list[k]; if (was) return was; let n = 0; const l = new Uint32Array(m.n); for (let j = 0; j < m.n; j++) if (m.rec[j * 4 + 1] >> k & 1 || (m.over && m.over[k][j] && m.over[k][j] !== 255)) l[n++] = j; return m.list[k] = l.slice(0, n); }
  /** 轉著的時候, 顏色只看這一點是哪一種 (兩面的材質、朝哪裡、算好的影子) 和影子多深。一件只有幾十到幾百種, 每一張先把每一種的顏色算好 */
  private *sorts(m: Dots, ka: number): Generator<undefined, { of: Uint16Array; all: Uint32Array }> {
    const was = m.kinds2[ka]; if (was) return was; const kb = (ka + 1) & 3, { rec } = m, sa = ka * 8, sb = kb * 8, la = ((1 - ka) & 3) + 1, lb = ((1 - kb) & 3) + 1, over = m.over?.[kb], of = new Uint16Array(m.n), all: number[] = []; let size = 1024, key = new Int32Array(size).fill(-1), val = new Uint16Array(size);
    const put = (x: number, n: number) => { let h = Math.imul(x, 0x9E3779B1) >>> 8 & size - 1; while (key[h] !== -1 && key[h] !== x) h = h + 1 & size - 1; if (key[h] === -1) { key[h] = x; val[h] = n; } return val[h]; };
    for (let i = 0; i < m.n; i++) {
      if (!(i % CUT)) yield; const g = rec[i * 4 + 1], mt = rec[i * 4 + 2], oo = rec[i * 4 + 3], oa = oo >> sa, ob = oo >> sb, fa = oa & 1 ? 0 : oa >> la & 1 ? 1 : 2, fc = ob & 1 ? 0 : ob >> lb & 1 ? 1 : 2, u = over ? over[i] === 255 ? 0 : over[i] : 0, x = mt >> sa & 255 | (mt >> sb & 255) << 8 | u << 16 | fa << 24 | fc << 26 | (g >> ka + 4 & 1) << 28 | (g >> kb + 4 & 1) << 29 | (g >> kb + 8 & 1) << 30 | (g >> kb + 12 & 1) << 31;
      const n = put(x === -1 ? -2 : x, all.length); if (n === all.length) { all.push(x); if (all.length * 2 > size) { size *= 2; key = new Int32Array(size).fill(-1); val = new Uint16Array(size); all.forEach((y, j) => put(y === -1 ? -2 : y, j)); } } of[i] = n;
    }
    return m.kinds2[ka] = { of, all: Uint32Array.from(all, x => x >>> 0) };
  }
  /** 材質 m 第 f 面、影子 d 的顏色, 加進 to (乘 w) */
  private paint(o: Dots, soft: boolean, m: number, f: number, d: number, w: number, to: number[]) {
    if (!w) return;
    const T = o.tone, l = Math.floor(d), a = ((soft ? f * 4 + l : f) * o.kinds + m) * 4, b = ((soft ? f * 4 + Math.min(l + 1, 3) : f + 3) * o.kinds + m) * 4, x = soft ? d - l : d; for (let c = 0; c < 3; c++) to[c] += mix(T[a + c], T[b + c], x) * w;
  }
  /** 轉著: 每一種 × 影子幾階的顏色 (同 turner.ts 的 move) */
  private blend(q: Now, near: number) {
    const { m, soft, t, n } = q, tray = this.plan.soft, { all } = m.kinds2[q.ka]!, D = soft ? 13 : 9, lut = new Uint32Array(all.length * D), w = 1 - smooth(0, .16, Math.min(t, 1 - t)), at = t < .25 ? 28 : 29, u = smooth(0, .5, t), e = tray ? smooth(.18, .36, t) : smooth(.05, .45, t), z = smooth(.5, 1, t);
    const S = soft ? 4 : 2, Q = soft ? 4 : 8, rgb = [0, 1, 2, 3].map(() => [0, 0, 0]), k1 = 1 - (n && !soft ? w : 0), k2 = n && !soft ? near : 0, g = k1 * (1 - k2);
    for (let k = 0; k < all.length; k++) {
      const x = all[k], ma = x & 255, mb = x >>> 8 & 255, over = x >>> 16 & 255, fa = x >>> 24 & 3, fc = x >>> 26 & 3, top = (t < .25 ? fa : fc) === 0, ff = top && !(x >>> 31) ? 0 : 1, A = top ? 0 : fa || 1, C = top ? 0 : fc || 1, baked = x >>> at & 1, flag = x >>> 30 & 1;
      for (let d = 0; d < S; d++) {
        const c = rgb[d]; c[0] = c[1] = c[2] = 0;
        if (t < .5) { this.paint(m, soft, ma, A, d, (1 - u) * (1 - e) * g, c); this.paint(m, soft, ma, ff, d, u * (1 - e) * g, c); this.paint(m, soft, mb, A, d, (1 - u) * e * g, c); this.paint(m, soft, mb, ff, d, u * e * g, c); } else { this.paint(m, soft, mb, ff, d, (1 - z) * g, c); this.paint(m, soft, mb, C, d, z * g, c); }
        if (n && !soft) { const wall = tray ? d : 0; if (w) this.paint(m, false, t < .5 ? ma : mb, t < .5 ? A : C, Math.max(wall, baked), w * (1 - k2), c); if (near) this.paint(m, false, over ? over - 1 : mb, ff, Math.max(wall, flag), near, c); }
      }
      for (let s = 0; s < D; s++) { const l = Math.min(Math.floor(s / Q), S - 2), h = s / Q - l, a = rgb[l], b = rgb[l + 1]; lut[k * D + s] = 0xff000000 | mix(a[2], b[2], h) + .5 << 16 | mix(a[1], b[1], h) + .5 << 8 | mix(a[0], b[0], h) + .5; }
    }
    return lut;
  }
  /** 停著: 材質 × 面 × 影子幾階 */
  private flat(m: Dots, soft: boolean) { const lut = new Uint32Array(4096), c = [0, 0, 0]; for (let f = 0; f < 3; f++) for (let d = 0; d < (soft ? 4 : 2); d++) for (let x = 0; x < m.kinds; x++) { c[0] = c[1] = c[2] = 0; this.paint(m, soft, x, f, d, 1, c); lut[x | f << 8 | d << 10] = 0xff000000 | c[2] << 16 | c[1] << 8 | c[0]; } return lut; }

  /** 轉著的時候太陽那張圖和整張都用一半大; 停下來、手按著不動, 都是完整的 */
  draw(angle: number, list: Put[], S: number, look: Look = {}) {
    if (!list.every(i => this.items.has(i.id))) return; const t = performance.now(), { iso, t: part } = pose(angle), turned = angle !== this.latest[0]; this.latest = [angle, list, S, look]; if (turned) clearTimeout(this.soon);
    if (angle !== this.fine) this.leave(); else if (this.job) return;      // 正在補, 電車又走了一步: 補完再畫
    if (iso || Math.abs(part - .5) < 1e-6 || angle === this.fine) { this.size2(1); run(this.one(angle, list, look, true)); return; }
    if (turned) this.soon = window.setTimeout(() => this.sharpen(), HOLD);
    this.size2(this.rate); run(this.one(angle, list, look, false)); this.avg += (performance.now() - t - this.avg) * .15;
    this.rate = this.avg > 32 ? .42 : this.avg < 24 ? .5 : this.rate;      // 粗一倍的格子, 一半大剛好一格一個像素, 再大也不會更清楚; 電腦正在忙就再小一點
  }
  /** 又動了: 補到一半的不要了 */
  private leave() { if (this.job) this.was = this.old = null; this.job = null; this.fine = NaN; }
  /** 手按著不動: 就在這個角度補一張完整的。一次只做幾毫秒, 手一動馬上讓開 */
  private sharpen() {
    const [angle, list, , look] = this.latest; this.fine = angle; this.was = this.old = null; this.size2(1); const job = this.job = this.one(angle, list, look, true);
    const go = () => { const t = performance.now(); while (this.job === job) { if (job.next().done) { this.job = null; if (this.latest[1] !== list) this.draw(...this.latest); } else if (performance.now() - t > 8) { window.setTimeout(go, 0); return; } } }; go();
  }
  /** still: 完整的一張。做到一半可以先讓開 (sharpen) */
  private *one(angle: number, list: Put[], { rim = 0, foot = null, lit = null }: Look, still: boolean): Generator<undefined, void> {
    const puts = list.map(i => JSON.stringify(i)), same = puts.join(), sunUp = !still && this.old?.key === same && (this.old.age++ < 2 || Math.abs(angle - this.old.angle) < .7), M = still || sunUp && this.old!.M === BIG ? BIG : BIG / 2;      // sunUp: 只轉了一點點, 太陽那張圖還能用
    this.M = M; const r3 = M === BIG ? 3 : 1, r2 = M === BIG ? 2 : 1; this.reach.set(M === BIG ? [0, r3, -r3, r3 * M, -r3 * M, r2 + r2 * M, -r2 + r2 * M, r2 - r2 * M, -r2 - r2 * M] : [0, 2, -2, 2 * M, -2 * M, 1 + M, -1 + M, 1 - M, -1 - M]); const { plan: d, im, deep, who, f: F, w: W, h: H } = this, [NX, NY] = d.box, p0 = pose(angle), { iso, v, t, cs } = p0, face = !iso && Math.abs(t - .5) < 1e-6, { cam, L } = camera(face ? 1 : iso ? 0 : (1 - Math.cos(2 * Math.PI * t)) / 2);
    this.cs = cs; this.cam = cam; this.last = list; this.stars = list.map(i => !!i.star);
    const m2 = L[0] * L[0] + L[1] * L[1], a = Math.sqrt(2 / m2), fx = M / d.sun[2], fy = M / d.sun[3];
    /** 轉過去的一點 (r) 在太陽那張圖的哪一欄、哪一列、往太陽多遠 */
    const sun = (x: number, y: number, z: number) => { const w = (x * L[0] + y * L[1]) / m2; return [(x * L[1] - y * L[0]) * a * fx, (z - L[2] * w) * fy, w]; };
    const rows = (f: (x: number, y: number, z: number) => number[], c: number[][], n: number) => { const o = f(c[0][0], c[1][0], c[2][0]); return [o[n], f(c[0][1], c[1][1], 0)[n], f(c[0][2], c[1][2], 0)[n], f(0, 0, 1)[n]]; };
    for (const i of list) if (i.spin || !iso && !face) { const m = this.items.get(i.id) as unknown as Dots; yield* this.sorts(still ? m : this.coarse(m), (i.k + (i.spin ? pose(angle + i.spin.a).v : v)) & 3); }
    const now = list.map((i, n): Now => {
      const whole = this.items.get(i.id) as unknown as Dots, m = still ? whole : this.coarse(whole), [sx, sy] = m.shape, self = i.spin ? pose(angle + i.spin.a) : { v, t, cs }, [aw, ad] = i.k & 1 ? [sy, sx] : [sx, sy], [x, y] = i.spin?.c ?? [i.o[0] + aw / 2, i.o[1] + ad / 2], X = x - NX / 2, Y = y - NY / 2, hx = X * cs[0] - Y * cs[1], hy = X * cs[1] + Y * cs[0], [qx, qy] = quarter(sx, sy, i.k), [c, s] = self.cs, ox = qx[0] + .5 - aw / 2, oy = qy[0] + .5 - ad / 2;
      const r = [[hx + ox * c - oy * s, qx[1] * c - qy[1] * s, qx[2] * c - qy[2] * s], [hy + ox * s + oy * c, qx[1] * s + qy[1] * c, qx[2] * s + qy[2] * c], [i.o[2] + .5 + (i.spin?.up ?? 0)]], mode = i.spin ? 'move' as const : iso ? 'rest' as const : face ? 'front' as const : 'move' as const, w = face && !i.spin ? (v + 1) & 3 : self.v;
      const q: Now = { i, m, n, soft: d.soft && !n, v: w, t: self.t, cs: self.cs, ka: (i.k + w) & 3, spin: !!i.spin, r: r.flat(), c: rows(sun, r, 0), u: rows(sun, r, 1), w: rows(sun, r, 2), lut: im, mode, home: mode === 'move' ? [0, 0] : this.home(i, w, mode === 'rest' && !!n) };
      q.lut = mode === 'move' ? this.blend(q, i.spin ? 0 : smooth(.75, 1, cam[2])) : this.flat(m, q.soft); return q;
    });
    const sunny = !iso || d.soft, back = [0, 1, 2, 3].map(g => { const [x, y] = [[1, 0], [0, 1], [-1, 0], [0, -1]][g]; return (x * cs[0] - y * cs[1]) * L[0] + (x * cs[1] + y * cs[0]) * L[1] > -.02; }), all = [0, 0, W, H], light = { sun, L, len: Math.sqrt(m2) }, glass = now.filter(q => q.m.clear), solid = now.filter(q => !q.m.clear), few = !still, cut = few ? 1e9 : CUT;
    const key = `${angle} ${M} ${list.length}`, moved = still && this.was?.key === key ? puts.flatMap((p, n) => p === this.was!.puts[n] ? [] : [n]) : null; this.was = { key, puts };
    const wipe = () => { im.fill(0, 0, W * H); deep.fill(FAR, 0, W * H); who.fill(0, 0, W * H); };
    /** 這幾件佔畫面的哪裡: 東西一塊, 影子一塊 */
    const wrap = (xs: number[], ys: number[], e = 5) => [Math.max(0, Math.floor(Math.min(...xs)) - e), Math.max(0, Math.floor(Math.min(...ys)) - e), Math.min(W, Math.ceil(Math.max(...xs)) + e), Math.min(H, Math.ceil(Math.max(...ys)) + e)];
    const spread = ({ i, m }: Pick<Now, 'i' | 'm'>) => {
      const [sx, sy, sz] = m.shape, [w, h] = i.k & 1 ? [sy, sx] : [sx, sy], g = i.spin ? Math.hypot(w, h) / 2 : 0, [mx, my] = i.spin?.c ?? [0, 0], up = i.spin?.up ?? 0, [ox, oy, oz] = i.o, dx = (L[0] * cs[0] + L[1] * cs[1]) / L[2], dy = (L[1] * cs[0] - L[0] * cs[1]) / L[2], [hx, hy] = i.hop ?? [0, 0], on: XY[] = [], low: XY[] = [];
      for (const x of g ? [mx - g, mx + g] : [ox, ox + w]) for (const y of g ? [my - g, my + g] : [oy, oy + h]) for (const z of [oz + up, oz + up + sz]) { const [a, b] = this.at(x, y, z); on.push([a + hx, b + hy]); low.push([a, b], this.at(x - dx * (z + 8), y - dy * (z + 8), -8)); }
      const out = [wrap(on.map(a => a[0]), on.map(a => a[1]))]; if (i.noShadow) return out; const xs = low.map(a => a[0]), ys = low.map(a => a[1]); if (!d.soft && iso) { const k = this.spot(i, v); return k ? [...out, wrap([k[0], k[0] + k[4]], [k[1], k[1] + k[5]])] : out; } return [...out, wrap(xs, ys)];
    };
    const plot = (q: number[] | null) => { if (!q) return []; const p = [[q[0], q[1]], [q[2], q[1]], [q[0], q[3]], [q[2], q[3]]].flatMap(([x, y]) => [this.at(x, y, 0), this.at(x, y, 160)]); return [wrap(p.map(a => a[0]), p.map(a => a[1]))]; };
    if (!sunny && this.lit) { this.sunW.fill(FAR); this.lit = false; this.old = null; }      // 停在斜角的小鎮不算太陽: 正在轉的那一件不能問到上一個角度的
    if (!sunny && this.stamps) this.stamp(list, v); let fix = [all], only: Uint8Array | null = null; const clear = new Set<Now>(); if (this.dirty.length !== ((W + 15) >> 4) * ((H + 15) >> 4)) this.dirty = new Uint8Array(((W + 15) >> 4) * ((H + 15) >> 4));
    const at = this.layer; if (moved && at?.key === key && moved.length <= 4) {      // 一次換很多件的 (開始整理), 整張重畫
      if (puts.some((p, n) => !at.move.has(n) && p !== at.puts[n])) {      // 多一件在動: 把它從留的那一份拿掉, 停下來夠久的放回去
        const move = new Map(moved.map(n => [n, 0])); for (const [n, t] of at.move) if (t < 12 && !move.has(n)) move.set(n, t);
        const off: Put[] = puts.flatMap((p, n) => !at.move.has(n) && (move.has(n) || p !== at.puts[n]) ? [JSON.parse(at.puts[n])] : []), on = list.filter((_, n) => !move.has(n) && (at.move.has(n) || puts[n] !== at.puts[n])), both = [...off, ...on].map(i => ({ i, m: this.items.get(i.id) as unknown as Dots })), area = both.flatMap(spread), stay = now.filter(q => !move.has(q.n)), [a, b] = this.span;
        const clip: [number, number, number, number] = [Math.min(...area.map(a => a[0])), Math.min(...area.map(a => a[1])), Math.max(...area.map(a => a[2])), Math.max(...area.map(a => a[3]))];
        if (sunny) {
          if (!at.sun) { at.sunW.set(this.sunW); at.sunI.set(this.sunI); at.sun = true; } else { this.sunW.set(at.sunW.subarray(a * M, b * M), a * M); this.sunI.set(at.sunI.subarray(a * M, b * M), a * M); }
          const ys = both.flatMap(({ i, m }) => { const [sx, sy, sz] = m.shape, g = i.spin ? Math.hypot(sx, sy) / 2 : 0, [w, h] = i.k & 1 ? [sy, sx] : [sx, sy], [mx, my] = i.spin?.c ?? [i.o[0] + w / 2, i.o[1] + h / 2], up = i.o[2] + (i.spin?.up ?? 0); return [-1, 1].flatMap(p => [-1, 1].flatMap(q => [up, up + sz].map(z => { const X = mx + p * (g || w / 2) - NX / 2, Y = my + q * (g || h / 2) - NY / 2; return sun(X * cs[0] - Y * cs[1], X * cs[1] + Y * cs[0], z)[1] + M / 2 - d.sun[1] * M / d.sun[3]; }))); });
          const lo = Math.max(0, Math.floor(Math.min(...ys)) - 6), hi = Math.min(M, Math.ceil(Math.max(...ys)) + 6); this.sunW.fill(FAR, lo * M, hi * M); this.sunI.fill(0, lo * M, hi * M); yield* this.cast(stay, back, [Math.min(lo, a === b ? lo : a), Math.max(hi, b)], [Math.max(1, lo - 1), hi + 1]); at.sunW.set(this.sunW.subarray(lo * M, hi * M), lo * M); at.sunI.set(this.sunI.subarray(lo * M, hi * M), lo * M); this.span = [0, 0];
        }
        for (let y = clip[1]; y < clip[3]; y++) { const o = y * W + clip[0], e = y * W + clip[2]; deep.fill(FAR, o, e); who.fill(0, o, e); } for (const q of stay) if (!q.m.clear) { const [[x0, y0, x1, y1]] = spread(q); if (x0 < clip[2] && y0 < clip[3] && x1 > clip[0] && y1 > clip[1]) this.dots(q, cam, clip); }
        for (let y = clip[1]; y < clip[3]; y++) { const o = y * W + clip[0], e = y * W + clip[2]; at.deep.set(deep.subarray(o, e), o); at.ix.set(this.ix.subarray(o, e), o); at.who.set(who.subarray(o, e), o); }
        for (let y = clip[1] >> 4; y < (clip[3] + 15) >> 4; y++) this.dirty.fill(1, y * ((W + 15) >> 4) + (clip[0] >> 4), y * ((W + 15) >> 4) + ((clip[2] + 15) >> 4)); at.move = move; puts.forEach((p, n) => { if (!move.has(n)) at.puts[n] = p; });
      }
      for (const [n, t] of at.move) at.move.set(n, moved.includes(n) ? 0 : t + 1);      // 幾張沒動了
      const moving = now.filter(q => at.move.has(q.n)), tw = (W + 15) >> 4, th = (H + 15) >> 4, next = new Uint8Array(tw * th), redo: number[][] = [], skin = glass.map(spread);
      const mark = ([x0, y0, x1, y1]: number[], to: Uint8Array) => { for (let y = y0 >> 4; y < (y1 + 15) >> 4; y++) for (let x = x0 >> 4; x < (x1 + 15) >> 4; x++) to[y * tw + x] = 1; }, hit = ([x0, y0, x1, y1]: number[], on: Uint8Array) => { for (let y = y0 >> 4; y < (y1 + 15) >> 4; y++) for (let x = x0 >> 4; x < (x1 + 15) >> 4; x++) if (on[y * tw + x]) return true; return false; };
      for (const p of [...moving.flatMap(spread), ...plot(foot), ...plot(lit)]) mark(p, next); const turned = next.slice(); for (let k = 0; k < next.length; k++) turned[k] |= this.dirty[k]; if (at.rim !== rim) { turned.fill(1); at.rim = rim; }
      for (let more = true; more;) { more = false; glass.forEach((q, k) => { if (!clear.has(q) && skin[k].some(p => hit(p, turned))) { clear.add(q); skin[k].forEach(p => mark(p, turned)); more = true; } }); }      // 碰到玻璃的, 那一件玻璃整個重畫
      for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) if (turned[y * tw + x]) { const x0 = x; while (x < tw && turned[y * tw + x]) x++; redo.push([x0 * 16, y * 16, Math.min(W, x * 16), Math.min(H, y * 16 + 16)]); }
      if (sunny && at.sun) { const [a, b] = this.span; this.sunW.set(at.sunW.subarray(a * M, b * M), a * M); this.sunI.set(at.sunI.subarray(a * M, b * M), a * M); yield* this.cast(moving.filter(q => !q.i.noShadow), back, [a, b]); }
      for (const [x0, y0, x1, y1] of redo) for (let y = y0; y < y1; y++) { const a = y * W + x0, b = y * W + x1; deep.set(at.deep.subarray(a, b), a); this.ix.set(at.ix.subarray(a, b), a); who.set(at.who.subarray(a, b), a); im.fill(0, a, b); }
      for (const q of moving) if (!q.m.clear) this.dots(q, cam); this.shade(now, redo, { foot, lit }, light, false, false); this.dirty = next; fix = redo; only = turned;
    } else {
      if (sunny) { if (sunUp) now.forEach((q, n) => Object.assign(q, this.old!.now[n])); else { yield* this.cast(now, back); this.old = { key: same, M, angle, age: 0, now: now.map(({ c, u, w }) => ({ c, u, w })) }; } }
      wipe(); for (const q of few ? [...solid].reverse() : solid) for (let j = 0; j < q.m.n; j += cut) { yield; this.dots(q, cam, undefined, j, j + cut); }
      if (still) {
        const N = W * H, B = BIG * BIG, keep = this.layer ??= { key, puts, move: new Map(), rim, sun: false, deep: new Float32Array(N), ix: new Int32Array(N), who: new Uint8Array(N), sunW: new Float32Array(sunny || face ? B : 0), sunI: new Uint8Array(sunny || face ? B : 0) }; if (sunny && !keep.sunW.length) { keep.sunW = new Float32Array(B); keep.sunI = new Uint8Array(B); }
        Object.assign(keep, { key, puts: [...puts], move: new Map(), rim, sun: false }); keep.deep.set(deep); keep.ix.set(this.ix); keep.who.set(who); this.dirty.fill(foot || lit ? 1 : 0); this.span = [0, 0];
      }
      for (let y = 0; y < H; y += 160) { yield; this.shade(now, [[0, y, W, Math.min(H, y + 160)]], { foot, lit }, light, false, few); }
    }
    const over = fix[0] === all ? glass : glass.filter(q => clear.has(q));
    if (over.length) { this.pane(this.panes(over.map(q => q.i))); for (const q of over) this.dots(q, cam); this.shade(now, over.map(q => { const b = this.rect(q.i), [hx, hy] = q.i.hop ?? [0, 0]; return [Math.max(0, Math.floor((b.x + hx) * F) - 3), Math.max(0, Math.floor((b.y + hy) * F) - 3), Math.min(W, Math.ceil((b.x + b.w + hx) * F) + 3), Math.min(H, Math.ceil((b.y + b.h + hy) * F) + 3)]; }), { foot, lit }, light, true, few); }
    const pts = this.lines?.({ v, t, cs, cam, still: iso || face }); if (pts) for (let i = 0; i < pts.length; i += 7) { const x = Math.floor((pts[i] + .5) * F), y = Math.floor((pts[i + 1] + .5) * F), z = 1100 - pts[i + 2] * 1500, o = y * W + x, f = pts[i + 6] * F; if (x < 0 || y < 0 || x >= W || y >= H || z <= deep[o] || f <= 0 || only && !only[(y >> 4) * ((W + 15) >> 4) + (x >> 4)]) continue; deep[o] = z; const c = im[o], al = (c >>> 24) * (1 - f), A = 255 * f + al, mixed = (v: number, b: number) => Math.min(255, Math.round((255 * v * F + (c >>> b & 255) * al / 255) * 255 / A)); im[o] = (Math.round(A) << 24 | mixed(pts[i + 5], 16) << 16 | mixed(pts[i + 4], 8) << 8 | mixed(pts[i + 3], 0)) >>> 0; }      // 後面有東西的, 疊上去
    const e = rim + 1; for (const [x0, y0, x1, y1] of fix) { const a = Math.max(0, x0 - e), b = Math.min(W, x1 + e); for (let y = Math.max(0, y0 - e); y < Math.min(H, y1 + e); y++) this.show.set(im.subarray(y * W + a, y * W + b), y * W + a); } if (rim) this.edge(rim, fix); if (this.cv.width !== W || this.cv.height !== H) { this.cv.width = W; this.cv.height = H; } this.g.putImageData(this.out, 0, 0);
  }

  /** 從太陽看一次: 每一格往太陽最近的是多遠、是哪一件。face: 箱子的哪幾面朝著太陽 */
  private *cast(now: Now[], face: boolean[], more?: number[], rows = [1, BIG]): Generator<undefined, void> {
    this.lit = true; const { sunW, sunI, M } = this, soft = this.plan.soft, N = M * M, cut = M === BIG ? CUT : 1e9, span = [M, 0]; if (!more) { sunW.fill(FAR, 0, N); sunI.fill(0, 0, N); }
    for (const q of now) if (!q.i.noShadow && (q.n || soft)) for (let j = 0; j < q.m.n; j += cut) { yield; this.beam(q, face, rows, span, j, j + cut); }
    const lo = Math.max(0, span[0] - 2), hi = Math.min(M, span[1] + 3); if (more) this.span = [lo, Math.max(lo, hi)]; if (soft) { yield; this.tile(lo, hi, more); }
  }
  /** 一件的第 from 到 to 點, 從太陽看過去。span: 碰到哪幾列 */
  private beam(q: Now, face: boolean[], [b0, b1]: number[], span: number[], from: number, to: number) {
    const { sunW, sunI, M } = this, full = M === BIG, { m, c, u, w } = q, bit = q.mode === 'front' || q.t >= .25 ? q.mode === 'front' ? q.ka : (q.ka + 1) & 3 : q.ka, T = m.tone, { rec } = m, sh = bit * 8, list = this.seen(m, bit), solid = new Uint8Array(256), c0 = c[0] + M / 2 - this.plan.sun[0] * M / this.plan.sun[2] - (full ? 0 : .5), u0 = u[0] + M / 2 - this.plan.sun[1] * M / this.plan.sun[3] - (full ? 0 : .5), c1 = c[1], c2 = c[2], u1 = u[1], u2 = u[2], u3 = u[3], w0 = w[0], w1 = w[1], w2 = w[2]; let [lo, hi] = span;
    for (let x = 0; x < m.kinds; x++) { const a = T[x * 4 + 3]; solid[x] = a < 102 ? 0 : a < 191 ? q.n | 128 : q.n; if (a >= 102 && !q.n) solid[x] = 64; } let see = 1; if (!q.spin) for (let g = 0; g < 4; g++) if (face[g]) see |= 2 << ((g - q.i.k) & 3); if (q.spin || !m.same) see = 31;   // 四個方向不一樣的, 背面的格子不齊, 全部都要算
    for (const [j0, j1, kind, casts] of m.parts) {
      if ((!casts && !q.n) || (kind && !(kind & see))) continue;
      for (let h = Math.max(j0, from), h1 = Math.min(list ? list.length : j1, to); h < h1; h++) {
        const J = (list ? list[h] : h) * 4; if (!(rec[J + 3] >> sh & see) || !(rec[J + 1] >> bit & 1)) continue; const id = solid[rec[J + 2] >> sh & 255]; if (!id) continue; const X = rec[J], x = X & 2047, y = X >>> 11 & 2047, a = (c0 + c1 * x + c2 * y) | 0, b = (u0 + u1 * x + u2 * y + u3 * (X >>> 22)) | 0, e = w0 + w1 * x + w2 * y; if (a < 1 || b < b0 || a > M - 3 || b > M - 3 || b > b1) continue; if (b < lo) lo = b; if (b > hi) hi = b; let o = b * M + a;
        if (full) { o -= M + 1; for (let r = 0; r < 3; r++, o += M) { if (e > sunW[o]) { sunW[o] = e; sunI[o] = id; } if (e > sunW[o + 1]) { sunW[o + 1] = e; sunI[o + 1] = id; } if (e > sunW[o + 2]) { sunW[o + 2] = e; sunI[o + 2] = id; } } }
        else { if (e > sunW[o]) { sunW[o] = e; sunI[o] = id; } if (e > sunW[o + 1]) { sunW[o + 1] = e; sunI[o + 1] = id; } o += M; if (e > sunW[o]) { sunW[o] = e; sunI[o] = id; } if (e > sunW[o + 1]) { sunW[o + 1] = e; sunI[o + 1] = id; } }
      }
    }
    span[0] = lo; span[1] = hi;
  }
  /** 太陽那張圖每 8×8 格最近的是多遠 */
  private tile(lo: number, hi: number, more?: number[]) {
    const { sunW, sunI, M } = this, B = M >> 3, all = !more || this.far[0].length !== B * B; if (all) { this.far = [0, 1].map(() => new Float32Array(B * B)); this.tiles = [0, 1].map(() => new Float32Array(B * B).fill(FAR)); }
    const y0 = all ? 0 : Math.min(more![1] > more![0] ? more![0] : M, lo) >> 3, y1 = all ? B : Math.min(B, (Math.max(more![1], hi) + 7) >> 3), [fa, fb] = this.far;      // 只有動到的那幾列要重看
    for (let y = y0 * 8, o = y * M; y < y1 * 8; y++) for (let x = 0, t = (y >> 3) * B; x < B; x++, t++) { let a = y & 7 ? fa[t] : FAR, b = y & 7 ? fb[t] : FAR; for (let e = o + 8; o < e; o++) { const w = sunW[o]; if (w > a) a = w; if (w > b && sunI[o] !== 64) b = w; } fa[t] = a; fb[t] = b; }
    this.far.forEach((f, k) => { const wide = this.tiles[k]; for (let y = Math.max(1, y0 - 1); y < Math.min(B - 1, y1 + 1); y++) for (let x = 1; x < B - 1; x++) { let a = FAR; for (let t = (y - 1) * B + x - 1, r = 0; r < 3; r++, t += B) a = Math.max(a, f[t], f[t + 1], f[t + 2]); wide[y * B + x] = a; } });
  }
  /** 停在斜角, 這一件算好的影子蓋在哪裡: 畫面的欄、列, 圖裡的欄、列, 寬、高 */
  private spot(i: Put, v: number) {
    const { plan: { mid, box: [NX, NY] } } = this, m = !i.noShadow && (this.items.get(i.id) as unknown as Dots).mask?.[((i.spin ? i.k + Math.round(i.spin.a / 90) : i.k) + v) & 3]; if (!m) return null; const [x, y] = this.home(i, v, true), [sx, sy, w, h, ax, ay] = m, off = i.rail ? 4 : 0;
    return [Math.round(mid[0] + x - y - (v & 1 ? NY - NX : NX - NY) / 2 - ax + off), Math.round(mid[1] + ((x + y) >> 1) - (NX + NY) / 4 - i.o[2] - ay + off), sx, sy, w, h];
  }
  /** 停在斜角, 地上的影子: 每一件算好的影子蓋上去 */
  private stamp(list: Put[], v: number) {
    const { mask, stamps, plan: { size: [W, H] } } = this; mask.fill(0);
    for (const i of list) {
      const m = this.spot(i, v); if (!m) continue; const [X, Y, sx, sy, w, h] = m; for (let b = Math.max(0, -Y); b < h && Y + b < H; b++) for (let a = Math.max(0, -X), s = (sy + b) * stamps!.w + sx, o = (Y + b) * W + X; a < w && X + a < W; a++) if (stamps!.on[s + a]) mask[o + a] = 1;
    }
  }

  /** 一件的每一點畫在哪個像素: 近的留下 */
  private dots(q: Now, cam: number[], [cx0, cy0, cx1, cy1] = [0, 0, this.w, this.h], from = 0, to9 = 1e9) {
    const { deep, ix, who, w: W, h: H, f: F, plan: { mid, box: [NX, NY] } } = this, { m, n, i, ka } = q, { rec } = m, [hx, hy] = i.hop ?? [0, 0], up = i.top ? 900 : 0, lift = !!(hx || hy || i.spin?.up), kb = (ka + 1) & 3, foot = new Uint8Array(256); if (n) for (let x = 0; x < m.kinds; x++) { const a = m.tone[x * 4 + 3]; foot[x] = a > 38 && a < 90 ? 1 : 0; }
    if (q.mode !== 'move') {
      const [qx, qy] = quarter(m.shape[0], m.shape[1], ka), odd = q.v & 1, bx = odd ? NY : NX, by = odd ? NX : NY, [h0, h1] = q.home, sh = ka * 8, list = this.seen(m, ka), rest = q.mode === 'rest', x0 = Math.floor(mid[0] + hx + .5), y0 = Math.floor(mid[1] + hy + .5) - i.o[2], over = m.over?.[ka], { to, two } = m, step = Math.floor(h0 * 1.25 + .5) - Math.trunc(bx * 5 / 8), c = h0 - h1 - Math.trunc((bx - by) / 2), e = Math.trunc((bx + by) / 4), y4 = Math.trunc(by / 4), half = (bx + by) / 2;
      const back = m.back[ka], [A, B] = ka & 1 ? [m.shape[1], m.shape[0]] : m.shape, ty = (m.shape[1] + 7) >> 3, [[u0, ua, ub], [v0, va, vb]] = quarter(A, B, (4 - ka) & 3);
      if (!from) for (const { z: fz, grid } of m.flats) for (let py = cy0; py < cy1; py++) {
        const row = py - y0 + fz, line = py * W;
        if (rest) { const S = 2 * (row + e) - h0 - h1, D0 = Math.max(-S - 1, S - 2 * B + 1), D1 = Math.min(2 * A - S, S + 1); for (let D = Math.max(D0, cx0 - x0 - c), D9 = Math.min(D1, cx1 - 1 - x0 - c); D <= D9; D++) { const T = S + ((S ^ D) & 1), a = (T + D) >> 1, b = (T - D) >> 1; if (a < 0 || b < 0 || a >= A || b >= B) continue; const u = u0 + ua * a + ub * b, v = v0 + va * a + vb * b, j = grid[((u >> 3) * ty + (v >> 3)) << 6 | (u & 7) << 3 | (v & 7)]; if (j < 0) continue; const dz = Math.fround(T + h0 + h1 + fz + i.o[2] + up), o = line + x0 + c + D; if (dz > deep[o] || dz === deep[o] && n < (who[o] & 127)) { deep[o] = dz; ix[o] = j; who[o] = n; } } continue; }
        for (const b of [2 * (row + y4) + 1 - h1, 2 * (row + y4) - h1]) { if (b < 0 || b >= B) continue; const dz0 = (b + h1 + .5 - by / 2) * 1.41421 + half + fz + i.o[2] + up; for (let px = Math.max(cx0, x0 + step), p9 = Math.min(cx1, x0 + step + 2600); px < p9; px++) { const a = back[px - x0 - step]; if (a < 0) continue; const u = u0 + ua * a + ub * b, v = v0 + va * a + vb * b, j = grid[((u >> 3) * ty + (v >> 3)) << 6 | (u & 7) << 3 | (v & 7)]; if (j < 0) continue; const dz = Math.fround(dz0 + (!n && rec[j * 4 + 1] >> ka + 8 & 1 ? 2.2 : 0)), o = line + px; if (dz > deep[o] || dz === deep[o] && n < (who[o] & 127)) { deep[o] = dz; ix[o] = j; who[o] = n; } } }
      }
      for (const [j0, j1, , , plane] of m.parts) if (!plane) for (let g = Math.max(j0, from), g1 = Math.min(list ? list.length : j1, to9); g < g1; g++) {
        const j = list ? list[g] : g, J = j * 4, u = rest || !over ? 0 : over[j]; if (u === 255 || (!u && !(rec[J + 1] >> ka & 1))) continue; const ring = foot[u ? u - 1 : rec[J + 2] >> sh & 255]; if (ring && lift) continue; const X = rec[J], x = X & 2047, y = X >>> 11 & 2047, Z = X >>> 22, z = Z + i.o[2], a = qx[0] + qx[1] * x + qx[2] * y, b = qy[0] + qy[1] * x + qy[2] * y; let px: number, py: number, dz: number, more = 0;
        if (rest) { px = x0 + a - b + c; py = y0 + ((a + b + h0 + h1) >> 1) - e - Z; dz = a + b + h0 + h1 + z + (ring ? .6 : 0) + up; } else { px = x0 + step + to[ka][a]; more = two[ka][a]; py = y0 + ((b + h1) >> 1) - y4 - Z; dz = (b + h1 + .5 - by / 2) * 1.41421 + half + z + (!n && rec[J + 1] >> ka + 8 & 1 ? 2.2 : ring ? .6 : 0) + up; }
        if (py < cy0 || py >= cy1 || px + more < cx0 || px >= cx1 || px < 0 || px + more >= W) continue; const o = py * W + px, id = ring ? n | 128 : n; dz = Math.fround(dz); if (dz > deep[o] || dz === deep[o] && n < (who[o] & 127)) { deep[o] = dz; ix[o] = j; who[o] = id; } if (more && (dz > deep[o + 1] || dz === deep[o + 1] && n < (who[o + 1] & 127))) { deep[o + 1] = dz; ix[o + 1] = j; who[o + 1] = id; }
      }
      return;
    }
    const { r, cs: [c, s], t } = q, at = t < .25 ? ka : kb, sh = at * 8, sm = (t < .5 ? ka : kb) * 8, list = this.seen(m, at), f = camera0(cam, r), fat = m.step, hw = fat * cam[0] * Math.max(Math.abs(c), Math.abs(s)), hh = fat * cam[1] * Math.max(Math.abs(c), Math.abs(s)), cx = mid[0] + hx + .5 - .5 * cam[2], cy = mid[1] + hy + .5, near = q.spin ? 0 : smooth(.75, 1, cam[2]), lid = m.clear ? Math.round(m.clear[2][1] * this.plan.vh) - 1 : 9999, keep = t < .25 ? 1 - smooth(.06, .24, t) : smooth(.26, .44, t), half = (NX + NY) / 2 + up;
    const [sx, sy] = m.shape, [qx] = quarter(sx, sy, kb), ends = (x: number) => { const y = Math.max(0, x + (m.step - 1) * (qx[1] + qx[2])), a = Math.min(x, y), b = Math.max(x, y); return [m.to[kb][a], m.to[kb][b] + m.two[kb][b] + 1, 1.25 * (a + b + 1) / 2]; }, slide = near ? new Float32Array(2048).map((_, x) => { const [a, b, c] = ends(x); return ((a + b) / 2 - c) * near * F; }) : null, swell = near ? new Float32Array(2048).map((_, x) => { const [a, b] = ends(x); return mix(1, (b - a) / (1.25 * m.step), near); }) : null, gx = c + s > 0 ? 0 : 2, gy = c - s > 0 ? 1 : 3, see = 1 | 2 << ((gx - i.k) & 3) | 2 << ((gy - i.k) & 3), side = see & 30, mv = (fat - 1) / 2, x1 = f[1] * F, x2 = f[2] * F, y1 = f[4] * F, y2 = f[5] * F, z1 = f[7], z2 = f[8], x0 = (cx + f[0] - hw) * F - .5 + mv * (x1 + x2), y0 = (cy + f[3] - hh - .5 - mv) * F - .5 + mv * (y1 + y2), z0 = f[6] + half, tall = (hh * 2 + fat) * F, flat = Math.max(1, hh * 2 * F), thick = Math.max(1, hw * 2 * F), soft = n > 0, lidded = lid < 999, z9 = z0 + mv * (z1 + z2 + 1.6);
    const half2 = m.step - 1, ty = (((sy + half2) >> half2) + 7) >> 3, det = x1 * y2 - x2 * y1, ax = y2 / det, ay = -y1 / det, bx = -x2 / det, by = x1 / det;      // 往右一個像素、往下一個像素, 是平面上的幾格
    if (!from) for (const { z, grid } of m.flats) for (let row = 0; row < H; row++) {
      const P = .5 - (cx + f[0]) * F, Q = row + .5 - (cy + f[3] - .5 - z) * F; let u = P * ax + Q * bx + .5, v = P * ay + Q * by + .5, c0 = 0, c1 = W; for (const [k, g, n] of [[u, ax, sx], [v, ay, sy]]) { if (Math.abs(g) < 1e-9) { if (k < 0 || k >= n) c1 = 0; continue; } const a = -k / g, b = (n - k) / g; c0 = Math.max(c0, Math.ceil(Math.min(a, b))); c1 = Math.min(c1, Math.ceil(Math.max(a, b))); }
      u += c0 * ax; v += c0 * ay; for (let o = row * W + c0, o1 = row * W + c1; o < o1; o++, u += ax, v += ay) {
        let x = u | 0, y = v | 0; if (slide) { const k = slide[qx[0] + qx[1] * x + qx[2] * y]; x = u - k * ax | 0; y = v - k * ay | 0; } if (x >= sx || y >= sy || x < 0 || y < 0) continue; const dz = z0 + z1 * x + z2 * y + z; if (dz <= deep[o]) continue; x >>= half2; y >>= half2; const j = grid[((x >> 3) * ty + (y >> 3)) << 6 | (x & 7) << 3 | (y & 7)]; if (j >= 0) { deep[o] = dz; ix[o] = j; who[o] = n; }
      }
    }
    for (const [j0, j1, kind, , plane] of m.parts) {
      if (plane || (kind && !(kind & see))) continue;
      for (let g = Math.max(j0, from), g1 = Math.min(list ? list.length : j1, to9); g < g1; g++) {
        const j = list ? list[g] : g, J = j * 4, op0 = rec[J + 3] >> sh; if (!(op0 & see) || !(rec[J + 1] >> at & 1)) continue; const X = rec[J], x = X & 2047, y = X >>> 11 & 2047, z = X >>> 22; let id = n, add = 0; if (soft && foot[rec[J + 2] >> sm & 255]) { if (lift && foot[rec[J + 2] >> ka * 8 & 255]) continue; id = n | 128; add = .6; }
        if (lidded && z >= lid) { const ex = rec[J + 1] & 15; if (!(ex & (ex - 1))) { const g = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; if (g - Math.floor(g) > keep) continue; } }
        let px = x0 + x1 * x + x2 * y, width = thick; if (slide) { const at = qx[0] + qx[1] * x + qx[2] * y; width *= swell![at]; px += slide[at] - (width - thick) / 2; } const py = y0 + y1 * x + y2 * y - z * F, l = Math.ceil(px), e = Math.floor(px + width), b = Math.floor(py + (op0 & side ? tall : flat)); let p = Math.ceil(py); if (l < 0 || p < 0 || e >= W || b >= H) continue;
        const dz = Math.fround(z9 + z1 * x + z2 * y + z + add); for (; p <= b; p++) for (let o = p * W + l, o1 = p * W + e; o <= o1; o++) if (dz > deep[o] || dz === deep[o] && n < (who[o] & 127)) { deep[o] = dz; ix[o] = j; who[o] = id; }
      }
    }
  }

  /** 上色: 每個像素最前面的那一點, 影子問太陽那張圖 */
  private shade(now: Now[], spots0: number[][], { foot, lit }: { foot: number[] | null; lit: number[] | null }, { sun, L, len }: { sun: (x: number, y: number, z: number) => number[]; L: number[]; len: number; }, clear: boolean, few: boolean) {
    const { im, deep, ix, who, mask, sunW, sunI, w: W, plan: { box: [NX, NY], soft: tray, sun: S } } = this, sc = this.M / 2 - S[0] * this.M / S[2], su = this.M / 2 - S[1] * this.M / S[3], inside = (r: number[] | null, x: number, y: number) => !!r && x + .5 >= r[0] && y + .5 >= r[1] && x + .5 < r[2] && y + .5 < r[3];
    /** 手上這一件會落在哪裡 (暗)、能放的地方 (亮) */
    const tint = (c: number, x: number, y: number) => { const a = c & 255, b = c >>> 8 & 255, g = c >>> 16 & 255; return inside(foot, x, y) ? (0xff000000 | mix(g, 22, .45) << 16 | mix(b, 8, .45) << 8 | mix(a, 6, .45)) >>> 0 : inside(lit, x, y) ? (0xff000000 | Math.min(255, g * 1.13 + 3) << 16 | Math.min(255, b * 1.13 + 3) << 8 | Math.min(255, a * 1.13 + 3)) >>> 0 : c; };
    /** 每一件先算好的: 往哪一面看過去問太陽, 位移都是常數 */
    const pre = now.map(q => {
      const [c, s] = q.cs, off = (x: number, y: number, z: number) => { const o = sun(x, y, z); return [q.c[0] + sc + o[0], q.u[0] + su + o[1], q.w[0] + o[2] + (q.soft ? 3.6 : 1.6)]; }, sx = c + s > 0 ? 1 : -1, sy = c - s > 0 ? 1 : -1, t = q.t, w = 1 - smooth(0, .16, Math.min(t, 1 - t));
      return { top: off(0, 0, 1), X: off(sx * c, sx * s, 0), Y: off(-sy * s, sy * c, 0), F: off(.7071, .7071, 0), l: off(0, 1, 0), r: off(1, 0, 0), gx: (((sx > 0 ? 0 : 2) - q.i.k) & 3) + 1, gy: (((sy > 0 ? 1 : 3) - q.i.k) & 3) + 1, lx: smooth(.2, .5, sx * (c * L[0] + s * L[1]) / len), ly: smooth(.2, .5, sy * (c * L[1] - s * L[0]) / len), xy: t < .5 ? smooth(.2, .45, t) : 1, w, at: t < .25 ? q.ka : (q.ka + 1) & 3, kind: q.mode === 'move' ? q.m.kinds2[q.ka]!.of : null, la: ((1 - q.ka) & 3) + 1, lb: ((0 - q.ka) & 3) + 1 };
    });
    const { M, reach, tiles } = this, B = M >> 3;
    /** 盤子的影子分三階: 附近九個點有幾個被擋。附近整塊都沒東西的先放掉 */
    const around = (c: number, r: number, e: number, items: boolean) => { if (c < 3 || r < 3 || c > M - 4 || r > M - 4 || tiles[items ? 1 : 0][(r >> 3) * B + (c >> 3)] < e) return 0; const k = r * M + c; let s = 0; if (few) { for (let g = 5; g < 9; g++) if (sunW[k + reach[g]] >= e) s++; return s > 2 ? 2 : s > 0 ? 1 : 0; } for (let g = 0; g < 9; g++) { const h = k + reach[g]; if (sunW[h] >= e && (!items || (sunI[h] & 127) !== 64)) s++; } return s > 5 ? 2 : s > 1 ? 1 : 0; };
    /** 往太陽的路上是哪一件 (0 沒有, 64 盤子, 不擋同一件的加 128) */
    const ask = (c: number, r: number, e: number) => { if (c < 0 || r < 0 || c >= M || r >= M) return 0; const k = r * M + c; return sunW[k] >= e ? sunI[k] : 0; };
    for (const [x0, y0, x1, y1] of spots0) for (let y = y0; y < y1; y++) for (let o = y * W + x0, end = y * W + x1; o < end;) {
      if (deep[o] === FAR) { o++; continue; } const n = who[o] & 127, q = now[n], m = q.m; if (clear !== !!m.clear) { o++; continue; }
      const p = pre[n], { rec } = m, { lut, soft, mode } = q, [, c1, c2] = q.c, [, u1, u2, u3] = q.u, [, w1, w2] = q.w, [Tc, Tu, Tw] = p.top, move = mode === 'move', sh = (move ? p.at : q.ka) * 8, mine = (h: number) => h === n || (tray && h === 64) ? 1 : 0, spots = !n && !!(foot || lit), ground = !n && !tray;
      if (move) {
        const kind = p.kind!, [Xc, Xu, Xw] = p.X, [Yc, Yu, Yw] = p.Y, { gx, gy, lx, ly, xy, w, at } = p, D = soft ? 13 : 9, fade = ground ? 1 - w : soft ? 2 : 1; let was = -1, old = 0;      // 同一點佔好幾個像素的, 顏色算一次就好
        for (; o < end && deep[o] !== FAR && (who[o] & 127) === n; o++) {
          const j = ix[o]; if (j === was) { im[o] = old; continue; } was = j; const J = j * 4, X = rec[J], x = X & 2047, y = X >>> 11 & 2047, g = rec[J + 3] >> sh, dc = c1 * x + c2 * y, du = u1 * x + u2 * y + u3 * (X >>> 22), dw = w1 * x + w2 * y; let d = 0;
          if (ground && (x < 12 || y < 12 || x >= NX - 12 || y >= NY - 12)) d = 0;
          else if (g & 1) { if (soft) d = around(Tc + dc | 0, Tu + du | 0, Tw + dw, false); else { const h = ask(Tc + dc | 0, Tu + du | 0, Tw + dw); d = n ? mine(h) : h ? 1 : 0; } }
          else { const a = g >> gx & 1, b = g >> gy & 1; let u = 0, v = 0; if (a && lx) { const h = ask(Xc + dc | 0, Xu + du | 0, Xw + dw); if (n ? mine(h) : h) u = lx; } if (b && ly) { const h = ask(Yc + dc | 0, Yu + du | 0, Yw + dw); if (n ? mine(h) : h) v = ly; } d = fade * (a && b ? v + (u - v) * xy : a ? u : v); }
          if (soft) { if (w) { const b = rec[J + 1] >> 16 + 2 * at & 3; if (b > d) d += (b - d) * w; } d = d * 4 + .5 | 0; } else d = d * 8 + .5 | 0;
          let c = lut[kind[j] * D + d]; if (spots && g & 1) c = tint(c, x, y); im[o] = old = c;
        }
        continue;
      }
      const rest = mode === 'rest', { la, lb } = p, over = m.over?.[q.ka], [lc, lu, lw] = p.l, [rc, ru, rw] = p.r, [Fc, Fu, Fw] = p.F, ka = q.ka;
      for (; o < end && deep[o] !== FAR && (who[o] & 127) === n; o++) {
        const j = ix[o], J = j * 4, X = rec[J], x = X & 2047, y = X >>> 11 & 2047, z = X >>> 22, G = rec[J + 1]; let f: number, d: number, k = rec[J + 2] >> sh & 255;
        if (rest) {
          const g = rec[J + 3] >> sh; f = g & 1 ? 0 : g >> la & 1 ? 1 : g >> lb & 1 ? 2 : 0; d = G >> ka + 4 & 1;
          if (tray) { const dc = c1 * x + c2 * y, du = u1 * x + u2 * y + u3 * z, dw = w1 * x + w2 * y; if (soft) { d = G >> 16 + 2 * ka & 3; if (f < 2 && d < 2) d = Math.max(d, f ? around(lc + dc | 0, lu + du | 0, lw + dw, true) : around(Tc + dc | 0, Tu + du | 0, Tw + dw, true)); } else if (!d) d = (f === 0 ? ask(Tc + dc | 0, Tu + du | 0, Tw + dw) : f === 1 ? ask(lc + dc | 0, lu + du | 0, lw + dw) : ask(rc + dc | 0, ru + du | 0, rw + dw)) === 64 ? 1 : 0; }
          else if (!n) d = !f && x >= 12 && y >= 12 && x < NX - 12 && y < NY - 12 && (mask[o] || inside(foot, x, y)) ? 1 : 0;
        } else {
          const u = over ? over[j] : 0; f = G >> ka + 12 & 1; d = G >> ka + 8 & 1; if (u) k = u - 1;
          if (n ? tray && !d : true) { const c = (f ? Fc : Tc) + c1 * x + c2 * y | 0, r = (f ? Fu : Tu) + u1 * x + u2 * y + u3 * z | 0, e = (f ? Fw : Tw) + w1 * x + w2 * y; if (soft) d = f ? ask(c, r, e) ? 2 : 0 : around(c, r, e, false); else if (n) d = ask(c, r, e) === 64 ? 1 : 0; else d = x >= 12 && y >= 12 && x < NX - 12 && y < NY - 12 && (ask(c, r, e) || (!f && inside(foot, x, y))) ? 1 : 0; }
        }
        let c = lut[k | f << 8 | d << 10]; if (spots && !f) c = tint(c, x, y); im[o] = c;
      }
    }
  }
  /** 玻璃: 隔著它看到的東西亮一兩階。三角形一列一列填, 前面有東西的不填 */
  private pane(p: Float32Array) {
    const { im, deep, w: W, h: H, f: F } = this;
    for (let i = 0; i < p.length; i += 21) {
      for (const k of [0, 7, 14]) { p[i + k] *= F; p[i + k + 1] *= F; }
      const [ax, ay, az, white] = p.subarray(i, i + 4), [bx, by, bz] = p.subarray(i + 7, i + 10), [cx, cy, cz] = p.subarray(i + 14, i + 17), area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay); if (Math.abs(area) < 1e-6 || white <= 0) continue;
      for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy) - .5)), y1 = Math.min(H - 1, Math.floor(Math.max(ay, by, cy) - .5)); y <= y1; y++) for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - .5)), x1 = Math.min(W - 1, Math.floor(Math.max(ax, bx, cx) - .5)); x <= x1; x++) {
        const X = x + .5 - ax, Y = y + .5 - ay, u = (X * (cy - ay) - (cx - ax) * Y) / area, v = ((bx - ax) * Y - X * (by - ay)) / area; if (u < 0 || v <= 0 || u + v > 1) continue; const o = y * W + x; if (1100 - (az + u * (bz - az) + v * (cz - az)) * 1500 <= deep[o]) continue;
        const c = im[o], al = c >>> 24, A = 255 * white + al * (1 - white), m = (s: number) => Math.round((255 * white * 255 + (c >>> s & 255) * al * (1 - white)) / A); im[o] = (Math.round(A) << 24 | m(16) << 16 | m(8) << 8 | m(0)) >>> 0;
      }
    }
  }
  /** 能動的東西外面一圈亮邊 */
  private edge(rim: number, spots: number[][]) {
    const { show, deep, who, stars, w: W, h: H } = this, by = [rim, -rim, rim * W, -rim * W], slack = rim * 3 + 2, e = rim * 2 + 1, seen: number[] = [];
    for (const [x0, y0, x1, y1] of spots) for (let y = Math.max(rim, y0 - e); y < Math.min(H - rim, y1 + e); y++) for (let o = y * W + Math.max(rim, x0 - e), z = y * W + Math.min(W - rim, x1 + e); o < z; o++) { const w = who[o]; if (!w || w > 127 || !stars[w]) continue; for (let k = 0; k < 4; k++) { const q = o + by[k], z = who[q]; if ((z > 127 ? 0 : z) !== w && deep[o] > deep[q] - slack) seen.push(q); } }
    for (const q of seen) show[q] = 0xffe6fbff;
  }
  pick(x: number, y: number, r: number, want: (n: Put) => boolean) {
    const { who, deep, last, w: W, h: H, f } = this, n = Math.ceil(r), X = Math.floor(x), Y = Math.floor(y); let best: Put | null = null, far = r + .01;
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { const a = Math.floor((X + i + .5) * f), b = Math.floor((Y + j + .5) * f), d = Math.hypot(i, j); if (a < 0 || b < 0 || a >= W || b >= H || d >= far) continue; const o = b * W + a, p = deep[o] === FAR ? null : last[who[o] > 127 ? 0 : who[o]]; if (p && want(p)) { best = p; far = d; } }
    return best;
  }
}
/** 轉過去的一點畫在哪裡: 欄、列、深度, 各是 [常數, X, Y] */
function camera0(cam: number[], [x0, x1, x2, y0, y1, y2, z0]: number[]) { return [cam[0] * (x0 - y0), cam[0] * (x1 - y1), cam[0] * (x2 - y2), cam[1] * (x0 + y0) - z0, cam[1] * (x1 + y1), cam[1] * (x2 + y2), x0 + y0 + z0, x1 + y1, x2 + y2]; }
