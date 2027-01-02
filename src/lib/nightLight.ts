/**
 * 收納房間的光圖: 每一格要乘多亮 (roomNight.ts 用)。房間先畫成沒有影子的白天, 乘上這一張就是晚上。
 *
 * 每一格在房間的哪裡、朝哪邊, 從擺的位置和大小算; 離燈多遠、有沒有正對、中間有沒有東西擋著, 幾盞燈先加起來再收成 STEPS 階。
 * 影子: 大件當成方塊或圓柱, 中間透空的拿現成的影子遮罩轉到背光的那一邊, 平放的用它自己的形狀, 掛著的投到牆上。
 * 顏色的比例是量主房間四種光的圖來的。算式和數字的出處在本機的 room/night/light.py, 兩邊算出來一樣。
 */
import { CELLS, ROOM_D, ROOM_W, SHELF, TABLE, TOWN, TRAY, walled, type Item } from './roomLayout';
import type { StorageRoom, View } from './storageRoom';
import { blit, canvas, type Pic } from './stage';
import type { Glow, Night, Tone, V3 } from './roomNight';

type Entry = StorageRoom['stack'][0];
export const rgb = (hex: string) => [0, 2, 4].map(n => parseInt(hex.slice(n, n + 2), 16)) as V3;
/** 這一格畫的是哪一件小物 (收藏盤裡的也算); 家具是 null */
export const inside = (e: Entry) => e.it ?? (e.of.on === 'tray' ? e.of : null);
export const spotKey = (i: Item) => [i.on, i.x, i.y, i.z, i.k].join();
/** 一件站好的東西。n: 第幾件 (長邊櫃是 1, 0 是房間本身); as: 掛著的還是放下來的, 查表用 (RoomLayout.as) */
export interface Thing { n: number; id: string; as: string; on: Item['on']; box: number[]; pic: Pic; x: number; y: number; k: number; shade?: Pic; clip?: { pic: Pic; x: number; y: number } }
interface Lamp { g: Glow; t: Thing; at: V3; col: V3; to: V3 | null }
/** 擺法算好的部分: 換吊燈的段數不用重算 */
interface Plan { things: Thing[]; who: Int16Array; P: Float32Array; N: Int8Array; lum: Uint8Array; inn: Uint8Array; sum: Float32Array; lamps: Lamp[]; solid: number[][]; thin: Thing[]; snap: Map<string, string>; moon?: Float32Array; sky?: Uint8Array; under?: Uint8Array }
/** things: 算的時候擺著的, 由後往前; left: 挪走之後原來的地方 */
export interface Lit { light: HTMLCanvasElement; stars: number[][]; snap: Map<string, string>; things: Thing[]; left: Map<string, HTMLCanvasElement> }

const RH = 240, CW = 38.75, CH = 26.75, BACK = 16, STEPS = 30;
export const AMB: Record<Tone, { wall: V3; wood: V3; thing: V3; shelf?: V3 }> = {
  d: { wall: [1, 1, 1], wood: [1, 1, 1], thing: [1, 1, 1] },
  h: { wall: [.8, .8, .88], wood: [.78, .75, .8], thing: [.8, .79, .85] },
  k: { wall: [.33, .33, .55], wood: [.58, .53, .66], thing: [.63, .62, .78] },
  n: { wall: [.165, .15, .34], wood: [.42, .35, .47], thing: [.5, .47, .6], shelf: [.44, .38, .46] },
};
export const POWER: Record<Tone, number> = { d: 0, h: .35, k: .84, n: 1 };   // 小物的燈照到旁邊剩幾成
// 吊燈 (1 兩圈都亮、2 剩一圈、3 小燈泡): 光的中心、顏色; 最暗多亮、最亮再加多少 (牆和地、小物)
/** 吊燈的光從哪裡算: 比燈罩高 15 公分左右, 跟燈罩裡面算的比看不出差別 */
export const HANG: V3 = [180, 135, 210], BULB: V3[] = [[0, 0, 0], [.985, .985, 1], [.985, .98, .985], [1, .58, .26]], LEVEL = [[0, 0], [.5, .5], [.34, .42]], ON_THING = [[0, 0], [.64, .36], [.54, .36]];
const NOON = [0, .1, .065, .05], DUSK = [0, .2, .12];   // 天還亮的時候開燈, 最亮的地方加多少: 白天、薄明 (天光已經比燈亮, 用加的)
const SKY: V3 = [270, -160, 700], SHADE: V3 = [.8, .79, .84];   // 夜裡散開的天光從哪裡來、淡影子乘多少
const MOON: V3 = [-.3, 1, -.98], MOONC: V3 = [.168, .1974, .3276], PANE = [197, 344, 82, 169];   // 月光往房間裡走的方向、顏色; 窗玻璃
const LOW: Record<string, number> = { 'darling-02': .55, 'yakan-hikou-01': .75 };   // 床墊、坐墊在佔位的幾成高 (床頭板、靠背比較高)
const PARTS: Record<string, number[][]> = { 'debbie-03': [[0, 0, 0, 1, .5, 1], [.64, .6, .35, .94, .98, .39]] };   // 鋼琴是琴身和椅面; 放下來的小架子在 night.json 的 parts
const GLASS = [0x9fcbe8, 0xb9daee, 0xd6eaf3], PLASTIC = [0xf6f3ea, 0xe4decf, 0xcfc8b6, 0xefebe0], EDGE = [0x3a3440, 0x2a2530];
const WOOD = [0xb58652, 0x8d6740, 0xc79a66, 0x6f4f31, 0xa57a4a, 0xa3673b, 0x7a4b30, 0x3a2219, 0x24140f, 0xc9ced2, 0xb7bbc3, 0xe3e8ee, 0x9b979c, 0x8b858b, 0x2a2733, 0x2e2c31, ...EDGE];
const PLUGS = { iso: [[214, 478, 231, 518], [561, 548, 579, 590]], front: [[25, 434, 43, 460]] };   // 牆上的開關和插座: 白的塑膠, 夜裡看得到
const LED = [[222, 493], [221, 494], [222, 494], [221, 495]];   // 開關上的小綠燈
const css = (c: number[]) => `rgb(${c.map(v => Math.round(Math.min(1, v) * 255))})`;
const enum Is { Wall, Wood, Plug, Glass, Out }
const SUN = { iso: [.7071, -.7071, .839], front: [.8, -.6, .833] };   // 現成的影子遮罩: 太陽往哪邊倒、一公分高倒幾公分

const clamp = (v: number, lo = 0, hi = 1) => v < lo ? lo : v > hi ? hi : v;
const turned = (k: number, [a, b, c, d, e, f]: number[]) => { for (; k--;) [a, b, d, e] = [1 - e, a, 1 - b, d]; return [a, b, c, d, e, f]; };
const within = (o: number[], [a, b, c, d, e, f]: number[]) => { const w = o[3] - o[0], q = o[4] - o[1], h = o[5] - o[2]; return [o[0] + w * a, o[1] + q * b, o[2] + h * c, o[0] + w * d, o[1] + q * e, o[2] + h * f]; };

