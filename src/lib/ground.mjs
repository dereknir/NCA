// 每一頁站在哪顆星球上 (src/data/ground.json) → 那一頁的 HTML。
// Astro 的頁 (BaseLayout、PageGround.astro) 和 public/ 底下自己一份 HTML 的頁 (src/integrations/static-ground.mjs)
// 都從這裡拿, 所以兩邊印出來的一定一樣。樣式在 /css/ground.css, 會動的部分在 /js/ground.js。
//
// 地上站著的有兩種: 開船來的停著船, 從房間點東西來的站著那樣東西。兩種都寫在 HTML 裡,
// 預設是船 (沒有 JS 也看得到), <html> 有 gd-by-room 就換成東西。沒輪到的那一種是 display: none, 圖不會下載
// (圖只寫進 --img, 由 ground.css 貼上去: 樣式還沒到的時候也不會先抓)。
// 圖有兩份: 一格切成 2×2 個點的, 和 2.5×2.5 的 (檔名多 -25, 螢幕放大 125%、250% 用: 一格剛好是整數個螢幕點, 線才一樣粗)。兩份都寫, ground.css 挑一份。
//
// 位置的單位都是「格」(一格 4px, 平板 3px, 手機 2px); x 從畫面正中央算, y 從站的地方往上算。
//
// ground.json:
//   worlds  每個世界: air 有沒有整片的天色, top 地面圖第一列有東西的地方, dust 揚起來的塵土的顏色, bodies 天上和遠方的東西
//           (cut 底下剪掉幾格、land 屬於地面不屬於天空、narrow 平板和手機的位置、side 手機橫放的位置);
//           layout 是標題區以外的版面: floor 整頁是天空 (星圖)、gacha 跟著扭蛋機、hall 播放頁的舞台
//   pages   每一頁: world 哪個世界, height 標題區高幾格, down 窄畫面天上的東西往下幾格 (標題區矮, 才不會跑到字後面; 改了 height 要一起看),
//           gap 內容往下讓一截, hide 不放哪幾個 bodies, ship 船停的位置 (small 遠遠的小船), thing 從房間帶來的東西
//           (img 站在那裡的樣子, 沒寫就是 things/<id>; carried 從房間帶出來的時候就已經是這個樣子;
//           prop 接著它的座子、fit 接上以後才有的零件、open 打開之後的樣子、act 打開的動作和停好以後一直重播的 idle (n 幾格, rows 排成幾列)、join 怎麼接上的)
//   things  房間裡的那樣東西: 大小, printed 上面的字或封面由房間畫好帶過來, foot 碰到地面的那一段多寬 (沒寫就是整個寬),
//           以及在房間圖上的位置 (room, 房間圖 480×270 的座標): at 帶走的那張圖對到哪一塊, crop 房間的圖上要留著的那一塊
//           (形狀是 things/<id>-mask; plain 方方正正的, 不用遮), ink 房間自己畫上去的那一層, out 先往外拉幾格, sky 看得到窗外,
//           doors 櫃子的兩扇門, inside 門後面的圖
// 帶 * 的路徑是底下的每一頁。
//
// 影子是整張畫好的圖 (<世界>/shade-<東西>.webp), 跟地面一樣大, 不跟著數字走: 改了東西或船的 x、narrowX, 或換了東西的大小, 那一張要照新的位置重畫。

