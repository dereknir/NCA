/**
 * 觀眾舉起來的那隻手臂 — 給一個姿勢, 畫出來。圖上只有少一隻手臂的身體和頭 (crowd-<光>.webp 的 body、head), 手臂夾在中間, 當場算:
 * 擺到哪裡、多大都是連續的, 換人和打斷才接得起來, 不用為每一種揮法存一整排圖。
 *
 * 1 格 2 公分, 粗細和長短照日本人的尺寸; 骨架有前後, 手往前伸的時候從後面看會變短。關節一律落在格子上, 動的時候邊緣才不會閃。
 * 顏色照圖上的算法: 每一格先決定材質和多亮 (階, 半階一格), 最後照那一種光換成顏色。數字在 hallArm.json。
 */
import A from './hallArm.json' with { type: 'json' };

export type ArmTone = 'dim' | 'veil' | 'live' | 'hot' | 'tv';
/** 一個姿勢: 肩抬了多少 (0–1), 上臂離下垂幾度、往前轉幾度 (0 往旁邊, 90 往前), 前臂離下垂幾度、往前轉幾度, 手往外倒幾度 */
export type Pose = readonly [number, number, number, number, number, number];
type Pt = readonly [number, number];
type Hand = keyof typeof A.hand;

/** 畫布: 多寬、多高, 身體的中線在哪 */
export const [ARM_W, ARM_H, ARM_X] = [72, 112, 36];
const N = ARM_W * ARM_H, RAD = Math.PI / 180, GLOW = 4;     // GLOW 手的亮邊最亮到幾階: 再亮手指就糊成一片白
const clamp = (v: number, a: number, b: number) => v < a ? a : v > b ? b : v;

export const PEOPLE = A.people.map(p => {
  const [h, man, sw, arm, hand, rest, top, skin, cloth, trim, body] = p as [number, number, number, 1 | -1, string, string, string, number, number, number, string], k = sw / (man ? 10.5 : 9);
  return { h: h - 1, neck: ARM_H - h + 12, sx: sw - (man ? 2.3 : 1.9), sy: man ? 6 : 5.4, man: !!man, s: arm, hand, rest, top, skin, cloth, trim, short: A.short.includes(top), body: [...body].map(c => parseInt(c, 36)), build: A.build[man].map(r => r * k), up: .186 * (h - 1), fore: .150 * (h - 1) };
});
type Who = (typeof PEOPLE)[number];

/** 肩、臂彎、腕: x 從身體中線往外, y 從脖子根。肩抬起來的時候往上、往脖子靠 */
export function joints(K: Who, [lift, a, az, b, bz]: Pose): [Pt, Pt, Pt] {
  const S: Pt = [K.sx - .3 - .9 * lift, K.sy - 1.8 * lift], E: Pt = [S[0] + K.up * Math.sin(a * RAD) * Math.cos(az * RAD), S[1] + K.up * Math.cos(a * RAD)];
  const W: Pt = [E[0] + K.fore * Math.sin(b * RAD) * Math.cos(bz * RAD), E[1] + K.fore * Math.cos(b * RAD)], at = (v: Pt, o: number): Pt => [Math.floor(v[0] + .5 - o) + o, Math.floor(v[1] + .5)];
  return [at(S, .5), at(E, 0), at(W, .5)];
}

/** 畫出來長什麼樣子只看這幾個數字: 一樣就不用重畫 */
export const armKey = (who: number, q: Pose) => `${who}:${joints(PEOPLE[who], q)}:${q[0]}:${tiltOf(q[5])}:${farOf(q[3]).drop}${farOf(q[3]).down ? 'v' : ''}`;

/* ---------- 顏色 ---------- */
const lin = (h: string) => [1, 3, 5].map(i => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c > .04045 ? ((c + .055) / 1.055) ** 2.4 : c / 12.92; });
const AMBIENT = [.26, .58, 1, 1.22, 1.38, 1.45], STAGE = [0, 0, .015, .11, .36, .92], EDGE = [0, 0, 0, .02, .18, 1], FUZZ = [0, .2, .9, 1.6, 2, 1];      // 每一階收多少暗光、舞台光、毛邊泛的白, 黑的布反的那一層薄光 (只有強光 hot 有)
const inks: Partial<Record<ArmTone, number[][]>> = {};
/** 一種光底下每個材質的十一階 (0 到 5, 半階一格), 存成像素的 32 位元 */
const inkOf = (tone: ArmTone) => inks[tone] ??= A.mats.map(([hex, sheen, dark = 0]) => {
  const [light, power, , room, fuzz = 0] = A.tones[tone] as [string, number, number, number[], number?], d = lin(hex as string), l = lin(light).map(v => v * power), thin = fuzz * (dark as number) / power / Math.max(...d);
  return Array.from({ length: 11 }, (_, i) => {
    const on = (k: number[]) => i % 2 ? (k[i >> 1] + k[(i >> 1) + 1]) / 2 : k[i >> 1];
    const c = d.map((v, j) => { const q = clamp(v * room[j] * on(AMBIENT) + v * l[j] * on(STAGE) + l[j] * on(EDGE) * (sheen as number) + l[j] * v * on(FUZZ) * thin, 0, 1); return Math.floor((q > .0031308 ? 1.055 * q ** (1 / 2.4) - .055 : q * 12.92) * 255 + .5); });
    return (255 << 24 | c[2] << 16 | c[1] << 8 | c[0]) >>> 0;
  });
});