const PX = new WeakMap<Pic, Uint8ClampedArray>();
const pixels = (p: Pic) => { let d = PX.get(p); if (!d) { const g = canvas(p.w, p.h); blit(g, p, 0, 0); PX.set(p, d = g.getImageData(0, 0, p.w, p.h).data); } return d; };
/** 這張圖自己會亮的格子 */
function ember(p: Pic, g: Glow) {
  const d = pixels(p), em = new Set(g.em.match(/.{6}/g)!.map(h => parseInt(h, 16))), on = new Uint8Array(p.w * p.h);
  for (let n = 0, o = 0; n < on.length; n++, o += 4) { const r = Math.floor(n / p.w) / p.h; if (d[o + 3] && r >= g.rows[0] && r <= g.rows[1] && em.has(d[o] << 16 | d[o + 1] << 8 | d[o + 2])) on[n] = 1; }
  return on;
}

/** 布置、指著收藏盤才用得到的: 亮邊、拿起來和挪走的地方 (nightMoves.ts) */
let moves: typeof import('./nightMoves') | null = null;

export class NightLight {
  private W: number; private H: number;
  private em = new WeakMap<Pic, CanvasRenderingContext2D>();
  private iso: boolean; private at: [number, number]; private eye: V3; private sun: number[];
  private is: Uint8Array;   // 房間本身每一格是什麼
  readonly slow: boolean;   // 慢的機器 (手機)
  private tmp: Float32Array; private dom: Uint8Array; private hit: Uint8Array;

  constructor(readonly room: StorageRoom, plate: CanvasImageSource, private glows: Record<string, Glow>) {
    const from = performance.now(), v = room.data.views[room.view]; [this.W, this.H] = v.size; this.at = v.at; this.iso = room.view === 'iso'; this.eye = this.iso ? [1, 1, .8] : [0, 1, .4]; this.sun = SUN[room.view];
    const { W, H } = this, g = canvas(W, H), is = this.is = new Uint8Array(W * H), p: V3 = [0, 0, 0]; g.drawImage(plate, 0, 0); const d = g.getImageData(0, 0, W, H).data;
    const set = (...a: number[][]) => new Set(a.flat()), glass = set(GLASS), wood = set(WOOD), plastic = set(PLASTIC), edge = set(EDGE);
    for (let n = 0, o = 0; n < is.length; n++, o += 4) {
      const c = d[o] << 16 | d[o + 1] << 8 | d[o + 2], x = n % W, y = Math.floor(n / W); this.face(x, y, p);
      is[n] = !d[o + 3] || edge.has(c) || p[0] > ROOM_W || p[1] > ROOM_D || p[2] > RH ? Is.Out : glass.has(c) ? Is.Glass : plastic.has(c) && PLUGS[room.view].some(b => x >= b[0] && y >= b[1] && x < b[2] && y < b[3]) ? Is.Plug : wood.has(c) ? Is.Wood : Is.Wall;
      if (!d[o + 3]) is[n] = 255;
    }
    this.tmp = new Float32Array(W * H); this.dom = new Uint8Array(W * H); this.hit = new Uint8Array(W * H); this.slow = performance.now() - from > 70;
  }

  /** 房間本身的一格在哪裡; 回傳哪一面: 0 地板、1 後牆、2 左牆 */
  private face(i: number, j: number, p: number[], o = 0) {
    const u = (i + .5 - this.at[0]) / 2, v = j + .5 - this.at[1];
    if (!this.iso) { const y = (v / .4 - BACK) / 2; p[o] = u; p[o + 1] = y >= 0 ? y : 0; p[o + 2] = y >= 0 ? 0 : (6 - v) / 2; return y >= 0 ? 0 : 1; }
    const x = (v + u) / 2, y = (v - u) / 2;
    if (x >= 0 && y >= 0) { p[o] = x; p[o + 1] = y; p[o + 2] = 0; return 0; }
    p[o] = u >= 0 ? u : 0; p[o + 1] = u >= 0 ? 0 : -u; p[o + 2] = (Math.abs(u) - v) / 2.5; return u >= 0 ? 1 : 2;
  }
  /** 房間裡的一點畫在哪裡 */
  private spot(x: number, y: number, z: number) { const [ax, ay] = this.at; return this.iso ? [ax + 2 * (x - y), ay + x + y - 2.5 * z] : [ax + 2 * x, ay + .4 * (2 * y + BACK) - 2 * z]; }

  private dome = { key: '', pic: null as Pic | null };
  /** 這一件真的畫到的地方: 情景箱的玻璃罩是透的, 只算底座、街景、模型和罩子的邊 */
  shape(e: Entry): Pic {
    const { room, dome } = this; if (e.near !== 'town') return e.pic;
    const key = room.town.items.map(m => [m.id, m.x, m.y, m.k]).join(); if (dome.pic && dome.key === key) return dome.pic;
    const { extra } = room.artOf(e.near)!, [lit, , glass] = extra, { w, h, ax, ay } = e.pic, g = canvas(w, h), [X, Y] = [e.x + ax, e.y + ay];
    for (const p of [lit, glass, ...extra.slice(3, 3 + room.town.fixed.length)]) blit(g, p, ax - p.ax, ay - p.ay);
    for (const m of room.models()) blit(g, m.art[0], m.X - X + ax - m.art[0].ax, m.Y - Y + ay - m.art[0].ay);
    dome.key = key; return dome.pic = { im: g.canvas, sx: 0, sy: 0, w, h, ax, ay };
  }
  /** 擺好的東西, 由後往前; gone: 手上的不算 */
  private things(gone: (i: Item) => boolean) {
    const { room } = this, out: Thing[] = []; let n = 1;
    const top = (o: typeof TOWN | typeof TRAY) => [o.x, o.y, SHELF.h, o.x + o.w, o.y + o.d, SHELF.h + o.h];
    for (const e of room.stack) {
      const i = inside(e); if (i && gone(i)) continue;
      if (!i) { out.push({ n: e.near ? ++n : 1, id: e.near ?? 'sideboard', as: '', on: e.near ? 'tray' : 'floor', box: e.near ? top(e.near === 'town' ? { ...TOWN, h: 5 } as typeof TOWN : TRAY) : [SHELF.x, SHELF.y, 0, SHELF.x + SHELF.w, SHELF.y + SHELF.d, SHELF.h], pic: this.shape(e), x: e.x, y: e.y, k: 0 }); continue; }
      const pic = room.body(i)!, [X, Y] = room.corner(i.x, i.y, i.z), a = room.look(i)!;
      out.push({ n: ++n, id: i.id, as: room.layout.as(i), on: i.on, box: room.layout.box(i), pic, x: X - pic.ax, y: Y - pic.ay, k: i.k, shade: a.shadow[i.k % a.shadow.length], clip: e.cell });
    }
    return out;
  }