const IMG = '/img/ground/';
const url = (/** @type {string} */ name) => `url(${IMG}${name}.webp)`;
/** 螢幕放大 125% 的倍數: 用 -25 的圖。ground.css 的 @media 寫的是同一句 */
export const FINE = '(1.24dppx < resolution < 1.26dppx) or (2.49dppx < resolution < 2.51dppx) or (3.74dppx < resolution < 3.76dppx)';
/** 一張圖的兩份: --img 和 --img-25 @param {string} key @param {string | undefined} name @returns {Record<string, string>} */
const art = (key, name) => name ? { [`--${key}`]: url(name), [`--${key}-25`]: url(`${name}-25`) } : {};
const cells = (/** @type {number} */ n) => `calc(${n} * var(--gd-c))`;
/** 有給的才寫進 style @param {Record<string, string | number | undefined>} o */
const css = (o) => Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}:${v}`).join(';');
/** 沒東西就整個 style 不寫 @param {Record<string, string | number | undefined>} o */
const styleAttr = (o) => { const s = css(o); return s && ` style="${s}"`; };
const norm = (/** @type {string} */ p) => p.replace(/\/(index\.html)?$/, '') || '/';

/**
 * @typedef {{ id: string, page: any, world: any, layout: 'hero' | 'floor' | 'gacha' | 'hall', thing?: any }} Ground
 */

/**
 * 這個網址的地面; 沒有的頁 (房間、歌曲頁、404…) 回傳 null
 * @param {any} data ground.json
 * @param {string} path
 * @returns {Ground | null}
 */
export function groundOf(data, path) {
  const here = norm(path);
  const key = here in data.pages ? here : Object.keys(data.pages).find((k) => k.endsWith('/*') && `${here}/`.startsWith(k.slice(0, -1)));
  if (!key) return null;
  const page = data.pages[key], world = data.worlds[page.world];
  if (!world) throw new Error(`ground.json: ${key} 的世界 ${page.world} 不存在`);
  const kind = page.thing && data.things[page.thing.id];
  if (page.thing && !kind) throw new Error(`ground.json: ${key} 帶的東西 ${page.thing.id} 不存在`);
  return { id: page.world, page, world, layout: world.layout ?? 'hero', thing: page.thing && { w: kind.w, h: kind.h, foot: kind.foot, printed: kind.printed, ...page.thing } };
}

/** <html> 上的 class、變數、帶來的是哪一樣東西 @param {Ground | null} g */
export function rootAttrs(g) {
  if (!g) return {};
  const { page, layout, world, thing } = g, h = page.height;
  return {
    class: layout === 'hall' ? 'gd-hall' : ['gd', `gd-${layout}`, `gd-w-${g.id}`, page.gap && 'gd-gap'].filter(Boolean).join(' '),
    style: css({ '--gd-wide': h?.wide, '--gd-tablet': h?.tablet, '--gd-phone': h?.phone, '--gd-down': page.down }) || undefined,
    'data-gd-thing': thing?.id,
    'data-gd-printed': thing?.printed ? '' : undefined,
    // ground.js 要的: 地面圖第幾列開始有東西、塵土的顏色、怎麼接上的、打開的動作
    'data-gd-motion': JSON.stringify({ top: world.top, dust: world.dust, join: thing?.join, foot: thing?.foot, act: thing?.act }),
  };
}

// 換頁的時候手上還拿著的東西: 一片暗的底蓋住整個畫面, 只剩它在原來的地方。第一次畫出來就要在, 所以在 <head> 裡放
const HAND = `const hold = h => {
    const box = document.createElement('div'), dark = document.createElement('i'), held = new Image();
    box.id = 'gd-hand'; dark.className = 'dark'; held.className = 'held'; held.alt = ''; held.decoding = 'sync'; held.src = h.src;
    held.style.cssText = 'left:' + h.rect[0] + 'px;top:' + h.rect[1] + 'px;width:' + h.rect[2] + 'px';
    box.append(dark, held); root.append(box); window.__gdHeld = h;
  };
  const once = k => { const v = sessionStorage.getItem(k); sessionStorage.removeItem(k); return v; };
  addEventListener('pagereveal', e => {
    if (!e.viewTransition || !root.matches('.gd-carry, .gd-fly, .gd-back')) return;
    e.viewTransition.ready.catch(() => {}); e.viewTransition.skipTransition();
  });`;

// 怎麼來的, 第一次畫出來之前就決定。換頁前寫在 sessionStorage 的:
//   gd-via    從房間帶東西來 (目的地的路徑); 這一頁記住 (gd-via:<路徑>), 重新整理、上一頁、下一頁還是同一種
//   gd-hand   手上那樣東西的圖和在畫面上的位置 (to 要去哪一頁), 地面升上來接它
//   gd-print:<東西>  房間畫好的字、封面。拿不到就當成開船來的, 不放一張空白的
//   gd-land   開船來的 (目的地的路徑), 要播降落。都沒有就是直接打開的, 船已經停好
// 翻譯頁圈內 (ClientRouter) 換頁時 <html> 的 class 會整組換掉, 換完再決定一次。是不是上一頁、下一頁由 BaseLayout 記在 __navBack:
// 歌曲頁沒有地面、不載這一段, 從那裡按上一頁也要知道
const WAY = `(() => {
  if (window.__gdWay) return;
  const root = document.documentElement, norm = p => (p || '-').replace(/\\/$/, '') || '/';
  let back = document.readyState === 'loading' && /^(reload|back_forward)$/.test(performance.getEntriesByType('navigation')[0]?.type);
  ${HAND}
  const decide = window.__gdWay = () => {
    try {
      const s = sessionStorage, here = norm(location.pathname), kept = 'gd-via:' + here, thing = root.dataset.gdThing;
      const via = norm(once('gd-via')) === here, land = norm(once('gd-land')) === here, hand = JSON.parse(once('gd-hand') || '{}');
      const print = thing && s.getItem('gd-print:' + thing);
      const room = !!thing && (via || (back || !!window.__navBack) && s.getItem(kept) === '1') && (!!print || !('gdPrinted' in root.dataset));
      if (room) s.setItem(kept, '1'); else s.removeItem(kept);
      root.classList.toggle('gd-by-room', room);
      if (room && print) root.style.setProperty('--gd-print', 'url(' + print + ')');
      if (room && norm(hand.to) === here) { root.classList.add('gd-carry', 'gd-in'); hold(hand); }
      else if (!room && land && root.classList.contains('gd') && !matchMedia('(prefers-reduced-motion: reduce)').matches) root.classList.add('gd-fly', 'gd-in');
    } catch (e) {}
    back = false;
  };
  document.addEventListener('astro:after-swap', decide);
  decide();
  setTimeout(() => { if (window.__ground) return; root.classList.remove('gd-carry', 'gd-fly'); document.getElementById('gd-hand')?.remove(); }, 6000);
})()`;

// 首頁: 東西從別頁帶回來 (放回原位的動作在 room-carry.js, 這時候馬上就要)
const HOME = `(() => {
  const root = document.documentElement;
  ${HAND}
  try {
    const hand = JSON.parse(once('gd-hand') || '{}');
    if (hand.to !== '/') return;
    root.classList.add('gd-back'); hold(hand);
    document.head.append(Object.assign(document.createElement('script'), { src: '/js/room-carry.js' }));
    setTimeout(() => { if (window.__roomCarry) return; root.classList.remove('gd-back'); document.getElementById('gd-hand')?.remove(); }, 6000);
  } catch (e) {}
})()`;
const inline = (/** @type {string} */ js) => `<script>${js.replace(/\n\s*/g, ' ')}</script>`;
export const homeHead = inline(HOME);

/** 放在 <head> 最後 (排在 site-shell.css 後面) @param {Ground | null} g */
export function headHTML(g) {
  if (!g) return '';
  // 播放頁的地上只有從房間帶來的海報會動, 沒帶東西來就不用載
  const move = g.layout === 'hall'
    ? inline(`if (document.documentElement.classList.contains('gd-by-room')) document.head.append(Object.assign(document.createElement('script'), { src: '/js/ground.js' }))`)
    : '<script src="/js/ground.js" defer></script>';
  // 天色是一整片亮的: 地面先抓, 不然網路慢的時候, 地面的位置會先露出一大片天色
  const first = g.world.air ? [['', `not (${FINE})`], ['-25', FINE]].map(([cut, media]) => `<link rel="preload" as="image" href="${IMG}${g.id}/ground${cut}.webp" media="${media}">`).join('') : '';
  return `${first}<link rel="stylesheet" href="/css/ground.css">${inline(WAY)}${move}`;
}

/**
 * 房間點了會帶走什麼 (room-carry.js): pages 去哪一頁帶哪一樣 (img 帶出來就換一張圖的; 有地面但不帶東西的是 null), things 在房間圖上的位置, fine 什麼螢幕用細的那一份圖
 * @param {any} data ground.json
 * @returns {{ fine: string, pages: Record<string, { id: string, img?: string } | null>, things: Record<string, any> }}
 */
export function roomCarry(data) {
  const pages = Object.entries(data.pages)
    .map(([path, p]) => [path, p.thing ? { id: p.thing.id, img: p.thing.carried ? p.thing.img : undefined } : null]);
  return { fine: FINE, pages: Object.fromEntries(pages), things: Object.fromEntries(Object.entries(data.things).map(([id, t]) => [id, { ...t.room, printed: t.printed }])) };
}

/** 天上的東西、遠方的地形: 各自的位置 @param {string} id @param {any} b */
const bodyHTML = (id, b) => `<i class="gd-body" style="${css({
  '--x': b.x, '--y': b.y, '--xn': b.narrow?.x, '--yn': b.narrow?.y, '--xs': b.side?.x, '--w': b.w, '--h': b.h, '--cut': b.cut, ...art('img', `${id}/${b.img}`) })}"></i>`;

