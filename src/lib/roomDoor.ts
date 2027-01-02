/**
 * 左牆的拉門 (斜角才看得到): 後面是同一層的隔壁。指到、按到就拉開一點, 點了走過去。
 * 門板往後牆的方向滑進牆裡。圖就是房間那一張上面的門, 不另外存; 拉開的樣子在 doorLeaf.ts, 碰到門才載。
 */
import type { DoorLeaf } from './doorLeaf';

// 門洞在左牆上的哪裡、多高, 門板比牆面凹進去幾公分 (公分, 跟 build_room.py 的房間一樣)
export const FROM = 178, TO = 266, LOW = 1, HIGH = 174, DEEP = 3;
const AJAR = 11, WIDE = 74, SPEED = 190;   // 指到拉開幾公分、走過去拉開幾公分、一秒幾公分

export class RoomDoor {
  private leaf: DoorLeaf | null = null; private plate: HTMLImageElement | null = null; private asked = false; ax = 0; ay = 0;
  private open = 0; private goal = 0; private last = 0; private still = matchMedia('(prefers-reduced-motion: reduce)');
  constructor(private paint: () => void) {}

  /** 房間的圖, 和房間的角在圖上哪裡 */
  cut(plate: HTMLImageElement, [ax, ay]: readonly [number, number]) { Object.assign(this, { plate, ax, ay }); }

  /** 圖上的一點在左牆的哪裡: 離後牆幾公分、多高 */
  wall(x: number, y: number, deep = 0) { const c = (this.ax - 2 * deep - x) / 2; return [c, (this.ay - deep + c - y) / 2.5]; }
  has(x: number, y: number) { const [c, z] = this.wall(x, y); return c > FROM && c < TO && z > LOW && z < HIGH; }

  /** 0 關著, 1 拉開一點, 2 整個拉開。回傳要不要重畫 */
  slide(to: 0 | 1 | 2) {
    const goal = [0, AJAR, WIDE][to], more = goal !== this.goal; this.goal = goal; if (more) this.last = performance.now();
    if (goal && !this.asked) { this.asked = true; void import('./doorLeaf').then(m => { this.leaf = new m.DoorLeaf(this.plate!, this); this.last = performance.now(); this.paint(); }, () => { this.asked = false; }); }
    return more;
  }
  /** 現在開到哪裡、要開到哪裡: 一樣就不用重畫 */
  get now() { return `${this.open}/${this.goal} `; }
  /** 畫在房間的圖上。回傳還在不在動 */
  draw(g: CanvasRenderingContext2D) {
    if (!this.leaf) return false;
    const now = performance.now(), d = this.still.matches ? WIDE : (now - this.last) / 1000 * SPEED * (this.goal === AJAR || this.open <= AJAR ? .5 : 1); this.last = now;
    this.open = this.open < this.goal ? Math.min(this.goal, this.open + d) : Math.max(this.goal, this.open - d);
    const n = Math.round(this.open); if (n) this.leaf.draw(g, n); return this.open !== this.goal;
  }
}
