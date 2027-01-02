/**
 * 收納房間右下角的小樓: 一格一間, 每一格是那間現在的擺法縮出來的。人在哪一間, 那一間的燈就亮著。
 * 每收集 25 件多一間, 下一間用牆板一塊一塊蓋起來 (一件一塊)。圖和切在哪裡由 scripts/gacha/build_room_tower.py 產生。
 *
 * 跟歌詞星圖的小塔 (tower.js) 同一套: 會動的全部是進度, 往哪邊都走得回去, 所以走到一半改點別間就直接轉頭。
 * 跟房間的程式只有兩個接點: 點了哪一間 (go), 和那一間現在的擺法 (RoomLayout)。
 */
import { SHELF, TABLE, TOWN, TRAY, type Item, type RoomLayout } from './roomLayout';
import type { Open } from './roomStore';
import { canvas, load } from './stage';

type Part = [w: number, h: number, x: number, y: number, sx: number, sy: number];   // 畫在哪裡、在圖上的哪裡
interface Plan { v: string; base: Part; lit: (Part | null)[]; full?: Part; fullLit?: (Part | null)[]; man: Part; cloth?: Part[]; basket?: Part[]; steps?: Part[] }
interface Small { v: string; room: string; q: number; crop: number[]; at: number[]; things: Record<string, [w: number, h: number, ax: number, ay: number, sx: number, sy: number][]>; models: Record<string, [w: number, h: number, ax: number, ay: number, sx: number, sy: number][]> }
/** models: 情景箱裡的, 位置從底座的左後角算 */
export type Floor = RoomLayout & { models?: { id: string; x: number; y: number; k: number; box: number[] }[] };
/** rooms: 左邊、寬、地板、高。x 往右, y 從地面往上 */
export interface TowerData { size: [w: number, h: number, ground: number]; rooms: [number, number, number, number][]; small: Small; plans: Plan[] }
type Paint = CanvasRenderingContext2D;

const DIR = '/img/room-tower/';
const clamp = (v: number, a: number, b: number) => v < a ? a : v > b ? b : v;

