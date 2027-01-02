/** 近看用哪一種: 整個箱子轉得動的 (townTurn.ts、trayTurn.ts), 有顯示卡用 turner.ts 畫, 沒有的用 turnPlain.ts; 格子載不到才照原本的圖, 只有一個角度 */
import type { RoomLayout } from './roomLayout';
import type { TownLayout } from './townLayout';
import type { Hooks as TownHooks } from './townNear';
import type { Hooks as TrayHooks } from './trayNear';
import { Turner, fast, type Plan } from './turner';

/** 一張畫布只能有一種畫法: 換一張新的給顯示卡 */
async function make<T, N>(kind: 'town' | 'tray', cv: HTMLCanvasElement, turn: (t: Turner, cv: HTMLCanvasElement) => Promise<T>, flat: () => Promise<N>): Promise<T | N> {
  if (typeof DecompressionStream === 'function') try {
    const r = await fetch(`/gacha/room/${kind}/turn/turn.json`); if (!r.ok) throw new Error(`turn.json ${r.status}`);
    const plan = await r.json() as Plan, by = async (card: boolean) => { const g = cv.cloneNode() as HTMLCanvasElement, t = await turn(card ? new Turner(g, plan) : new (await import('./turnPlain')).Plain(g, plan), g); cv.replaceWith(g); return t; };
    return await (fast() ? by(true).catch(() => by(false)) : by(false));   // 顯示卡夠快, 但是編不過、開不起來 (有的手機): 一樣轉得動
  } catch (e) { console.info('近看用原本的圖:', e); }   // 載不到、瀏覽器太舊
  return flat();
}
/** 還在載的時候又點一次: 等同一份, 不然第二份會畫在已經換掉的畫布上 */
const once = <A extends unknown[], R>(f: (...a: A) => Promise<R>) => { let job: Promise<R> | null = null; return (...a: A) => job ??= f(...a).catch(e => { job = null; throw e; }); };
export const town = once((layout: TownLayout, vp: HTMLElement, cv: HTMLCanvasElement, on: TownHooks) => make('town', cv, async (t, g) => new (await import('./townTurn')).TownTurn(layout, vp, g, on, t).ready(), async () => new (await import('./townNear')).TownNear(layout, vp, cv, on)));
export const tray = once((layout: RoomLayout, vp: HTMLElement, cv: HTMLCanvasElement, on: TrayHooks) => make('tray', cv, async (t, g) => new (await import('./trayTurn')).TrayTurn(layout, vp, g, on, t).board(), async () => new (await import('./trayNear')).TrayNear(layout, vp, cv, on)));
