/**
 * 每一間的擺法存在瀏覽器的哪裡。第一間就是原本那一份存檔 (只有一間的人什麼都不變), 其他間另外放一個鍵。
 * 一件小物只在一間: 放進這一間, 就從別間的紀錄拿掉。
 */
import { TABLE } from './roomLayout';

export interface Saved { v: number; view?: string; items?: unknown[][]; town?: unknown[]; boxed?: unknown[]; hang?: 1 }   // hang: 吊的小物換過圖以後存的, 後牆的位置不用再換算; town: 情景箱裡的; boxed: 自己從情景箱收起來的
interface Rest { v: 1; at: number; view?: string; rooms: (Saved | null)[] }

/** 每收集 25 件多一間, 最多 8 間。bricks: 下一間鋪了幾塊牆板 (一件一塊) */
const EACH = 25, MOST = 8;
export interface Open { rooms: number; bricks: number }
export const floors = (got: number): Open => { const rooms = Math.min(MOST, 1 + Math.floor(got / EACH)); return { rooms, bricks: rooms < MOST ? got % EACH : 0 }; };

const read = (key: string) => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } };
const write = (key: string, s: unknown) => { try { localStorage.setItem(key, JSON.stringify(s)); } catch {} };
const ids = (s: Saved | null) => (Array.isArray(s?.items) ? s.items : []).flatMap(r => Array.isArray(r) && typeof r[0] === 'string' ? [r[0]] : []);
/** 拿掉 gone 裡的; 矮桌拿走了, 桌上的也跟著收 */
const without = (rows: unknown[][], gone: Set<unknown>) => rows.filter(r => !Array.isArray(r) || !(gone.has(r[0]) || (gone.has(TABLE) && r[1] === 'table')));

export class RoomStore {
  /** first: 第一間的鍵 (null = 跟其他間放在一起)。seed: 還沒存過的時候長什麼樣子 */
  constructor(private first: string | null, private rest: string, private seed: Saved[] = []) {}
  has(key: string | null) { return key === null || key === this.first || key === this.rest; }
  private all(): Rest {
    const s = read(this.rest); if (s?.v === 1 && Array.isArray(s.rooms)) return { ...s, at: Number.isInteger(s.at) && s.at > 0 ? s.at : 0 };
    const seen = new Set<unknown>();   // 一件只在一間
    return { v: 1, at: 0, rooms: this.seed.map(r => { const items = without(r.items!, seen); for (const [id] of items) seen.add(id); return { v: 1, items }; }) };
  }
  /** 上次在第幾間 */
  get at() { return this.all().at; }
  get(n: number): Saved | null { if (!n && this.first) return read(this.first); const s = this.all(), r = s.rooms[n]; return r ? { ...r, v: 1, view: s.view ?? r.view } : s.view ? { v: 1, view: s.view } : null; }
  /** 前 rooms 間裡, 擺在別間、不是第 n 間的。兩間都記著的 (兩個分頁同時擺) 算前面那一間的 */
  away(n: number, rooms: number) { const own = ids(this.get(n)); return new Set(Array.from({ length: rooms }, (_, m) => m === n ? [] : ids(this.get(m)).filter(id => m < n || !own.includes(id))).flat()); }
  /** 存第 n 間 */
  put(n: number, s: Saved) {
    const all = this.all(), here = new Set<unknown>(ids(s)), out = (r: Saved) => ({ ...r, items: without(r.items!, here) }), taken = (r: Saved | null) => ids(r).some(id => here.has(id));
    all.rooms = Array.from({ length: Math.max(n + 1, all.rooms.length) }, (_, m) => { const r = all.rooms[m] ?? null; return m === n || !taken(r) ? r : out(r!); });
    if (this.first) { if (!n) write(this.first, s); else { const r = read(this.first); if (taken(r)) write(this.first, out(r)); } }
    if (n || !this.first) all.rooms[n] = { v: 1, items: s.items, hang: s.hang, ...!n && { town: s.town, boxed: s.boxed } };
    // 只有一間的人不多存一個鍵
    if (n || !this.first || read(this.rest)) write(this.rest, { ...all, at: n, view: s.view });
  }
}
