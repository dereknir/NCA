/* camera.js — 鏡頭: 站著看地平線, 躺著看天頂, 湊近望遠鏡都是同一個鏡頭 (焦距 F 格), 視窗大小不同就換一格是幾個螢幕的點。
   頭只有躺下和起身會動; 躺著的時候動的是天, 不是頭, 所以怎麼推都看不到地面。 */
import { F } from './data.js';
import { PI, RAD, clamp, dot, mix } from './math.js';

export const ZENITH = [0, 0, 1];
/** 抬頭 t (0 看地平線, 1 看天頂) 的時候, 畫面的右、上、前 */
const basis = t => { const c = Math.cos(t * PI / 2), s = Math.sin(t * PI / 2); return { right: [1, 0, 0], up: [0, -s, c], look: [0, c, s] }; };
/** 躺好的時候, 一張圖的右、上、前在世界的哪個方向 (直的是右、上、前) */
export const FLAT = [[1, 0, 0], [0, -1, 0], [0, 0, 1]];

export function makeCamera() {
  const cam = {
    zoom: 1, zoomTo: 1, zoomTime: .12, W: 0, H: 0, phone: false, stand: 4, lying: 4, cell: 2, fine: 2, focal: 0, radius: 0, tele: 0, near: 0,
    view: { ...basis(0), f: 1, sx: 0, sy: 0 }, measure, project, unproject, toWorld, look, reach, base: () => cam.focal * cam.zoom,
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
    // 畫面看出去多寬照 lying 算; 真的畫的格子是 cell, 跟房間、地面一樣細: 電腦兩個點、手機一個 px
    cam.cell = phone ? 1 : Math.max(1, Math.floor(2 * dp)) / dp;
    cam.lying = cellOf(dp); cam.fine = Math.max(1, Math.round(cam.lying * dp / 2)) / dp; cam.focal = F * cam.lying;
    cam.radius = Math.round(Math.min(W * (small ? .62 : .48), H * .46) / cam.lying) * cam.lying;
    cam.tele = cam.radius / (2 * Math.tan((small ? 2.9 : 3.5) * RAD / 2));
  }

  /** 這一格畫面看出去的樣子: 抬頭 t、焦距 f (px)、畫面中心往右上偏多少 */
  function look(t, f, sx, sy) { cam.view = { ...basis(t), f, sx, sy }; }
  /** 世界的方向 → 畫面上的位置 (px) 和在不在前面 */
  function project(d) { const v = cam.view, z = dot(d, v.look), q = 2 * v.f / Math.max(1 + z, 1e-3); return [cam.W / 2 + v.sx + dot(d, v.right) * q, cam.H / 2 - v.sy - dot(d, v.up) * q, z]; }
  /** 畫面上的位置 → 鏡頭裡的方向 */
  function unproject(x, y) { const v = cam.view, a = (x - cam.W / 2 - v.sx) / (2 * v.f), b = (cam.H / 2 - y - v.sy) / (2 * v.f), k = a * a + b * b; return [2 * a / (1 + k), 2 * b / (1 + k), (1 - k) / (1 + k)]; }
  function toWorld(c) { const v = cam.view; return [0, 1, 2].map(i => c[0] * v.right[i] + c[1] * v.up[i] + c[2] * v.look[i]); }
  /** 畫面中間到角落是幾度 */
  function reach() { return 2 * Math.atan(Math.hypot(cam.W, cam.H) / 4 / cam.focal); }
  return cam;
}
