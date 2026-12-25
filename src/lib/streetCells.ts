/** 公寓每扇窗的位置 [x, y, 寬, 高]。頁面和瀏覽器都用到, 所以跟吃資料的 liveStreet.ts 分開 */
export type Cell = [number, number, number, number];

/** 寫進 HTML 的短寫法: 一扇窗一段「x,y,寬,高」, 後面幾個數字跟前一扇一樣就省掉 (同一層的窗通常只剩 x) */
export function packCells(cells: Cell[]): string {
  return cells.map((c, i) => {
    let n = 4;
    while (i && n > 1 && c[n - 1] === cells[i - 1][n - 1]) n--;
    return c.slice(0, n).join(',');
  }).join(' ');
}

export function unpackCells(s: string): Cell[] {
  let last: Cell = [0, 0, 0, 0];
  return s.split(' ').map(t => { const v = t.split(',').map(Number); return last = last.map((o, i) => v[i] ?? o) as Cell; });
}

/** 亮著的窗在圖上的範圍 (clip-path 用)。lit = 一扇一個字, 1 = 亮 */
export const litPath = (cells: Cell[], lit: string) =>
  cells.map(([x, y, w, h], i) => lit[i] === '1' ? `M${x} ${y}h${w}v${h}h${-w}z` : '').join('');
