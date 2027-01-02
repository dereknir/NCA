/**
 * 收納房間右下角的小樓: 一格一間, 每一格是那間現在的擺法縮出來的。人在哪一間, 那一間的燈就亮著。
 * 每收集 25 件多一間, 下一間用牆板一塊一塊蓋起來 (一件一塊)。圖和切在哪裡由 scripts/gacha/build_room_tower.py 產生。
 *
 * 跟歌詞星圖的小塔 (tower.js) 同一套: 會動的全部是進度, 往哪邊都走得回去, 所以走到一半改點別間就直接轉頭。
 * 人怎麼走在 towerWalk.ts (指到、點了才載), 縮圖裡的小物在 towerMini.ts (擺了東西的人才載)。
 * 跟房間的程式只有兩個接點: 點了哪一間 (go), 和那一間現在的擺法 (RoomLayout)。
 */
import type { RoomLayout } from './roomLayout';
import type { Small as Outside } from './roomScenery';
import type { Open } from './roomStore';
import { canvas, load } from './stage';

type Part = [w: number, h: number, x: number, y: number, sx: number, sy: number];   // 畫在哪裡、在圖上的哪裡
interface Plan { v: string; base: Part; lit: (Part | null)[]; full?: Part; fullLit?: (Part | null)[]; man: Part; cloth?: Part[]; basket?: Part[]; steps?: Part[] }
export interface Small { v: string; room: string; q: number; crop: number[]; at: number[]; things: Record<string, [w: number, h: number, ax: number, ay: number, sx: number, sy: number][]>; models: Record<string, [w: number, h: number, ax: number, ay: number, sx: number, sy: number][]> }
/** models: 情景箱裡的, 位置從底座的左後角算 */
export type Floor = RoomLayout & { models?: { id: string; x: number; y: number; k: number; box: number[] }[] };
/** rooms: 左邊、寬、地板、高。x 往右, y 從地面往上 */
export interface TowerData { size: [w: number, h: number, ground: number]; rooms: [number, number, number, number][]; small: Small; plans: Plan[] }
type Paint = CanvasRenderingContext2D;

const DIR = '/img/room-tower/';
const clamp = (v: number, a: number, b: number) => v < a ? a : v > b ? b : v;

// ---------- 大房間縮成一格 ----------
const filled = (l: RoomLayout) => l.items.length > 0 || l.tray || l.town;
const NIGHT = [[11, 11, 22], [19, 21, 42], [28, 31, 61], [39, 43, 82], [51, 58, 105], [67, 76, 130], [86, 97, 155], [107, 119, 176]];
/** 再縮成 w × h, 每一格取佔最多的顏色混一點平均。回傳 [沒點燈的, 點了燈的]: 暗的換成藍的那幾階, 亮的離燈越遠越暖。out: 窗外掛著的風景, 燈照不到 */
function shrink(from: Paint, w: number, h: number, out: Outside | null) {
  const { width: W, height: H } = from.canvas, d = from.getImageData(0, 0, W, H).data, s = W / w, top = H - h * s, dark = canvas(w, h), lit = canvas(w, h), a = dark.createImageData(w, h), b = lit.createImageData(w, h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let px: number[] = []; const sum = [0, 0, 0];
    for (let y = Math.max(0, Math.floor(top + j * s)); y < Math.min(H, Math.ceil(top + (j + 1) * s)); y++) for (let x = Math.floor(i * s); x < Math.min(W, Math.ceil((i + 1) * s)); x++) px.push((y * W + x) * 4);
    if (out) { const all = px.length, rest = px.filter(p => !out.seen(d, p)), at = (j * w + i) * 4; if (rest.length * 2 <= all) { const c = out.colour(i * s, top + j * s, (i + 1) * s, top + (j + 1) * s); a.data.set([...c, 255], at); b.data.set([...c, 255], at); continue; } px = rest; }
    const key = px.map(p => (d[p] / 24 | 0) * 121 + (d[p + 1] / 24 | 0) * 11 + (d[p + 2] / 24 | 0)), count = key.map(k => key.filter(q => q === k).length), most = key[count.indexOf(Math.max(...count))], n = Math.max(...count);
    px.forEach((p, m) => { for (let c = 0; c < 3; c++) sum[c] += d[p + c] * (.2 / px.length + (key[m] === most ? .8 / n : 0)); });
    const at = (j * w + i) * 4, light = (.3 * sum[0] + .59 * sum[1] + .11 * sum[2]) / 255, edge = Math.hypot((i - w / 2 + .5) / (w / 2), (j - h * .55) / (h * .6)), keep = clamp(((Math.max(...sum) - Math.min(...sum)) / 255 - .18) * 1.1, 0, .5);
    const tone = NIGHT[clamp(Math.floor(light ** 1.5 * 8) - +(edge > 1.02) - +(edge > 1.22), 0, 7)], lamp = Math.hypot(i - w / 2, (j - 7) * .9), warm = lamp < 8 ? [1.04, 1, .93] : lamp < 17 ? [1, .94, .84] : lamp < 26 ? [.93, .84, .72] : [.83, .73, .62];
    for (let c = 0; c < 3; c++) { a.data[at + c] = tone[c] * (1 - keep) + sum[c] * .7 * keep; b.data[at + c] = sum[c] * warm[c]; }
    a.data[at + 3] = b.data[at + 3] = 255;
  }
  dark.putImageData(a, 0, 0); lit.putImageData(b, 0, 0); return [dark.canvas, lit.canvas];
}