  /** 每一格是誰、在哪裡、朝哪邊 */
  private *place(things: Thing[], A: Plan): Generator<void> {
    const { W, H, eye, iso, is } = this, { who, P, N, lum, inn } = A, [ex, ey, ez] = eye, p: V3 = [0, 0, 0], r: V3 = [0, 0, 0];
    for (let n = 0; n < who.length; n++) { if (is[n] === 255) { who[n] = -1; continue; } const o = n * 3, f = this.face(n % W, Math.floor(n / W), P as unknown as number[], o); N[o + (f ? f === 1 ? 1 : 0 : 2)] = 127; }
    /** 從 (bx, by, 0) 往鏡頭走, 碰到上限 (下限) 的地方 */
    const out = (bx: number, by: number, b: number[]) => Math.min(ex ? b[3] - bx : 1e9, b[4] - by, b[5] / ez), back = (bx: number, by: number, b: number[]) => Math.max(ex ? b[0] - bx : -1e9, b[1] - by, b[2] / ez);
    const cut = (b: number[], bx: number, by: number, t: number) => { p[0] = clamp(bx + t * ex, b[0], b[3]); p[1] = clamp(by + t * ey, b[1], b[4]); p[2] = clamp(t * ez, b[2], b[5]); };
    const lean = (b: number[]) => { for (let a = 0; a < 3; a++) r[a] = clamp((p[a] - (b[a] + b[a + 3]) / 2) / Math.max((b[a + 3] - b[a]) / 2, .5), -1, 1); };
    const over = (b: number[], bx: number, by: number, t: number) => bx + t * ex >= b[0] - .5 && by + t * ey >= b[1] - .5 && t * ez >= b[2] - .5;
    for (const t of things) {
      yield; const { pic, box: b } = t, d = pixels(pic), c = t.clip && pixels(t.clip.pic), low = LOW[t.as], seat = low && [...b.slice(0, 5), b[2] + (b[5] - b[2]) * low], main = PARTS[t.as] && within(b, turned(t.k, PARTS[t.as][0]));
      for (let y = Math.max(0, -t.y); y < pic.h && y + t.y < H; y++) for (let x = Math.max(0, -t.x); x < pic.w && x + t.x < W; x++) {
        const q = (y * pic.w + x) * 4; if (!d[q + 3]) continue;
        const i = x + t.x, j = y + t.y;
        if (c) { const u = i - t.clip!.x, v = j - t.clip!.y; if (u < 0 || v < 0 || u >= t.clip!.pic.w || v >= t.clip!.pic.h || !c[(v * t.clip!.pic.w + u) * 4 + 3]) continue; }
        const n = j * W + i, o = n * 3, u = (i + .5 - this.at[0]) / 2, v = j + .5 - this.at[1], bx = iso ? (v + u) / 2 : u, by = iso ? (v - u) / 2 : (v / .4 - BACK) / 2;
        who[n] = t.n; lum[n] = Math.max(d[q], d[q + 1], d[q + 2]); inn[n] = typeof t.on === 'number' ? t.on : 0;
        cut(b, bx, by, out(bx, by, b)); lean(b);
        if (main) { const s = out(bx, by, main); if (over(main, bx, by, s)) { cut(main, bx, by, s); lean(main); } }
        if (seat) {
          const s = out(bx, by, seat as number[]);
          if (over(b, bx, by, s)) { cut(seat as number[], bx, by, s); lean(seat as number[]); r[1] = Math.max(r[1], .8 - (p[1] - b[1]) / 20); }   // 靠近床頭板的地方慢慢轉向前
          else { cut(b, bx, by, back(bx, by, b)); lean(b); r[1] = r[2] = .8; }
        }
        const m = Math.max(Math.abs(r[0]), Math.abs(r[1]), Math.abs(r[2])); for (let a = 0; a < 3; a++) r[a] = t.n === 1 ? (Math.abs(r[a]) === m ? Math.sign(r[a]) : 0) : r[a] * Math.abs(r[a]);
        const l = 127 / Math.max(Math.hypot(r[0], r[1], r[2]), .001); for (let a = 0; a < 3; a++) { P[o + a] = p[a]; N[o + a] = Math.round(r[a] * l); }
      }
      if (t.n === 1) this.room.cells.forEach((f, m) => {   // 格子裡面: 底、背板、側板
        const a = pixels(f.pic), { x: cx, z: cz } = CELLS[m], lo = [cx, 5.5, cz, cx + CW, 46, cz + CH];
        for (let y = 0; y < f.pic.h; y++) for (let x = 0; x < f.pic.w; x++) {
          if (!a[(y * f.pic.w + x) * 4 + 3]) continue;
          const i = x + f.x, j = y + f.y, n = j * W + i, o = n * 3, u = (i + .5 - this.at[0]) / 2, v = j + .5 - this.at[1], bx = iso ? (v + u) / 2 : u, by = iso ? (v - u) / 2 : (v / .4 - BACK) / 2, s = back(bx, by, lo);
          inn[n] = m + 1; cut(lo, bx, by, s); const k = ex && lo[0] - bx === s ? 0 : lo[1] - by === s ? 1 : 2; for (let a = 0; a < 3; a++) { P[o + a] = p[a]; N[o + a] = a === k ? 127 : 0; }
        }
      });
    }
  }