// ---------- 大房間縮成一格 ----------
const filled = (l: RoomLayout) => l.items.length > 0 || l.tray || l.town;
/** 正面視角, 一公分是圖上兩個像素 (storageRoom.ts 的 corner)。回傳縮成四分之一的房間 */
function miniature(d: Small, room: HTMLImageElement, sheet: HTMLImageElement | null, L: Floor) {
  const g = canvas(room.width, room.height), [ax, ay] = d.at, [cx, cy] = d.crop, t = L.table, front = SHELF.y + SHELF.d; g.drawImage(room, 0, 0);
  const top = (id: string, { x, y }: { x: number; y: number }): Item => ({ id, on: 'top', x, y, z: SHELF.h, k: 0 }), all = [...L.tray ? [top('tray', TRAY)] : [], ...L.town ? [top('town', TOWN)] : [], ...L.items];
  // 後面的先畫: 站在別的東西上的, 跟著它站的那一件算前後
  const far = (i: Item) => { const y = i.y + (L.kinds[i.id]?.size[i.k % 2 ? 0 : 1] ?? 0); return i.on === 'wall' ? [-1, 0, y] : i.on === 'floor' ? [y, 0, y] : i.on === 'table' ? [t!.y + L.kinds[TABLE].size[1], 1, y] : [front, i.on === 'tray' ? 2 : 1, y]; };
  const order = all.map(i => ({ i, f: far(i) })).sort((a, b) => a.f[0] - b.f[0] || a.f[1] - b.f[1] || a.f[2] - b.f[2]);
  const draw = ([w, h, px, py, sx, sy]: number[], x: number, y: number, z: number) => { const X = ax + x * 2, Y = ay + Math.floor(.4 * (y * 2 + 16) + .5) - Math.round(z * 2); g.drawImage(sheet!, sx, sy, w, h, Math.round((X - cx) / d.q) - px, Math.round((Y - cy) / d.q) - py, w, h); };
  if (sheet) for (const { i } of order) {
    const cuts = d.things[i.id]; draw(cuts[i.k % cuts.length], i.x, i.y, i.z);
    if (i.id === 'town') for (const m of [...L.models ?? []].sort((a, b) => a.box[3] - b.box[3])) draw(d.models[m.id][m.k], TOWN.x + 1 + m.x, TOWN.y + 1 + m.y, SHELF.h + 2);   // 路面比櫃頂高 2 公分
  }
  return g;
}
const NIGHT = [[11, 11, 22], [19, 21, 42], [28, 31, 61], [39, 43, 82], [51, 58, 105], [67, 76, 130], [86, 97, 155], [107, 119, 176]];
/** 再縮成 w × h, 每一格取佔最多的顏色混一點平均。回傳 [沒點燈的, 點了燈的]: 暗的換成藍的那幾階, 亮的離燈越遠越暖 */
function shrink(from: Paint, w: number, h: number) {
  const { width: W, height: H } = from.canvas, d = from.getImageData(0, 0, W, H).data, s = W / w, top = H - h * s, dark = canvas(w, h), lit = canvas(w, h), a = dark.createImageData(w, h), b = lit.createImageData(w, h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const px: number[] = [], sum = [0, 0, 0];
    for (let y = Math.max(0, Math.floor(top + j * s)); y < Math.min(H, Math.ceil(top + (j + 1) * s)); y++) for (let x = Math.floor(i * s); x < Math.min(W, Math.ceil((i + 1) * s)); x++) px.push((y * W + x) * 4);
    const key = px.map(p => (d[p] / 24 | 0) * 121 + (d[p + 1] / 24 | 0) * 11 + (d[p + 2] / 24 | 0)), count = key.map(k => key.filter(q => q === k).length), most = key[count.indexOf(Math.max(...count))], n = Math.max(...count);
    px.forEach((p, m) => { for (let c = 0; c < 3; c++) sum[c] += d[p + c] * (.2 / px.length + (key[m] === most ? .8 / n : 0)); });
    const at = (j * w + i) * 4, light = (.3 * sum[0] + .59 * sum[1] + .11 * sum[2]) / 255, edge = Math.hypot((i - w / 2 + .5) / (w / 2), (j - h * .55) / (h * .6)), keep = clamp(((Math.max(...sum) - Math.min(...sum)) / 255 - .18) * 1.1, 0, .5);
    const tone = NIGHT[clamp(Math.floor(light ** 1.5 * 8) - +(edge > 1.02) - +(edge > 1.22), 0, 7)], lamp = Math.hypot(i - w / 2, (j - 7) * .9), warm = lamp < 8 ? [1.04, 1, .93] : lamp < 17 ? [1, .94, .84] : lamp < 26 ? [.93, .84, .72] : [.83, .73, .62];
    for (let c = 0; c < 3; c++) { a.data[at + c] = tone[c] * (1 - keep) + sum[c] * .7 * keep; b.data[at + c] = sum[c] * warm[c]; }
    a.data[at + 3] = b.data[at + 3] = 255;
  }
  dark.putImageData(a, 0, 0); lit.putImageData(b, 0, 0); return [dark.canvas, lit.canvas];
}

// ---------- 人怎麼走: 前八個點是每間站的地方, 其他是通道的兩頭。數字是腳的位置 ----------
const SPOTS = [[41, 0], [104, 0], [101, 43], [45, 51], [47, 90], [116, 90], [117, 129], [47, 141],
  [124, 0], [124, 43], [133, 43], [71, 43], [58, 51], [8, 51], [8, 90], [79, 90], [133, 90], [87, 129], [76, 129], [62, 141]];
type Way = 'walk' | 'stairs' | 'ladder' | 'basket' | 'spiral' | 'pole';
/** 從哪到哪、怎麼過去、開了幾間才通。滑桿只能往下 */
const WAYS: [number, number, Way, number][] = [[0, 1, 'walk', 2], [1, 8, 'walk', 3], [8, 9, 'ladder', 3], [9, 2, 'walk', 3], [2, 11, 'walk', 4], [11, 12, 'stairs', 4], [12, 3, 'walk', 4], [3, 13, 'walk', 5], [13, 14, 'basket', 5], [14, 4, 'walk', 5],
  [4, 15, 'walk', 6], [15, 5, 'walk', 6], [5, 16, 'walk', 6], [16, 10, 'pole', 6], [9, 10, 'walk', 6], [15, 17, 'spiral', 7], [17, 6, 'walk', 7], [17, 18, 'walk', 8], [18, 19, 'stairs', 8], [19, 7, 'walk', 8]];
