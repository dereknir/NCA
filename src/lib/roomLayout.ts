/**
 * 收納房間的擺放規則: 每件東西能放在哪、擋不擋得住、怎麼滑、怎麼轉。只有計算, 不碰畫面 (畫面在 storageRoom.ts)。
 * 這裡只有擺好的是哪些。怎麼擺在 roomRules.ts (有小物才載), 滑、轉、找空位在 roomMoves.ts (碰到才載)。
 *
 * 單位是房間的公分: x 沿後牆往右、y 離後牆、z 往上。位置是佔位轉完之後的左後角, x、y 永遠是整公分。
 * 東西能放哪看它自己的 rest: 站著的 (floor / tabletop / flat) 放地上、矮桌、長邊櫃頂、長邊櫃八格; 靠牆的四種只沿著後牆移動, 不能轉。
 * 格子裡的一律靠前緣, 只能左右移: 放在裡面的話從正面看, 腳在暗處像浮著, 頭被上面的板子切掉。
 * 最長邊八公分以下的只放收藏盤 (長邊櫃頂上, 4 × 3 格): 格子裡任何地方都能放, 不超出格子、不疊在一起。
 */
export type Rest = 'floor' | 'tabletop' | 'flat' | 'wall' | 'hook' | 'hang' | 'lean';
export interface Kind { size: [number, number, number]; rest: Rest; hook?: number; tray?: Seat }
/** 收藏盤上原本的位置: 第幾格 (由左到右、由後到前 0–11)、離格子左後角多遠 (公分) */
export interface Seat { cell: number; dx: number; dy: number }
/** 1–8 是長邊櫃的格子 (下排 1–4、上排 5–8) */
export type Where = 'floor' | 'table' | 'top' | 'wall' | 'tray' | number;
/** u、v: 收藏盤上的位置 (從盤子的左後角算, 公分, 0.05 公分一格); x、y 是它在房間裡的, 半公分一格 */
export interface Item { id: string; on: Where; x: number; y: number; z: number; k: number; u?: number; v?: number }
export type Box = [number, number, number, number, number, number];

export const TABLE = 'one-room-03', TABLE_Z = 35;
export const ROOM_W = 360, ROOM_D = 270;
export const SHELF = { x: 187, y: 4, w: 165, d: 42, h: 68 };
/** 左緣、底; 每格寬 38.75、深 40.5 (前緣 y 46)、高 26.75 */
export const CELLS = Array.from({ length: 8 }, (_, i) => ({ x: 189 + (i % 4) * 40.75, z: i < 4 ? 10 : 38.75 }));
/** 收藏盤: 左後角、大小、絨布高出櫃頂多少; 格子的大小和間隔 */
export const TRAY = { x: 291, y: 11, w: 42.3, d: 28.6, h: 2.2, felt: .6, cols: 4, rows: 3, cw: 9.6, cd: 8.4, rim: 1.2, gap: .5 };
/** 情景箱: 底座的左後角、大小、連罩子多高 */
export const TOWN = { x: 205, y: 4, w: 82, d: 42, h: 29.5 };
/** 盤子上的一點在第幾格 (隔板算最近的那一格) */
export const cellAt = (x: number, y: number) => { const at = (v: number, size: number, n: number) => clamp(Math.floor((v - TRAY.rim + TRAY.gap / 2) / (size + TRAY.gap)), 0, n - 1); return at(x, TRAY.cw, TRAY.cols) + TRAY.cols * at(y, TRAY.cd, TRAY.rows); };
export const trayCell = (n: number) => ({ x: TRAY.rim + n % TRAY.cols * (TRAY.cw + TRAY.gap), y: TRAY.rim + Math.floor(n / TRAY.cols) * (TRAY.cd + TRAY.gap) });
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

export type Row = [string, Where, number, number, number];

export class RoomLayout {
  items: Item[] = [];
  tray = false;   // 櫃頂有沒有收藏盤 (有盤子的東西才有)
  town = false;   // 櫃頂有沒有情景箱 (有小鎮的模型才有)
  short = false;  // 櫃頂擠不下, 找空位的程式 (roomMoves.ts) 又還沒載: 載到再擺一次
  constructor(readonly kinds: Record<string, Kind>) {}

  get table() { return this.items.find(i => i.id === TABLE); }
  /** 轉了 k 次之後的寬、深、高 */
  dims(id: string, k: number): [number, number, number] { const [w, d, h] = this.kinds[id].size; return k % 2 ? [d, w, h] : [w, d, h]; }
  box(i: Item): Box { const [w, d, h] = this.dims(i.id, i.k); return [i.x, i.y, i.z, i.x + w, i.y + d, i.z + h]; }
  /** 放在桌上的東西跟著桌子走 */
  kids(i: Item) { return i.id === TABLE ? this.items.filter(o => o.on === 'table') : []; }

  add(i: Item) { this.items = [...this.items, i]; }
  remove(...gone: Item[]) { this.items = this.items.filter(o => !gone.includes(o)); }
}
