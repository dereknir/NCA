/**
 * 收納房間有小物才用得到的 (/gacha/room/): 照存檔擺、收納箱裡排哪些、鍵盤走得到哪些、收藏盤和情景箱怎麼畫。
 * 抽過小物、存過擺法的人一開頁就載; 什麼都還沒有的人只有空的房間, 不載。
 */
import { RoomLayout, TABLE, walled, type Row, type Where } from './roomLayout';
import { RAIL } from './roomRules';
import type { NearKind, StorageRoom } from './storageRoom';
import { TownLayout } from './townLayout';
// 其他程式要用這幾份的, 都從這裡拿: 直接 import 的話會被拆成好幾個小檔, 開頁多載 3 KB
export { EPS, TABLE_R, hit, nudges } from './roomRules';
export { inFront } from './roomTop';
export { furnish } from './towerMini';

export interface Thing { id: string; at: number; name: string; song: string }
/** objs: 哪些小物、縮圖在哪裡; keys: 鍵盤走的按鈕放在哪裡; own: 這一間有哪些 */
interface Page { room: StorageRoom; keys: HTMLElement; name: Map<string, Thing>; objs: { cols: number; atlas: string; songs: { id: string; title: string }[] }; own(): Set<string>; edit(): boolean }
export type Things = ReturnType<typeof start>;

const NAME = { tray: '收藏盤', town: '情景箱' }, TH = 48;