const PACE = { walk: .019, stairs: .024, ladder: .018, basket: .022, spiral: .025, pole: .008 };   // 一格幾秒
const POSES = 'stand up crouch hop standL upL crouchL hopL climb1 climb2'.split(' ');
interface Leg { from: number; to: number; way: Way; time: number }
const legs = (rooms: number): Leg[] => WAYS.filter(w => w[3] <= rooms).flatMap(([from, to, way]) => {
  const [x0, y0] = SPOTS[from], [x1, y1] = SPOTS[to], time = PACE[way] * Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)), leg = { from, to, way, time };
  return way === 'pole' ? [leg] : [leg, { ...leg, from: to, to: from }];
});
/** 每一個點走到 goal 要幾秒 */
function costs(all: Leg[], goal: number) {
  const c = SPOTS.map((_, n) => n === goal ? 0 : Infinity);
  for (let more = true; more;) { more = false; for (const l of all) if (c[l.to] + l.time < c[l.from] - 1e-9) { c[l.from] = c[l.to] + l.time; more = true; } }
  return c;
}
/** 近的照平常走, 越遠走越快, 最久兩秒 */
export const quick = (time: number) => 2 * (1 - Math.exp(-time / 2));

export class RoomTower {
  private g: Paint; private cells: HTMLButtonElement[] = [];
  private plan!: Plan; private sheet!: HTMLImageElement; private room!: HTMLImageElement; private things: HTMLImageElement | null = null;
  private all: Leg[] = []; private rooms = 0; private bricks = 0;
  private photos: HTMLCanvasElement[][] = []; private layouts: Floor[] = [];
  private goal = 0; private hover = -1; private press = -1;
  private spot = 0; private leg: Leg | null = null; private t = 0; private rate = 1; private gone = 0;   // 站在哪個點, 或走在哪一段的幾成; gone: 走了幾格 (一下一下地跳)
  private inside = 0; private lamp: number[] = []; private woke: number[] = []; private lift = 51;   // 人在哪一間、每間的燈、指著的那間、吊籃在多高
  private frame = 0; private last = 0;
  private still = matchMedia('(prefers-reduced-motion: reduce)');

  /** bed: 放畫布和按鈕的那一塊。go: 點了第幾間 (從 0 開始) */
  constructor(private bed: HTMLElement, private data: TowerData, private go: (n: number) => void) {
    const [w, h] = data.size; this.g = canvas(w, h); this.g.canvas.ariaHidden = 'true'; bed.append(this.g.canvas);
  }

  /** 開了幾間、下一間鋪了幾塊、每一間的擺法、人在哪一間。圖載好才換, 先叫的比較晚載到就不算 */
  private turn = 0; private coming: Floor[] = [];
  async set({ rooms, bricks }: Open, layouts: Floor[], at: number) {
    this.coming = layouts; const turn = ++this.turn, { plans, small } = this.data, plan = plans[rooms - 1];
    const [sheet, room] = await Promise.all([load(`${DIR}tower-${rooms}.webp?v=${plan.v}`), this.room ?? load(`${DIR}room.webp?v=${small.room}`), layouts.some(filled) && this.mini()]);
    const things = layouts.some(filled) ? await this.mini() : this.things;   // 載的時候才擺了第一件的也要
    if (turn !== this.turn) return;
    Object.assign(this, { plan, sheet, room, things, layouts, bricks }); this.photos = [];
    if (rooms !== this.rooms) { this.rooms = rooms; this.all = legs(rooms); this.lamp = Array(rooms).fill(0); this.woke = Array(rooms).fill(0); this.buttons(); this.stand(at); }
    this.walk(at); this.wake();
  }
  /** 小物的圖: 有東西要畫才載 */
  private mini() { return this.things ?? load(`${DIR}small.webp?v=${this.data.small.v}`); }
  /** 第 n 間的擺法變了 */
  async update(n: number, layout: Floor) {
    this.layouts[n] = this.coming[n] = layout; if (!this.rooms) return;
    if (filled(layout)) this.things = await this.mini();
    delete this.photos[n]; this.wake();
  }
  private photo(n: number) { const [, w, , h] = this.data.rooms[n]; return this.photos[n] ??= shrink(miniature(this.data.small, this.room, this.things, this.layouts[n]), w, Math.min(h, Math.round(w * 682 / 716))); }

