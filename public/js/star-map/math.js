/* math.js — 星圖共用的算式。向量是 [x, y, z]; 世界座標 x 右、y 前 (站著面對的方向)、z 天頂, 角度都是弧度。 */
export const { PI } = Math, RAD = PI / 180;
export const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
/** 轉最近的那一邊: 收到 −π 到 π */
export const near = a => a - 2 * PI * Math.round(a / (2 * PI));
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = a => { const l = Math.hypot(...a); return a.map(x => x / l); };
/** 繞著 z 轉 */
export const spin = (v, a) => { const c = Math.cos(a), s = Math.sin(a); return [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]]; };
export const between = (a, b) => Math.acos(clamp(dot(a, b), -1, 1));
/** 兩個方向之間, 沿著大圓走 t (可以超過 1) */
export function arc(a, b, t) {
  const o = between(a, b), s = Math.sin(o);
  if (s < 1e-5) return t < .5 ? a : b;
  const p = Math.sin(o * (1 - t)) / s, q = Math.sin(o * t) / s;
  return [a[0] * p + b[0] * q, a[1] * p + b[1] * q, a[2] * p + b[2] * q];
}
/** 固定的亂數: 每次打開都一樣 */
export const hash = i => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** 從 0 走到 1 的進度: 慢慢加快、慢慢停, 不彈。走到一半改目標, 只有速度會變, 位置不跳。T 是走完要幾秒, r 是起步 (和煞車) 占幾成 */
export class Glide {
  constructor(x, T, r = .4) { this.x = this.to = x; this.v = 0; this.T = T; this.r = r; }
  get max() { return 1 / ((1 - this.r) * this.T); }
  set(x) { this.x = this.to = x; this.v = 0; }
  step(dt) {
    const d = this.to - this.x, top = this.max, a = top / (this.r * this.T);
    if (Math.abs(d) < 1e-5 && Math.abs(this.v) < .02 * top) return this.set(this.to);
    const want = Math.sign(d) * Math.min(top, Math.sqrt(2 * a * Math.abs(d))), k = a * dt;
    this.v += clamp(want - this.v, -k * 1.6, k);
    if (d < 0 !== this.v < 0 && this.v) this.v += clamp(-this.v, -k, k);
    const next = this.x + this.v * dt;
    if (d && (this.to - next) * d <= 0) this.set(this.to); else this.x = next;
  }
}