  /** 擋得住光的: 大件而且不是透空的 (圖佔佔位輪廓的六成以上)。[第幾件, 方塊, 圓不圓]; 桌子只有桌面那一片 */
  private solids(things: Thing[]) {
    const out: number[][] = [], { iso } = this;
    for (const t of things) {
      const b = t.box, w = b[3] - b[0], d = b[4] - b[1], h = b[5] - b[2];
      if (t.id === TABLE) { out.push([t.n, b[0] + 2, b[1] + 2, 32, b[0] + 78, b[1] + 78, 34.6, 1]); continue; }
      if (t.n === 1) { out.push([1, ...b, 0]); continue; }
      if (!t.shade || walled(t.on)) continue; const parts = PARTS[t.as];
      const a = pixels(t.pic); let area = 0; for (let n = 3; n < a.length; n += 4) if (a[n]) area++;
      if (!parts && (area / (iso ? 5 * (w + d) * h + 4 * w * d : 2 * w * (2 * h + .8 * d)) <= .6 || Math.min(w, d) < 8 || h < 6)) continue;
      const at = this.room.data.things[t.as].iso.at[0], wide = at[t.k % at.length][0] / (2 * (w + d)) >= .8, m = wide && !parts ? .06 : 0;
      for (const q of parts ?? [[0, 0, 0, 1, 1, LOW[t.as] ?? 1]]) { const [x0, y0, z0, x1, y1, z1] = within(b, turned(t.k, q)); out.push([t.n, x0 + w * m, y0 + d * m, z0, x1 - w * m, y1 - d * m, z1, wide ? 0 : 1]); }
    }
    return out;
  }
  /** (x, y, z) 到 (qx, qy, qz) 中間有沒有被擋到 */
  private blocked(S: number[][], own: number, w: number, x: number, y: number, z: number, qx: number, qy: number, qz: number) {
    const fix = (v: number) => Math.abs(v) < 1e-4 ? 1e-4 : v, dx = fix(qx - x), dy = fix(qy - y), dz = fix(qz - z);
    for (const s of S) {
      if (s[0] === own || s[0] === w) continue;
      let a = (s[1] - x) / dx, b = (s[4] - x) / dx, lo = a < b ? a : b, hi = a < b ? b : a; if (hi < .004 || lo > .996) continue;
      a = (s[2] - y) / dy; b = (s[5] - y) / dy; if (a > b) { const t = a; a = b; b = t; } if (a > lo) lo = a; if (b < hi) hi = b; if (hi <= lo + .001) continue;
      let c = (s[3] - z) / dz, d = (s[6] - z) / dz; if (c > d) { const t = c; c = d; d = t; } if (c > lo) lo = c; if (d < hi) hi = d; if (hi <= lo + .001 || hi <= .004 || lo >= .996) continue;
      if (s[7]) { const ox = x - (s[1] + s[4]) / 2, oy = y - (s[2] + s[5]) / 2, r = Math.min(s[4] - s[1], s[5] - s[2]) / 2, A = dx * dx + dy * dy, B = ox * dx + oy * dy, D = B * B - A * (ox * ox + oy * oy - r * r); if (D <= 0) continue; const q = Math.sqrt(D), l = Math.max((-B - q) / A, c), h = Math.min((-B + q) / A, d); if (h <= l + .001 || h <= .004 || l >= .996) continue; }
      return true;
    }
    return false;
  }
  /** 透空的、平放的、掛著的東西的影子, 記在 hit (只在 dom 的格子)。L: 燈在哪; dir: 平行光 (月亮) 往哪裡走 */
  private fall(A: Plan, own: number | null, L: V3 | null, dir: V3 | null, [x0, y0, x1, y1]: number[]) {
    const { W, iso, dom, hit, sun: [su, sv, per] } = this, { who, P, N } = A, [ax, ay] = this.at;
    for (const t of A.thin) {
      if (t.n === own) continue;
      const b = t.box, w = b[3] - b[0], d = b[4] - b[1], h = b[5] - b[2], big = Math.max(w, d), own3 = t.pic;
      const scan = (q: number[][], f: (n: number, o: number) => boolean) => {   // q: 影子在畫面上的範圍
        const xs = q.map(c => c[0]), ys = q.map(c => c[1]), i0 = Math.max(x0, Math.floor(Math.min(...xs))), i1 = Math.min(x1, Math.ceil(Math.max(...xs)) + 1), j1 = Math.min(y1, Math.ceil(Math.max(...ys)) + 1);
        for (let j = Math.max(y0, Math.floor(Math.min(...ys))); j < j1; j++) for (let n = j * W + i0, e = j * W + i1; n < e; n++) if (dom[n] && f(n, n * 3)) hit[n] = 1;
      };
      if (walled(t.on)) {
        const left = t.on === 'left', along = +left, off = 1 - along, s = left ? -1 : 1, deep = left ? w : d;   // 左牆: x、y 對調, 畫面上往左
        if (!L || L[off] < deep * 4) continue;   // 燈貼著牆: 影子拉太長, 不畫
        const k = deep * .6 / L[off], a = pixels(own3), px = t.x, py = t.y, near = deep * .6;
        const to = (x: number, y: number) => { const gx = s * (x - ax) / 2 + (iso ? near : 0), gz = iso ? (ay + gx + near - y) / 2.5 : (ay + .4 * (deep * 1.2 + BACK) - y) / 2, u = (gx - L[along] * k) / (1 - k); return this.spot(left ? 0 : u, left ? u : 0, (gz - L[2] * k) / (1 - k)); };
        scan([to(px, py), to(px + own3.w, py), to(px, py + own3.h), to(px + own3.w, py + own3.h)].flatMap(([x, y]) => [[x - 3, y - 3], [x + 3, y + 9]]), (n, o) => {
          if (who[n] || P[o + off] >= 1 || N[o + 2] > 63) return false;
          const gx = P[o + along] * (1 - k) + L[along] * k, gz = P[o + 2] * (1 - k) + L[2] * k, x = Math.floor((iso ? ax + 2 * s * (gx - near) : ax + 2 * gx) - px), y = Math.floor((iso ? ay + gx + near - 2.5 * gz : ay + .4 * (deep * 1.2 + BACK) - 2 * gz) - py);
          return x >= 0 && y >= 0 && x < own3.w && y < own3.h && a[(y * own3.w + x) * 4 + 3] > 0;
        }); continue;
      }
      const m = t.shade!, cx = b[0] + w / 2, cy = b[1] + d / 2; let u = dir ? dir[0] : cx - L![0], v = dir ? dir[1] : cy - L![1], ln: number; const D = Math.max(Math.hypot(u, v), .001); u /= D; v /= D;
      if (dir) ln = D / -dir[2]; else { const z = L![2] - b[2] - h; ln = z > D / 1.8 ? D / z : 1.8; }
      const thin = h < .35 * big, far = thin ? Math.min(h * ln, big) : h * ln, R = (thin ? big : big / 2) + far + 4, [sx, sy] = this.spot(cx, cy, b[2]), rx = (iso ? 2.84 : 2) * R, ry = (iso ? 1.42 : .8) * R;
      const pic = thin ? own3 : m, a = pixels(pic), steps = Math.max(2, Math.floor(far * 3) + 1), f = Math.min(w, d) / 2, pull = Math.max(ln / per, .12), up = iso ? 2.5 : 2;
      const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < pic.w && y < pic.h && a[(y * pic.w + x) * 4 + 3] > 0;
      scan([[sx - rx, sy - ry], [sx + rx, sy + ry]], (n, o) => {
        if (N[o + 2] <= 63 || Math.abs(P[o + 2] - b[2]) >= 1.5 || who[n] === t.n) return false;
        const X = P[o], Y = P[o + 1];
        if (thin) { for (let q = 0; q < steps; q++) { const s = q / (steps - 1), c = this.spot(X - u * far * s, Y - v * far * s, b[2]); if (solid(Math.floor(c[0] - t.x), Math.floor(c[1] - h * (1 - s) * up - t.y))) return true; } return false; }
        const p = X - cx, q = Y - cy; if (Math.hypot(p, q) >= R) return false;
        let l = p * u + q * v; const s = q * u - p * v; if (l > f) l = f + (l - f) / pull;
        const g = l * su - s * sv + w / 2, e = l * sv + s * su + d / 2; return solid(Math.floor((iso ? 2 * (g - e) : 2 * g) + m.ax), Math.floor((iso ? g + e : .8 * e) + m.ay));
      });
    }
  }
  /** 影子轉過方向, 邊上會一條一條的: 周圍九格多數是影子才算 */
  private soft(n: number) { const { W, dom, hit } = this; let a = 0, b = 0; for (let j = n - W; j <= n + W; j += W) for (let i = j - 1; i < j + 2; i++) { a += hit[i]; b += dom[i]; } return a * 2 > b; }

