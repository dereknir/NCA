/**
 * 音樂廳清單頁的座位怎麼排。只有算式, 不碰畫面也不讀檔案: 建站 (components/HallList.astro) 和瀏覽器 (hallList.ts) 用同一份。
 *
 * 一首歌一排, 一句一個座位。哪幾句站著、坐著、空著寫成一小段字放在頁面上, 例如 "5n25l": 5 句沒有現場, 接著 25 句有。
 *   l 有現場 (站著)   o 有官方影片但不是現場 (坐著)   n 沒有 (空椅, 披白布)
 * 座標: x 從中線算 (往右是正的), y 從那一首的上緣算, 單位都是 CSS px, 也就是圖上的一格。
 */
import type { Seat } from './liveHall.ts';

export type Mark = 'l' | 'o' | 'n';
/** 座位的間距 */
export const PITCH = 13;
/** 大約幾首歌隔一條橫走道 */
const BLOCK = 10;

/** n 首歌分成幾塊、各幾首: 大約 10 首一塊, 平均分, 多出來的放前面 (19 = 10 + 9)。塊和塊中間是橫走道 */
export function blocks(n: number): number[] {
  const k = Math.max(1, Math.round(n / BLOCK)), base = Math.floor(n / k), more = n - base * k;
  return Array.from({ length: k }, (_, i) => base + (i < more ? 1 : 0));
}

/** ['none', 'none', 'live'] → "2n1l" */
export function pack(seats: Seat[]): string {
  let out = '';
  for (let i = 0, j = 0; i < seats.length; i = j) {
    while (j < seats.length && seats[j] === seats[i]) j++;
    out += j - i + seats[i][0];
  }
  return out;
}
/** "2n1l" → ['n', 'n', 'l'] */
export const unpack = (packed: string): Mark[] => [...packed.matchAll(/(\d+)([lon])/g)].flatMap(([, n, s]) => new Array<Mark>(+n).fill(s as Mark));

/** 一種版面: k = 一排最多幾個座位, fold = 折成幾排時一排的間隔, feet = 第一排中間那個座位的腳底離這一首的上緣多遠,
 *  bend = 排的兩端往舞台彎上去幾格, half = 離中線多遠的地方彎到最高 */
export interface Lay { k: number; fold: number; feet: number; bend: number; half: number }
/** 折出來的一排: a = 從第幾個座位開始, n = 幾個, x = 第一個座位的左緣 */
export interface Row { a: number; n: number; x: number }
/** 一個座位: i = 第幾句, r = 第幾排, x = 左緣, y = 腳底 */
export interface Place { i: number; r: number; x: number; y: number }

/** n 個座位、一排最多 k 個, 折成幾排, 每一排都對中線。前後兩排錯開半個座位: 差一個的自己就會錯開; 一樣多的各往旁邊讓一點 (左 3.5、右 3) */
export function fold(n: number, k: number): Row[] {
  const m = Math.max(1, Math.ceil(n / k)), base = Math.floor(n / m), more = n - base * m, half = Math.floor(m / 2);
  const wide = (i: number) => more === half ? i % 2 === 1 : more === m - half ? i % 2 === 0 : i >= m - more;      // 多出來的一個放哪一排: 盡量一排多一排少
  const num = Array.from({ length: m }, (_, i) => base + (more && wide(i) ? 1 : 0));
  const odd = num.map((c, i) => (c + i) % 2), same = odd.every(v => v === odd[0]);
  let a = 0;
  return num.map((c, i) => {
    const row = { a, n: c, x: Math.ceil(-c * PITCH / 2 + (same ? 0 : odd[i] ? 3 : -3.5)) };
    a += c;
    return row;
  });
}

/** 排是彎的: 中間最低, 離中線 x 的地方高幾格 */
export const sag = (x: number, lay: Pick<Lay, 'bend' | 'half'>) => Math.round(lay.bend * Math.min(1, (x / lay.half) ** 2));

/** 每個座位在哪裡 */
export const places = (n: number, lay: Lay): Place[] => fold(n, lay.k).flatMap((row, r) => Array.from({ length: row.n }, (_, j) => {
  const x = row.x + j * PITCH;
  return { i: row.a + j, r, x, y: lay.feet + r * lay.fold - sag(x + PITCH / 2, lay) };
}));

/** 指到第幾個座位 (-1 = 沒有)。一格 13 寬, 從頭頂 (tall) 到椅腳; 前後兩排重疊的地方算後面那一排 (離我們近, 畫在上面) */
export function seatAt(dx: number, dy: number, n: number, lay: Lay, tall = 44): number {
  const rows = fold(n, lay.k);
  for (let r = rows.length - 1; r >= 0; r--) {
    const j = Math.floor((dx - rows[r].x) / PITCH);
    if (j < 0 || j >= rows[r].n) continue;
    const y = lay.feet + r * lay.fold - sag(rows[r].x + (j + .5) * PITCH, lay);
    if (dy >= y - tall && dy < y + 3) return rows[r].a + j;
  }
  return -1;
}
