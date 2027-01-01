/* ground.js — 地面會動的部分 (停好的樣子在 HTML 和 /css/ground.css 裡, 哪一頁站著什麼在 src/data/ground.json)
 *
 * 從房間帶東西來: 東西留在畫面上原來的地方, 地面從底下升上來接住它; 會打開的 (主機、索引簿) 接上去以後打開。
 * 開船來的: 場景先亮, 船從天上降下來; 宇宙選單打開就起飛, 關掉再降回來。火和揚起來的土只到地面為止。
 * 左上的窗 (回房間): 帶東西來的, 那樣東西飛回房間原來的地方; 其他的地面沉下去, 小窗飛去變成房間的窗。沒有地面的頁也用得到, site-shell.js 在碰到那扇窗的時候才載這支。
 * 換頁的時候手上那樣東西怎麼交過去 (sessionStorage 的 gd-hand、gd-via、gd-land) 寫在 src/lib/ground.mjs。
 * 位置的單位是「格」(--gd-c)。不要動畫的人直接看到停好的樣子。 */
(() => {
  if (window.__ground) return;
  const root = document.documentElement, one = q => document.querySelector(q);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const EASE = 'cubic-bezier(.32,.06,.18,1)';
  const wait = ms => new Promise(ok => setTimeout(ok, ms));
  const frame = () => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)));
  const picture = src => { const i = new Image(); i.src = src; return i.decode().then(() => i, () => i); };
  const inUrl = css => css?.match(/url\(["']?(.*?)["']?\)/)?.[1];
  const store = (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) {} };
  const within = (ms, job) => Promise.race([job, wait(ms).then(() => { throw new Error('late'); })]);   // 網路卡住的不一直等
  const add = (parent, cls, css = '') => { const e = document.createElement('i'); e.className = cls; e.style.cssText = css; parent.append(e); return e; };

  /* ---------- 這一頁有什麼 ---------- */
  let at = null;   // 沒有地面的頁是 null
  function look() {
    if (!root.matches('.gd, .gd-hall')) return null;
    const room = root.classList.contains('gd-by-room'), mine = room ? '.gd-if-room' : '.gd-if-ship';
    return { ...JSON.parse(root.dataset.gdMotion || '{}'), room, id: root.dataset.gdThing, hall: root.classList.contains('gd-hall'),
      thing: room ? one('.gd-thing') : null, ship: room ? null : one('.gd-ship'), shade: one('.gd-shade' + mine), land: one('.gd-land'), sky: one('.gd-sky'),
      far: one('.gd-far'), air: one('.gd-air'), prop: room ? one('.gd-prop') : null, mast: one('.gd-mast'), machine: root.classList.contains('gd-gacha') ? one('#machine') : null };
  }
  const cell = () => parseFloat(getComputedStyle(at.land || root).getPropertyValue('--gd-c')) || 4;
  const all = (...list) => list.flat().filter(Boolean);
  // 跟著地面一起升降的: 天色、遠方的地形、座子 (不在地面裡面的)、扭蛋機、雷達和它的桅杆
  const risers = () => all(at.land, at.far, at.air, at.land?.contains(at.prop) ? null : at.prop, at.machine,
    at.mast && getComputedStyle(at.mast).display !== 'none' ? [at.mast, one('.lr')] : null);
  // 沉在地平線後面的星球: 地面不在的時候要看得到整顆
  const cuts = () => all([...at.sky?.children || []]).filter(e => +e.style.getPropertyValue('--cut'));
  // 剪的那條線跟著地平線走: 地面比天空多沉了 more px 的時候剪在哪 (負的是地面還沒蓋到, 整顆都看得到)
  const horizon = (e, more) => `inset(0px 0px ${getComputedStyle(e).clipPath.match(/-?[\d.]+(?=px)/g)?.[2] - more}px)`;
  // 地面要沉多深才剛好出畫面
  const depth = () => {
    const u = cell(), top = at.machine ? at.machine.getBoundingClientRect().top : at.land.getBoundingClientRect().top + (at.top - 1) * u;
    return Math.max(40 * u, innerHeight - top);
  };
  // 落地的地方要在畫面裡 (手機橫放的星圖, 地面在第一個畫面的下面): 先捲過去
  const reveal = () => {
    const low = (at.thing || at.ship).getBoundingClientRect().bottom + 3 * cell() - innerHeight;
    if (low > 0) scrollTo({ top: scrollY + low, behavior: 'instant' });
  };

  // 地面上看得到的圖都到了, 而且量好、畫好了 (星圖要等星星, 扭蛋要等機台), 才開始動; 最多等 limit
  async function settled(limit, more = []) {
    const seen = document.querySelectorAll('.gd-air, .gd-sky, .gd-body, .gd-land, .gd-prop, .gd-thing, .gd-fit, .gd-hull');
    const urls = [...new Set([...seen].filter(e => e.offsetParent).map(e => inUrl(getComputedStyle(e).backgroundImage)))].filter(Boolean);
    let late = false;   // 時間到了就不再看 (圖抓不到的時候, 機台一直是空的)
    const measured = async () => { while (!late && root.matches('.gd-wait, .gd-measure')) await wait(30); };
    const painted = async m => { while (!late && m && !m.getContext('2d').getImageData(m.width >> 1, m.height >> 1, 1, 1).data[3]) await wait(50); };
    await Promise.race([Promise.all([...urls.map(picture), ...more, document.fonts?.ready, measured(), painted(at.machine).catch(() => {})]), wait(limit)]);
    late = true;
    await frame();
  }

  /* ---------- 到了以後自己會動的 (主機拆開、索引簿翻開) ----------
     一格一格排好的圖 (q.n 格, 分 q.rows 列): act 從帶在路上的樣子變成停好的樣子, idle 停好以後一直重播。圖到了才換下 HTML 裡那張停好的樣子。
     data-open: shut 還沒打開、turning 正在打開 (或收回去)、alive 停好了 */
  const strip = (q, cls) => add(at.thing, 'gd-strip ' + cls,
    `left:calc(${q.x}*var(--gd-c));bottom:calc(${q.y}*var(--gd-c));width:calc(${q.w}*var(--gd-c));height:calc(${q.h}*var(--gd-c));--n:${q.n / (q.rows || 1)};--r:${q.rows || 1};--img:url(/img/ground/things/${q.img}.webp);--img-25:url(/img/ground/things/${q.img}-25.webp)`);
  const play = (e, q, back, opts) => {
    const rows = q.rows || 1, easing = `steps(${q.n / rows},jump-none)`, keys = [];
    for (let r = 0; r < rows; r++) { const y = `${rows > 1 ? r / (rows - 1) * 100 : 0}%`; keys.push({ offset: r / rows, easing, backgroundPosition: `0% ${y}` }, { offset: (r + 1) / rows, backgroundPosition: `100% ${y}` }); }
    return e.animate(keys, { direction: back ? 'reverse' : 'normal', fill: 'both', ...opts });
  };
  const shown = (e, name = 'background-image') => inUrl(getComputedStyle(e).getPropertyValue(name));   // 兩份圖裡現在用的那一份
  let turn = null, idles = [], turns = 0;   // turns: 每次打開、收回換一個號碼, 做到一半又有新的, 前一次的收尾就不算
  function prepare() {
    const { act } = at;
    at.thing.querySelectorAll('.gd-strip').forEach(e => e.remove());
    turn = strip(act, 'gd-turn');
    idles = act.idle.map(q => play(strip(q, 'gd-idle'), q, false, { duration: q.ms, iterations: Infinity }));
    return Promise.all([shown(at.thing, '--near'), ...[...at.thing.querySelectorAll('.gd-strip')].map(e => shown(e))].map(picture));
  }
  const alive = () => { idles.forEach(a => { a.currentTime = 0; }); at.thing.dataset.open = 'alive'; };
  async function open(back, ms) {
    const mine = ++turns, half = at.thing.dataset.open === 'turning' && turn.getAnimations()[0], part = half ? half.currentTime / half.effect.getTiming().duration : 1;
    at.thing.dataset.open = 'turning';
    turn.getAnimations().forEach(a => a.cancel());
    const now = play(turn, at.act, back, { duration: ms });
    if (back) now.currentTime = ms * (1 - part);   // 還沒全開就要收: 從開到的那一格收回去
    await now.finished.catch(() => {});
    if (mine !== turns) return;
    if (back) at.thing.dataset.open = 'shut'; else alive();
  }

  /* ---------- 揚起來的土 ---------- */
  function dust() {
    const u = cell(), box = at.thing.parentElement, p = box.getBoundingClientRect(), r = at.thing.getBoundingClientRect(), left = r.left - p.left, top = r.top - p.top;
    if (!at.dust?.length) return;
    const grain = (x, y, color, keys, opts) => {
      const e = add(box, 'gd-dust', `left:${x}px;top:${y}px;width:${u}px;height:${u}px;background:${color}`);
      e.animate(keys, opts).onfinish = () => e.remove();
    };
    if (at.join === 'wall') {   // 嵌進牆裡: 牆頂的土抖下來幾粒
      for (let i = 0; i < 9; i++) {
        const far = 12 + i * 5 % 9;
        grain(left + i * 37 % 100 / 100 * r.width, top - 5 * u, at.dust[i % 3],
          [{ transform: 'none', opacity: 1 }, { transform: `translateY(${(far - 4) * u}px)`, opacity: 1, offset: .7 }, { transform: `translateY(${far * u}px)`, opacity: 0 }],
          { duration: 380 + i * 5 % 4 * 60, delay: i * 14, easing: 'cubic-bezier(.5,0,1,.8)', fill: 'backwards' });
      }
      return;
    }
    [-1, -1, -1, 1, 1, 1].forEach((dir, i) => {   // 放到地上: 往兩邊散掉
      const k = i % 3, x = dir < 0 ? left : left + (at.foot ? at.foot * u : r.width);
      grain(x, top + r.height - u * (1 + k * .5), at.dust[i % 2],
        [{ transform: 'none', opacity: 1 }, { transform: `translate(${dir * (4 + k * 4) * u}px,${-(1 + k) * u}px)`, opacity: .8, offset: .5 }, { transform: `translate(${dir * (6 + k * 6) * u}px,${u}px)`, opacity: 0 }],
        { duration: 460 + i * 40, easing: 'steps(7)' });
    });
  }

  /* ---------- 從房間過來 ---------- */
  async function arrive(hand) {
    const show = () => { if (root.classList.contains('gd-leave')) return; root.classList.remove('gd-carry'); root.classList.add('gd-show'); setTimeout(() => root.classList.remove('gd-show'), 420); };
    const box = one('#gd-hand'), { thing, act } = at;
    if (!thing || !hand || hand.id !== at.id) { box?.remove(); return show(); }
    await settled(2500, act ? [prepare()] : []);
    if (!root.matches('.gd-carry:not(.gd-leave)')) return;   // 等圖的時候已經走了又回來 (瀏覽器把整頁留著), 或是正要回房間
    if (!at.hall) reveal();
    const T = 940, move = { duration: T, easing: EASE, fill: 'backwards' }, r = thing.getBoundingClientRect(), u = cell(), y = at.land ? depth() : 0;
    // 會打開的先是闔著的; 站在那裡是另一個樣子的 (照那裡的光), 路上慢慢換過去。
    // 兩種都先墊手上那張圖: 底下那張這時候才換上, 還沒畫出來的那幾格是空的
    let near = null;
    if (act) thing.dataset.open = 'shut';
    if (shown(thing, '--near')) { near = add(thing, 'gd-near'); near.style.backgroundImage = `url(${hand.src})`; }
    thing.classList.add('gd-aloft');
    thing.animate([{ transform: `translate(${hand.rect[0] - r.left}px,${hand.rect[1] - r.top}px) scale(${hand.rect[2] / r.width},${hand.rect[3] / r.height})` }, { transform: 'none' }], move)   // 手上那張跟站好的那張, 高可能差一格
      .onfinish = () => { thing.classList.remove('gd-aloft'); near?.remove(); if (act && !root.classList.contains('gd-leave')) open(false, act.ms); };
    if (!act) near?.animate({ opacity: [1, 1, 0, 0], offset: [0, .55, .8, 1] }, { duration: T, easing: 'steps(12)' });
    if (at.land) for (const e of risers()) e.animate([{ transform: `translateY(${y}px)` }, { transform: 'none' }], move);
    at.sky?.animate([{ transform: `translateY(${34 * u}px)`, opacity: 0 }, { opacity: 1, offset: .4 }, { transform: 'none', opacity: 1 }], move);
    for (const e of cuts()) e.animate([{ clipPath: horizon(e, y - 34 * u) }, { clipPath: horizon(e, 0) }], move);
    for (const e of all([...document.querySelectorAll('.sh-hero-bg > canvas, .gd-scene canvas')], at.air)) e.animate({ opacity: [0, getComputedStyle(e).opacity] }, { duration: 500, easing: 'steps(5)', fill: 'backwards' });
    box.remove();
    setTimeout(() => { if (!root.classList.contains('gd-leave')) dust(); }, T - 160);
    setTimeout(show, at.hall ? 260 : 700);
  }

  /* ---------- 船 ---------- */
  let burn = 0;   // 每次起飛、降落換一個號碼: 上一次的收尾晚到了就不算
  function engine() {   // 火和地上的光: 第一次飛才放進去。火另外一層跟著船走, 但是只到地面為止
    const { ship } = at;
    if (!ship.querySelector('.gd-jet')) { const hull = ship.firstElementChild, jet = add(ship, 'gd-jet'); add(add(jet, 'gd-ride'), 'gd-fire'); hull.before(add(ship, 'gd-glow'), jet); }
    return { hull: ship.querySelector('.gd-hull'), ride: ship.querySelector('.gd-ride'), glow: ship.querySelector('.gd-glow') };
  }
  // 影子: 標題區是跟地面一樣大的一層, 扭蛋那頁畫在船的 ::before
  const shade = (keys, opts) => at.shade ? at.shade.animate(keys, opts) : at.ship.animate(keys, { ...opts, pseudoElement: '::before' });
  function calm() {
    burn++;
    at.ship.classList.remove('gd-burn', 'gd-off');
    at.ship.querySelectorAll('.gd-blow').forEach(e => e.remove());
    for (const a of all(at.ship.getAnimations({ subtree: true }), at.shade?.getAnimations())) if (!(a instanceof CSSAnimation)) a.cancel();
  }
  const away = () => -Math.max(60 * cell(), at.ship.getBoundingClientRect().bottom + 22 * cell());   // 飛到畫面外面要多高
  // 吹起來的土貼著地面往兩邊散 (沒有空氣, 不會捲成一團); 遠遠的小船吹得近
  function blow(n, start) {
    const { ship } = at, u = cell(), w = ship.offsetWidth, h = ship.offsetHeight, small = ship.classList.contains('gd-small'), reach = small ? 15 : 44;
    if (!at.dust?.length) return;
    for (let i = 0; i < n; i++) {
      const dir = i % 2 ? 1 : -1, long = (i * 3 % 4 + 2) * (small ? .5 : 1), far = reach * (.55 + i * 7 % 10 / 22), up = i * 5 % 3;
      const e = add(ship, 'gd-blow', `left:${w / 2 + dir * (3 + i * 5 % 5) * u - (dir < 0 ? long * u : 0)}px;top:${h - (1 + i % 2) * u}px;width:${Math.max(1, long) * u}px;height:${u}px;background:${at.dust[i % 3]}`);
      e.animate([{ transform: 'none', opacity: 0 }, { transform: 'none', opacity: 1, offset: .04 },
        { transform: `translate(${dir * far * .7 * u}px,${-up * .5 * u}px)`, opacity: .9, offset: .45 }, { transform: `translate(${dir * far * u}px,${-up * u}px)`, opacity: 0 }],
      { duration: 420 + i % 5 * 45, delay: start + i * 22, easing: 'steps(10)', fill: 'both' }).onfinish = () => e.remove();
    }
  }
  function land(T = 1050, delay = 100) {
    const { hull, ride, glow } = engine(), { ship } = at, u = cell();
    calm();
    const mine = burn, y = away(), keys = [{ transform: `translateY(${y}px)` }, { transform: 'none' }], move = { duration: T, delay, easing: 'cubic-bezier(.2,.6,.36,1)', fill: 'backwards' };
    ship.classList.add('gd-burn');
    glow.animate({ opacity: [0, 0, 1, 1] }, { duration: T, delay, easing: 'steps(8)', fill: 'backwards' });
    shade({ opacity: [0, 0, 1], offset: [0, .55, 1] }, { duration: T, delay, easing: 'steps(12)', fill: 'backwards' });
    blow(14, delay + T * .58);
    ride.animate(keys, move);
    hull.animate(keys, move).onfinish = () => {   // 腳著地, 沉一格再站直
      if (mine !== burn) return;
      ship.classList.remove('gd-burn');
      hull.animate([{ transform: 'none' }, { transform: `translateY(${u}px)` }, { transform: 'none' }], { duration: 240, easing: 'steps(2)' });
    };
  }
  function lift() {
    const { hull, ride, glow } = engine(), { ship } = at;
    calm();
    const mine = burn, keys = [{ transform: 'none' }, { transform: `translateY(${away()}px)` }], move = { duration: 540, delay: 50, easing: 'cubic-bezier(.5,0,.8,.45)', fill: 'both' };
    ship.classList.add('gd-burn');
    blow(12, 0);
    glow.animate({ opacity: [1, 0] }, { duration: 340, delay: 100, easing: 'steps(5)', fill: 'both' });
    shade({ opacity: [1, 0] }, { duration: 260, delay: 90, easing: 'steps(4)', fill: 'both' });
    ride.animate(keys, move);
    hull.animate(keys, move).onfinish = () => { if (mine === burn) ship.classList.add('gd-off'); };
  }
  // 開船來的: 場景先亮起來, 圖都到了船再下來, 內容不等它
  async function flyIn() {
    setTimeout(() => root.classList.remove('gd-fly', 'gd-down'), 1700);
    const mine = burn;
    engine();
    await settled(1500, [...at.ship.querySelectorAll('.gd-fire, .gd-glow')].map(e => picture(shown(e))));
    if (!root.classList.contains('gd-fly') || mine !== burn) return;   // 等圖的時候選單開過了: 船跟著選單起降
    reveal();
    root.classList.add('gd-down');
    land();
  }
  // 宇宙選單: 船先離地, 選單晚一點出現。從房間帶來的東西是整片地面往下沉, 在 ground.css
  document.addEventListener('universe:open', e => { if (!at?.ship || still) return; lift(); if (e.detail) e.detail.delay = 300; });
  document.addEventListener('universe:close', () => { if (at?.ship && !still) { root.classList.toggle('gd-down', root.classList.contains('gd-fly')); land(620, 60); } });

  /* ---------- 回房間 ---------- */
  function sink(list) {
    if (!at) return;
    // 從現在的位置開始沉: 剛過來、剛關掉選單的時候, 地面可能還在升。先停下來才量得到要沉多深
    const from = new Map(all(list, at.sky, cuts()).map(e => { const { transform, clipPath } = getComputedStyle(e); e.getAnimations().forEach(a => a.cancel()); return [e, { transform, clipPath }]; }));
    const move = { duration: 440, easing: 'cubic-bezier(.6,0,.9,.6)', fill: 'both' }, low = 30 * cell(), y = at.land && list.length ? depth() : 0;   // 選單開著的時候 list 是空的, 地面不動
    if (y) for (const e of list) e.animate([{ transform: from.get(e).transform }, { transform: `translateY(${y}px)` }], move);
    at.sky?.animate([{ transform: from.get(at.sky).transform }, { transform: `translateY(${new DOMMatrix(getComputedStyle(at.sky).transform).f + low}px)` }], move);
    for (const e of cuts()) e.animate([{ clipPath: from.get(e).clipPath }, { clipPath: horizon(e, y - low) }], move);
  }
  // 手上拿著的 (held) 蓋在最上面, 後面的燈暗下來; 地面沉到底就換頁, 房間接著演 (room-carry.js)
  function homeward(hand, held) {
    const box = document.createElement('div'), [left, top, width] = hand.rect;
    box.id = 'gd-hand';
    add(box, 'dark').animate({ opacity: [0, 1] }, { duration: 270, delay: 150, easing: 'steps(5)', fill: 'both' });
    held.forEach(i => { i.className = 'held'; i.alt = ''; i.style.cssText = `left:${left}px;top:${top}px;width:${width}px`; box.append(i); });
    root.append(box);
    root.classList.add('gd-leave');
    store('gd-hand', JSON.stringify({ to: '/', ...hand }));
    addEventListener('pageswap', e => { if (!e.viewTransition) return; e.viewTransition.ready.catch(() => {}); e.viewTransition.skipTransition(); }, { once: true });
    setTimeout(leave, 440);
  }
  // 換頁。按了停止、下一頁一直沒回: 八秒後把這一頁還回來
  let stuck = 0;
  const leave = () => { location.href = '/'; clearTimeout(stuck); stuck = setTimeout(restore, 8000); };
  addEventListener('pagehide', () => clearTimeout(stuck));
  const asData = async src => {
    if (src.startsWith('data:')) return src;
    const blob = await (await fetch(src)).blob();
    return new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = no; f.readAsDataURL(blob); });
  };
  // 帶回去的那張圖 (字串, 下一頁第一格就要有), 和站在這裡的樣子 (跟帶在路上的不一樣才有)。先備著, 按窗的時候不用等
  const wares = () => {
    const here = shown(at.thing), near = shown(at.thing, '--near');
    return Promise.all([asData(near || here).then(picture), near && here ? picture(here) : null]);
  };
  // 鬧鐘: 把現在的時間印上去再拿走
  const stamped = (im, digits) => {
    const c = Object.assign(document.createElement('canvas'), { width: im.naturalWidth, height: im.naturalHeight }), g = c.getContext('2d'), k = c.width / 54;   // 一格切成幾個點
    g.imageSmoothingEnabled = false; g.drawImage(im, 0, 0); g.drawImage(digits, 2 * k, 6 * k, 50 * k, 16 * k);
    return picture(c.toDataURL());
  };
  // 帶來的東西飛回房間。還在飛過來的, 從飛到的那裡折回去
  async function takeBack() {
    store('rm-intro', '1');   // 本來就是從房間出來的, 回去不用再推一次窗
    if (one('#gd-hand')) { store('gd-hand', JSON.stringify({ ...window.__gdHeld, to: '/' })); return leave(); }   // 地面還沒升上來, 東西還在手上: 直接拿回去
    const { thing, act } = at, digits = thing.querySelector('.gd-digits');
    let [take, lit] = await within(1500, at.wares ||= wares());
    if (digits) [take, lit] = await Promise.all([take, lit].map(im => stamped(im, digits)));
    if (act && turn && thing.dataset.open !== 'shut') await open(true, Math.min(640, act.ms * .46));   // 先收回原來的樣子, 再飛回去
    if (!root.classList.contains('gd-leave')) return;
    const r = thing.getBoundingClientRect(), near = thing.querySelector('.gd-near'), worn = near ? +getComputedStyle(near).opacity : 0;   // worn: 路上的樣子還看得到多少
    thing.classList.add('gd-aloft');
    sink(risers());
    homeward({ id: at.id, rect: [r.left, r.top, r.width, r.height], src: take.src }, all(lit, take));
    thing.style.visibility = 'hidden';
    if (lit) { take.animate({ opacity: [worn, 1] }, { duration: 260, easing: 'steps(5)', fill: 'both' }); setTimeout(() => lit.remove(), 300); }
  }
  // 帶來的東西看不看得到: 選單沒開, 至少一半在畫面裡
  function inSight() {
    if (!at?.thing || root.classList.contains('universe-on')) return false;
    if (one('#gd-hand')) return true;
    const r = at.thing.getBoundingClientRect(), w = Math.min(r.right, innerWidth) - Math.max(r.left, 0), h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
    return w > 0 && h > 0 && w * h >= r.width * r.height / 2;
  }
  // 按左上的窗: 東西看得到就只有它飛回去, 不然是小窗飛。這次瀏覽還沒推過窗的, 小窗變成屋子外面那扇, 照樣推開 (room-carry.js)
  async function byWindow(link) {
    if (root.classList.contains('gd-leave')) return;
    root.classList.add('gd-leave');
    if (inSight()) return takeBack();
    const icon = link.firstElementChild, im = await within(1500, picture(getComputedStyle(icon).backgroundImage.slice(5, -2))), c = Object.assign(document.createElement('canvas'), { width: 18, height: 11 });
    c.getContext('2d').drawImage(im, 18, 0, 18, 11, 0, 0, 18, 11);   // 第二格是開著一點的
    const held = await picture(c.toDataURL()), r = icon.getBoundingClientRect();
    if (!root.classList.contains('gd-leave')) return;
    if (!root.classList.contains('universe-on')) sink(at ? all(at.thing, risers(), at.ship) : []);
    homeward({ id: 'window', corner: true, rect: [r.left, r.top, r.width, r.height], src: held.src }, [held]);
    icon.style.visibility = 'hidden';
  }

  /* ---------- 開始, 和把頁面還回去 (瀏覽器把整頁留著的上一頁、換不過去的時候) ---------- */
  function start() {
    at = look();
    turn = null; idles = [];
    if (!at) return;
    if (root.classList.contains('gd-carry')) arrive(window.__gdHeld);
    else if (at.ship && root.classList.contains('gd-fly')) flyIn();
    else if (at.act && at.room && !still) { const now = at; prepare().then(() => { if (at === now && !at.thing.dataset.open) alive(); }); }
    if (at.room && at.thing && !still) { const now = at; (window.requestIdleCallback || setTimeout)(() => { if (at === now) (now.wares ||= wares()).catch(() => { now.wares = null; }); }); }
  }
  function restore() {
    try { sessionStorage.removeItem('gd-hand'); } catch (e) {}
    one('#gd-hand')?.remove();
    root.classList.remove('gd-carry', 'gd-show', 'gd-fly', 'gd-down', 'gd-leave');
    const icon = one('.sh-corner-home i');
    if (icon) icon.style.visibility = '';
    if (!at) return;
    if (at.ship) calm();
    for (const el of all(at.thing, risers(), at.sky, cuts(), at.ship)) el.getAnimations().forEach(a => a.cancel());
    if (at.thing) { at.thing.style.visibility = ''; at.thing.classList.remove('gd-aloft'); at.thing.querySelector('.gd-near')?.remove(); if (turn) { turns++; alive(); } }
  }
  addEventListener('pageshow', e => { if (e.persisted) restore(); });
  window.__ground = { byWindow: link => byWindow(link).catch(leave) };
  let body = null;
  const first = () => { body = document.body; start(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', first, { once: true }); else first();
  document.addEventListener('astro:page-load', () => { if (body && body !== document.body) first(); });   // 翻譯頁圈內換頁: 不重新載入, 只換掉 <body>
})();