  /** 一盞燈照到每一格幾成, 加進 sum */
  private *shine(A: Plan, l: Lamp): Generator<void> {
    const { W, H, tmp, dom, hit, is, iso } = this, { who, P, N, lum, inn, sum } = A, { g, t, at: L, to } = l, R = g.r * 1.3, D0 = g.r * .5, own = t.n, [cx, cy] = this.spot(...L), rx = (iso ? 2.84 : 2) * R, ry = (iso ? 2.88 : 2.16) * R;
    const add = (n: number, f: number) => { if (f > 0) { sum[n * 3] += f * l.col[0]; sum[n * 3 + 1] += f * l.col[1]; sum[n * 3 + 2] += f * l.col[2]; } };
    if (g.self || g.spill) {   // 照到它自己: 整件, 或爐心下面那一圈 (爐心以上只有護網的鐵絲)
      const { pic } = t, em = g.spill ? ember(pic, g) : null, low = new Int32Array(pic.w).fill(-1); let hi = 1e9; em?.forEach((v, n) => { if (v) { low[n % pic.w] = Math.floor(n / pic.w); hi = Math.min(hi, Math.floor(n / pic.w)); } });
      const cols = [...low.keys()].filter(c => low[c] >= 0), reach = (g.spill ?? 0) * pic.h;
      for (let y = Math.max(0, -t.y); y < pic.h && y + t.y < H; y++) for (let x = Math.max(0, -t.x); x < pic.w && x + t.x < W; x++) {
        const n = (y + t.y) * W + x + t.x; if (who[n] !== own) continue;
        if (!em) { add(n, g.self! * clamp(.4 + .6 * Math.max(N[n * 3 + 2] / 127, 0))); continue; }
        if (em[y * pic.w + x] || !(y > hi + 4 || lum[n] > 130)) continue;
        let q = 1e9; for (const c of cols) { const a = x - c, b = Math.max(y - low[c], 0), v = a * a + b * b; if (v < q) q = v; }
        add(n, clamp(1 - (Math.sqrt(q) + Math.max(hi + 4 - y, 0) * 1.5) / reach) * .7);
      }
    }
    if (!g.p) return;
    const x0 = Math.max(1, Math.floor(cx - rx)), x1 = Math.min(W - 1, Math.ceil(cx + rx)), y0 = Math.max(1, Math.floor(cy - ry)), y1 = Math.min(H - 1, Math.ceil(cy + ry)), box = [x0, y0, x1, y1];
    for (let j = y0; j < y1; j++) for (let n = j * W + x0, e = j * W + x1; n < e; n++) {
      const w = who[n]; if (w < 0 || w === own || (!w && is[n] >= Is.Glass)) continue;
      const o = n * 3, a = L[0] - P[o], b = L[1] - P[o + 1], c = L[2] - P[o + 2], d2 = a * a + b * b + c * c; if (d2 >= R * R) continue;
      dom[n] = 1; const d = Math.max(Math.sqrt(d2), 1), cos = (a * N[o] + b * N[o + 1] + c * N[o + 2]) / 127 / d;
      let f = w > 1 ? (.2 + .8 * clamp((cos + .5) / 1.5)) * (2.5 - lum[n] / 170) : cos <= 0 ? 0 : Math.pow(Math.min(cos, 1), .6) * (N[o + 2] > 63 ? .85 : .55);
      if (to) f *= clamp(-(a * to[0] + b * to[1] + c * to[2]) / d * 1.5 + .12);
      const q = 1 - d2 / (R * R); tmp[n] = Math.max(0, g.p * q * q / (1 + d2 / (D0 * D0)) * f - .035);
    }
    yield; this.fall(A, own, L, null, box); yield;
    const near = A.solid.filter(s => s[1] < L[0] + R && s[4] > L[0] - R && s[2] < L[1] + R && s[5] > L[1] - R), open = near.filter(s => s[0] !== 1), cell = typeof t.on === 'number' ? t.on : 0, most = [0, 0, 0];
    /** 從 (x, y, z) 到燈, 有沒有穿過第 c 格的開口 */
    const gap = (c: number, x: number, y: number, z: number) => { const { x: gx, z: gz } = CELLS[c - 1], dy = L[1] - y, s = Math.max(46 - y, .001) / (Math.abs(dy) < .001 ? .001 : dy), u = x + (L[0] - x) * s, v = z + (L[2] - z) * s; return u > gx && u < gx + CW && v > gz && v < gz + CH && s > 0 && s < 1; };
    for (let j = y0; j < y1; j++) for (let n = j * W + x0, e = j * W + x1; n < e; n++) {
      if (!tmp[n]) continue;
      const o = n * 3, w = who[n], x = P[o], y = P[o + 1], z = P[o + 2], c = inn[n];
      const dark = cell ? c !== cell && (this.blocked(open, own, w, x, y, z, ...L) || !gap(cell, x, y, z)) : this.blocked(w > 1 && c ? open : near, own, w, x, y, z, ...L) || (c > 0 && !gap(c, x, y, z));
      tmp[n] *= dark ? .05 : this.soft(n) ? .3 : 1; if (!w) { const k = N[o + 2] ? 0 : N[o + 1] ? 1 : 2; most[k] = Math.max(most[k], tmp[n]); }
    }
    for (let j = y0; j < y1; j++) for (let n = j * W + x0, e = j * W + x1; n < e; n++) {
      if (tmp[n]) { const o = n * 3; add(n, tmp[n] * (who[n] ? 1 : clamp((most[N[o + 2] ? 0 : N[o + 1] ? 1 : 2] * STEPS - 3.5) / 3))); tmp[n] = 0; }   // 遠處的一面牆只剩一兩階: 不畫, 不然像牆髒了一塊
      dom[n] = hit[n] = 0;
    }
  }

  /** 月光從窗玻璃進來, 落在地上、桌上一塊斜的窗; 邊上一階淡的。太細、太碎的不畫 */
  private moon(A: Plan) {
    const { W, H, tmp, dom, hit, is } = this, { who, P, N, inn } = A, [x0, x1, z0, z1] = PANE, l = Math.hypot(...MOON), f = new Float32Array(W * H), all = [1, 1, W - 1, H - 1];
    for (let n = W + 1; n < f.length - W - 1; n++) { const o = n * 3, w = who[n]; if (w >= 0 && (w || is[n] < Is.Glass) && P[o + 1] > 8 && P[o + 2] < 72 && (N[o + 2] > 76 || w > 1) && !inn[n]) dom[n] = 1; }
    this.fall(A, null, null, MOON, all);
    for (let n = W + 1; n < f.length - W - 1; n++) {
      if (!dom[n]) continue;
      const o = n * 3, y = P[o + 1], X = P[o] - MOON[0] * y, Z = P[o + 2] - MOON[2] * y, inside = (m: number) => X > x0 + m && X < x1 - m && Z > z0 + m && Z < z1 - m && Math.abs(X - 270.5) > 2.6 + m; if (!inside(-1.5)) continue;
      const c = clamp(-(N[o] * MOON[0] + N[o + 1] * MOON[1] + N[o + 2] * MOON[2]) / 127 / l * 1.5); if (c <= 0 || this.soft(n) || this.blocked(A.solid, -1, who[n], P[o], y, P[o + 2], X, 0, Z)) continue;
      f[n] = c * (inside(1.5) ? 1 : .5);
    }
    dom.fill(0); hit.fill(0);
    // 直的連著 10 格、橫的 14 格以上才算
    for (const [step, count, lines, next] of [[W, H, W, 1], [1, W, H, W]]) for (let a = 0; a < lines; a++) for (let q = 0, run = 0; q <= count; q++) { const n = a * next + q * step; if (q < count && f[n]) { run++; continue; } if (run < (step === 1 ? 14 : 10)) for (let b = 1; b <= run; b++) f[n - b * step] = 0; run = 0; }
    const todo = new Uint8Array(f.length); for (let n = 0; n < f.length; n++) todo[n] = +(f[n] > 0 && !who[n]);   // 地上孤立的一小片 (不到 1500 格) 不畫
    for (let n = 0; n < f.length; n++) if (todo[n]) { const got = [n]; todo[n] = 0; for (let q = 0; q < got.length; q++) for (const m of [got[q] - 1, got[q] + 1, got[q] - W, got[q] + W]) if (todo[m]) { todo[m] = 0; got.push(m); } if (got.length < 1500) for (const m of got) f[m] = 0; }
    const size = new Int32Array(A.things.length + 9), lit = new Int32Array(size.length); for (let n = 0; n < f.length; n++) if (who[n] > 1) { size[who[n]]++; if (f[n]) lit[who[n]]++; }
    for (let n = 0; n < f.length; n++) if (who[n] > 1 && lit[who[n]] < size[who[n]] * .3) f[n] = 0;   // 一件只有一小角在月光裡: 像貼上去的碎片
    tmp.fill(0); return f;
  }
  /** 散開的光 (天光、吊燈) 的淡影子: 地上、桌面、櫃面, 牆上只有掛著的東西有。自己在發光的沒有 */
  private shaded(A: Plan, L: V3, out: number[]) {
    const { W, H, dom, hit, is } = this, { who, P, N, inn } = A, m = new Uint8Array(W * H), table = A.things.find(t => t.id === TABLE)?.n, solid = A.solid.filter(s => !out.includes(s[0]));
    for (let n = W + 1; n < m.length - W - 1; n++) { const w = who[n]; if (w >= 0 && (w ? N[n * 3 + 2] > 114 && (w === 1 || w === table) : is[n] < Is.Glass) && !inn[n]) dom[n] = 1; }
    this.fall({ ...A, thin: A.thin.filter(t => !out.includes(t.n)) }, null, L, null, [1, 1, W - 1, H - 1]);
    for (let n = W + 1; n < m.length - W - 1; n++) if (dom[n]) { const o = n * 3; m[n] = +(this.soft(n) || (N[o + 2] > 63 && this.blocked(solid, -1, who[n], P[o], P[o + 1], P[o + 2], ...L))); }
    dom.fill(0); hit.fill(0); return m;
  }
  /** 星象儀投在牆和地上的星星: 固定的 700 個方向。[x, y, 大不大] */
  private stars(A: Plan, l: Lamp) {
    const { W, H, is } = this, L: V3 = [l.at[0], l.at[1], l.at[2] + 4], out: number[][] = [];
    for (let k = 0; k < 700; k++) {
      const n = k + .5, th = n * 2.39996, z = 1 - 1.25 * n / 700, r = Math.sqrt(clamp(1 - z * z)), j = (q: number) => Math.sin(n * q) * .09, v = [Math.cos(th) * r + j(12.9), Math.sin(th) * r + j(78.2), z + j(37.7)], s = Math.min(...v.map((d, a) => d < 0 ? -L[a] / d : 9e9)), p = v.map((d, a) => L[a] + d * s);
      if (s > 400 || (!this.iso && p[0] < 1) || p[2] > RH || p[0] < 0 || p[0] > ROOM_W || p[1] < 0 || p[1] > ROOM_D || this.blocked(A.solid, l.t.n, 0, p[0] + .01, p[1] + .01, p[2] + .01, ...L)) continue;
      const [x, y] = this.spot(p[0], p[1], p[2]).map(Math.floor), q = y * W + x; if (x >= 0 && y >= 0 && x < W - 2 && y < H - 2 && !A.who[q] && ![0, 1, W, W + 1].some(d => is[q + d] >= Is.Glass)) out.push([x, y, +(k % 6 === 0)]);
    }
    return out;
  }

