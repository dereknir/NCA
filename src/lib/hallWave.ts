/**
 * 觀眾怎麼揮手 — 唱到的那個人舉起手、跟著拍子揮、放下。手臂怎麼畫在 hallArm.ts, 這裡只管姿勢。
 *
 * 四種揮法都是照日本演唱會從觀眾席拍到的樣子 (Superfly、YUKI、にしな、あいみょん、家入レオ、カネヨリマサル…, 量過):
 *   nod   手舉著, 跟著拍子往前點: 一拍一下, 點到底的那一刻落在拍子上, 一下大一下小
 *   sway  整隻手臂左右擺: 兩拍一來回, 手掌晚一點到
 *   flick 手在頭旁邊, 前臂幾乎不動, 手掌從手腕左右揮
 *   pump  握緊往上頂: 臂彎彎著收下來落在拍子上, 兩拍中間頂到最高
 * 肩、上臂、前臂、手掌各自往目標靠過去, 一個比一個慢一點, 所以舉起來是一節帶一節; 目標中途換了 (很短的句子、跳段、拖時間) 是從現在的位置轉回去, 不會跳。
 */
import { noise } from './hallCurtain';
import { PEOPLE, type Pose } from './hallArm';
export { ARM_H, ARM_W, ARM_X, armKey, drawArm } from './hallArm';

export type Wave = 'nod' | 'sway' | 'flick' | 'pump';
/** 一節現在到哪 (0 放著, 1 舉起來)、多快 */
type Part = [number, number];
/** 一個舉著手的人。lift 肩, arm 上臂, fore 前臂, hand 手掌, wave 揮得多大; since 幾秒開始舉的 */
export interface Arm { lift: Part; arm: Part; fore: Part; hand: Part; wave: Part; since: number }
/** 身體、頭往右、往下挪幾格 (只挪椅背以上, 腳不動) */
export interface Look { q: Pose; body: readonly [number, number]; head: readonly [number, number] }

/** 不知道這一段多快的時候 (每天早上新加的短片): 一分鐘 98 拍, 站上的歌的中間值 */
export const TEMPO = 98;
/** 一節: 離下垂幾度、往前轉幾度、在畫面上再往外倒幾度 (舉到幾成就倒幾成) */
type Limb = readonly [number, number, number?];
const RAD = Math.PI / 180, mix = (a: number, b: number, k: number) => a + (b - a) * k, ease = (u: number) => u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u);
/** 來回一次的位置 −1…1, 整數的時候在 1。兩頭停一下, 中間快 */
const turn = (p: number) => { const c = Math.cos(p * 2 * Math.PI); return .65 * c + .35 * Math.sin(Math.PI / 2 * c); };

/** 這個人在這首歌怎麼揮: 看歌多快、他的手 (握緊的、手掌攤開的、習慣揮手的); 同一首歌的同一個座位每次都一樣 */
export function waveOf(who: number, seat: number, tempo: number): Wave {
  const { hand } = PEOPLE[who], d = noise(seat * 7 + who, 2, 89);
  if (hand === 'fist') return tempo >= 105 ? 'pump' : 'nod';
  if (hand === 'wave') return tempo >= 132 ? (d < .5 ? 'nod' : 'flick') : d < .5 ? 'flick' : 'sway';
  return tempo >= 88 ? (d < .74 ? 'nod' : 'sway') : d < .8 ? 'sway' : 'flick';
}

/** 往目標靠過去, 不會衝過頭 (臨界阻尼的精確解, 一次走多久都穩) */
function step(p: Part, to: number, rate: number, dt: number) {
  const y = p[0] - to, k = (p[1] + rate * y) * dt, e = Math.exp(-rate * dt); p[0] = to + (y + k) * e; p[1] = (p[1] - rate * k) * e;
}
export const newArm = (since: number, up = 0): Arm => ({ lift: [up, 0], arm: [up, 0], fore: [up, 0], hand: [up, 0], wave: [0, 0], since });
/** 過了 dt 秒。up 手要不要舉著; beat 音樂在走, 要不要揮。舉到頂大約 .4 秒。放下慢得多: 臂彎先掉, 手還留在頭旁邊, 大約 .4 秒收到肩, 再順著身體下去, 1.2 秒完全垂好 */
export function move(a: Arm, dt: number, up: boolean, beat: boolean) {
  const [l, u, f, h] = up ? [13, 10.5, 9.5, 8] : [3.5, 4, 3, 5].map(v => v * (1.9 - .9 * a.arm[0]));
  step(a.lift, +up, l, dt); step(a.arm, +up, u, dt); step(a.fore, +up, f, dt); step(a.hand, +up, h, dt); step(a.wave, +(up && beat && a.arm[0] > .6), up && beat ? 6 : 8, dt);
}
/** 放到底了, 可以換回站著的圖 */
export const atRest = (a: Arm) => a.arm[0] < .03 && a.fore[0] < .03 && a.lift[0] < .06;