/** 每間站的地方。數字是腳的位置 */
export const SPOTS = [[41, 0], [104, 0], [101, 43], [45, 51], [47, 90], [116, 90], [117, 129], [47, 141]];
const POSES = 'stand up crouch hop standL upL crouchL hopL climb1 climb2'.split(' ');
export type Way = 'walk' | 'stairs' | 'ladder' | 'basket' | 'spiral' | 'pole';
export interface Leg { from: number; to: number; way: Way; time: number }
interface Man { pose: string; x: number; y: number; behind?: boolean }

export class RoomTower {
  private g: Paint; private cells: HTMLButtonElement[] = [];
  private plan!: Plan; private sheet!: HTMLImageElement; private room!: HTMLImageElement; private things: ((g: Paint, L: Floor) => void) | null = null;   // things: 縮圖裡的小物
  protected rooms = 0; private bricks = 0;
  private photos: HTMLCanvasElement[][] = []; private layouts: Floor[] = [];
  protected goal = 0; private heed = 0; private hover = -1; private press = -1;   // heed: 最後叫他去的那一間 (走路的程式可能還在載)
  protected spot = 0; protected leg: Leg | null = null; protected t = 0; protected rate = 1; protected gone = 0;   // 站在哪個點, 或走在哪一段的幾成; gone: 走了幾格 (一下一下地跳)
  private inside = 0; private lamp: number[] = []; private woke: number[] = []; private lift = 51;   // 人在哪一間、每間的燈、指著的那間、吊籃在多高
  private frame = 0; private last = 0;
  private still = matchMedia('(prefers-reduced-motion: reduce)');

  /** bed: 放畫布和按鈕的那一塊。go: 點了第幾間 (從 0 開始) */
  constructor(private bed: HTMLElement, private data: TowerData, private go: (n: number) => void) {
    const [w, h] = data.size; this.g = canvas(w, h); this.g.canvas.ariaHidden = 'true'; bed.append(this.g.canvas);
  }

  /** 開了幾間、下一間鋪了幾塊、每一間的擺法、人在哪一間 (載好才問: 載的時候可能換了間)。圖載好才換, 先叫的比較晚載到就不算 */
  private turn = 0; private coming: Floor[] = [];
  async set({ rooms, bricks }: Open, layouts: Floor[], where: () => number) {
    this.coming = layouts; const turn = ++this.turn, { plans, small } = this.data, plan = plans[rooms - 1];
    const [sheet, room] = await Promise.all([load(`${DIR}tower-${rooms}.webp?v=${plan.v}`), this.room ?? load(`${DIR}room.webp?v=${small.room}`), layouts.some(filled) && this.mini()]);
    const things = layouts.some(filled) ? await this.mini() : this.things;   // 載的時候才擺了第一件的也要
    if (turn !== this.turn) return; const at = where();
    Object.assign(this, { plan, sheet, room, things, layouts, bricks }); this.photos = [];
    if (rooms !== this.rooms) { this.rooms = rooms; this.lamp = Array(rooms).fill(0); this.woke = Array(rooms).fill(0); this.buttons(); this.stand(at); }
    this.walk(at); this.wake();
  }
  /** 小物的圖和擺法: 有東西要畫才載 */
  private async mini() { if (this.things) return this.things; const { small } = this.data, [im, { furnish }] = await Promise.all([load(`${DIR}small.webp?v=${small.v}`), import('./roomThings')]); return (g: Paint, L: Floor) => furnish(g, small, im, L); }
  /** 第 n 間的擺法變了 */
  async update(n: number, layout: Floor) {
    this.layouts[n] = this.coming[n] = layout; if (!this.rooms) return;
    if (filled(layout)) this.things = await this.mini();
    delete this.photos[n]; this.wake();
  }
  /** 窗外掛著的風景換了 (roomNight.ts) */
  look(out: Outside | null) { if (out || this.out) { this.out = out; this.photos = []; this.wake(); } }
  private out: Outside | null = null;
  private photo(n: number) {
    if (this.photos[n]) return this.photos[n];
    const [, w, , h] = this.data.rooms[n], { room } = this, g = canvas(room.width, room.height); g.drawImage(room, 0, 0); this.out?.mark(g); this.things?.(g, this.layouts[n]);
    return this.photos[n] = shrink(g, w, Math.min(h, Math.round(w * 682 / 716)), this.out);
  }