  /** 吊燈直接照到 (x, y, z) 幾成; n: 朝哪邊 */
  under(x: number, y: number, z: number, nx: number, ny: number, nz: number, low: number, edge: number, far: number) { const a = HANG[0] - x, b = HANG[1] - y, c = HANG[2] - z, d = Math.sqrt(a * a + b * b + c * c); return (low + (1 - low) * clamp((a * nx + b * ny + c * nz) / d)) * clamp(edge - (d / far) ** 2); }

  /* ---------- 畫上去 ---------- */
  /** 牆、木頭、小物大概多亮 */
  about(tone: Tone, step: number): V3[] {
    const { wall, wood, thing } = AMB[tone]; if (step !== 1 && step !== 2) return [wall, wood, thing];
    const on = ([low, more]: number[], amb: V3) => amb.map((v, a) => Math.max(v, (low + more * .6) * BULB[step][a])) as V3; return [on(LEVEL[step], wall), on(LEVEL[step], wood), on(ON_THING[step], thing)];
  }
  /** 空房間一張: 牆、木頭、插座各一個顏色, 玻璃是白的 */
  paper(wall: V3, wood: V3, plug: V3) {
    const { W, H, is } = this, c = canvas(W, H), im = c.createImageData(W, H), to = ([r, g, b]: V3) => (255 << 24 | b * 255 << 16 | g * 255 << 8 | r * 255) >>> 0, by = [to(wall), to(wood), to(plug), 0xffffffff, to(wood)], d = new Uint32Array(im.data.buffer);
    for (let n = 0; n < d.length; n++) d[n] = is[n] === 255 ? 0 : by[is[n]]; c.putImageData(im, 0, 0); return c;
  }
  /** 光還在算 (慢的手機): 先整間暗下來, 窗外照舊 */
  dim(g: CanvasRenderingContext2D, tone: Tone, step: number) {
    const [wall, wood, thing] = this.about(tone, step), c = this.paper(wall, wood, thing);
    for (const e of this.room.stack) { const s = this.seen(e, this.shape(e)), { width: w, height: h } = s.canvas; s.globalCompositeOperation = 'source-in'; s.fillStyle = css(thing); s.fillRect(0, 0, w, h); c.drawImage(s.canvas, e.x, e.y); }
    g.globalCompositeOperation = 'multiply'; g.drawImage(c.canvas, 0, 0); g.globalCompositeOperation = 'source-over';
  }
  /** 乘上光圖; 動過的那幾件另外算 */
  wash(g: CanvasRenderingContext2D, base: HTMLCanvasElement, lit: Lit, tone: Tone, step: number) {
    if (tone === 'd') { g.globalCompositeOperation = 'color-dodge';   // 照原本的顏色調亮, 不會蒙一層白
      g.drawImage(lit.light, 0, 0); g.globalCompositeOperation = 'source-over'; return; }
    const { room } = this; g.globalCompositeOperation = 'multiply'; g.drawImage(lit.light, 0, 0); g.globalCompositeOperation = 'source-over'; moves?.vacate(this, g, base, lit, tone, step);
    for (const [x, y, big] of lit.stars) { g.fillStyle = big ? '#cedcff' : '#8492d6'; g.fillRect(x, y, 2, big ? 2 : 1); }
    if (room.view === 'iso' && !step && tone !== 'h') { g.fillStyle = '#7eeca0'; for (const [x, y] of LED) if (!room.topAt(x, y)) g.fillRect(x, y, 1, 1); }   // 牆上的開關: 燈關著的時候亮一顆小綠燈
    for (const e of room.stack) {
      const it = inside(e); if (!it) continue; const p = room.body(it)!, [X, Y] = room.corner(it.x, it.y, it.z), dx = e.x - X + p.ax, dy = e.y - Y + p.ay, same = lit.snap.get(it.id) === spotKey(it), shape = e.pic.im === p.im && e.pic.sx === p.sx; if (same && shape && !dx && !dy) continue;
      const s = this.seen(e, e.pic), { width: w, height: h } = s.canvas, c = canvas(w, h); c.drawImage(base, -e.x, -e.y); c.globalCompositeOperation = 'multiply';
      if (same && shape) c.drawImage(lit.light, dx - e.x, dy - e.y); else { c.fillStyle = css(moves ? moves.glint(this, room.layout.box(it), tone, step) : this.about(tone, step)[2]); c.fillRect(0, 0, w, h); }
      c.globalCompositeOperation = 'destination-in'; c.drawImage(s.canvas, 0, 0); g.drawImage(c.canvas, e.x, e.y);
    }
  }
  /** 這張圖在畫面上看得到的部分 (前面的東西擋掉的挖掉) */
  private seen(e: Entry, pic: Pic) {
    const { stack } = this.room; return this.cut(pic, e.x, e.y, e.cell, stack.slice(stack.indexOf(e) + 1).map(o => ({ pic: this.shape(o), x: o.x, y: o.y, cell: o.cell })));
  }
  cut(pic: Pic, x: number, y: number, cell: Thing['clip'], front: { pic: Pic; x: number; y: number; cell?: Thing['clip'] }[]) {
    const { w, h } = pic, g = canvas(w, h); blit(g, pic, 0, 0);
    if (cell) { const c = canvas(w, h); blit(c, cell.pic, cell.x - x, cell.y - y); g.globalCompositeOperation = 'destination-in'; g.drawImage(c.canvas, 0, 0); }
    g.globalCompositeOperation = 'destination-out'; for (const o of front) if (!o.cell && o.x < x + w && o.y < y + h && o.x + o.pic.w > x && o.y + o.pic.h > y) blit(g, o.pic, o.x - x, o.y - y);
    return g;
  }
  /** 自己會亮的地方 */
  embers(g: CanvasRenderingContext2D, tone: Tone) {
    const { room } = this;
    for (const e of room.stack) {
      const i = inside(e), l = i && this.glows[room.layout.as(i)]; if (l && !(tone === 'h' && l.eve) && !(l.to && this.away(i.k))) { const c = this.shining(e.pic, l); g.drawImage(this.seen(e, { ...e.pic, im: c.canvas, sx: 0, sy: 0 }).canvas, e.x, e.y); }
    }
  }
  /** 轉到背對鏡頭: 螢幕看不到 */
  private away(k: number) { let [x, y] = [0, 1]; for (; k--;) [x, y] = [-y, x]; return x * this.eye[0] + y * this.eye[1] < 0; }
  private shining(p: Pic, l: Glow) {
    let g = this.em.get(p); if (g) return g; g = canvas(p.w, p.h); const on = ember(p, l), d = pixels(p), im = g.createImageData(p.w, p.h), w = rgb(l.c);
    on.forEach((v, n) => { if (!v) return; const o = n * 4, top = Math.max(d[o], d[o + 1], d[o + 2], 1), up = (255 - (255 - top) * (1 - (l.lift ?? 0))) / top; for (let a = 0; a < 3; a++) im.data[o + a] = d[o + a] * up * (.84 + .16 * w[a] / 255) * 1.05 + .5; im.data[o + 3] = 255; });
    g.putImageData(im, 0, 0); this.em.set(p, g); return g;
  }


