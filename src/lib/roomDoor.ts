/**
 * 左牆的拉門 (斜角才看得到): 後面是同一層的隔壁。指到、按到就拉開一點, 點了走過去。
 * 門板往後牆的方向滑進牆裡。圖就是房間那一張上面的門, 不另外存。
 */
import { canvas } from './stage';

// 門洞在左牆上的哪裡、多高, 門板比牆面凹進去幾公分 (公分, 跟 build_room.py 的房間一樣)
const FROM = 178, TO = 266, LOW = 1, HIGH = 174, DEEP = 3;
const AJAR = 11, WIDE = 74, SPEED = 190;   // 指到拉開幾公分、走過去拉開幾公分、一秒幾公分

export class RoomDoor {
  private panel = canvas(); private hole = canvas(); private ax = 0; private ay = 0; private x = 0; private y = 0;
  private open = 0; private goal = 0; private last = 0; private still = matchMedia('(prefers-reduced-motion: reduce)');

  /** 從房間的圖上切下來。(ax, ay): 房間的角在圖上哪裡 */
  cut(plate: HTMLImageElement, [ax, ay]: readonly [number, number]) {
    const w = (TO - FROM) * 2, y = ay + FROM - Math.round(HIGH * 2.5), h = ay + TO - y; Object.assign(this, { ax, ay, x: ax - TO * 2, y });
    this.panel = canvas(w, h); this.hole = canvas(w, h); this.panel.drawImage(plate, -this.x, -y);
    const p = this.panel.getImageData(0, 0, w, h), o = this.hole.createImageData(w, h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const at = (j * w + i) * 4, [c, z] = this.wall(this.x + i + .5, y + j + .5, DEEP);
      if (!this.has(this.x + i + .5, y + j + .5) || c < FROM || z < LOW) { p.data[at + 3] = 0; continue; }
      // 門後面: 隔壁的燈從下面透出來一點
      const k = z < 3 ? [150, 112, 70] : z < 40 ? [92, 62, 44] : z < 90 ? [70, 46, 37] : [52, 34, 31]; o.data.set([...k, 255], at);
    }
    this.panel.putImageData(p, 0, 0); this.hole.putImageData(o, 0, 0);
  }
  /** 圖上的一點在左牆的哪裡: 離後牆幾公分、多高 */
  private wall(x: number, y: number, deep = 0) { const c = (this.ax - 2 * deep - x) / 2; return [c, (this.ay - deep + c - y) / 2.5]; }
  has(x: number, y: number) { const [c, z] = this.wall(x, y); return c > FROM && c < TO && z > LOW && z < HIGH; }

  /** 0 關著, 1 拉開一點, 2 整個拉開。回傳要不要重畫 */
  slide(to: 0 | 1 | 2) { const goal = [0, AJAR, WIDE][to], more = goal !== this.goal; this.goal = goal; if (more) this.last = performance.now(); return more; }
  /** 現在開到哪裡、要開到哪裡: 一樣就不用重畫 */
  get now() { return `${this.open}/${this.goal} `; }
  /** 畫在房間的圖上。回傳還在不在動 */
  draw(g: CanvasRenderingContext2D) {
    const now = performance.now(), d = this.still.matches ? WIDE : (now - this.last) / 1000 * SPEED * (this.goal === AJAR || this.open <= AJAR ? .5 : 1); this.last = now;
    this.open = this.open < this.goal ? Math.min(this.goal, this.open + d) : Math.max(this.goal, this.open - d);
    const n = Math.round(this.open); if (!n) return this.open !== this.goal;
    const { width: w, height: h } = this.hole.canvas, t = canvas(w, h);
    t.drawImage(this.hole.canvas, 0, 0); t.globalCompositeOperation = 'source-atop'; t.fillStyle = 'rgb(20 12 14 / .45)'; for (const e of [6, 3]) { t.save(); t.translate(2 * n, -n); t.beginPath(); t.rect(-2 * e, -h, 2 * e, 3 * h); t.fill(); t.restore(); }   // 門板邊上的影子
    t.drawImage(this.panel.canvas, 2 * n, -n); g.drawImage(t.canvas, this.x, this.y); return this.open !== this.goal;
  }
}
