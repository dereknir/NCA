// 每一頁站在哪顆星球上 (src/data/ground.json) → 那一頁的 HTML。
// Astro 的頁 (BaseLayout、PageGround.astro) 和 public/ 底下自己一份 HTML 的頁 (src/integrations/static-ground.mjs)
// 都從這裡拿, 所以兩邊印出來的一定一樣。樣式在 /css/ground.css。
//
// 地上站著的有兩種: 開船來的停著船, 從房間點東西來的站著那樣東西。兩種都寫在 HTML 裡,
// 預設是船 (沒有 JS 也看得到), <html> 有 gd-by-room 就換成東西。沒輪到的那一種是 display: none, 圖不會下載
// (圖只寫進 --img, 由 ground.css 貼上去: 樣式還沒到的時候也不會先抓)。
//
// 位置的單位都是「格」(一格 4px, 平板 3px, 手機 2px); x 從畫面正中央算, y 從站的地方往上算。
//
// ground.json:
//   worlds  每個世界: air 有沒有整片的天色, top 地面圖第一列有東西的地方, dust 揚起來的塵土的顏色, bodies 天上和遠方的東西
//           (cut 底下剪掉幾格、land 屬於地面不屬於天空、narrow 平板和手機的位置、side 手機橫放的位置);
//           layout 是標題區以外的版面: floor 整頁是天空 (星圖)、gacha 跟著扭蛋機、hall 播放頁的舞台
//   pages   每一頁: world 哪個世界, height 標題區高幾格, down 窄畫面天上的東西往下幾格 (標題區矮, 才不會跑到字後面; 改了 height 要一起看),
//           gap 內容往下讓一截, hide 不放哪幾個 bodies, ship 船停的位置 (small 遠遠的小船), thing 從房間帶來的東西
//           (prop 接著它的座子、fit 接上以後才有的零件、open 打開之後的樣子、act 打開的動作、join 怎麼接上的)
//   things  房間裡的那樣東西: 大小, 以及在房間圖上的位置 (room, 房間圖 480×270 的座標)
// 帶 * 的路徑是底下的每一頁。

const IMG = '/img/ground/';
const url = (/** @type {string} */ name) => `url(${IMG}${name}.webp)`;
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
  return { id: page.world, page, world, layout: world.layout ?? 'hero', thing: page.thing && { w: kind.w, h: kind.h, name: kind.name, ...page.thing } };
}

/** <html> 上的 class、變數、帶來的是哪一樣東西 @param {Ground | null} g */
export function rootAttrs(g) {
  if (!g) return {};
  const { page, layout } = g, h = page.height;
  return {
    class: layout === 'hall' ? 'gd-hall' : ['gd', `gd-${layout}`, `gd-w-${g.id}`, page.gap && 'gd-gap'].filter(Boolean).join(' '),
    style: css({ '--gd-wide': h?.wide, '--gd-tablet': h?.tablet, '--gd-phone': h?.phone, '--gd-down': page.down }) || undefined,
    'data-gd-thing': g.thing?.id,
  };
}

// 怎麼來的, 第一次畫出來之前就決定。房間在換頁前把目的地寫進 sessionStorage 的 gd-via; 這一頁記住 (gd-via:<路徑>),
// 重新整理、上一頁、下一頁還是同一種。直接打開的、從別頁點過來的都是船。
// 翻譯頁圈內 (ClientRouter) 換頁時 <html> 的 class 會整組換掉, 換完再決定一次
const WAY = `(() => {
  if (window.__gdWay) return;
  const root = document.documentElement, norm = p => p.replace(/\\/$/, '') || '/';
  let back = document.readyState === 'loading' && /^(reload|back_forward)$/.test(performance.getEntriesByType('navigation')[0]?.type);
  const decide = window.__gdWay = () => {
    try {
      const s = sessionStorage, here = norm(location.pathname), kept = 'gd-via:' + here;
      const room = root.hasAttribute('data-gd-thing') && (norm(s.getItem('gd-via') || '-') === here || back && s.getItem(kept) === '1');
      s.removeItem('gd-via');
      if (room) s.setItem(kept, '1'); else s.removeItem(kept);
      root.classList.toggle('gd-by-room', room);
    } catch (e) {}
    back = false;
  };
  document.addEventListener('astro:before-preparation', e => { back = e.navigationType === 'traverse'; });
  document.addEventListener('astro:after-swap', decide);
  decide();
})()`;

