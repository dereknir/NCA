/* earth.js — 地面 (ground.js 那一份 HTML): 抬頭的時候跟著鏡頭往下走, 出了畫面就藏起來。
   用 translate, 不動 transform: 進場、離開、選單的動畫都用 transform, 兩邊不會互相蓋掉。 */
const PARTS = '.gd-scene, .gd-front, .gd-thing, .gd-spot, .gd-ship';

/** @param {HTMLElement} main */
export function makeGround(main) {
  const root = document.documentElement, parts = [...main.querySelectorAll(PARTS)].filter(e => !e.parentElement.closest(PARTS));
  let shift = 0, tall = 0, gone = false;
  const cell = () => innerWidth > 820 ? 4 : 2;
  /** 站在地上的東西最高到哪裡 (從畫面下緣算) */
  function height() {
    let top = Infinity;
    for (const e of main.querySelectorAll('.gd-body, .gd-land, .gd-thing, .gd-ship, .gd-prop')) if (e.getClientRects().length) top = Math.min(top, e.getBoundingClientRect().top - shift);
    return main.getBoundingClientRect().bottom - top;
  }
  function hide(yes) { if (gone !== yes) { gone = yes; root.classList.toggle('sky-up', yes); } }
  return {
    /** 地平線離站著的位置多遠 (px)。flat 是躺好了: 頭怎麼轉都看不到地面, 不用再看它在哪。回傳地面是不是已經出了畫面 */
    move(x, y, standing, flat) {
      if (standing) { if (shift || gone) { shift = 0; parts.forEach(e => { e.style.translate = ''; }); hide(false); } tall = 0; return false; }
      tall ||= height();
      if (flat) { hide(true); return true; }
      const c = cell(), to = Math.min(Math.round(y / c), Math.ceil(tall / c) + 1) * c, side = Math.round(x / c) * c;
      if (to !== shift || side) { shift = to; for (const e of parts) e.style.translate = `${side}px ${to}px`; }
      hide(to >= tall);
      return gone;
    },
    remeasure() { tall = 0; },
    get gone() { return gone; },
    /** 還在進場、正要離開、選單開著: 這時候不動地面 */
    get busy() { return root.matches('.gd-carry, .gd-show, .gd-fly, .gd-leave, .universe-on') || !!main.querySelector('.gd-burn, .gd-aloft'); },
  };
}