export function start({ room, keys, name, objs, ...page }: Page) {
  const { data, layout: L } = room, T = room.town = new TownLayout(data.town);
  const onTray = (id: string) => !!data.things[id]?.tray;
  /** 只能放在哪裡; 收納箱裡照這個排: 收藏盤、情景箱、其他 */
  const goes = (id: string): NearKind | null => onTray(id) ? 'tray' : T.has(id) ? 'town' : null;
  const can = (id: string) => room.has(id) || T.has(id);   // 拿得出來的

  const names = [...name.values()].map(o => o.name);
  /** 讀出來的名字: 同名的兩件後面加歌名 */
  const called = (id: string) => { const { name: n, song } = name.get(id)!; return names.indexOf(n) === names.lastIndexOf(n) ? n : `${n}，${objs.songs.find(s => s.id === song)!.title}`; };

  /** 照存檔擺進 L。lost: 放不下的、現在沒有的; kept: 情景箱裡的; boxed: 從情景箱收起來的; town: 要擺進情景箱的 */
  function lay(L: RoomLayout, own: Set<string>, s: any) {
    const kept = (s?.v === 1 && Array.isArray(s.town) ? s.town as unknown[] : []).filter((r): r is unknown[] => Array.isArray(r) && typeof r[0] === 'string'), boxed: string[] = (s?.v === 1 && Array.isArray(s.boxed) ? s.boxed : []).filter((id: unknown) => T.has(id as string)), rows: Row[] = [], lost: unknown[][] = []; L.items = [];
    const mine = (id: unknown) => own.has(id as string) && T.has(id as string);
    const rank = (r: any) => r?.[0] === TABLE ? 0 : !s.hang && data.things[r?.[0]]?.was ? 2 : 1;   // 桌子先放; 圖換過、位置要換算的最後放, 才不會擠掉旁邊的
    for (let r of s?.v === 1 && Array.isArray(s.items) ? [...s.items].sort((a, b) => rank(a) - rank(b)) : []) {
      if (!Array.isArray(r) || typeof r[0] !== 'string' || !name.has(r[0]) || rows.some(o => o[0] === r[0])) continue;
      const t = data.things[r[0]];   // 圖換過以前存的: 本人留在原來的地方; 掛在長押下的那時候高度是固定的, 存的不一定準
      if (r[1] === 'wall' && !s.hang && (t?.rest === 'hook' || t?.rest === 'hang')) r = [r[0], r[1], r[2] + (t.was?.[0] ?? 0), t.was ? r[3] + t.was[1] : RAIL - (t.hook ?? t.size[2]), r[4]];
      const [id, on, x, v, k] = r as [string, Where, number, number, number];
      if (!own.has(id) || !room.has(id)) { lost.push(r); continue; }
      if (![x, v].every(Number.isFinite) || ![0, 1, 2, 3].includes(k) || !(walled(on) || ['floor', 'table', 'top', 'tray'].includes(on as string) || (Number.isInteger(on) && +on >= 1 && +on <= 8))) continue;
      rows.push([id, on, x, v, k]);
    }
    // 有盤子的東西才有收藏盤, 有街景模型才有情景箱。櫃頂那裡擺了東西就先不出現, 等訪客自己把第一件拿出來
    L.tray = [...own].some(onTray) && (rows.some(r => onTray(r[0])) || !L.covered('tray', rows));
    L.town = [...own].some(mine) && (kept.some(r => mine(r[0])) || boxed.some(mine) || !L.covered('town', rows));
    // 桌子先放, 桌上的才有地方站; 放不下的 (圖或尺寸改過) 回收納箱
    for (const r of L.lay(rows)) if (r[1] === 'table' && !L.table) lost.push(r);
    return { lost, kept, lostTown: kept.filter(r => !mine(r[0])), lostBoxed: boxed.filter(id => !mine(id)), town: new Set(L.town ? [...own].filter(id => !boxed.includes(id)) : []) };
  }
  /** 一間照存檔擺出來的樣子, 情景箱裡的也算 (小樓的縮圖) */
  function plan(own: Set<string>, s: any) { const l = new RoomLayout(data.things), got = lay(l, own, s), t = new TownLayout(data.town); t.fill(got.town, got.kept); return Object.assign(l, { models: t.items }); }

  function art(el: HTMLElement, id: string) {
    const { at } = name.get(id)!, c = objs.cols;
    el.style.cssText = `--img:url(/gacha/obj/atlas.png?v=${objs.atlas});--bw:${c * TH}px;--bx:${-(at % c) * TH}px;--by:${-Math.floor(at / c) * TH}px`;
  }
  /** 收納箱裡的: 有的、沒擺出來的。一塊一塊, 空的那一塊不出現 */
  function boxed() {
    const out = new Set([...L.items, ...T.items].map(i => i.id)), inside = [...page.own()].filter(id => !out.has(id)).sort((a, b) => +can(b) - +can(a));
    return (['tray', 'town', null] as const).map(k => { const g = document.createElement('div'); if (k) g.className = k; g.append(...inside.filter(id => goes(id) === k).map(id => {
      const b = document.createElement('button'), i = document.createElement('i');
      b.type = 'button'; b.dataset.id = id; b.ariaLabel = called(id); b.classList.toggle('soon', !can(id)); if (k) b.ariaLabel += `，${NAME[k]}`; b.classList.toggle('out', room.taking.has(id)); art(i, id); b.append(i); return b;
    })); return g; }).filter(g => g.firstChild);
  }

  /* ---------- 鍵盤: Tab 走得到的, 一件一個看不到的按鈕 ---------- */
  const sync = (el: HTMLElement, list: [string, string, string][]) => {   // [id, 名字, 按鍵]
    for (const b of [...el.children] as HTMLElement[]) if (!list.some(([id]) => id === b.dataset.id)) b.remove();
    for (const [id, label, short] of list) {
      let b = el.querySelector<HTMLElement>(`[data-id="${id}"]`);
      if (!b) { b = Object.assign(document.createElement('button'), { type: 'button', ariaLabel: label }); b.dataset.id = id; el.append(b); }
      if (page.edit() && short) b.setAttribute('aria-keyshortcuts', short); else b.removeAttribute('aria-keyshortcuts');
    }
  };
  const list = () => sync(keys, [...(['tray', 'town'] as const).filter(k => L[k]).map(k => [k, NAME[k], ''] as [string, string, string]), ...L.items.filter(i => i.on !== 'tray' && !room.hides(i)).map(i => [i.id, called(i.id), 'ArrowUp ArrowDown ArrowLeft ArrowRight R PageUp PageDown Delete'] as [string, string, string])]);
  return { onTray, can, called, lay, plan, art, boxed, sync, list };
}
