/** 近看用哪一種: 顯示卡畫得動的, 整個箱子轉得動 (townTurn.ts、trayTurn.ts); 其他的照原本的圖, 只有一個角度 */
import type { RoomLayout } from './roomLayout';
import type { TownLayout } from './townLayout';
import type { Hooks as TownHooks } from './townNear';
import type { Hooks as TrayHooks } from './trayNear';
import { Turner, canTurn, type Plan } from './turner';

/** 一張畫布只能有一種畫法: 換一張新的給顯示卡 */
async function make<T, N>(kind: 'town' | 'tray', cv: HTMLCanvasElement, turn: (t: Turner, cv: HTMLCanvasElement) => Promise<T>, flat: () => Promise<N>): Promise<T | N> {
  if (canTurn()) try {
    const r = await fetch(`/gacha/room/${kind}/turn/turn.json`), g = cv.cloneNode() as HTMLCanvasElement; if (!r.ok) throw new Error(`turn.json ${r.status}`);
    const t = await turn(new Turner(g, await r.json() as Plan), g); cv.replaceWith(g); return t;
  } catch (e) { console.info('近看用原本的圖:', e); }   // 沒有 WebGL2、軟體模擬的、載不到
  return flat();
}
/** 還在載的時候又點一次: 等同一份, 不然第二份會畫在已經換掉的畫布上 */
const once = <A extends unknown[], R>(f: (...a: A) => Promise<R>) => { let job: Promise<R> | null = null; return (...a: A) => job ??= f(...a).catch(e => { job = null; throw e; }); };
export const town = once((layout: TownLayout, vp: HTMLElement, cv: HTMLCanvasElement, on: TownHooks) => make('town', cv, async (t, g) => new (await import('./townTurn')).TownTurn(layout, vp, g, on, t).ready(), async () => new (await import('./townNear')).TownNear(layout, vp, cv, on)));
export const tray = once((layout: RoomLayout, vp: HTMLElement, cv: HTMLCanvasElement, on: TrayHooks) => make('tray', cv, async (t, g) => new (await import('./trayTurn')).TrayTurn(layout, vp, g, on, t).board(), async () => new (await import('./trayNear')).TrayNear(layout, vp, cv, on)));