/** 放在 <head> 最後 (排在 site-shell.css 後面) @param {Ground | null} g */
export function headHTML(g) {
  if (!g) return '';
  return `<link rel="stylesheet" href="/css/ground.css">${g.thing ? `<script>${WAY.replace(/\n\s*/g, ' ')}</script>` : ''}`;
}

/** 天上的東西、遠方的地形: 各自的位置 @param {string} id @param {any} b */
const bodyHTML = (id, b) => `<i class="gd-body" style="${css({
  '--x': b.x, '--y': b.y, '--xn': b.narrow?.x, '--yn': b.narrow?.y, '--xs': b.side?.x, '--w': b.w, '--h': b.h, '--cut': b.cut,
  'background-image': url(`${id}/${b.img}`) })}"></i>`;

/** 東西身上的零件 (左下角對東西的左下角) @param {string} cls @param {any} q */
const partHTML = (cls, q) => `<i class="${cls}" style="${css({ left: cells(q.x), bottom: cells(q.y), width: cells(q.w), height: cells(q.h), '--img': url(`things/${q.img}`) })}"></i>`;

/** 影子: 跟地面一樣大的一層; 東西在窄畫面換位置的, 影子另有一張 @param {Ground} g @param {string} who @param {any} at @param {string} cls */
const shadeHTML = (g, who, at, cls) => `<i class="gd-shade ${cls}" style="${css({
  '--img': url(`${g.id}/shade-${who}`), '--img-n': at?.narrowX === undefined ? undefined : url(`${g.id}/shade-${who}-narrow`) })}"></i>`;

/** @param {Ground} g */
const shipPlace = (g) => styleAttr({ '--x': g.page.ship?.x, '--xn': g.page.ship?.narrowX });
/** 停著的船 (只有圖; 點的那一塊是 spotHTML 的連結) @param {Ground} g */
const shipHTML = (g) => `<i class="gd-ship gd-if-ship${g.page.ship?.small || g.layout === 'gacha' ? ' gd-small' : ''}"${shipPlace(g)}><i class="gd-hull"></i></i>`;

/** 接著東西的座子: 桿子、支腳、小屋、石圈、畫架 @param {Ground} g */
function propHTML(g) {
  const p = g.thing?.prop;
  if (!p) return '';
  return `<i class="gd-prop gd-if-room" style="${css({ '--x': p.x, '--y': p.y ?? 0, '--w': p.w, '--h': p.h, '--img': url(`things/${p.img}`) })}"></i>`;
}

/** 點得到的那一塊: 船 (去宇宙) 或帶來的東西 (回房間) @param {Ground} g */
function spotHTML(g) {
  const t = g.thing;
  const ship = g.layout === 'hall' ? ''
    : `<a class="gd-spot gd-go gd-if-ship${g.page.ship?.small ? ' gd-small' : ''}" href="/galaxy/" aria-label="小船：宇宙"${shipPlace(g)}></a>`;
  if (!t) return ship;
  const inside = t.open ? partHTML('gd-open', t.open)
    : (t.fit ? partHTML('gd-fit', t.fit) : '') + (t.id === 'clock' ? '<canvas class="gd-digits" width="50" height="16"></canvas>' : '');
  // 鬧鐘的數字: 站著的是鬧鐘才載那支
  const clock = t.id === 'clock' ? `<script>if (document.documentElement.classList.contains('gd-by-room')) document.head.append(Object.assign(document.createElement('script'), { src: '/js/clock.js' }))</script>` : '';
  return `${ship}<a class="gd-spot gd-thing gd-if-room" href="/" aria-label="${t.name}：放回房間" style="${css({
    '--x': t.x, '--xn': t.narrowX, '--y': t.y, '--w': t.w, '--h': t.h, '--img': t.open ? undefined : url(`things/${t.img ?? t.id}`) })}">${inside}</a>${clock}`;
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
  const land = (/** @type {string} */ inside) => `<div class="gd-land" style="background-image:${url(`${g.id}/ground`)}">${inside}</div>`;
  if (layout === 'floor') {
    return {
      back: `<div class="gd-scene" aria-hidden="true">${sky}</div>`,
      front: `<div class="gd-front" aria-hidden="true">${land('')}${shades}${shipHTML(g)}${propHTML(g)}</div>`,
      spot,
    };
  }
  return {
    scene: (world.air ? `<div class="gd-air" style="background-image:${url(`${g.id}/air`)}"></div>` : '') + sky
      + (far ? `<div class="gd-far"><i>${far}</i></div>` : '') + land(shades + propHTML(g)) + shipHTML(g),
    spot,
  };
}
