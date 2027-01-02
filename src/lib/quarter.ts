/**
 * 小物轉四分之一圈、晃一下的樣子 (收納房間、情景箱; 打開收納箱才載)。每件只有四個方向的圖, 中間的角度是算的:
 * 方的和平的當成跟佔位一樣大的盒子, 上面、前面、右面各貼原來的圖, 三面一起轉。轉到一半, 兩張圖看到的是同一面, 在那裡換。
 * 其他的 (動物、花、傘) 貼在盒子上會歪掉: 側過去, 再從下一面轉出來。
 */
import { canvas, solid, type Pic } from './stage';

/** 地面上的公分 (從佔位的中心量) → 圖上的像素 */
export type Plane = (x: number, y: number) => [number, number];
export const flat = (iso: boolean, px: number): Plane => iso ? (x, y) => [px * (x - y), px * (x + y) / 2] : (x, y) => [px * x, px * .4 * y];
/** 一個方向: 圖、佔位的中心在圖的哪裡、佔位的寬深; low = 平的 */
export interface Side { p: Pic; x: number; y: number; w: number; d: number; low: boolean }

/** 轉到一半的樣子, 可以換別人畫 (StorageRoom.between)。view 是 town 的在情景箱裡; 從第 from 面到第 to 面 (0–3, 差一面), t = 0–1; P 是那個畫面的地面
 *  回傳的圖, ax、ay 對到佔位的中心; null = 還沒準備好, 用下面算的 */
export type Between = (q: { id: string; view: 'iso' | 'front' | 'town'; from: number; to: number; t: number; P: Plane }) => Pic | null;

const cross = (a: number[], b: number[]) => Math.abs(a[0] * b[1] - a[1] * b[0]);
/** 盒子有多高 (圖上的像素): 圖的上緣就是後面那個上角 */
export const tall = (s: Omit<Side, 'low'>, P: Plane) => Math.max(1, s.y + P(-s.w / 2, -s.d / 2)[1]);
/** 平的, 或圖填滿盒子的輪廓 */
const boxy = (s: Side, P: Plane) => {
  if (s.low) return true;
  const u = P(s.w, 0), v = P(0, s.d), z = [0, tall(s, P)]; solid(s.p, 0, 0);
  return s.p.alpha!.reduce((n, a) => n + +(a > 0), 0) > .76 * (cross(u, v) + cross(u, z) + cross(v, z));
};

/** a 順時針轉到 b, t = 0–1。回傳的圖, ax、ay 是佔位的中心 */
export function quarter(a: Side, b: Side, t: number, P: Plane): Pic {
  const most = (f: (s: Side) => number) => Math.ceil(Math.max(f(a), f(b)) * 1.3) + 2, R = most(s => Math.max(s.x, s.p.w - s.x)), up = most(s => s.y), down = most(s => s.p.h - s.y), g = canvas(2 * R, up + down);
  const r = t * Math.PI / 2, [s, q] = t < .5 ? [a, r] as const : [b, r - Math.PI / 2] as const;
  /** 一個面: 從離鏡頭最近的上角出發的兩個邊, 圖上的對到轉過去之後的 */
  const face = (s: Side, q: number, what: 'top' | 'front' | 'right', far = 9) => {
    const turn: Plane = (x, y) => P(x * Math.cos(q) - y * Math.sin(q), x * Math.sin(q) + y * Math.cos(q)), h = tall(s, P);
    const edges = (to: Plane) => { const [x, y] = to(s.w / 2, s.d / 2), u = to(-s.w, 0), v = to(0, -s.d), z = [0, h]; return [x, y - h, ...what === 'top' ? [...u, ...v] : what === 'front' ? [...u, ...z] : [...v, ...z]]; };
    const [mx, my, A, B, C, D] = edges(P), [nx, ny, E, F, G, H] = edges(turn), det = A * D - B * C, x0 = s.x + mx, y0 = s.y + my;
    const xx = (E * D - G * B) / det, xy = (F * D - H * B) / det, yx = (G * A - E * C) / det, yy = (H * A - F * C) / det;
    g.save(); g.setTransform(xx, xy, yx, yy, R + nx - xx * x0 - yx * y0, up + ny - xy * x0 - yy * y0);
    g.beginPath(); for (const [i, j] of [[-.01, -.01], [far, -.01], [far, 9], [-.01, 9]]) g.lineTo(x0 + A * i + C * j, y0 + B * i + D * j); g.clip();
    g.drawImage(s.p.im, s.p.sx, s.p.sy, s.p.w, s.p.h, 0, 0, s.p.w, s.p.h); g.restore();
  };
  if (!boxy(a, P) || !boxy(b, P)) { g.setTransform(1 - .5 * Math.sin(Math.PI * t), 0, 0, 1, R, up); g.drawImage(s.p.im, s.p.sx, s.p.sy, s.p.w, s.p.h, -s.x, -s.y, s.p.w, s.p.h); }
  else {   // 正面視角只看得到前面: 右面就是下一張圖的前面
    if (P(0, 1)[0]) { face(s, q, 'front'); face(s, q, 'right'); } else { face(a, r, 'front'); face(b, r - Math.PI / 2, 'front', 1); }
    face(s, q, 'top');
  }
  return { im: g.canvas, sx: 0, sy: 0, w: 2 * R, h: up + down, ax: R, ay: up };
}

/** 輕輕晃一下: 一列一列左右錯開。hung: 掛著的, 下面晃; 站著的是上面晃 */
export function sway(p: Pic, t: number, hung: boolean): Pic {
  const most = Math.max(2.5, Math.min(8, p.h * .1)), pad = Math.ceil(most) + 1, g = canvas(p.w + 2 * pad, p.h), now = most * Math.sin(t * Math.PI * 3) * (1 - t);
  for (let y = 0; y < p.h; y++) g.drawImage(p.im, p.sx, p.sy + y, p.w, 1, pad + Math.round(now * (hung ? y : p.h - y) / p.h), y, p.w, 1);
  return { im: g.canvas, sx: 0, sy: 0, w: p.w + 2 * pad, h: p.h, ax: p.ax + pad, ay: p.ay };
}
