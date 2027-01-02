/**
 * 窗外現在掛著什麼: { sky, far, weather, near, glass, special }, 每一層一張窗景的代號, 沒掛的沒有。
 * 首頁在畫面出來之前就要知道, 所以整個函式印進頁面 (RoomScene.astro), 裡面不能用外面的東西。
 * 別的頁要掛同一張: 印進去或 import 都可以, 畫的程式是 /js/room-window.js。
 */
export function hung() {
  try {
    const s = JSON.parse(localStorage.getItem('nishina-window')), h = s && s.v === 1 && s.hang;
    return h && typeof h === 'object' ? h : {};
  } catch (e) { return {}; }
}

/**
 * 剛集滿、還沒在房間裡演過的窗景 (扭蛋頁寫進 due: [{ song, id, on }], on 是看得出來的那幾種光)。
 * 回傳現在這種光要演的: 一首歌一張。這種光看不出來的留著, 等看得出來的時候再演。一樣印進頁面, 裡面不能用外面的東西。
 */
export function due(light) {
  try {
    const one = new URLSearchParams(location.search).get('due');   // 試看用: 網址加 ?due=<代號> 再演一次
    const s = JSON.parse(localStorage.getItem('nishina-window')), all = one ? [{ song: one, id: one, on: light }] : s && s.v === 1 && s.due, seen = {};
    return (Array.isArray(all) ? all : []).filter(d => d && /^[a-z0-9_]+-[a-z]+$/.test(d.id) && String(d.on).includes(light) && !seen[d.song] && (seen[d.song] = true));
  } catch (e) { return []; }
}