  /* ---------- 算 ---------- */
  private plan: { key: string; A: Plan } | null = null; lamps: Lamp[] = [];
  private store: Pick<Plan, 'who' | 'P' | 'N' | 'lum' | 'inn' | 'sum'> | null = null;
  /** 分段算: 每做完一盞燈停一下, 讓畫面先動。key: 擺法; 沒變的話只重算吊燈 */
  *work(key: string, tone: Tone, step: number, gone: (i: Item) => boolean): Generator<void, Lit> {
    const { W, H, is } = this, size = W * H;
    if (this.plan?.key !== key) {
      this.plan = null; this.tmp.fill(0); this.dom.fill(0); this.hit.fill(0); const s = this.store; if (s) { s.sum.fill(0); s.N.fill(0); s.inn.fill(0); s.who.fill(0); }
      this.store ??= { who: new Int16Array(size), P: new Float32Array(size * 3), N: new Int8Array(size * 3), lum: new Uint8Array(size), inn: new Uint8Array(size), sum: new Float32Array(size * 3) };
      const things = this.things(gone), A: Plan = { ...this.store, things, lamps: [], solid: this.solids(things), thin: [], snap: new Map(this.room.stack.flatMap(e => { const i = inside(e); return i && !gone(i) ? [[i.id, spotKey(i)] as [string, string]] : []; })) };
      const box = new Set(A.solid.map(s => s[0])); A.thin = things.filter(t => !box.has(t.n) && typeof t.on !== 'number' && (walled(t.on) || t.shade) && t.id !== 'eden-04');
      for (const t of things) {
        const g = this.glows[t.as]; if (!g || tone === 'd' || (tone === 'h' && g.eve)) continue;
        let [a, b] = [g.at[0] - .5, g.at[1] - .5], [fx, fy] = [0, 1]; for (let k = t.k; k--;) { [a, b] = [-b, a]; [fx, fy] = [-fy, fx]; }
        const o = t.box, s = Math.hypot(1, g.down ?? 0); A.lamps.push({ g, t, col: rgb(g.c).map(v => v / 255) as V3, at: [o[0] + (o[3] - o[0]) * (a + .5), o[1] + (o[4] - o[1]) * (b + .5), o[2] + (o[5] - o[2]) * g.at[2]], to: g.to ? [fx / s, fy / s, -(g.down ?? 0) / s] : null });
      }
      yield; yield* this.place(things, A); yield;
      for (const l of A.lamps) { yield* this.shine(A, l); yield; }
      this.plan = { key, A }; this.lamps = A.lamps;
    }
    const { A } = this.plan!, { who, P, N, sum, lamps } = A, up = step === 1 || step === 2, power = POWER[tone], amb = AMB[tone];
    const moon = tone === 'n' && !up ? A.moon ??= this.moon(A) : null; yield;
    const shade = tone === 'd' ? null : A.sky ??= this.shaded(A, SKY, lamps.filter(l => l.g.p).map(l => l.t.n)); yield;
    const under = step ? A.under ??= this.shaded(A, HANG, []) : null; yield;
    const warm = [0, 1, 2].map(a => Math.min(.055, lamps.reduce((s, l) => s + l.g.p * (l.g.r / 175) ** 2 * POWER[tone] * .022 * l.col[a], 0)));   // 燈越多, 整間越暖一點 (牆和天花板反射的)
    const g = canvas(W, H), im = g.createImageData(W, H), d = im.data, v = [0, 0, 0], s = [0, 0, 0], e = [0, 0, 0];
    /** 亮度收成 STEPS 階, 顏色 12 階 */
    const tiers = (v: number[]) => { const top = Math.max(v[0], v[1], v[2]), q = top * STEPS >= .5 ? Math.floor(Math.min(top, 1) * STEPS + .5) / STEPS / 12 : 0; for (let a = 0; a < 3; a++) v[a] = q && Math.round(v[a] / top * 12) * q; };
    for (let n = 0, o = 0, q = 0; n < size; n++, o += 3, q += 4) {
      if (n % 2e5 === 0) yield; const w = who[n]; if (w < 0) continue; d[q + 3] = 255;
      if (tone === 'd') {   // 白天開燈: 只亮一點點, 加上去的
        const f = w || is[n] < Is.Glass ? Math.round(this.under(P[o], P[o + 1], P[o + 2], N[o] / 127, N[o + 1] / 127, N[o + 2] / 127, .35, 1.15, 300) * (under![n] ? .6 : 1) * 8) / 8 * NOON[step] : 0;
        for (let a = 0; a < 3; a++) d[q + a] = f * BULB[step][a] * 255 + .5; continue;
      }
      const c = w ? -1 : is[n]; if (c === Is.Glass) { d[q] = d[q + 1] = d[q + 2] = 255; continue; }
      const m = moon ? moon[n] : 0; for (let a = 0; a < 3; a++) { v[a] = sum[o + a] * power + m * MOONC[a]; s[a] = sum[o + a] * power * .5; }
      if (under && c !== Is.Out && !(up && tone === 'h')) { const f = this.under(P[o], P[o + 1], P[o + 2], N[o] / 127, N[o + 1] / 127, N[o + 2] / 127, .25, 1.1, 300) * (under[n] ? .6 : 1) * .3 * (tone === 'h' ? .3 : 1); for (let a = 0; a < 3; a++) v[a] += f * BULB[3][a]; }
      tiers(v); const base = w ? w === 1 ? amb.shelf ?? amb.thing : amb.thing : c === Is.Plug ? amb.thing : c === Is.Wall ? amb.wall : amb.wood, glow = (a: number) => base[a] + (c === Is.Out ? 0 : warm[a]);
      let k = 1; if (w > 1) for (let a = 0; a < 3; a++) if (v[a] > 0) k = Math.min(k, Math.max(0, .97 - glow(a)) / v[a]);   // 小物最亮到白天的樣子
      for (let a = 0; a < 3; a++) v[a] = glow(a) * (shade![n] ? SHADE[a] : 1) + v[a] * k;
      if (up && tone === 'h' && c !== Is.Out) {
        const f = DUSK[step] * Math.round(this.under(P[o], P[o + 1], P[o + 2], N[o] / 127, N[o + 1] / 127, N[o + 2] / 127, .35, 1.15, 300) * (under![n] ? .6 : 1) * 12) / 12; for (let a = 0; a < 3; a++) v[a] += f * BULB[step][a];
      } else if (up && c !== Is.Out) {   // 開燈: 跟沒開的比, 取亮的, 哪一格都不會比小燈泡暗
        const [low, more] = (w ? ON_THING : LEVEL)[step], f = low + more * Math.floor(clamp(this.under(P[o], P[o + 1], P[o + 2], N[o] / 127, N[o + 1] / 127, N[o + 2] / 127, .35, 1.15, 300)) * 24 + .5) / 24; tiers(s);
        // 沒開的時候比較亮就整個顏色一起放大, 不分開比紅綠藍 (小物的燈旁邊才不會偏粉紅、偏綠)
        let k = 1, t = 1; for (let a = 0; a < 3; a++) { e[a] = f * BULB[step][a] * (under![n] ? SHADE[a] : 1); if (w && s[a] > 0) k = Math.min(k, Math.max(0, .97 - e[a]) / s[a]); }
        for (let a = 0; a < 3; a++) t = Math.max(t, v[a] / (e[a] += s[a] * k)); if (w) t = Math.min(t, Math.max(1, .97 / Math.max(e[0], e[1], e[2])));
        for (let a = 0; a < 3; a++) v[a] = e[a] * t;
      }
      for (let a = 0; a < 3; a++) d[q + a] = v[a] * 255 + .5;
    }
    g.putImageData(im, 0, 0);
    return { light: g.canvas, stars: up ? [] : lamps.filter(l => l.g.stars).flatMap(l => this.stars(A, l)), snap: A.snap, things: A.things, left: new Map() };
  }
}