  private buttons() {
    const [W, , G] = this.data.size, had = this.cells.findIndex(b => b === document.activeElement); this.cells.forEach(b => b.remove());
    this.cells = AREAS.slice(0, this.rooms).map(([x0, x1, y0, y1], n) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', ariaLabel: `第 ${n + 1} 間` }), on = (types: string, go: (e: PointerEvent) => void) => types.split(' ').forEach(t => b.addEventListener(t, e => { go(e as PointerEvent); this.wake(); }));
      b.style.cssText = `left:${x0 / W * 100}%;top:calc(${G - y1} * var(--c));width:${(x1 - x0) / W * 100}%;height:calc(${y1 - y0} * var(--c))`;
      on('pointerenter', e => { this.ahead(); if (e.pointerType === 'mouse') this.hover = n; }); on('focus', () => { this.ahead(); if (b.matches(':focus-visible')) this.hover = n; });
      on('pointerdown', () => { this.press = n; }); on('pointerup pointercancel', () => { this.press = -1; }); on('pointerleave blur', () => { if (this.hover === n) this.hover = -1; this.press = -1; });
      b.onclick = () => this.go(n); return b;
    });
    this.bed.append(...this.cells); if (had >= 0) this.cells[Math.min(had, this.rooms - 1)].focus();
  }

  /* ---------- 走 ---------- */
  private stand(n: number) { this.heed = this.goal = this.spot = this.inside = n; this.leg = null; if (n > 2) this.lift = n === 3 ? 51 : 90; }
  /** 走去第 n 間 */
  walk(n: number) {
    this.cells.forEach((b, m) => { if (m === n) b.ariaCurrent = 'true'; else b.removeAttribute('aria-current'); });
    if (n === this.heed || !this.rooms) return;
    if (this.still.matches) { this.stand(n); this.wake(); return; }
    this.heed = n; if (this.head) { this.head(n); this.wake(); } else void this.ahead().then(() => { if (this.goal === this.heed) return; if (this.head) this.head(this.heed); else this.stand(this.heed); this.wake(); });   // 載不到就直接到
  }
  /** 先載走路的程式 */
  private code: Promise<unknown> | null = null;
  ahead() { return this.code ??= import('./towerWalk').catch(() => { this.code = null; }); }
  /** 這一刻的姿勢和位置。behind: 在旋轉梯的背面 */
  private man(): Man {
    if (this.leg) return this.stride(this.leg);
    const [x, y] = SPOTS[this.spot], see = this.hover >= 0 && this.hover !== this.goal ? SPOTS[this.hover] : null; return { pose: (see && see[1] > y ? 'up' : 'stand') + ((see ? see[0] < x : x < 66) ? 'L' : ''), x, y };
  }

  /* ---------- 畫 ---------- */
  private wake() { if (!this.frame && this.rooms) { this.last = 0; this.frame = requestAnimationFrame(t => this.tick(t)); } }
  private tick(now: number) {
    const dt = this.last ? (now - this.last) / 1000 : 0, { rooms } = this.data, still = this.still.matches; this.last = now; let busy = false;
    if (still && (this.leg || this.spot !== this.goal)) this.stand(this.goal);
    if (this.leg || this.spot !== this.goal) { this.move(dt); busy = true; }
    const man = this.man(), at = rooms.slice(0, this.rooms).findIndex(([x, w, f, h]) => man.x >= x && man.x < x + w && man.y >= f && man.y < f + h); if (at >= 0) this.inside = at;
    const to = (v: number, goal: number, up: number, down: number) => { const n = still ? goal : v < goal ? Math.min(goal, v + dt / up) : Math.max(goal, v - dt / down); if (n !== goal) busy = true; return n; };
    for (let n = 0; n < this.rooms; n++) { this.lamp[n] = to(this.lamp[n], +(n === this.inside), .3, .25); this.woke[n] = to(this.woke[n], +(n === this.press || n === this.hover || n === this.heed), .15, .25); }
    // 吊籃: 他還沒走到, 就先到他要上來的那一頭等
    const ride = this.leg?.way === 'basket', c = ride || this.rooms < 5 || this.spot === this.goal ? null : this.next(); this.lift = ride ? man.y - 1 : c === null ? this.lift : to(this.lift, c, .004, .004);
    this.draw(man); this.frame = busy ? requestAnimationFrame(t => this.tick(t)) : 0;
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

/** 走路 (towerWalk.ts), 載到才有 */
export interface RoomTower { head(n: number): void; move(dt: number): void; stride(leg: Leg): Man; next(): number | null }

/** 每一間點得到的範圍, 通道和旁邊的空地都算: 左、右、下、上 */
const AREAS = [[0, 66, 0, 50], [68, 139, 0, 42], [68, 139, 43, 89], [0, 66, 51, 89], [0, 75, 90, 140], [77, 139, 90, 128], [77, 139, 129, 176], [0, 75, 141, 190]];
