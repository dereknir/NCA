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
