/**
 * /js/universe-data.js — 宇宙選單 (/js/universe.js) 的資料
 * 名字、網址、快捷鍵 (每一站的、開關選單的)、算在這一站的其他頁 (under, 用來知道現在在哪一站) 來自 site-nav.json, 位置和圖的格子來自 universe.json; 兩邊對不上就讓 build 停下來。
 * file 是一張圖的網址。圖有兩份, 一格切成 2×2 個點的, 和 2.5×2.5 的 (-25, 條件跟星球的地面一樣, ground.mjs); 窄的畫面天空一格是 3px (universe.css 的 --u), 另外一份。
 * 第一眼看得到的三張在這裡就開始抓, 不等 universe.js 跑起來。
 * 最後叫一次 __universeStart: universe.js 比這支先到的時候在等它。
 * 是一支 script 而不是 json: 離線快取只收 /js/, 斷線的時候選單照樣列得出每一頁。
 */
import { NAV_GROUPS, UNIVERSE } from '../../config';
import universe from '../../data/universe.json';
import { FINE } from '../../lib/ground.mjs';

const FILE = `name=>'/img/universe/'+name+(name=='sky'&&matchMedia('(max-width: 819px)').matches?'-3':matchMedia('${FINE}').matches?'-25':'')+'.webp'`;

export function GET() {
  const items = NAV_GROUPS.flatMap(g => g.items);
  const stations = universe.stations.map(({ id, ...place }) => {
    const mine = items.filter(it => it.planet === id);
    if (mine.length !== 1) throw new Error(`universe.json 的 ${id} 在 site-nav.json 裡對到 ${mine.length} 頁`);
    const { name, href, key, also = [], sub = [] } = mine[0];
    return { id, name, href, key, under: [...also, ...sub].map(p => p.href), ...place };
  });
  const lost = items.filter(it => !stations.some(s => s.id === it.planet));
  if (lost.length) throw new Error(`site-nav.json 的 ${lost.map(it => it.name).join('、')} 在 universe.json 裡沒有位置`);
  return new Response(`window.__universeData=${JSON.stringify({ key: UNIVERSE.key, stations, belt: universe.belt, art: universe.art })};\n__universeData.file=${FILE};\nfor(const name of['sky','sun','planets'])new Image().src=__universeData.file(name);\nwindow.__universeStart?.();\n`, {
    headers: { 'Content-Type': 'text/javascript; charset=utf-8' },
  });
}
