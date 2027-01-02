/* room-carry.js — 房間的東西帶出去、放回來 (首頁才有; 哪一頁帶哪一樣在 src/data/ground.json, RoomScene.astro 印成 #rm-carry)
 *
 * 帶出去: 燈暗下來, 只剩那件東西亮著, 換頁, 那一頁的地面升上來接它 (ground.js)。
 * 放回來: 東西飛回原來的地方, 燈再亮起來。點小窗回來、這次瀏覽還沒推過窗的, 小窗變成屋子外面那扇, 接著是原本的開場 (room.js)。
 * 房間圖上那一塊的複製品 (piece) 是拿現在這張房間圖裁出來的, 現在是什麼光就是什麼樣子。座標是 480×270 的單位。 */
(() => {
  if (window.__roomCarry) return;
  const root = document.documentElement, one = q => document.querySelector(q);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const EASE = 'cubic-bezier(.32,.06,.18,1)', SETTLE = 'cubic-bezier(.4,0,.4,1)';
  const wait = ms => new Promise(ok => setTimeout(ok, ms));
  const frame = () => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)));
  const picture = src => { const i = new Image(); i.src = src; return i.decode().then(() => i, () => i); };
  const store = (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) {} };
  const kept = k => { try { return sessionStorage.getItem(k) || ''; } catch (e) { return ''; } };
  const layer = (cls, [x, y, w, h], css = '') => { const e = document.createElement('div'); e.className = cls; e.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px;${css}`; return e; };
  const fade = (e, from, to, duration, delay, steps) => e.animate({ opacity: [from, to] }, { duration, delay, easing: `steps(${steps})`, fill: 'both' });
  const thingUrl = (n, fine) => `/img/ground/things/${n}${fine && matchMedia(carry().fine).matches ? '-25' : ''}.webp`;   // 帶走的圖有兩份 (ground.css), 遮罩和櫃子裡面只有一份
  const roomUrls = names => names.map(n => getComputedStyle(root).getPropertyValue('--rm-' + n).match(/url\(["']?(.*?)["']?\)/)?.[1]).filter(Boolean);

  let data = null;
  const carry = () => data ||= JSON.parse(one('#rm-carry').textContent);
  // 圖先換成字串: 換頁以後第一格就要畫得出來, 不能再等下載
  const art = {};
  const asData = name => art[name] ||= fetch(thingUrl(name, true)).then(r => r.blob()).then(b => new Promise((ok, no) => {
    const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = no; f.readAsDataURL(b);
  })).catch(() => { delete art[name]; return thingUrl(name, true); });

  /* ---------- 房間圖上的那一塊 ---------- */
  // 房間現在在畫面上的位置和倍率
  const view = () => { const r = one('.rm-stage').getBoundingClientRect(); return { x: r.left, y: r.top, s: r.width / 480 }; };
  const place = ({ x, y, s }, [a, b, w, h]) => [x + a * s, y + b * s, w * s, h * s];
  // 房間自己畫上去的那一層 (月曆的日期、海報、鬧鐘的數字)
  function inked(t) {
    const c = t.ink && one(t.ink[0] + '.on');
    if (!c?.width) return null;
    const o = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height });
    o.getContext('2d').drawImage(c, 0, 0);
    return o;
  }
  function piece(id, t, v) {
    const { s } = v, [x, y] = t.crop, at = `${-x * s}px ${-y * s}px/${480 * s}px ${270 * s}px no-repeat`, mask = t.plain ? '' : `url(${thingUrl(id + '-mask')}) 0 0/100% 100%`, win = t.sky && one('.rm-win.on');
    const hung = win ? `url(${win.toDataURL()}) ${(152 - x) * s}px ${(20 - y) * s}px/${176 * s}px ${104 * s}px no-repeat,` : '';   // 掛在窗外的風景
    const e = layer('cut', place(v, t.crop), `background:var(--rm-room) ${at}${t.sky ? `,${hung}${root.classList.contains('rm-hung') ? '' : `var(--rm-city) ${at},`}var(--rm-sky) ${at}` : ''};${mask && `-webkit-mask:${mask};mask:${mask}`}`), ink = inked(t);
    if (ink) { const [, a, b, w, h] = t.ink; ink.style.cssText = `position:absolute;left:${(a - x) * s}px;top:${(b - y) * s}px;width:${w * s}px;height:${h * s}px`; e.append(ink); }
    return e;
  }
  // 今天的日期、封面印到帶走的那張圖上 (放大四倍印, 房間那一層的一格是圖的半格)
  function printed(t, im) {
    const ink = inked(t);
    if (!ink || !im.naturalWidth) return null;
    const K = 4, c = Object.assign(document.createElement('canvas'), { width: im.naturalWidth * K, height: im.naturalHeight * K }), g = c.getContext('2d');
    const q = c.width / t.at[2], [, a, b, w, h] = t.ink;
    g.imageSmoothingEnabled = false; g.drawImage(im, 0, 0, c.width, c.height);
    g.imageSmoothingEnabled = ink.width > w * q;
    g.drawImage(ink, (a - t.at[0]) * q, (b - t.at[1]) * q, w * q, h * q);
    return c.toDataURL();
  }
  // 櫃子: 兩扇門繞著外側的鉸鏈打開, 後面看得到裡面。inside 墊在要帶走的東西後面, doors 蓋在前面
  function cabinet(id, t, v) {
    const [x, y] = t.crop, { s } = v;
    const inside = layer('cut', place(v, t.inside.at), `background:url(${thingUrl(t.inside.img)}) 0 0/100% 100%`), doors = layer('cut', place(v, t.crop), `perspective:${240 * s}px`);
    t.doors.forEach((crop, i) => { const e = piece(id, { crop, plain: true }, { x: -x * s, y: -y * s, s }); e.style.transformOrigin = i ? '100% 50%' : '0 50%'; doors.append(e); });
    return { inside, doors };
  }
  const swing = (doors, open, opts) => [...doors.children].forEach((e, i) => {
    const keys = [{ transform: 'none', filter: 'brightness(1)' }, { transform: `rotateY(${i ? 112 : -112}deg)`, filter: 'brightness(.62)' }];
    e.animate(open ? keys : keys.reverse(), { easing: 'steps(7)', fill: 'both', ...opts });
  });

  /* ---------- 帶出去 ---------- */
  // 換頁。按了停止、下一頁一直沒回: 八秒後把房間還回來
  let stuck = 0;
  const leave = href => { location.href = href; clearTimeout(stuck); stuck = setTimeout(restore, 8000); };
  const restore = () => { try { sessionStorage.removeItem('gd-hand'); } catch (e) {} done(); root.classList.remove('gd-take'); };
  addEventListener('pagehide', () => clearTimeout(stuck));
  // 要去的那一頁帶什麼。海報的網址是載入以後才換成今天那首歌, 所以點的時候才看
  function wanted(href) {
    const to = new URL(href, location.href).pathname.replace(/\/$/, ''), { pages, things } = carry();
    const page = pages[to in pages ? to : Object.keys(pages).find(k => k.endsWith('/*') && `${to}/`.startsWith(k.slice(0, -1)))];   // 跟 ground.mjs 的 groundOf 同一種找法
    return page && { to, id: page.id, img: page.img || page.id, t: things[page.id] };
  }
  async function take(link) {
    const go = () => leave(link.href);
    if (root.classList.contains('gd-take')) return;
    const w = wanted(link.href);
    if (!w) return go();
    root.classList.add('gd-take');
    const { id, t } = w, base = await Promise.race([asData(w.img).then(picture), wait(1500)]), print = base && printed(t, base);
    if (!base || t.printed && !print) { root.classList.remove('gd-take'); return go(); }   // 圖卡住不回、還沒畫好的: 不帶東西直接過去
    store('gd-via', w.to);
    if (print) store('gd-print:' + id, print);
    if (still) { root.classList.remove('gd-take'); return go(); }
    const held = print ? await picture(print) : base, v = view(), [x, y, width] = place(v, t.at), out = (t.out || 0) * v.s;
    const box = document.createElement('div'), dark = layer('dark', [0, 0, 0, 0], 'width:auto;height:auto'), cut = piece(id, t, v), cab = t.doors && cabinet(id, t, v);
    box.id = 'gd-hand';
    held.className = 'held'; held.alt = ''; held.style.cssText = `left:${x}px;top:${y}px;width:${width}px`;
    box.append(...[dark, cut, cab?.inside, held, cab?.doors].filter(Boolean));
    root.append(box);
    fade(dark, 0, 1, 420, 0, 7);
    // 抽屜、書、簿子先往外拉一截
    if (out) (cab ? [held] : [cut, held]).forEach(e => e.animate([{ transform: 'none' }, { transform: `translateY(${out}px)` }], { duration: 260, delay: cab ? 330 : 0, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'both' }));
    if (cab) { swing(cab.doors, true, { duration: 330, delay: 40 }); [cut, cab.inside, cab.doors].forEach(e => fade(e, 1, 0, 200, 500, 4)); }
    else fade(held, 0, 1, 200, out ? 120 : 240, 4);
    store('gd-hand', JSON.stringify({ to: w.to, id, rect: [x, y + out, width, width * held.naturalHeight / held.naturalWidth], src: held.src }));
    store('gd-pan', id + ' ' + one('.rm-pan').scrollLeft);
    addEventListener('pageswap', e => { if (!e.viewTransition) return; e.viewTransition.ready.catch(() => {}); e.viewTransition.skipTransition(); }, { once: true });
    setTimeout(go, cab ? 710 : 480);
  }

  /* ---------- 放回來 ---------- */
  const done = () => { one('#gd-hand')?.remove(); root.classList.remove('gd-back'); };
  const from = (hand, [x, y, w, h], tall) => `translate(${x - hand.rect[0]}px,${y - hand.rect[1]}px) scale(${w / hand.rect[2]}${tall ? ',' + h / hand.rect[3] : ''})`;
  async function back(hand) {
    const box = one('#gd-hand'), t = carry().things[hand.id];
    if (!t || !box) return done();
    if (hand.corner && root.classList.contains('rm-intro') && one('.rm-out-stage')) return outside(hand, box);
    await Promise.race([Promise.all([...roomUrls(t.sky ? ['room', 'city', 'sky'] : ['room']), ...(t.inside ? [thingUrl(t.inside.img)] : [])].map(picture)), wait(2500)]);
    if (t.ink) for (let i = 0; i < 20 && !one(t.ink[0] + '.on'); i++) await wait(50);
    // 直的畫面: 捲回出門時的地方, 那裡看不到這件東西的話就捲到它在正中間
    const pan = one('.rm-pan'), mid = (t.at[0] + t.at[2] / 2) * view().s, [was, left] = kept('gd-pan').split(' ');
    pan.scrollLeft = was === hand.id && !hand.corner && mid > +left && mid < +left + pan.clientWidth ? +left : mid - pan.clientWidth / 2;
    await frame();
    const v = view(), at = place(v, t.at), out = (t.out || 0) * v.s, [dark, held] = box.children, cut = piece(hand.id, t, v);
    const to = y => from(hand, [at[0], at[1] + y, at[2], at[3]], hand.corner);
    cut.style.opacity = 0; held.before(cut);
    if (t.doors) {   // 櫃子: 門開著等它, 放進去, 關門, 燈再亮起來
      const { inside, doors } = cabinet(hand.id, t, v);
      held.before(inside); held.after(doors);
      swing(doors, true, { duration: 1 });
      [cut, inside, doors].forEach(e => fade(e, 0, 1, 200, 200, 4));
      held.animate([{ transform: 'none', easing: EASE }, { transform: to(out), offset: .76, easing: SETTLE }, { transform: to(0) }], { duration: 820, fill: 'both' });
      setTimeout(() => swing(doors, false, { duration: 300 }), 800);
      fade(dark, 1, 0, 420, 820, 7);
      return setTimeout(done, 1280);
    }
    held.animate([{ transform: 'none' }, { transform: to(out) }], { duration: 620, easing: EASE, fill: 'both' });
    fade(dark, 1, 0, 460, 420, 7);
    fade(cut, 0, 1, 160, 520, 3);
    if (out) cut.animate([{ transform: `translateY(${out}px)` }, { transform: 'none' }], { duration: 240, delay: 700, easing: SETTLE, fill: 'both' });
    fade(held, 1, 0, 180, 620, 3);
    setTimeout(done, 960);
  }
  // 小窗落在屋子外面那扇窗上 (窗外的圖 480×400, 連窗台), 燈亮起來, 接著就是原本的開場。窗還在飛的時候按鍵和點都不算推窗
  const OUTSIDE = [160, 147, 164, 108];
  async function outside(hand, box) {
    const hold = e => { if (['Enter', ' ', 'Escape'].includes(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); } };
    addEventListener('keydown', hold, true);
    await Promise.race([Promise.all(roomUrls(['out', 'outsky', 'sash', 'frame']).map(picture)), wait(2500)]);
    await frame();
    const stage = one('.rm-out-stage'), r = stage.getBoundingClientRect(), v = { x: r.left, y: r.top, s: r.width / 480 }, at = place(v, OUTSIDE), [dark, held] = box.children;
    const cut = layer('cut', at, 'overflow:hidden;opacity:0'), copy = stage.cloneNode(true);
    copy.querySelectorAll('.rm-op').forEach(e => e.remove());
    copy.style.cssText = `--k:${v.s};translate:${-OUTSIDE[0] * v.s}px ${-OUTSIDE[1] * v.s}px`;
    cut.append(copy); held.before(cut);
    held.animate([{ transform: 'none' }, { transform: from(hand, at, true) }], { duration: 620, easing: EASE, fill: 'both' });
    fade(cut, 0, 1, 160, 520, 3); fade(held, 1, 0, 180, 620, 3); fade(dark, 1, 0, 460, 640, 7);
    setTimeout(() => { done(); removeEventListener('keydown', hold, true); }, 1120);
  }

  addEventListener('pageshow', e => { if (e.persisted) restore(); });   // 瀏覽器把整頁留著的上一頁
  window.__roomCarry = { take };
  const start = () => {
    if (root.classList.contains('gd-back') && window.__gdHeld) back(window.__gdHeld).catch(done);
    // 會帶出去的圖先備著, 點的時候不用等
    (window.requestIdleCallback || setTimeout)(() => { for (const p of Object.values(carry().pages)) if (p) asData(p.img || p.id); });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