/* ---------- 畫 ---------- */
const lv = new Float64Array(N), lit = new Float64Array(N), mat = new Int8Array(N), full = new Uint8Array(N), palm = new Uint8Array(N), solid = new Uint8Array(N);      // 階、加上亮邊的階、材質、手臂、手、身體 (最後加上手臂)
const TILTS = [-32, -16, 0, 16, 32], HANDS = Object.fromEntries(Object.entries(A.hand).map(([k, v]) => [k, v.map(r => r.split('/'))])) as Record<Hand, string[][]>;

/** 一節: 從 a 到 b, prof 是 [在哪 (0–1), 半徑]。each 收到: 第幾格、沿著手臂 0–1、橫的位置 −1…1 */
function tube(a: Pt, b: Pt, prof: Pt[], each: (i: number, t: number, v: number) => void) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1e-6, len = Math.sqrt(L2), R = Math.max(...prof.map(p => p[1])) + 1;
  const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - R + ARM_X)), x1 = Math.min(ARM_W, Math.ceil(Math.max(a[0], b[0]) + R + ARM_X)), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - R)), y1 = Math.min(ARM_H, Math.ceil(Math.max(a[1], b[1]) + R));
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const px = x + .5 - ARM_X - a[0], py = y + .5 - a[1], t = clamp((px * dx + py * dy) / L2, 0, 1); let j = 1; while (j < prof.length - 1 && t > prof[j][0]) j++;
    const [t0, r0] = prof[j - 1], [t1, r1] = prof[j], r = r0 + (r1 - r0) * (t - t0) / (t1 - t0);
    if (Math.hypot(px - t * dx, py - t * dy) <= r) each(y * ARM_W + x, t, clamp((px * dy - py * dx) / len / Math.max(r, .5), -1, 1));
  }
}

/** 手的樣子有五種, 照往外倒幾度挑最近的 */
const tiltOf = (tilt: number) => TILTS.reduce((m, v, i) => Math.abs(v - tilt) < Math.abs(TILTS[m] - tilt) ? i : m, 0);
/** 手往前伸的時候看到的是短的: 少畫哪幾列; down 還垂著, 指尖朝下 */
const farOf = (b: number) => { const far = -Math.cos(b * RAD), v = Math.abs(far); return { drop: v < .55 ? [1, 2, 4, 5] : v < .86 ? [1, 5] : [], down: far < -.2 }; };
/** 蓋一隻手。女生的手短一格 */
function stamp(K: Who, W: Pt, b: number, tilt: number) {
  const { drop, down } = farOf(b), art = HANDS[(K.hand === 'flat' ? 'wave' : K.hand) as Hand][tiltOf(tilt)].filter((_, j) => !drop.includes(j) && (K.man || j !== 3)), rows = down ? [...art].reverse() : art, w = rows[0].length, x0 = Math.floor(ARM_X + W[0] - w / 2 + .5), y0 = (down ? W[1] + rows.length - 2 : W[1] + 1) - rows.length + 1;
  rows.forEach((r, j) => { for (let i = 0; i < w; i++) {
    const c = r[K.s < 0 ? w - 1 - i : i], x = x0 + i, y = y0 + j; const at = y * ARM_W + x; if (c === '.' || x < 0 || x >= ARM_W || y < 0 || y >= ARM_H || solid[at]) continue;
    mat[at] = K.skin; lv[at] = +c * .5; full[at] = palm[at] = 1;
  } });
}

