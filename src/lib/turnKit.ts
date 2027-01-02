/** 轉得動的兩個近看共用的: 鍵盤、方向鍵的方向、玻璃箱的線 */
import type { Stage } from './stage';
import type { Plan, XY } from './turner';

/** 左右鍵轉箱子。布置的時候焦點在一件東西上, 那是移動它 (roomEdit.ts 先接走); 小卡開著的時候不動 */
export function keys(near: Stage & { opened: boolean; readonly holding: boolean }, vp: HTMLElement) {
  addEventListener('keydown', e => {
    const n = { ArrowLeft: 1, ArrowRight: -1 }[e.key]; if (!n || !near.opened || near.holding || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || vp.hidden) return;
    const a = document.activeElement; if (a && a !== document.body && !vp.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return; near.dial!.turn(n); e.preventDefault();
  });
}
/** 畫面上的方向 -> 從第 side 面看的時候, 箱子自己的方向 */
export const sharp = (d: number[] | undefined, side: number) => { if (!d) return d; let [x, y] = d; for (let n = 0; n < side; n++) [x, y] = [y, -x]; return [x, y]; };

export interface Box { cm: XY; edge: number; top: number; edgeC: string; hi: string; dim: string }
const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255), mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);
/** 玻璃箱: 後面的線只畫在背景上, 靠近鏡頭的兩條底邊在最前面, 最近的那個角只留上下一小截 (轉開時慢慢長成整條)。右邊那片玻璃上有一道光 */
export function glass(plan: Plan, { cm: [w, d], edge: O, top: Z, ...c }: Box) {
  const { box: [NX, NY], mid, g: G, vh: VH } = plan, [EDGE, HI, DIM] = [c.edgeC, c.hi, c.dim].map(rgb), FAR = .9999, NEAR = -.9999, C = [[w, 0], [w, d], [0, d], [0, 0]], kept: Record<number, Float32Array> = {};   // 第 f 面從 C[f] 到 C[f + 1]
  const near2 = (x: number) => { const r = Math.round(x); return Math.abs(x % 1) === .5 && r % 2 ? r - 1 : r; };
  return ({ v, t, cs, cam, still }: { v: number; t: number; cs: XY; cam: number[]; still: boolean }) => {
    const even = still && t ? (x: number) => Math.floor(x + .25) : near2, rest = still && !t, key = v * 2 + (t ? 1 : 0); if (still && kept[key]) return kept[key];
    const out: number[] = [], P = (x: number, y: number, z: number) => { const a = O + x * G - NX / 2, b = O + y * G - NY / 2, X = a * cs[0] - b * cs[1], Y = a * cs[1] + b * cs[0]; return [cam[0] * (X - Y) + mid[0] - .5 * cam[2], cam[1] * (X + Y) - z * VH + mid[1], X + Y + (NX + NY) / 2 + z * VH]; };
    const line = (p: number[], q: number[], col: number[], z?: number) => { const a = P(p[0], p[1], p[2]), b = P(q[0], q[1], q[2]), n = Math.trunc(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]), 1)); for (let i = 0; i <= n; i++) { const s = i / n; out.push(even(a[0] + (b[0] - a[0]) * s), even(a[1] + (b[1] - a[1]) * s), z ?? -(a[2] + (b[2] - a[2]) * s + 14 - 1100) / 1500, ...col, 1); } };
    const side = (f: number) => (f + v) & 3, near = (f: number) => side(f) === 0 || side(f) === (t < .5 ? 1 : 3);
    for (let f = 0; f < 4; f++) {
      const a = C[f], b = C[(f + 1) % 4], s = side(f);
      line([...a, 0], [...b, 0], EDGE, near(f) ? NEAR : undefined); line([...a, Z], [...b, Z], s === 1 ? mix(DIM, EDGE, t) : s === 0 ? mix(EDGE, DIM, t) : EDGE, FAR); line([...b, 0], [...b, Z], EDGE, FAR);
      if (s === (t < .5 ? 0 : 3)) { const e = Math.abs(1 - 2 * t); line([...b, 0], [...b, 1.1 * e], mix(EDGE, HI, e), NEAR); line([...b, Z - .4 * e], [...b, Z], EDGE, NEAR); }
      const turn = s === 0 ? 45 - t * 90 : s === 3 ? 135 - t * 90 : 999, amp = Math.max(0, Math.min(1, (45 - Math.abs(turn - 45)) / 38 * 1.1)); if (!amp) continue;   // 轉開就收細
      const L = f & 1 ? w : d, ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, H = 1.9 * amp, sz = rest ? .03 : .045, sy = rest ? .04 : .05, dots = new Map<number, number>();
      for (let i = 0, z; (z = 15.5 + i * sz) < 26.6; i++) { const m = L * .28 + (z - 15.5) * .55; for (let j = 0, y; (y = m - H + j * sy) < m + H; j++) { const q = P(a[0] + ux * y, a[1] + uy * y, z); dots.set(even(q[0]) * 8192 + even(q[1]), Math.abs(y - m) < .35 * amp ? .09 : .04); } }
      for (const [at, k] of dots) out.push(Math.floor(at / 8192), at % 8192, FAR, k, k, k, k);   // 透明的白: 後面是什麼都看得到
    }
    const pts = new Float32Array(out); if (still) kept[key] = pts; return pts;
  };
}
