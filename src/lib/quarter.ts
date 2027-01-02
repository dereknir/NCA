/** 小物晃一下的樣子、地面的座標 (收納房間、情景箱; 打開收納箱才載)。轉過去的樣子在 itemTurn.ts、townTurn.ts */
import { canvas, type Pic } from './stage';

/** 地面上的公分 → 圖上的像素 */
export const flat = (iso: boolean, px: number) => (x: number, y: number) => iso ? [px * (x - y), px * (x + y) / 2] : [px * x, px * .4 * y];

/** 輕輕晃一下: 一列一列左右錯開。hung: 掛著的, 下面晃; 站著的是上面晃 */
export function sway(p: Pic, t: number, hung: boolean): Pic {
  const most = Math.max(2.5, Math.min(8, p.h * .1)), pad = Math.ceil(most) + 1, g = canvas(p.w + 2 * pad, p.h), now = most * Math.sin(t * Math.PI * 3) * (1 - t);
  for (let y = 0; y < p.h; y++) g.drawImage(p.im, p.sx, p.sy + y, p.w, 1, pad + Math.round(now * (hung ? y : p.h - y) / p.h), y, p.w, 1);
  return { im: g.canvas, sx: 0, sy: 0, w: p.w + 2 * pad, h: p.h, ax: p.ax + pad, ay: p.ay };
}