/** 畫一隻手臂到 out (ARM_W × ARM_H 的像素), 一種光一張, 骨架和明暗只算一次。side: 舞台中央在人的哪一邊 (.7 右, 0 正前, −.7 左) */
export function drawArm(who: number, q: Pose, side: number, tones: ArmTone[], out: Uint32Array[]) {
  const K = PEOPLE[who], { s, neck } = K, [ru, re, rf, rw] = K.build, up = q[0], [S, E, W] = joints(K, q).map(([x, y]): Pt => [s * x, y + neck]), L1 = Math.hypot(E[0] - S[0], E[1] - S[1]), L2 = Math.hypot(W[0] - E[0], W[1] - E[1]);
  lv.fill(0); full.fill(0); palm.fill(0); solid.fill(0); K.body.forEach((h, r) => { for (let x = -h; x < h; x++) solid[(neck + r) * ARM_W + ARM_X + x] = 1; });
  const add = (i: number, d: number) => { lv[i] += d; }, near = (v: number, at: number, w = .5) => Math.abs(v - at) < w;
  const seg = (a: Pt, b: Pt, prof: Pt[], m: number, front: boolean, more?: (i: number, t: number, v: number) => void) => {
    const turn = s * (Math.sign(a[1] - b[1]) || 1);
    tube(a, b, prof, (i, t, v) => { if (front && solid[i]) return; mat[i] = m; lv[i] = 2 + (v * turn > .35 ? .5 : 0) - (v * turn < -.45 ? .5 : 0); full[i] = 1; more?.(i, t, v); });
  };
  // 先遠後近: 手、前臂、上臂、袖子。手和前臂在身體前面 (front), 從後面看會被身體擋住
  stamp(K, W, q[3], q[5]); seg(E, W, [[0, re], [.25, rf], [.8, rw * 1.06], [1, rw]], K.skin, true); let root = ru + .35;
  if (K.short) {
    const wide = K.top === 'bigtee', e = (wide ? .64 : .5) - .08 * up; seg(S, E, [[0, ru], [1, re]], K.skin, false);
    seg(S, [S[0] + (E[0] - S[0]) * e, S[1] + (E[1] - S[1]) * e], [[0, ru + .35], [1, ru + (wide ? 1 : .6)]], K.cloth, false, (i, t) => { if (t > .8) add(i, -.5); });      // 袖口裡面是暗的
  } else {
    const g = (A.loose as Record<string, number>)[K.top], e = 1 - .14 * up, rib = A.rib.includes(K.top); root = ru + g * .8;                             // 舉起來袖子往下滑, 露出手腕
    const weave = (i: number, d: number, v: number) => {   // 臂彎上下各一道皺紋, 袖子滑下來再多一道; 條紋、格子、鋪棉的一節一節跟著手臂走
      for (const at of [2.2, 5.4]) if (near(d - v * .8, at) && v * s < .5) add(i, -.5);
      if (K.top === 'stripe' && d % 4 < 2 || K.top === 'plaid' && (d % 5 < 1 || near(v, 0, .22))) mat[i] = K.trim; if (K.top === 'puffer' && near(d % 5, 2.5)) add(i, -1);
    };
    seg(E, [E[0] + (W[0] - E[0]) * e, E[1] + (W[1] - E[1]) * e], [[0, re + g], [.3, rf + g], [1, rw + g * .9]], K.cloth, true, (i, t, v) => { const d = t * L2 * e; if (rib && d > L2 * e - 1.6) add(i, -.5); weave(i, d, v); });
    seg(S, E, [[0, root], [1, re + g]], K.cloth, false, (i, t, v) => weave(i, (1 - t) * L1, v));
  }
  if (up > .2) { const on: number[] = []; tube([s * 2.6, neck + 2.2], S, [[0, 1.6], [1, root]], i => { if (!full[i]) on.push(i); }); for (const i of on) { mat[i] = K.cloth; lv[i] = 2.25; full[i] = 1; } }      // 肩抬起來, 跟脖子連成一片

  // 亮邊: 上緣和靠舞台中央的那一側; 另一側往外沉進暗處。身體也算在裡面, 手臂貼著身體的地方才不會勾出一條線
  for (let i = 0; i < N; i++) solid[i] |= full[i];
  const low = neck + 12, down = neck + 10, kl = clamp(.3 - .75 * side, 0, 1), kr = clamp(.3 + .75 * side, 0, 1); let y0 = ARM_H, xa = ARM_W, xb = 0;
  for (let y = 0, i = 0; y < low; y++) for (let x = 0; x < ARM_W; x++, i++) if (solid[i]) { if (y < y0) y0 = y; if (x < xa) xa = x; if (x > xb) xb = x; }
  const cx = (xa + xb) / 2, hw = Math.max(1, (xb - xa) / 2), has = (x: number, i: number) => x >= 0 && x < ARM_W && solid[i];
  const edge = (top: number) => { for (let y = 0, i = 0; y < ARM_H; y++) for (let x = 0; x < ARM_W; x++, i++) if (full[i]) {
    const cap = !y || !solid[i - ARM_W], fade = clamp(1.15 - (y - y0) / Math.max(1, down - y0), .25, 1); let v = lv[i];
    if (y < low && cap) v = Math.max(v, top - .9 * clamp(-clamp((x - cx) / hw * side, -1, 1), 0, 1));
    if (y < down && !cap) { if (!has(x - 1, i - 1)) v = Math.max(v, 2 + (top - 2) * kl * fade); if (!has(x + 1, i + 1)) v = Math.max(v, 2 + (top - 2) * kr * fade); }
    if (y > neck && !cap) for (const d of [-1, 1]) if (side * d <= .1 && !(has(x + d, i + d) && has(x + 2 * d, i + 2 * d))) v = Math.min(v, 1.5);
    lit[i] = clamp(palm[i] ? Math.min(v, GLOW) : v, 0, 5);
  } };
  let rim = 0;                                             // 亮邊最亮到幾階, 每一種光不一定一樣 (暗場的低一階)
  tones.forEach((tone, k) => {
    const ink = inkOf(tone), o = out[k], most = A.tones[tone][2] as number; if (most !== rim) edge((rim = most) - .75);
    for (let i = 0; i < N; i++) { if (!full[i]) { o[i] = 0; continue; } const v = lit[i] * 2, f = Math.floor(v), r = v - f; o[i] = ink[mat[i]][r > .5 || r === .5 && f % 2 ? f + 1 : f]; }      // 剛好一半的進到偶數
  });
}
