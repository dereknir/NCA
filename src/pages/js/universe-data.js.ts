/**
 * /js/universe-data.js — 宇宙選單 (/js/universe.js) 的資料
 * 名字、網址、分組、快捷鍵 (每一站的、開關選單的)、底下還有的頁來自 site-nav.json, 位置和圖的格子來自 universe.json; 兩邊對不上就讓 build 停下來。
 * 最後叫一次 __universeStart: universe.js 比這支先到的時候在等它。
 * 是一支 script 而不是 json: 離線快取只收 /js/, 斷線的時候選單照樣列得出每一頁。
 */
import { NAV_GROUPS, UNIVERSE } from '../../config';
import universe from '../../data/universe.json';

export function GET() {
  const items = NAV_GROUPS.flatMap(g => g.items.map(it => ({ ...it, group: g.name })));
  const stations = universe.stations.map(({ id, ...place }) => {
    const mine = items.filter(it => it.planet === id);
    if (mine.length !== 1) throw new Error(`universe.json 的 ${id} 在 site-nav.json 裡對到 ${mine.length} 頁`);
    const { name, href, key, group, also = [], sub = [] } = mine[0];
    return { id, name, href, key, group, sub: [...also, ...sub].map(p => ({ name: p.name, href: p.href })), ...place };
  });
  const lost = items.filter(it => !stations.some(s => s.id === it.planet));
  if (lost.length) throw new Error(`site-nav.json 的 ${lost.map(it => it.name).join('、')} 在 universe.json 裡沒有位置`);
  return new Response(`window.__universeData=${JSON.stringify({ key: UNIVERSE.key, stations, belt: universe.belt, art: universe.art })};\nwindow.__universeStart?.();\n`, {
    headers: { 'Content-Type': 'text/javascript; charset=utf-8' },
  });
}
