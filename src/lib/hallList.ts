/**
 * 完整 Live、留席的清單頁在瀏覽器裡做的事。標記、樣式和各種尺寸 (--k --fold --bend --half) 在 components/HallList.astro, 位置怎麼算在 hallListSeats.ts。
 *
 *   座位   一首歌一張畫布, 從共用的圖一格一格貼上去: 先人、再椅子 (人站在椅子前面, 從後面看是椅子擋住人)。捲到附近才載圖、才畫
 *   歌詞   滑過去、點一下、或用鍵盤走到一個座位, 浮出那一句
 *   換邊   完整 Live 和留席在同一頁互換: 只換座位, 舞台不動, 網址跟著換
 */
import art from '../data/hall_list_art.json';
import { fold, PITCH, places, sag, seatAt, unpack, type Lay, type Mark, type Place, type Row } from './hallListSeats';
import { BREAK, write } from './hallWrap';

type Song = HTMLAnchorElement;
/** 一句: 日文、中文、播的是哪一種影片 (坐著的才有) */
type Words = Record<string, [ja: string, zh: string, kind?: string][]>;
interface Side { el: HTMLElement; tab: HTMLAnchorElement; name: string; songs: Song[]; words?: Promise<Words> }
interface Layout extends Lay { below: boolean; left: number }
/** 指到的座位 */
interface Hot { a: Song; i: number }

const UP = 66, LOW = 4;                                    // 畫布比第一排的腳底高多少 (舉起來的手, 加上兩端彎上去的)、最後一排的腳底往下多少
const TALL = { l: 58, o: 35, n: 25 };                      // 指到的那一格多高: 舉起來的手、抬頭、椅背
const HEAD = { l: 48, o: 35, n: 25 };                      // 手機的記號點在多高的地方: 頭頂 (手舉得比頭高, 但是在旁邊)
const POSE = { l: ['', '-up'], o: ['-sit', '-look'] };     // 站著、坐著的圖: 平常的、指到的
const NIGHT = '10,10,21';                                  // 頁面底色
const NEAR = '240px 0px';                                  // 離畫面多近就先載圖
const FIRST = 8;                                           // 滑到另一邊的按鈕, 先載前面幾首的圖
const FONT_WAIT = 1500;                                    // 那一句的字型最多等多久, 等不到就先用備用的字