/** 什麼時候算、畫哪一張: 擺法、天色、吊燈變了才重算, 算的時候先用上一張。手上拿著的、正在動的整件用一個顏色, 停下來再算它的影子 */
export class Lights {
  private lights = new Map<View, NightLight>();
  private kept = new Map<View, { key: string; lit: Map<number, Lit> }>();   // 這個擺法算好的每一段, 兩個角度各一份
  cur: { view: View; step: number; lit: Lit } | null = null; private was: Lights['cur'] = null;
  job: { id: string; timer: number } | null = null;
  private spare = canvas();   // 閃的時候的另一張
  constructor(private night: Night) {}
  private gone = (i: Item) => { const { held } = this.night.room; return !!held && (i === held || (held.id === TABLE && i.on === 'table')); };
  update() {
    const { room, tone, want } = this.night, { view } = room;
    const key = `${view} ${tone} ${room.stack.flatMap(e => { const i = inside(e); return i ? this.gone(i) ? [] : i.id + spotKey(i) : e.near === 'town' ? room.town.items.map(m => [m.id, m.x, m.y, m.k].join()) : e.near ?? []; }).sort().join(' ')}`, id = `${key} ${want}`;
    const kept = this.kept.get(view), done = kept?.key === key && kept.lit.get(want); if (done) { this.stop(); this.settle(done, want); return; }
    if (this.job?.id === id) return;
    if (room.spinning && this.cur?.view === view) { this.stop(); return; }   // 轉完再算, 轉的那幾張才畫得順
    let N = this.lights.get(view); if (!N) Object.assign(PARTS, this.night.data.parts), this.lights.set(view, N = new NightLight(room, this.night.pane.get(view)!.lit, this.night.data.glow));
    this.stop(); const work = N.work(key, tone, want, this.gone), first = this.cur?.view !== view && tone !== 'd', job = this.job = { id, timer: 0 }; let ms = first ? N.slow || this.moved ? 0 : 400 : 8, now = first; this.moved = false;
    const run = () => {
      for (const t = performance.now(); performance.now() - t < ms;) {
        const r = work.next(); if (!r.done) continue;
        if (this.kept.get(view)?.key !== key) this.kept.set(view, { key, lit: new Map() }); this.kept.get(view)!.lit.set(want, r.value); this.job = null; this.settle(r.value, want); if (!now) this.night.go(); return;
      }
      if (now) this.cur = this.was = null; now = false; ms = first ? 24 : 8; job.timer = window.setTimeout(run);   // 慢的手機: 先整間暗下來, 算好再亮
    };
    run();
  }
  private moved = false;
  /** moved: 走到別間了, 先整間暗著, 算好再亮 */
  clear(moved = false) { this.stop(); this.cur = this.was = null; this.moved = moved; }
  private stop() { if (this.job) clearTimeout(this.job.timer); this.job = null; }
  private settle(lit: Lit, step: number) { const { view } = this.night.room, c = this.cur; if (c?.lit === lit && c.step === step) return; this.was = c?.view === view && c.step !== step ? c : null; this.cur = { view, step, lit }; this.night.show(); }

  /** 在畫好的房間上疊光。on: 吊燈亮到幾成 */
  draw(g: CanvasRenderingContext2D, on: number) {
    const { cur, was } = this, { room, base, tone, step, want } = this.night, { width: W, height: H } = base.canvas, N = this.lights.get(room.view), dark = tone !== 'd'; if (!N) return;
    if (!moves && (room.on.edit() || room.glow)) void import('./nightMoves').then(m => { moves = m; this.night.go(); }, () => {});
    if (dark && !cur) N.dim(g, tone, want);
    if (cur?.view === room.view && (dark || on > .5)) {
      const wash = (g: CanvasRenderingContext2D, c: typeof cur) => N.wash(g, base.canvas, c.lit, tone, c.step);
      if (on < 1 && was) { const s = this.spare; s.canvas.width = W; s.canvas.height = H; s.drawImage(base.canvas, 0, 0); wash(s, cur); wash(g, was); g.globalAlpha = on; g.drawImage(s.canvas, 0, 0); g.globalAlpha = 1; } else wash(g, cur);
    }
    if (dark) { N.embers(g, tone); moves?.halo(N, g); moves?.trim(N, g, step); }
  }
}
