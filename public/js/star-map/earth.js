/* earth.js — 地面 (ground.js 那一份 HTML): 抬頭的時候跟著鏡頭往下走, 出了畫面就藏起來。
   用 translate, 不動 transform: 進場、離開、選單的動畫都用 transform, 兩邊不會互相蓋掉。 */
import { clamp } from './math.js';

const PARTS = '.gd-scene, .gd-front, .gd-thing, .gd-spot, .gd-ship';

/** @param {HTMLElement} main */
export function makeGround(main) {
  const root = document.documentElement, parts = [...main.querySelectorAll(PARTS)].filter(e => !e.parentElement.closest(PARTS));
  let shift = 0, aside = 0, tall = 0, gone = false;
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
      if (standing) { if (shift || gone) { shift = aside = 0; parts.forEach(e => { e.style.translate = ''; }); hide(false); } tall = 0; return false; }
      tall ||= height();
      if (flat) { hide(true); return true; }
      const c = cell(), to = Math.min(Math.round(y / c), Math.ceil(tall / c) + 1) * c, side = Math.round(x / c) * c;
      if (to !== shift || side) { shift = to; aside = side; for (const e of parts) e.style.translate = `${side}px ${to}px`; }
      hide(to >= tall);
      return gone;
    },
    remeasure() { tall = 0; },
    /** 地面往下、往旁邊移了多少 */
    get moved() { return [aside, shift]; },
    /** 星球、崖、船的形狀: 一格 4 px, 存離它們的邊多遠 (px × 4, 裡面是 0)。左邊多一欄空的, 距離才不會從右邊繞過來 */
    async shape() {
      const K = 4, sky = main.querySelector('#stage'), w = Math.ceil(sky.clientWidth / K) + 1, h = Math.ceil(sky.clientHeight / K), n = w * h, g = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d');
      g.imageSmoothingQuality = 'high';   // 天王星的環只有一兩點寬, 縮小了也要留著
      for (const e of main.querySelectorAll('.gd-body, .gd-land, .gd-hull, .gd-thing, .gd-prop')) {
        if (!e.offsetParent) continue;   // 船和從房間帶來的只有一種站在這裡, 另一種的圖不要抓
        const im = new Image(); im.src = getComputedStyle(e).backgroundImage.slice(5, -2);
        if (!await im.decode().then(() => 1, () => 0)) continue;
        let x = 0, y = 0, q = e; for (; q && q !== main; q = q.offsetParent) { x += q.offsetLeft; y += q.offsetTop; }
        if (q) y -= sky.offsetTop;   // 躺著的時候地面釘在視窗上 (sky-pin), 本來就是從天空的上緣算
        g.drawImage(im, x / K + 1, y / K, e.offsetWidth / K, e.offsetHeight / K);
      }
      const im = g.getImageData(0, 0, w, h), far = Float32Array.from({ length: n }, (_, i) => im.data[i * 4 + 3] > 20 ? 0 : 99);
      const near = (i, d) => (far[i] ?? 99) + d, pass = (i, s) => { far[i] = i % w ? Math.min(far[i], near(i - s, 1), near(i - s * w, 1), near(i - s * (w + 1), 1.4), near(i - s * (w - 1), 1.4)) : 99; };
      for (let i = 0; i < n; i++) pass(i, 1); for (let i = n; i--;) pass(i, -1);
      far.forEach((v, i) => { im.data[i * 4] = v * 16; });
      return { im, w, h, K, at: (x, y) => far[clamp(Math.floor(y / K), 0, h - 1) * w + clamp(Math.floor(x / K) + 1, 0, w - 1)] * K };
    },
    get gone() { return gone; },
    /** 還在進場、正要離開、選單開著: 這時候不動地面 */
    get busy() { return root.matches('.gd-carry, .gd-show, .gd-fly, .gd-leave, .universe-on') || !!main.querySelector('.gd-burn, .gd-aloft'); },
  };
}