/** 一節在畫面上往外倒 v 度: 離下垂幾度、往前轉幾度 */
function lean(a: number, az: number, v: number): [number, number] {
  const x = Math.sin(a * RAD) * Math.cos(az * RAD), y = Math.cos(a * RAD), z = Math.sin(a * RAD) * Math.sin(az * RAD), c = Math.cos(v * RAD), s = Math.sin(v * RAD), X = x * c - y * s, Y = x * s + y * c;
  return [Math.acos(Math.max(-1, Math.min(1, Y))) / RAD, Math.atan2(z, X) / RAD];
}
/** 垂著的手 (站著的圖上那一隻) 是什麼角度: 照圖上臂彎和手腕的位置, 看起來短的部分是往前伸 */
const RESTS = PEOPLE.map(K => {
  const [ex, ey, wx, wy] = K.rest === 'front' ? [1.9, 13, -3.6, 4] : K.rest === 'cross' ? [2.3, 12, -4.5, -1] : [1.4, 13, -.2, 12];
  const of = (x: number, y: number, len: number): [number, number] => [Math.acos(Math.min(1, y / len)) / RAD, Math.acos(Math.max(-1, Math.min(1, x / Math.max(1, Math.sqrt(Math.max(1, len * len - y * y)))))) / RAD];
  return [...of(ex, ey, K.up), ...of(wx, wy, K.fore)] as const;
});

/** 現在的樣子。beat 第幾拍 (整數在拍子上), tempo 一分鐘幾拍, held 舉了幾秒: 舉久了會小一點 */
export function lookOf(a: Arm, who: number, seat: number, beat: number, tempo: number, held: number): Look {
  const K = PEOPLE[who], kind = waveOf(who, seat, tempo), sec = 60 / tempo, own = noise(seat, who, 97) - .5;
  // 先走 .05 秒: 畫面一秒 20 格、手掌又比手臂晚一點, 不先走看起來會拖拍。每個人慢一點點、快一點點, 而且會飄: 不是節拍器
  const p = beat + .05 / sec - own * .06 + (noise(beat / 5 + seat * 1.7, .5, 101) - .5) * .07, size = (at: number) => .86 + .24 * noise(Math.floor(at + .5) * 1.3 + seat * 2.1, 1.5, 103);
  const m = a.wave[0] * (1 - .22 * ease((held - 5) / 7)) * (1 + own * .16), tall = Math.max(0, K.h - 79) * .85;      // 高的人臂彎多彎一點, 手才不會伸到螢幕那邊
  let up: Limb, fore: Limb, tilt: number, bx = 0, by = 0, hx = 0, hy = 0;
  if (kind === 'nod' || kind === 'pump') {
    const at = kind === 'pump' ? p - .14 : p, big = size(at) * (Math.floor(at + .5) % 2 ? .8 : 1) * Math.min(1, sec / .4) * m, x = (d: number) => (1 + turn(at - d)) / 2 * big;
    if (kind === 'nod') { up = [131 - tall - 15 * x(0), 63]; fore = [174 - 40 * x(.05), 92]; tilt = 9 - 14 * (x(.05) - x(.17)); }
    else { up = [mix(120, 139 - tall, m) - 38 * x(0), 60]; fore = [176 - 20 * x(.05), 95, 7]; tilt = 9; }
    by = x(.02) > .62 ? 1 : 0; hy = x(.1) > .55 ? 1 : 0;
  } else if (kind === 'sway') {
    const big = size(p) * Math.min(1, sec / .46) * m, x = (d: number) => turn((p - d) / 2) * big;
    up = [131 - tall, 66, 14 * x(0) - 2]; fore = [173, 92, 20 * x(.05) - 2]; tilt = 5 + 27 * x(.16); bx = Math.abs(x(.1)) > .5 ? Math.sign(x(.1)) : 0;
  } else {
    const rate = sec > .74 ? 2 : 1, q = p * rate, big = size(q) * m, x = (d: number) => turn(q - d) * big;
    const near = (d: number) => turn((p - d) / 2) * m > .3 ? 1 : 0;      // 身體兩拍往手那邊靠過去再回來, 頭晚一點
    up = [115 - tall * .6 + 3 * x(-.05), 54]; fore = [172, 96, 7 * x(0) + 1]; tilt = 4 + 30 * x(.1); bx = near(.1); hx = near(.35) - bx;
  }
  const [ra, raz, rb, rbz] = RESTS[who], u = a.arm[0], f = a.fore[0], late = Math.max(0, f - u), out = 14 * u * (1 - u), e = K.s;
  const q: Pose = [Math.round(a.lift[0] * 16) / 16, ...lean(mix(ra, up[0], u), mix(raz, up[1], u) - out + 90 * late, (up[2] ?? 0) * u), ...lean(mix(rb, fore[0], f), mix(rbz, fore[1], f), (fore[2] ?? 0) * f - 60 * late * f), mix(0, tilt, a.hand[0])];
  return { q, body: [bx * e, by], head: [(u > .55 ? -e : 0) + hx * e, hy] };      // 手舉起來, 頭往另一邊讓一格; 點頭比身體晚一點
}
