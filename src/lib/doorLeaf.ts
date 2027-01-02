/** 左牆的拉門拉開的樣子 (roomDoor.ts 用, 碰到門才載): 滑開的門板, 和後面隔壁的樣子 */
import { DEEP, FROM, HIGH, LOW, TO, type RoomDoor } from './roomDoor';
import { canvas } from './stage';

export class DoorLeaf {
  private panel: CanvasRenderingContext2D; private hole: CanvasRenderingContext2D; private x: number; private y: number;
  /** 從房間的圖上切下來 */
  constructor(plate: HTMLImageElement, door: RoomDoor) {
    const { ax, ay } = door, w = (TO - FROM) * 2, y = this.y = ay + FROM - Math.round(HIGH * 2.5), h = ay + TO - y; this.x = ax - TO * 2;
    this.panel = canvas(w, h); this.hole = canvas(w, h); this.panel.drawImage(plate, -this.x, -y);
    const p = this.panel.getImageData(0, 0, w, h), o = this.hole.createImageData(w, h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const at = (j * w + i) * 4, [c, z] = door.wall(this.x + i + .5, y + j + .5, DEEP);
      if (!door.has(this.x + i + .5, y + j + .5) || c < FROM || z < LOW) { p.data[at + 3] = 0; continue; }
      // 門後面: 隔壁的燈從下面透出來一點
      const k = z < 3 ? [150, 112, 70] : z < 40 ? [92, 62, 44] : z < 90 ? [70, 46, 37] : [52, 34, 31]; o.data.set([...k, 255], at);
    }
    this.panel.putImageData(p, 0, 0); this.hole.putImageData(o, 0, 0);
  }
  /** 拉開 n 公分 */
  draw(g: CanvasRenderingContext2D, n: number) {
    const { width: w, height: h } = this.hole.canvas, t = canvas(w, h);
    t.drawImage(this.hole.canvas, 0, 0); t.globalCompositeOperation = 'source-atop'; t.fillStyle = 'rgb(20 12 14 / .45)'; for (const e of [6, 3]) { t.save(); t.translate(2 * n, -n); t.beginPath(); t.rect(-2 * e, -h, 2 * e, 3 * h); t.fill(); t.restore(); }   // 門板邊上的影子
    t.drawImage(this.panel.canvas, 2 * n, -n); g.drawImage(t.canvas, this.x, this.y);
  }
}