export function hallList(root: HTMLElement) {
  const $ = <T extends HTMLElement>(q: string, at: ParentNode = root) => at.querySelector<T>(q)!;
  const tabs = [...root.querySelectorAll<HTMLAnchorElement>('.hl-tabs a')];
  const sides = [...root.querySelectorAll<HTMLElement>('.hl-s')].map((el, i): Side =>
    ({ el, tab: tabs[i], name: $('.t', tabs[i]).textContent!, songs: [...el.querySelectorAll<Song>('.hl-a')] }));
  let side = sides.find(s => !s.el.hidden)!;
  /** 這一首是離舞台第幾排: 越後面越暗 */
  const nth = new Map(sides.flatMap(s => s.songs.map((a, i) => [a, i] as const)));
  const state = (a: Song) => unpack(a.dataset.s!), canvas = (a: Song) => $<HTMLCanvasElement>('canvas', a);

  // ---------- 版面 ----------
  const measure = (): Layout => {
    const css = getComputedStyle(side.el), v = (k: string) => parseFloat(css.getPropertyValue(k)), below = v('--below') === 1;
    const edge = side.songs.length ? parseFloat(getComputedStyle(side.songs[0]).paddingLeft) : 0;
    return { k: v('--k'), fold: v('--fold'), bend: v('--bend'), half: v('--half'), feet: UP, below, left: below ? 12 : edge + v('--col') };
  };
  let lay = measure();
  /** 畫布一半的寬: 最寬的一排加上兩端的燈 */
  const halfOf = (rows: Row[]) => Math.max(...rows.map(r => Math.max(-r.x, r.x + r.n * PITCH))) + art.small.left[2] + 6;
  /** 折成幾排的一首, 畫布多高 */
  const deep = (rows: Row[]) => UP + (rows.length - 1) * lay.fold + LOW;
  /** 座位那一塊在畫面上的中線、上緣、下緣。圖還沒到的時候畫布是 0×0, 只有中線和下緣是對的, 上緣從下緣往回算 */
  const box = (a: Song) => {
    const c = canvas(a).getBoundingClientRect();
    return { x: c.left + c.width / 2, top: c.bottom - deep(fold(state(a).length, lay.k)), bottom: c.bottom };
  };
  /** 一排越往後越暗, 同一排離中線越遠也暗一點 */
  const dim = (i: number, x: number) => .20 * (1 - Math.exp(-i / 8)) + .08 * Math.round(4 * Math.min(1, (x / 481) ** 2)) / 4;

  // ---------- 圖 ----------
  const asked = new Map<string, Promise<void>>(), got = new Map<string, HTMLImageElement | null>();      // 檔名 → 載圖的 Promise / 載好的圖 (載不到的是 null)
  function pic(name: string): Promise<void> {
    let p = asked.get(name);
    if (!p) asked.set(name, p = new Promise(ok => {
      const im = new Image(), end = (v: HTMLImageElement | null) => { got.set(name, v); ok(); };
      im.onload = () => end(im);
      im.onerror = () => end(null);
      im.src = `${root.dataset.art}${name}.webp`;
    }));
    return p;
  }
  /** 這一首的某個姿勢用哪一張圖: 自己的; 還沒畫過的新歌、載不到的, 用共用的一組人 */
  const strip = (a: Song, pose: string) => {
    const own = `seats/${a.dataset.id}${pose}`;
    return a.dataset.any === undefined && got.get(own) !== null ? own : `seats/_any${pose}`;
  };
  /** 第一個座位是圖上的第幾個人。共用的那一組照歌曲的 id 決定從誰開始: 兩首還沒有圖的歌排在一起, 不會是同一排人; 前面多一首、少一首, 坐的人也不換 */
  const first = (name: string, a: Song) => name.startsWith('seats/_any') ? [...a.dataset.id!].reduce((n, c) => (n + c.charCodeAt(0)) * 37 % 9973, 0) : 0;
  /** 這一首平常要用的圖 */
  async function people(a: Song) {
    const st = state(a), load = () => Promise.all((['l', 'o'] as const).filter(s => st.includes(s)).map(s => pic(strip(a, POSE[s][0]))));
    await load();
    await load();                                          // 自己的圖載不到, 改載共用的
  }

  // ---------- 畫 ----------
  const near = new Set<Song>(), drawn = new Map<Song, string>();      // 在畫面附近的歌; 每一首上一次畫成什麼樣子
  let cur: Hot | null = null;
  async function draw(a: Song) {
    await Promise.all([pic('chairs'), pic('small'), people(a)]);
    paint(a);
    const s = cur?.a === a ? state(a)[cur.i] : 'n';
    if (s === 'n') return;
    await pic(strip(a, POSE[s][1]));                       // 指到的那一個人, 圖到了再換上去
    if (cur?.a === a) paint(a);
  }
  function paint(a: Song) {
    const st = state(a), rows = fold(st.length, lay.k), seats = places(st.length, lay), hot = cur?.a === a ? cur.i : -1;
    const mark = st[hot], on = !!mark && mark !== 'n' && !!got.get(strip(a, POSE[mark][1]));
    const key = [lay.k, lay.fold, lay.bend, hot, on].join();
    if (drawn.get(a) === key) return;
    drawn.set(a, key);
    const cv = canvas(a), g = cv.getContext('2d')!, H = halfOf(rows), W = H * 2, h = deep(rows);
    if (cv.width !== W || cv.height !== h) { cv.width = W; cv.height = h; } else g.clearRect(0, 0, W, h);
    g.imageSmoothingEnabled = false;
    const { person: q, chairs: c } = art, chairs = got.get('chairs'), small = got.get('small');
    const man = ({ i, x, y }: Place, pose: 0 | 1) => {
      const s = st[i], name = s === 'n' ? '' : strip(a, POSE[s][pose]), im = got.get(name), tall = s === 'o' ? q.low : q.h;
      if (im) g.drawImage(im, (i + first(name, a)) % (im.width / q.w) * q.w, 0, q.w, tall, H + x - q.x, y - tall, q.w, tall);
    };
    const chair = ({ x, y }: Place, kind: 0 | 1 | 2) => {  // 0 椅子, 1 披著白布, 2 布被光照到。離中線多遠用哪一張
      const i = Math.max(0, Math.min(c.n - 1, Math.round(x / PITCH + c.n / 2)));
      if (chairs) g.drawImage(chairs, i * PITCH, kind * c.h, PITCH, c.h, H + x, y - c.feet, PITCH, c.h);
    };
    for (let r = 0; r < rows.length; r++) {                // 一排一排往後畫: 後排的頭會蓋到前排的椅腳
      const row = seats.filter(s => s.r === r);
      for (const s of row) if (s.i !== hot) man(s, 0);
      for (const s of row) chair(s, st[s.i] === 'n' ? 1 : 0);
    }
    g.globalCompositeOperation = 'source-atop';
    for (const { x, y, r } of seats) {
      g.fillStyle = `rgba(${NIGHT},${dim(nth.get(a)!, x + PITCH / 2).toFixed(3)})`;
      g.fillRect(H + x, r ? y - lay.fold + LOW : 0, PITCH, r ? lay.fold : y + LOW);
    }
    g.globalCompositeOperation = 'source-over';
    if (mark) spot(g, W, H, seats[hot], mark, () => { man(seats[hot], on ? 1 : 0); chair(seats[hot], mark === 'n' ? 2 : 0); });
    if (small) { ends(g, small, H, rows); haze(g, small, H, seats, st); }
  }
  /** 指到的那一個: 不壓暗, 換成舉手、抬頭或被光照到的布。椅腳不重畫, 才不會蓋到後排的頭。手機上那一句放在下面, 頭上點一個記號 */
  function spot(g: CanvasRenderingContext2D, W: number, H: number, { x, y }: Place, s: Mark, put: () => void) {
    g.save();
    g.beginPath();
    g.rect(0, 0, W, y - 8);
    g.clip();
    put();
    g.restore();
    if (!lay.below) return;
    g.fillStyle = '#ecd6b8';
    for (let k = 0; k < 3; k++) g.fillRect(H + x + 4 + k, y - HEAD[s] - 5 + k, 5 - 2 * k, 1);
  }
  /** 每一排兩端的側板和足元燈 */
  function ends(g: CanvasRenderingContext2D, im: HTMLImageElement, H: number, rows: Row[]) {
    rows.forEach((f, r) => {
      for (const [k, x, seat] of [['left', f.x, f.x], ['right', f.x + f.n * PITCH, f.x + (f.n - 1) * PITCH]] as const) {
        const [sx, sy, w, h, ax, feet] = art.small[k];
        g.drawImage(im, sx, sy, w, h, H + x - ax, UP + r * lay.fold - sag(seat + PITCH / 2, lay) - feet, w, h);
      }
    });
  }
  /** 坐著的人頭上那層淡淡的藍: 畫在人後面, 連著的幾個接成一片, 兩頭收掉 */
  function haze(g: CanvasRenderingContext2D, im: HTMLImageElement, H: number, seats: Place[], st: Mark[]) {
    const [sx, sy, w, h, side, feet] = art.small.haze, same = (i: number, r: number) => seats[i]?.r === r && st[i] === 'o';
    g.globalCompositeOperation = 'destination-over';
    for (const { i, r, x, y } of seats) if (st[i] === 'o') {
      const from = same(i - 1, r) ? side : 0, to = same(i + 1, r) ? side + PITCH : w;
      g.drawImage(im, sx + from, sy, to - from, h, H + x - side + from, y - feet, to - from, h);
    }
    g.globalCompositeOperation = 'source-over';
  }

  // ---------- 浮出那一句 ----------
  const tip = $('.hl-tip'), [ja, kind, zh] = tip.children as unknown as HTMLElement[], say = $('[data-say]');
  const load = (s = side) => s.words ??= fetch(new URL('words.json', s.tab.href)).then(r => r.json()).catch(() => { s.words = undefined; return {}; });
  function close(a: Song) { a.classList.remove('on'); a.style.removeProperty('--open'); draw(a); }
  function off() {
    if (!cur) return;
    const { a } = cur;
    cur = null;
    tip.hidden = true;
    say.textContent = '';
    close(a);
  }
  async function show(a: Song, i: number) {
    if (cur?.a === a && cur.i === i) return;
    const old = cur?.a, hot = cur = { a, i };
    let top = a.getBoundingClientRect().top;
    if (old && old !== a) close(old);
    let y = scrollY;
    a.classList.add('on');
    draw(a);
    const w = (await load())[a.dataset.id!]?.[i];
    if (cur !== hot || !w) return;
    const s = state(a)[i];
    ja.textContent = w[0];
    zh.textContent = w[1];
    kind.textContent = s === 'o' ? w[2] ?? '其他影片' : '';
    tip.dataset.s = s;
    read(ja, kind, zh);
    const set = () => {
      const room = parseFloat(getComputedStyle(tip).maxWidth) - 28;
      write(ja, w[0], room);
      write(zh, w[1], room, kind.textContent ? kind.getBoundingClientRect().width + 8 : 0);
      tip.style.visibility = '';
      put(a, i, s, scrollY === y ? top : null);            // 還在等字的時候已經自己捲走了, 就不要把頁面拉回來
      top = a.getBoundingClientRect().top;
      y = scrollY;
    };
    if (await fonts(), cur !== hot) return;
    set();
    if (document.fonts.status === 'loading') document.fonts.ready.then(() => { if (cur === hot) set(); });      // 等不到的先用備用的字排好, 字型到了再排一次
  }
  /** 讀螢幕唸的是另外這一份: 浮出的那一塊收起來的時候不在頁面上, 換了字不一定唸得到 */
  const read = (...line: HTMLElement[]) => say.replaceChildren(...line.flatMap(e => {
    const copy = e.cloneNode() as HTMLElement;
    copy.textContent = e.textContent!.replaceAll(BREAK, '');
    return [copy, ' '];
  }));
  /** 折行、位置都照字的寬算, 所以等字型到了才露出來 */
  async function fonts() {
    tip.style.visibility = 'hidden';
    tip.hidden = false;
    if (tip.offsetWidth && document.fonts.status === 'loading') await Promise.race([document.fonts.ready, new Promise(ok => setTimeout(ok, FONT_WAIT))]);
  }
  /** 桌機: 放在座位上面, 會被頁首蓋住就放下面。
   *  窄的畫面歌名在座位上面, 所以放在這一首的下面: 手指和鍵盤的, 這一首自己往下撐開, 不蓋到下一首, 會開到畫面外就捲到看得到;
   *  滑鼠的不撐開也不捲, 指到的人才不會從滑鼠底下跑掉, 下面放不下就跟桌機一樣放上面。
   *  top = 這一首原本在畫面上的高度: 上面那一首收起來會少一塊, 捲回來讓這一首留在原地。null = 頁面不要動 */
  function put(a: Song, i: number, s: Mark, top: number | null) {
    const w = tip.offsetWidth, h = tip.offsetHeight, push = lay.below && by !== 'mouse';
    if (push) a.style.setProperty('--open', `${h + 8}px`); else a.style.removeProperty('--open');
    const R = root.getBoundingClientRect(), C = box(a), { x, y } = places(state(a).length, lay)[i];
    const px = C.x - R.left + x + (PITCH >> 1), py = C.top - R.top + y;
    const left = Math.round(Math.max(lay.left, Math.min(R.width - 12 - w, px - w / 2)));
    const d = lay.below && top !== null ? a.getBoundingClientRect().top - top : 0, over = C.bottom - d + 6 + h - innerHeight;
    let t = C.bottom - R.top + 6, up = !lay.below || !push && over > -12;
    if (up) t = py - TALL.l - 6 - h;
    if (up && R.top - d + t < 64) { t = py + 10; up = false; }
    const go = d + (push && top !== null ? Math.max(0, over + 60) : 0);
    if (go) scrollBy(0, go);
    tip.classList.toggle('dn', !up);
    tip.style.cssText = `left:${left}px;top:${Math.round(t)}px;--sx:${Math.round(px - left)}px;--sl:${up ? Math.round(py - TALL[s] - 2 - t - h) : 8}px`;
  }

  // ---------- 指、點、鍵盤 ----------
  let by: 'mouse' | 'touch' | 'keys' = 'mouse';            // 現在用的是滑鼠、手指還是鍵盤
  let at: [x: number, y: number] | null = null;            // 滑鼠停在哪裡; 用手指的時候是點在哪裡
  /** 是不是真的滑鼠: 用手指、鍵盤的時候畫面一捲動, Safari 會在原本的地方補一個滑鼠的事件, 那個不算, 移動了才算 */
  function mouse(e: PointerEvent) {
    if (e.pointerType !== 'mouse' || by === 'mouse') return e.pointerType === 'mouse';
    at ??= [e.clientX, e.clientY];
    return Math.abs(e.clientX - at[0]) >= 2 || Math.abs(e.clientY - at[1]) >= 2;
  }
  /** 畫面上的這一點是哪一首的第幾個。照每個座位自己那一格算, 不看連結的框: 排是彎的, 中間的腳會伸進下一首的框裡 */
  function hit(x: number, y: number): Hot | null {
    const { songs } = side;
    let lo = 0, hi = songs.length - 1;
    while (lo < hi) { const m = lo + hi + 1 >> 1; if (songs[m].getBoundingClientRect().top - 20 <= y) lo = m; else hi = m - 1; }
    for (const a of [songs[lo], songs[lo - 1]]) {
      if (!a) continue;
      const c = box(a), i = seatAt(x - c.x, y - c.top, state(a).length, lay);
      if (i >= 0) return { a, i };
    }
    return null;
  }
  const songAt = (e: Event) => e.target instanceof Element ? e.target.closest<Song>('.hl-a') : null;
  /** 手指比座位寬: 點在那一排旁邊或兩排中間, 算最近的那一個 */
  function beside(e: MouseEvent): Hot | null {
    const a = songAt(e);
    if (!a) return null;
    const c = box(a), rows = fold(state(a).length, lay.k), r = Math.min(rows.length - 1, Math.floor((e.clientY - c.top - UP + 50) / lay.fold));
    if (r < 0 || !lay.below && e.clientX < a.getBoundingClientRect().left + lay.left) return null;
    const f = rows[r], j = Math.floor((e.clientX - c.x - f.x) / PITCH);
    return { a, i: f.a + Math.max(0, Math.min(f.n - 1, j)) };
  }
  /** 滑鼠停在誰身上就浮出誰的那一句。上面蓋著別的東西 (選單、搜尋) 就不算 */
  function aim() {
    const q = at && root.contains(document.elementFromPoint(...at)) ? hit(...at) : null;
    if (q) show(q.a, q.i); else off();
  }
  for (const t of ['pointerenter', 'pointerdown', 'focusin']) root.addEventListener(t, () => load(), { once: true });      // 歌詞先載, 指到的時候才不用等
  root.addEventListener('pointerdown', e => { by = e.pointerType === 'mouse' ? 'mouse' : 'touch'; at = [e.clientX, e.clientY]; }, true);
  for (const t of ['pointerenter', 'pointermove'] as const) root.addEventListener(t, e => { if (mouse(e)) { by = 'mouse'; at = [e.clientX, e.clientY]; aim(); } });
  root.addEventListener('pointerleave', e => { if (mouse(e)) { at = null; off(); } });
  let rest = 0;
  addEventListener('scroll', () => {                       // 滑鼠沒動、畫面捲過去, 底下已經換人了: 停下來再認一次
    clearTimeout(rest);
    rest = window.setTimeout(() => { if (by === 'mouse') aim(); }, 80);
  }, { passive: true });
  addEventListener('pagehide', () => { at = null; });      // 從別頁回來的時候, 滑鼠不一定還在這裡
  document.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse' && !root.contains(e.target as Node)) off(); });
  root.addEventListener('click', e => {
    if (!e.clientX && !e.clientY) return;                  // 鍵盤按的, 照連結走
    const touch = by === 'touch', q = hit(e.clientX, e.clientY) ?? (touch ? beside(e) : null), a = songAt(e);
    if (!q) { if (touch && !a) off(); return; }            // 點歌名: 照連結走
    if (touch && !(cur?.a === q.a && cur.i === q.i)) {     // 觸控: 第一下浮出那一句, 同一個座位再點一下才進去
      e.preventDefault();
      show(q.a, q.i);
    } else if (a !== q.a) {
      e.preventDefault();
      if (e.metaKey || e.ctrlKey || e.shiftKey) open(q.a.href); else location.href = q.a.href;
    }
  });
  root.addEventListener('auxclick', e => {                 // 中鍵也一樣: 亮的是哪一首就開哪一首
    const q = e.button === 1 ? hit(e.clientX, e.clientY) : null;
    if (q && q.a !== songAt(e)) { e.preventDefault(); open(q.a.href); }
  });
  root.addEventListener('keydown', e => {                  // Tab 一首一首走; 停在一首上的時候, 左右鍵一句一句看, Esc 收起來
    if (e.key === 'Escape') return off();
    const a = songAt(e), d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!a || !d || e.altKey || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    by = 'keys';
    const n = state(a).length;
    show(a, cur?.a === a ? (cur.i + d + n) % n : d > 0 ? 0 : n - 1);
  });
  root.addEventListener('focusin', e => { if ((e.target as Element).matches(':focus-visible')) { off(); by = 'keys'; } });      // 用鍵盤走進來: 滑鼠停著的那一句收起來
  root.addEventListener('focusout', () => { if (by === 'keys') off(); });

  // ---------- 捲到附近才載圖、才畫; 換了版面就重畫 ----------
  const seen = new IntersectionObserver(es => {
    for (const { target: t, isIntersecting: yes } of es) {
      if (!t.matches('.hl-a')) { if (yes) { t.classList.add('near'); seen.unobserve(t); } }
      else if (yes) { near.add(t as Song); draw(t as Song); } else near.delete(t as Song);
    }
  }, { rootMargin: NEAR });
  for (const t of root.querySelectorAll('.hl-a, .hl-x, .hl-r')) seen.observe(t);
  let wide = root.clientWidth;
  new ResizeObserver(() => {
    if (root.clientWidth === wide) return;
    wide = root.clientWidth;
    off();
    const old = lay;
    lay = measure();
    if ((['k', 'fold', 'bend', 'half'] as const).some(k => old[k] !== lay[k])) near.forEach(draw);      // 不在附近的, 捲到的時候再畫
  }).observe(root);

  // ---------- 完整 Live 和留席互換 ----------
  const hero = $('[data-sh-hero]', document), desc = [...hero.querySelectorAll('.hl-desc > *')];
  let settle = () => {};
  /** 換到另一邊。網址已經是那一邊的了 */
  function turn(to: Side, fade = true) {
    if (to === side) return;
    off();
    settle();
    const from = side;
    side = to;
    to.el.hidden = false;
    lay = measure();
    for (const a of to.songs) { const r = a.getBoundingClientRect(); if (r.top < innerHeight && r.bottom > 0) draw(a); }      // 看得到的先畫, 不等捲動的那一個來通知
    settle = () => { from.el.hidden = true; from.el.classList.remove('out'); to.el.classList.remove('in'); settle = () => {}; };
    if (fade) {
      const mine = settle;
      from.el.classList.add('out');
      to.el.classList.add('in');
      Promise.allSettled([from.el, to.el].flatMap(el => el.getAnimations()).map(x => x.finished)).then(() => { if (settle === mine) settle(); });      // 減少動態: 沒有動畫可以等, 直接換好
    } else settle();
    from.tab.removeAttribute('aria-current');
    to.tab.setAttribute('aria-current', 'page');
    header(from, to);
    if (from.words) load();
    say.textContent = `${to.name}，${$('small', to.tab).textContent}`;
    (window as unknown as { ncaView?: () => void }).ncaView?.();      // 流量統計: 換邊算看了一頁
  }
  /** 頁首、分頁標題、正式網址跟著換。頁首捲上去之後縮在最上面那條的標題也是 */
  function header(from: Side, to: Side) {
    document.title = document.title.replace(from.name, to.name);
    hero.dataset.title = $('.sh-title', hero).textContent = to.name;
    $('.cmd', hero).textContent = to.tab.dataset.cmd!;
    desc.forEach((p, i) => p.classList.toggle('off', sides[i] !== to));
    const dock = document.querySelector('.sh-dock b'), canonical = document.querySelector<HTMLLinkElement>('link[rel=canonical]');
    if (dock) dock.textContent = to.name;
    if (canonical) canonical.href = new URL(to.tab.pathname, canonical.href).href;
  }
  for (const s of sides) {
    s.tab.addEventListener('click', e => {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;      // 開新分頁的照連結走
      e.preventDefault();
      if (s === side) return;
      history.pushState(null, '', s.tab.href);
      turn(s);
    });
    // 滑到、按到另一邊的按鈕, 前面幾首的圖先載: 換過去的時候座位已經在了
    for (const t of ['pointerenter', 'pointerdown', 'focus']) s.tab.addEventListener(t, () => {
      if (s !== side) for (const a of s.songs.slice(0, FIRST)) { people(a); const im = a.querySelector('img'); if (im) new Image().src = im.src; }
    }, { once: true });
  }
  const path = (p: string) => p.replace(/\/+$/, '');
  // 上一頁、下一頁: 網址先換好了, 座位當場換完, 瀏覽器才捲得回原本的位置。瀏覽器自己已經有過場的 (手機從邊緣滑) 不再淡一次
  addEventListener('popstate', e => {
    const to = sides.find(s => path(s.tab.pathname) === path(location.pathname));
    if (to) turn(to, !e.hasUAVisualTransition);
  });
}