/** 東西身上的零件 (左下角對東西的左下角) @param {string} cls @param {any} q */
const partHTML = (cls, q) => `<i class="${cls}" style="${css({ left: cells(q.x), bottom: cells(q.y), width: cells(q.w), height: cells(q.h), ...art('img', `things/${q.img}`) })}"></i>`;

/** 影子: 跟地面一樣大的一層; 東西在窄畫面換位置的, 影子另有一張 @param {Ground} g @param {string} who @param {any} at @param {string} cls */
const shadeHTML = (g, who, at, cls) => `<i class="gd-shade ${cls}" style="${css({
  ...art('img', `${g.id}/shade-${who}`), ...art('img-n', at?.narrowX === undefined ? undefined : `${g.id}/shade-${who}-narrow`) })}"></i>`;

/** @param {Ground} g */
const shipPlace = (g) => styleAttr({ '--x': g.page.ship?.x, '--xn': g.page.ship?.narrowX });
/** 停著的船 @param {Ground} g */
const shipHTML = (g) => `<i class="gd-ship gd-if-ship${g.page.ship?.small || g.layout === 'gacha' ? ' gd-small' : ''}"${shipPlace(g)}><i class="gd-hull"></i></i>`;

/** 接著東西的座子: 桿子、支腳、小屋、石圈、畫架 @param {Ground} g */
function propHTML(g) {
  const p = g.thing?.prop;
  if (!p) return '';
  return `<i class="gd-prop gd-if-room" style="${css({ '--x': p.x, '--y': p.y ?? 0, '--w': p.w, '--h': p.h, ...art('img', `things/${p.img}`) })}"></i>`;
}

