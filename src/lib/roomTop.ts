/**
 * 櫃頂上的收藏盤和情景箱, 在房間裡怎麼畫 (有小物的人才載, 見 roomThings.ts)。掛回 StorageRoom 上, 叫法不變。
 */
import { SHELF, TOWN, TRAY, cellAt, type Item } from './roomLayout';
import { blit, canvas, sized, type Pic } from './stage';
import { LIGHT, StorageRoom, TOWN_ID, TRAY_ID } from './storageRoom';
import { TOWN_W, depthOrder, type Model } from './townLayout';

type Stand = { box: Model['box']; art: Pic[]; X: number; Y: number; z: number };
declare module './storageRoom' {
  interface StorageRoom { models(): Stand[]; drawTown(town: Stand[], X: number, Y: number, others: Item[]): void; rim(i: Item, p: Pic, x: number, y: number): void }
}

const rims = new Map<string, HTMLCanvasElement>();
class Top extends StorageRoom {
  /** 情景箱裡的模型: 圖和影子、角在畫面的哪裡、站在多高 */
  models() {
    const extra = this.artOf(TOWN_ID)!.extra, { road, ground } = this.data.town.views[this.view], first = 3 + this.town.fixed.length;
    return this.town.items.map(m => {
      const n = first + this.data.town.home.findIndex(h => h[0] === m.id) * 8 + m.k, [x0, y0, x1, y1] = m.box, at = (v: number, n: number) => Math.max(0, Math.min(n - 1, Math.floor(v / 2)));
      let i = Math.round((TOWN.x + 1 + m.x) * 2); const j = Math.round((TOWN.y + 1 + m.y) * 2); i += (i + j) % 2;
      const z = SHELF.h + (road + +ground[at(y0 + y1, ground.length)][at(x0 + x1, TOWN_W)]) / LIGHT[this.view].up, [X, Y] = this.corner(i / 2, j / 2, z);
      return { box: m.box, art: [extra[n], extra[n + 4]], X, Y, z };
    });
  }
  /** 情景箱: 底座和街景、影子、罩子的邊, 再照前後順序畫模型; 擋在模型前面的街景再畫一次 */
  drawTown(town: Stand[], X: number, Y: number, others: Item[]) {
    const { ctx } = this, [lit, dark, glass, ...rest] = this.artOf(TOWN_ID)!.extra, z = SHELF.h + this.data.town.views[this.view].road / LIGHT[this.view].up;
    blit(ctx, lit, X - lit.ax, Y - lit.ay);
    this.cast({ pic: dark, x: X - dark.ax, y: Y - dark.ay }, g => { for (const m of town) this.spill(g, m.art[1], m.X, m.Y, 0); for (const o of others) if (o.z + this.layout.dims(o.id, o.k)[2] > z) this.shade(g, o, z); });
    blit(ctx, glass, X - glass.ax, Y - glass.ay);
    for (const m of depthOrder([...town, ...this.town.fixed.map((f: Model, n) => ({ box: f.box, art: [rest[n]], X, Y }))])) blit(ctx, m.art[0], m.X - m.art[0].ax, m.Y - m.art[0].ay);
  }

  /** 收藏盤的隔板和框擋在格子裡的東西前面 */
  rim(i: Item, p: Pic, x: number, y: number) {
    const a = this.artOf(TRAY_ID); if (!a) return;
    const cell = cellAt(i.u!, i.v!), key = `${this.view}-${cell}`, [X, Y] = this.corner(TRAY.x, TRAY.y, SHELF.h), lit = a.body[0], m = a.extra[1]; let c = rims.get(key);
    if (!c) { const g = inFront(m, cell); g.globalCompositeOperation = 'source-in'; blit(g, lit, m.ax - lit.ax, m.ay - lit.ay); rims.set(key, c = g.canvas); }
    const g = sized(p); blit(g, p, 0, 0); g.globalCompositeOperation = 'source-in'; g.drawImage(c, X - m.ax - x, Y - m.ay - y); this.ctx.drawImage(g.canvas, x, y);
  }
}
for (const [name, it] of Object.entries(Object.getOwnPropertyDescriptors(Top.prototype))) if (name !== 'constructor') Object.defineProperty(StorageRoom.prototype, name, it);

/** 收藏盤的隔板裡, 擋在第 cell 格前面的那些 (號碼 = 1 + 欄 * 8 + 列, 見 tray_web.py), 畫在跟 m 一樣大的畫布上 */
export function inFront(m: Pic, cell: number) {
  const g = canvas(m.w, m.h); blit(g, m, 0, 0);
  const d = g.getImageData(0, 0, m.w, m.h), c = cell % TRAY.cols, r = Math.floor(cell / TRAY.cols);
  for (let n = 0; n < d.data.length; n += 4) { const v = d.data[n] - 1; d.data[n + 3] = v >= 0 && (v >> 3 > c || (v & 7) > r) ? 255 : 0; }
  g.putImageData(d, 0, 0); return g;
}