  private buttons() {
    const [W, , G] = this.data.size, had = this.cells.findIndex(b => b === document.activeElement); this.cells.forEach(b => b.remove());
    this.cells = AREAS.slice(0, this.rooms).map(([x0, x1, y0, y1], n) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', ariaLabel: `第 ${n + 1} 間` }), on = (types: string, go: (e: PointerEvent) => void) => types.split(' ').forEach(t => b.addEventListener(t, e => { go(e as PointerEvent); this.wake(); }));
      b.style.cssText = `left:${x0 / W * 100}%;top:calc(${G - y1} * var(--c));width:${(x1 - x0) / W * 100}%;height:calc(${y1 - y0} * var(--c))`;
      on('pointerenter', e => { if (e.pointerType === 'mouse') this.hover = n; }); on('focus', () => { if (b.matches(':focus-visible')) this.hover = n; });
      on('pointerdown', () => { this.press = n; }); on('pointerup pointercancel', () => { this.press = -1; }); on('pointerleave blur', () => { if (this.hover === n) this.hover = -1; this.press = -1; });
      b.onclick = () => this.go(n); return b;
    });
    this.bed.append(...this.cells); this.cells[had]?.focus();
  }

  /* ---------- 走 ---------- */
  private stand(n: number) { this.goal = this.spot = this.inside = n; this.leg = null; if (n > 2) this.lift = n === 3 ? 51 : 90; }
  /** 走去第 n 間。走在半路上的, 往前走或回頭都可以, 看哪邊近 */
  walk(n: number) {
    this.cells.forEach((b, m) => { if (m === n) b.ariaCurrent = 'true'; else b.removeAttribute('aria-current'); });
    if (n === this.goal || !this.rooms) return;
    if (this.still.matches) { this.stand(n); this.wake(); return; }
    this.goal = n; const c = costs(this.all, n), l = this.leg; let time = c[this.spot];
    if (l) {
      const on = (1 - this.t) * l.time + c[l.to], back = l.way === 'pole' ? Infinity : this.t * l.time + c[l.from];
      if (back < on) { this.leg = { ...l, from: l.to, to: l.from }; this.t = 1 - this.t; }
      time = Math.min(on, back);
    }
    this.rate = time / quick(time); this.wake();
  }
  private move(dt: number) {
    const c = costs(this.all, this.goal); dt *= this.rate;
    while (dt > 0) {
      this.leg ??= this.spot === this.goal ? null : this.all.filter(l => l.from === this.spot).reduce((a, b) => c[a.to] + a.time <= c[b.to] + b.time ? a : b);
      const l = this.leg; if (!l) return;
      const d = Math.min(dt, (1 - this.t) * l.time); this.t += d / l.time; this.gone += d / PACE.walk; dt -= d;
      if (this.t > 1 - 1e-6) { this.spot = l.to; this.leg = null; this.t = 0; } else return;
    }
  }
  /** 這一刻的姿勢和位置。behind: 在旋轉梯的背面 */
  private man() {
    if (!this.leg) { const [x, y] = SPOTS[this.spot], see = this.hover >= 0 && this.hover !== this.goal ? SPOTS[this.hover] : null; return { pose: (see && see[1] > y ? 'up' : 'stand') + ((see ? see[0] < x : x < 66) ? 'L' : ''), x, y }; }
    const { from, to, way } = this.leg, [x0, y0] = SPOTS[from], [x1, y1] = SPOTS[to], t = this.t, x = Math.round(x0 + (x1 - x0) * t), y = Math.round(y0 + (y1 - y0) * t), L = x1 < x0 ? 'L' : '';
    if (way === 'ladder') return { pose: (y >> 2) % 2 ? 'climb1' : 'climb2', x, y };
    if (way === 'pole') return { pose: 'climb1', x, y: Math.round(y0 + (y1 - y0) * t * t) };
    if (way === 'basket') return { pose: 'stand', x, y: y + 1 };
    const u = this.gone / (10 * this.rate) % 1, fly = u > .15 && u < .85, hop = fly ? u > .3 && u < .7 ? 2 : 1 : 0;
    if (way === 'spiral') { const q = 2 * Math.PI * (y - 89) / 26, up = y1 > y0; return { pose: (fly ? 'hop' : 'crouch') + (Math.sin(q) > 0 === up ? '' : 'L'), x: 83 - Math.round(4 * Math.cos(q)), y, behind: Math.sin(q) < 0 }; }
    return { pose: (fly ? 'hop' : 'crouch') + L, x, y: (way === 'stairs' ? Math.min(y0, y1) + 2 * Math.round((y - Math.min(y0, y1)) / 2) : y) + hop };
  }

  /* ---------- 畫 ---------- */
  private wake() { if (!this.frame && this.rooms) { this.last = 0; this.frame = requestAnimationFrame(t => this.tick(t)); } }
  private tick(now: number) {
    const dt = this.last ? (now - this.last) / 1000 : 0, { rooms } = this.data, still = this.still.matches; this.last = now; let busy = false;
    if (still && (this.leg || this.spot !== this.goal)) this.stand(this.goal);
    if (this.leg || this.spot !== this.goal) { this.move(dt); busy = true; }
    const man = this.man(), at = rooms.slice(0, this.rooms).findIndex(([x, w, f, h]) => man.x >= x && man.x < x + w && man.y >= f && man.y < f + h); if (at >= 0) this.inside = at;
    const to = (v: number, goal: number, up: number, down: number) => { const n = still ? goal : v < goal ? Math.min(goal, v + dt / up) : Math.max(goal, v - dt / down); if (n !== goal) busy = true; return n; };
    for (let n = 0; n < this.rooms; n++) { this.lamp[n] = to(this.lamp[n], +(n === this.inside), .3, .25); this.woke[n] = to(this.woke[n], +(n === this.press || n === this.hover || n === this.goal), .15, .25); }
    // 吊籃: 他還沒走到, 就先到他要上來的那一頭等
    const ride = this.leg?.way === 'basket', c = ride || this.rooms < 5 || this.spot === this.goal ? null : this.next(); this.lift = ride ? man.y - 1 : c === null ? this.lift : to(this.lift, c, .004, .004);
    this.draw(man); this.frame = busy ? requestAnimationFrame(t => this.tick(t)) : 0;
  }
  /** 這一次會從哪一頭上吊籃 (多高), 不會坐就 null */
  private next() {
    const c = costs(this.all, this.goal); let n = this.leg ? this.leg.to : this.spot;
    for (let m = 0; n !== this.goal && m < 20; m++) { const l = this.all.filter(l => l.from === n).reduce((a, b) => c[a.to] + a.time <= c[b.to] + b.time ? a : b); if (l.way === 'basket') return SPOTS[n][1]; n = l.to; }
    return null;
  }

  private draw(man: ReturnType<RoomTower['man']>) {
    const { g, plan, sheet } = this, [W, H, G] = this.data.size, glow = (n: number) => Math.round(4 * Math.max(this.lamp[n], this.woke[n] * .5)) / 4;
    const put = (p: Part | null | undefined, alpha = 1, dy = 0) => { if (!p || !alpha) return; g.globalAlpha = alpha; g.drawImage(sheet, p[4], p[5], p[0], p[1], p[2], p[3] - dy, p[0], p[1]); g.globalAlpha = 1; };
    const pair = (p: Part[] | undefined, n: number, dy = 0) => { put(p?.[0], 1, dy); put(p?.[1], glow(n), dy); };
    g.clearRect(0, 0, W, H);
    for (let n = 0; n < this.rooms; n++) { const [x, , f] = this.data.rooms[n], [dark, lit] = this.photo(n), y = G - f - dark.height; g.drawImage(dark, x, y); g.globalAlpha = glow(n); if (g.globalAlpha) g.drawImage(lit, x, y); g.globalAlpha = 1; }
    put(plan.base); plan.lit.forEach((p, n) => put(p, glow(n)));
    if (plan.full && this.bricks) {
      const [w, h, x, y] = plan.full, at = (k: number, size: number) => Math.round(size * k / 5); g.save(); g.beginPath();
      for (let k = 0; k < this.bricks; k++) { const c = k % 5, r = k / 5 | 0; g.rect(x + at(c, w), y + h - at(r + 1, h), at(c + 1, w) - at(c, w), at(r + 1, h) - at(r, h)); }
      g.clip(); put(plan.full); plan.fullLit!.forEach((p, n) => put(p, glow(n))); g.restore();
    }
    if (plan.basket) { g.fillStyle = '#636a9e'; g.fillRect(8, G - 114, 1, 97 - this.lift); }
    const body = () => { const [, , , , sx, sy] = plan.man; g.drawImage(sheet, sx + POSES.indexOf(man.pose) * 13, sy, 13, 16, man.x - 6, G - man.y - 16, 13, 16); }, ride = this.leg?.way === 'basket';
    if (ride) body();
    if (plan.basket) { const p = plan.basket; put(p[0], 1, this.lift); put(p[1], Math.max(glow(3) * +(this.lift < 62), glow(4) * +(this.lift > 78)), this.lift - 51); }
    if (!ride) body();
    if (man.y > 42 && man.y < 54 && man.x > 51 && man.x < 76) pair(plan.cloth, 3);
    if (man.behind) pair(plan.steps, 5);
  }

  /** 測試用: 他在哪一間、走到了沒有 */
  get state() { return { at: this.goal, inside: this.inside, there: !this.leg && this.spot === this.goal, rooms: this.rooms, bricks: this.bricks, lit: this.lamp.map(Math.round), man: this.man() }; }
}

/** 每一間點得到的範圍, 通道和旁邊的空地都算: 左、右、下、上 */
const AREAS = [[0, 66, 0, 50], [68, 139, 0, 42], [68, 139, 43, 89], [0, 66, 51, 89], [0, 75, 90, 140], [77, 139, 90, 128], [77, 139, 129, 176], [0, 75, 141, 190]];