/** 從房間帶來的東西。跟船一樣只是風景, 不是按鈕: 回房間走左上的窗 (ground.js 讓它飛回去)。gd-spot: site-shell.js 量角落的時候不當成內容 @param {Ground} g */
function spotHTML(g) {
  const t = g.thing;
  if (!t) return '';
  // 帶在路上的樣子 (--near) 跟站好的樣子不一樣的: 換成那裡的光, 或是到了才打開
  const near = art('near', (t.img && !t.carried) || t.open ? `things/${t.id}` : undefined);
  const img = t.open ? {} : t.printed ? { '--img': 'var(--gd-print)', '--img-25': 'var(--gd-print)' } : art('img', `things/${t.img ?? t.id}`);
  const inside = t.open ? partHTML('gd-open', t.open)
    : (t.fit ? partHTML('gd-fit', t.fit) : '') + (t.id === 'clock' ? '<canvas class="gd-digits" width="50" height="16"></canvas>' : '');
  // 鬧鐘的數字: 站著的是鬧鐘才載那支
  const clock = t.id === 'clock' ? `<script>if (document.documentElement.classList.contains('gd-by-room')) document.head.append(Object.assign(document.createElement('script'), { src: '/js/clock.js' }))</script>` : '';
  return `<i class="gd-spot gd-thing gd-if-room" aria-hidden="true" style="${css({
    '--x': t.x, '--xn': t.narrowX, '--y': t.y, '--w': t.w, '--h': t.h, ...img, ...near })}">${inside}</i>${clock}`;
}

/**
 * 這一頁的地面分幾塊, 各放在頁面的哪裡:
 *   hero   scene 在 .sh-hero-bg 裡面, spot 在標題區最後
 *   floor  back 在 <main> 最前面, front 和 spot 在 <main> 最後
 *   gacha  scene 在 <body> 最前面, spot 在 <main> 後面
 *   hall   spot 在舞台裡
 * @param {Ground | null} g
 * @returns {Record<string, string>}
 */
export function groundParts(g) {
  if (!g) return {};
  const { world, page, layout, thing } = g, spot = spotHTML(g);
  if (layout === 'hall') return { spot };
  if (layout === 'gacha') {
    return { scene: `<div class="gd-scene" aria-hidden="true"><canvas></canvas><i class="gd-sky"></i><i class="gd-land"></i>${shipHTML(g)}</div>`, spot };
  }
  const bodies = world.bodies.filter((/** @type {any} */ b) => !page.hide?.includes(b.img));
  const draw = (/** @type {boolean} */ land) => bodies.filter((/** @type {any} */ b) => !!b.land === land).map((/** @type {any} */ b) => bodyHTML(g.id, b)).join('');
  const sky = `<div class="gd-sky">${draw(false)}</div>`, far = draw(true);
  const shades = shadeHTML(g, 'ship', page.ship, 'gd-if-ship') + (thing ? shadeHTML(g, thing.id, thing, 'gd-if-room') : '');
  const land = (/** @type {string} */ inside) => `<div class="gd-land" style="${css(art('img', `${g.id}/ground`))}">${inside}</div>`;
  if (layout === 'floor') {
    return {
      back: `<div class="gd-scene" aria-hidden="true">${sky}</div>`,
      front: `<div class="gd-front" aria-hidden="true">${land('')}${shades}${shipHTML(g)}${propHTML(g)}</div>`,
      spot,
    };
  }
  return {
    scene: (world.air ? `<div class="gd-air" style="${css(art('img', `${g.id}/air`))}"></div>` : '') + sky
      + (far ? `<div class="gd-far"><i>${far}</i></div>` : '') + land(shades + propHTML(g)) + shipHTML(g),
    spot,
  };
}
