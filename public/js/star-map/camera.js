/* camera.js — 鏡頭: 站著、躺著、湊近望遠鏡都是同一個鏡頭 (焦距 F 格), 視窗大小不同就換一格是幾個螢幕的點。
   p 是抬頭的角度 (0 看地平線, 90 度看天頂), u 是往左右偏。看得到的範圍不准碰到地平線。 */
import { F } from './data.js';
import { PI, RAD, clamp, dot, mix, smooth } from './math.js';

export const ZENITH = PI / 2;
/** 畫面四個角 (望遠鏡裡是那個圓的邊) 都留在地平線上這麼高 */
const LOWEST = 10 * RAD;
/** 剩這麼多的時候開始越拉越重 */
const ZONE = 14 * RAD;

const basis = (p, u) => {
  const cp = Math.cos(p), sp = Math.sin(p), cu = Math.cos(u), su = Math.sin(u);
  return { right: [cu, 0, -su], up: [cp * su, -sp, cp * cu], look: [sp * su, cp, sp * cu] };
};
export const angles = d => ({ p: Math.acos(clamp(d[1], -1, 1)), u: Math.atan2(d[0], d[2]) });

export function makeCamera() {
  const cam = {
    p: ZENITH, u: 0, zoom: 1, zoomTo: 1, zoomTime: .12,
    W: 0, H: 0, phone: false, stand: 4, lying: 4, fine: 2, focal: 0, radius: 0, tele: 0, near: 0,
    view: { ...basis(0, 0), f: 1, sx: 0, sy: 0 },
    measure, room, slope, fit, seat, nudge, project, unproject, toWorld, look, reach, base: () => cam.focal * cam.zoom,
  };

  /** 躺著的一格多大: 橫的畫面上下約 55 度, 直的手機約 75 度, 對角不超過 128 度; 只挑整數個螢幕的點 */
  function cellOf(dp) {
    const { W, H } = cam, want = W >= H ? 55 : mix(55, 75, clamp((1 - W / H) / .54, 0, 1));
    let best = cam.stand, least = 1e9;
    for (let n = Math.max(2, Math.ceil(1.5 * dp)); n < 40 * dp; n++) {
      const c = n / dp, tall = 4 * Math.atan(H / (4 * F * c)) / RAD, off = Math.abs(tall - want) + (Math.hypot(W, H) / 2 / c > 255 ? 1e3 : 0);
      if (off < least - 1e-6) { least = off; best = c; }
    }
    return best;
  }
  function measure(W, H, dp) {
    const phone = W <= 820, small = W < 600;
    Object.assign(cam, { W, H, phone, stand: phone ? 2 : 4 });   // 跟地面的圖同一種格子 (--gd-c)
    cam.lying = cellOf(dp); cam.fine = Math.max(1, Math.round(cam.lying * dp / 2)) / dp; cam.focal = F * cam.lying;
    cam.radius = Math.round(Math.min(W * (small ? .62 : .48), H * .46) / cam.lying) * cam.lying;
    cam.tele = cam.radius / (2 * Math.tan((small ? 2.9 : 3.5) * RAD / 2));
  }

  /** 看向 (p, u)、焦距 f 的時候, 最低的那個角離界線還有幾度; near 是靠近望遠鏡的程度, round 把角和角之間磨圓 */
  function room(p, u, f, near, round = 0) {
    const a = cam.W / (4 * f), b = cam.H / (4 * f), k = a * a + b * b, sp = Math.sin(p), cp = Math.hypot(Math.cos(p), round), cu = Math.cos(u), su = Math.hypot(Math.sin(u), round);
    const m = Math.asin(clamp(((1 - k) * sp * cu - 2 * a * su - 2 * b * cp * Math.abs(cu)) / (1 + k), -1, 1)) - LOWEST;
    return near > 0 ? mix(m, Math.asin(clamp(sp * cu, -1, 1)) - 2 * Math.atan(cam.radius / (2 * f)) - LOWEST, smooth(.22, .68, near)) : m;
  }
  /** 往哪邊轉, 離界線會變遠 */
  function slope(p, u, f, near) {
    const h = 1e-3, e = .15;
    return [(room(p + h, u, f, near, e) - room(p - h, u, f, near, e)) / (2 * h), (room(p, u + h, f, near, e) - room(p, u - h, f, near, e)) / (2 * h)];
  }
  function fit(p, u, f, near, min = 0) {
    p = clamp(p, .02, PI - .02); u = clamp(u, .02 - PI / 2, PI / 2 - .02);   // 再過去就是地平線下面, 會從背後翻出來
    for (let i = 0; i < 40; i++) {
      const m = room(p, u, f, near) - min;
      if (m >= -1e-7) break;
      const [a, b] = slope(p, u, f, near), l = a * a + b * b;
      if (l < 1e-8) break;
      const k = Math.min(-m / l * 1.02, .08 / Math.sqrt(l));
      p += a * k; u += b * k;
    }
    return [p, u];
  }
  /** 自動轉過去要停的地方 */
  function seat(d) { const a = angles(d), [p, u] = fit(a.p, a.u, cam.focal, 0, RAD); return { p, u }; }
  /** 手拉著轉: 只有往邊上的那一份變重, 沿著邊走還是輕的。回傳有沒有拉到底 */
  function nudge(dp, du, near) {
    const n = Math.max(1, Math.ceil(Math.hypot(dp, du) / (.5 * RAD))), { f } = cam.view;
    let held = false;
    for (let i = 0; i < n; i++) {
      const m = room(cam.p, cam.u, f, near);
      let a = dp / n, b = du / n;
      if (m < ZONE) {
        const [x, y] = slope(cam.p, cam.u, f, near), l = Math.hypot(x, y), d = l > 1e-4 ? (a * x + b * y) / l : 0;
        if (d < 0) { const k = (1 - Math.max(m, 0) / ZONE) ** 2 * d / l; a -= k * x; b -= k * y; held = true; }
      }
      cam.p += a; cam.u += b;
    }
    [cam.p, cam.u] = fit(cam.p, cam.u, f, near);
    return held;
  }

  /** 這一格畫面看出去的樣子: 焦距 f (px)、畫面中心往右上偏多少 */
  function look(p, u, f, sx, sy) { cam.view = { ...basis(p, u), f, sx, sy }; }
  /** 世界的方向 → 畫面上的位置 (px) 和在不在前面 */
  function project(d) { const v = cam.view, z = dot(d, v.look), q = 2 * v.f / Math.max(1 + z, 1e-3); return [cam.W / 2 + v.sx + dot(d, v.right) * q, cam.H / 2 - v.sy - dot(d, v.up) * q, z]; }
  /** 畫面上的位置 → 鏡頭裡的方向 */
  function unproject(x, y) { const v = cam.view, a = (x - cam.W / 2 - v.sx) / (2 * v.f), b = (cam.H / 2 - y - v.sy) / (2 * v.f), k = a * a + b * b; return [2 * a / (1 + k), 2 * b / (1 + k), (1 - k) / (1 + k)]; }
  function toWorld(c) { const v = cam.view; return [0, 1, 2].map(i => c[0] * v.right[i] + c[1] * v.up[i] + c[2] * v.look[i]); }
  /** 畫面中間到角落是幾度 */
  function reach() { return 2 * Math.atan(Math.hypot(cam.W, cam.H) / 4 / cam.focal); }
  return cam;
}
