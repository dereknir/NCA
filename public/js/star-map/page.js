/* page.js — 歌詞星圖: 躺在天衛五的地上看星空, 一顆星是一句歌詞。 */
import { readData } from './data.js';
import { makeGL } from './gl.js';
import { makeSky } from './sky.js';
import { makeGround } from './earth.js';
import { makeHands } from './hands.js';
import { makeFind, makeIndex } from './find.js';
import { makeTower } from './tower.js';
import { clamp, smooth } from './math.js';

const root = document.documentElement, $ = (/** @type {string} */ q) => /** @type {any} */ (document.querySelector(q)), main = $('#star-main');
const data = readData(JSON.parse($('#page-data').textContent)), { songs, lines } = data;
const PICTURES = { milky: '/img/star-map/milky-way.webp', figures: '/img/star-map/figures.webp', stars: '/img/star-map/stars.webp' };
const songUrl = s => `/translations/${s.id}`;

const canvas = $('#sky');
let gl = null;
try { gl = await makeGL(canvas, lines.length, PICTURES); } catch (e) { console.warn(e); }
if (gl) run(gl); else { root.classList.add('no-gl'); (await import('./plain.js')).makePlain(main, data, songUrl, makeIndex); }

function run(gl) {
  const stage = $('#stage'), names = $('#names'), tip = $('#tip'), cap = $('#cap'), capLine = $('#cap-line'), capJa = $('#cap-ja'), capZh = $('#cap-zh'), capSong = $('#cap-song'), bed = $('#bed'), cursor = $('#cursor'), live = $('#sky-live');
  const NOTE = -2, note = capJa.textContent;   // 開場先說一次這是什麼
  const memory = { has: k => { try { return sessionStorage.getItem(k); } catch { return '1'; } }, set: k => { try { sessionStorage.setItem(k, '1'); } catch {} } };
  const quiet = matchMedia('(prefers-reduced-motion: reduce)');
  const byKey = new Map(lines.map((l, i) => [l.key, i])), pinned = () => byKey.get(location.hash.slice(1)) ?? -1;
  // 開場停在這一句, 聚成它的歌
  const START = Math.max(0, lines.findIndex(l => l.ja === '光って飛び散って壊れていく')), first = pinned();
  const ground = makeGround(main);
  const sky = makeSky({ gl, data, start: START, still: quiet.matches, first: !memory.has('sky-turned'), ground });
  quiet.addEventListener('change', () => { sky.still = quiet.matches; });
  const say = text => { live.textContent = text; }, told = i => [lines[i].ja, lines[i].zh, songs[lines[i].song].title].filter(Boolean).join('。');

  // ---------- 三格開關 ----------
  // 地面、星空、星座。望遠鏡不算一格: 亮著的還是進去之前的那一格
  const GROUND = 0, SKY = 1, FIGURES = 2, cells = [...bed.querySelectorAll('button')];
  let level = GROUND;
  function light(n) { level = n; cells.forEach((e, i) => { e.setAttribute('aria-pressed', String(i === n)); }); }

  // ---------- 做一件事 ----------
  let heard = -1;   // 報讀唸到哪一首
  let script = null;   // 正在自己演的: 開場, 或從地面直接到星座
  const act = {
    lie(quick) { letters(); sky.lieDown(quick); light(SKY); dress(); if (scrollY) scrollTo({ top: 0, behavior: sky.still || quick ? 'instant' : 'smooth' }); },
    stand() { script = null; find.close(); if (level === FIGURES && !sky.gathered) sky.scatter(); sky.standUp(); light(GROUND); dress(); },
    /** 退一層 */
    back() {
      script = null;
      if (sky.inScope) sky.leave(); else if (level === FIGURES) act.scatter(); else if (level === SKY) act.stand();
    },
    scatter() { script = null; hint(-1); sky.hover = -1; if (sky.inScope) sky.leave(); sky.scatter(); light(SKY); dress(); },
    /** i 是指名要哪一句, 沒有就用最亮的 */
    gather(k, i = -1) { script = null; if (!sky.down()) act.lie(); if (i >= 0) sky.focus = i; form(k); heard = k; hint(-1); say(i < 0 ? songs[k].title : told(i)); },
    /** 選一句: 金色換過去, 底下換成它 */
    pick(i) { script = null; sky.focus = i; hint(-1); say(told(i)); },
    scope(i) { script = null; hint(-1); if (!sky.down()) act.lie(true); if (!sky.scope(i)) return; if (!sky.gathered && !sky.still) light(SKY); say(told(i)); },   // 還沒聚起來就湊近看: 不聚了
    /** 滾輪、兩指: 進一層 (1) 或退一層 (-1)。滑鼠指著哪一句, 就往那一句去 */
    step(way) {
      if (way < 0) return act.back();
      if (sky.inScope) return;
      const i = sky.hover;
      if (level === GROUND) act.lie();
      else if (level === SKY) { const at = i >= 0 ? i : sky.focus; act.gather(lines[at].song, i); }
      else act.scope(i >= 0 && lines[i].song === sky.song ? i : sky.focus);
    },
    /** 按了開關的那一格 */
    go(n) {
      script = null;
      if (n === level) { if (sky.inScope) act.back(); else sky.hurry(); }
      else if (n === GROUND) act.stand();
      else if (n === SKY) { if (level === GROUND) act.lie(); else act.scatter(); }
      else if (level === SKY) act.gather(lines[sky.focus].song);
      else play(soon());
    },
  };
  function form(k) { memory.set('sky-turned'); sky.gather(k); light(FIGURES); }
  function play(run) { script = { run, note: false, pace: 1 }; run.next(); }
  /** 從地面直接到星座: 躺下、聚起來都用快的, 再放慢一點, 合計兩秒半 */
  function* soon() { script.pace = .65; act.lie(); sky.hurry(); while (sky.lying < 1) yield; form(lines[sky.focus].song); sky.hurry(); while (sky.formed < 1) yield; }
  /** 開場途中碰一下: 還沒躺好的是想快點看, 收快、照樣到星座; 躺好了就停在星空 */
  function touched() { if (script && sky.down() && sky.lying < 1) { if (script.pace === 1) play(soon()); } else script = null; }
  function dress() { const down = sky.down(); root.classList.toggle('lying', down); if (!down) hint(-1); }

  // ---------- 字 ----------
  let lettered = false;
  /** 歌詞的字躺下的時候才抓; 到了才寫字, 不會先閃一下別的字 */
  const letters = () => { Promise.race([Promise.all(['SKY-JA', 'SKY-ZH'].map(f => document.fonts.load(`12px ${f}`))), new Promise(done => setTimeout(done, 3000))]).then(() => { lettered = true; }, () => { lettered = true; }); };
  const label = (e, i) => { const a = document.createElement('b'), b = document.createElement('span'); a.lang = b.lang = 'ja'; a.textContent = lines[i].ja; b.textContent = songs[lines[i].song].title; e.replaceChildren(a, b); };
  const put = (e, x, y) => { e.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`; };
  let hinted = -1;
  function hint(i) { tip.hidden = i < 0; if (i >= 0 && i !== hinted) label(tip, i); hinted = i; }

  const tags = songs.map(s => {
    const a = Object.assign(document.createElement('a'), { className: 'st-name', href: songUrl(s), textContent: s.title, tabIndex: -1 });
    a.lang = 'ja'; a.draggable = false;
    // 聚好的那首, 名字連到它的歌詞; 別首是換過去
    a.addEventListener('click', e => { if (e.ctrlKey || e.metaKey || e.shiftKey || s.k === sky.hero && sky.formed === 1) return; e.preventDefault(); act.gather(s.k); });
    a.addEventListener('pointerenter', () => { sky.litSong = s.k; }); a.addEventListener('pointerleave', () => { sky.litSong = -1; });
    names.append(a);
    return { a, half: 0, shown: null, alpha: -1, main: null };
  });
  const measure = t => { t.a.style.display = ''; const w = t.a.offsetWidth / 2; t.a.style.display = t.shown ? '' : 'none'; return w; };
  function nameTags() {
    const strength = sky.veil * (1 - smooth(0, .25, sky.lens)), on = lettered && strength > .2 && !sky.bare, { cam } = sky;
    names.hidden = !on;
    if (!on) { if (lettered) for (const s of songs) s.named = false; return; }
    songs.forEach((s, k) => {
      // 小物歪著的時候, 名字還是在它的正下面
      const t = tags[k], up = sky.facing(s.frame.u), [cx, cy, z] = cam.project(s.dir), [ux, uy] = cam.project(s.dir.map((d, r) => d + .02 * up[r])), l = Math.hypot(ux - cx, uy - cy) || 1;
      const x = cx, y = cy + (s.h * Math.abs(uy - cy) + s.w * Math.abs(ux - cx) + 10 * l) / .02 / 408;
      t.half ||= measure(t);
      const alpha = Math.round(4 * strength * smooth(.55, 1, s.show)) / 4, shown = alpha > 0 && s.dir[2] > .1 && z > .1 && x > t.half + 4 && x < cam.W - t.half - 4 && y > 20 && y < cam.H - 20 && s.hide < .3 && !sky.corners.some(c => Math.abs(x - c[0]) < c[2] + t.half + 8 && Math.abs(y - c[1]) < c[3] + 14);
      s.named = alpha > .4 && shown;
      if (t.shown !== shown) { t.shown = shown; t.a.style.display = shown ? '' : 'none'; }
      if (!shown) return;
      const lead = k === sky.hero && sky.formed === 1;
      if (t.main !== lead) { t.main = lead; t.a.classList.toggle('on', lead); t.a.tabIndex = lead ? 0 : -1; t.half = measure(t); }
      put(t.a, x - t.half, y - 12);
      if (t.alpha !== alpha) { t.alpha = alpha; t.a.style.opacity = String(alpha); }
    });
  }

  let said = null, box = null;
  function caption() {
    const { cam } = sky, want = script?.note ? NOTE : sky.focus, on = lettered && want !== -1 && !sky.rising && sky.lying > .75 && sky.lens < .1 && !find.active;
    cap.classList.toggle('on', on); cap.classList.toggle('named', sky.art > .55);
    if (on && said !== want) {
      said = want; box = null; cap.classList.toggle('note', want === NOTE); capLine.disabled = want === NOTE;
      if (want === NOTE) { capJa.lang = 'zh-Hant'; capJa.textContent = note; capZh.textContent = capSong.textContent = ''; }
      else { if (spot < 0) cursor.setAttribute('aria-label', told(want)); capJa.lang = 'ja'; capJa.textContent = lines[want].ja; capZh.textContent = lines[want].zh; capSong.textContent = songs[lines[want].song].title; }
    }
    if (on && !box) { const w = Math.max(capJa.offsetWidth, capZh.offsetWidth, capSong.offsetWidth); box = [cam.W / 2, cap.offsetTop + cap.offsetHeight / 2, w / 2 + 6, cap.offsetHeight / 2 + 2]; }
    sky.quiet = on ? box : scope?.room();
  }
  function text() {
    nameTags(); scope?.follow(); caption();
    const { cam } = sky, i = sky.hover;
    if (i >= 0 && !tip.hidden) { const w = tip.offsetWidth, x = sky.X[i] + 16; put(tip, x + w > cam.W - 8 ? x - 32 - w : x, clamp(sky.Y[i] - 14, 8, cam.H - 60)); }
    if (document.activeElement === cursor && spot >= 0) put(cursor, sky.X[spot] - 12, sky.Y[spot] - 12);
    cursor.classList.toggle('on', spot >= 0 && sky.seen[spot] > .3 && !sky.inScope);
  }

  // ---------- 望遠鏡 ----------
  let scope = null, sent = false;   // 望遠鏡裡的字: 湊近的路上才載, 到的時候已經在了
  function fetchScope() { sent = true; import('./scope.js').then(m => { scope = m.makeScope($('#scope'), sky, i => act.scope(i), k => act.gather(k)); }, () => { sent = false; }); }
  function reading() {
    const ready = lettered && sky.inScope && sky.lens === 1 && !sky.hopping(), i = sky.scoped;
    if (!scope) { if (sky.inScope && !sent) fetchScope(); return; }
    if (!ready || sky.roam && sky.middle !== i) { if (scope.laid >= 0) scope.hide(); return; }
    if (scope.laid !== i) { scope.lay(i); if (sky.roam) say(told(i)); }
  }

  // ---------- 網址 ----------
  // 看著哪一句, 網址就帶那一句。從天空進去算一步, 按上一頁回到天空; 在望遠鏡裡換句子不算
  let pushed = !!history.state?.star, returning = false;
  function address() {
    if (returning) return;
    const want = sky.inScope ? `#${lines[sky.scoped].key}` : '';
    if (location.hash === want) return;
    if (want && !location.hash) { history.pushState({ star: 1 }, '', want); pushed = true; }
    else if (want) history.replaceState(history.state, '', want);
    else if (pushed) { pushed = false; returning = true; history.back(); }
    else history.replaceState(null, '', location.pathname + location.search);
  }
  addEventListener('popstate', () => {
    if (returning) { returning = false; return; }
    const i = pinned(); pushed = i >= 0 && !!history.state?.star;
    if (i >= 0) { if (i !== sky.scoped || !sky.inScope) act.scope(i); } else if (sky.inScope) act.back();
  });

  // ---------- 搜尋 ----------
  const find = makeFind($('#find'), data, {
    show(set) { sky.wanted = set; },
    open() { script = null; if (!sky.down()) act.lie(); sky.hurry(); if (sky.inScope) act.back(); },
    line: i => act.scope(i), song: k => act.gather(k),
  });

  // ---------- 滑鼠、鍵盤 ----------
  makeHands(stage, sky, { touch() { touched(); find.close(); }, rise: () => act.lie(), step: way => { find.close(); act.step(way); }, pick: i => act.pick(i), open: i => act.scope(i), gather: (k, i) => act.gather(k, i), back: () => act.back(), point: i => { hint(i === sky.focus ? -1 : i); } });   // 選到的那一句已經寫在底下, 旁邊不用再寫一次
  cells.forEach((e, n) => e.addEventListener('click', () => act.go(n)));
  capSong.addEventListener('click', () => { if (sky.focus >= 0) act.gather(lines[sky.focus].song); });

  // Tab 走到天空只有一站, 進去以後方向鍵在星和星之間走
  let spot = -1;
  const stand = i => { spot = i; cursor.setAttribute('aria-label', told(i)); if (sky.inScope) return; sky.hover = i; if (level === FIGURES && lines[i].song !== sky.song) return act.gather(lines[i].song, i); sky.focus = i; hint(-1); sky.lookAt(i); };   // 走到別首的星: 那一首轉到中間
  cursor.addEventListener('focus', () => { script = null; if (!sky.down()) act.lie(); stand(sky.inScope ? sky.scoped : sky.focus); });
  cursor.addEventListener('blur', () => { spot = -1; sky.hover = -1; hint(-1); });
  // capLine 給滑鼠和手指; 鍵盤和報讀只走 cursor, 同一句不唸兩次
  cursor.onclick = capLine.onclick = () => { const i = spot < 0 ? sky.focus : spot; if (i >= 0 && !sky.inScope) act.scope(i); };
  cursor.addEventListener('keydown', e => {
    const way = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!way || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    if (sky.lying < 1 || !sky.inScope && sky.busy()) return void sky.hurry();
    const here = sky.inScope ? sky.scoped : spot, next = sky.walk(here, ...way);
    if (next < 0) return;
    if (sky.inScope) { if (sky.lens === 1) { act.scope(next); stand(next); } } else { stand(next); say(told(next)); }
  });
  addEventListener('keydown', e => {
    if (e.defaultPrevented || ground.busy || $('dialog[open]')) return;   // 說明開著: 按鍵都是它的
    if (e.key === 'Escape') { if (sky.down()) { e.preventDefault(); act.back(); } return; }
    if (['Tab', 'Shift', 'Control', 'Alt', 'Meta', '/', '?'].includes(e.key) || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, dialog, .sh-cli, footer')) return;
    if (e.key.startsWith('Arrow') && sky.down()) { cursor.focus({ preventScroll: true }); cursor.dispatchEvent(new KeyboardEvent('keydown', { key: e.key, cancelable: true })); return e.preventDefault(); }   // 躺著就能直接按, 不用先 Tab 到天空
    if (sky.down()) touched();
    if (sky.busy() || sky.lying > 0 && sky.lying < 1) sky.hurry();   // 不想等: 任何一鍵都收快, 開場也不再往下演
  });

  // 選單會等船起飛才出現; 躺著的時候看不到船, 不用等
  document.addEventListener('universe:open', e => { if (ground.gone && e.detail) e.detail.delay = 0; });

  // ---------- 視窗 ----------
  const size = () => {
    if (stage.clientWidth === sky.cam.W && stage.clientHeight === sky.cam.H && ratio === devicePixelRatio) return;
    // 拖到另一種倍率的螢幕: 大小可能沒變, 瀏覽器不一定送 resize
    if (ratio !== devicePixelRatio) matchMedia(`(resolution:${ratio = devicePixelRatio}dppx)`).onchange = size;
    sky.resize(stage.clientWidth, stage.clientHeight); ground.remeasure(); box = null; tags.forEach(t => { t.half = 0; }); scope?.hide(); corners(); const mine = ++sized; ground.shape().then(s => { if (mine === sized) sky.land = s; });
  };
  let ratio = 0, sized = 0, small = false;
  /** 標題和四個角的按鈕在哪裡: 後面的星星、銀河和小物要退開 */
  function corners() {
    const o = stage.getBoundingClientRect(), dp = devicePixelRatio || 1, boxOf = e => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2 - o.left, r.top + r.height / 2 - o.top, r.width / 2, r.height / 2]; };
    // 小塔: 大的一格跟天上一樣大, 小的一格 1px。用哪一種只寫在樣式裡, 這裡量了照它。從整數的點開始畫
    bed.style.setProperty('--cell', `${sky.cam.cell}px`); bed.style.translate = ''; const r = bed.getBoundingClientRect(); small = r.width < 50; bed.style.translate = `${Math.round(r.left * dp) / dp - r.left}px ${Math.round(r.top * dp) / dp - r.top}px`;
    sky.corners = [...document.querySelectorAll('.sh-corner > a'), $('#find button'), bed].map(boxOf).filter(r => r[2]);
    sky.title = [...document.querySelectorAll('.sh-prompt, .sh-title')].map(e => { const words = document.createRange(); words.selectNodeContents(e); return boxOf(words); });
  }
  addEventListener('resize', size);

  // ---------- 開場 ----------
  // 每次都停在星座。第一次來演完整的, 之後兩三秒; 有進場動畫的 (從房間、開船) 等落地才躺下。途中碰一下見 touched()。網址帶著一句的直接打開那一句
  function* opening(whole, wait) {
    const pause = function* (s) { for (let t = 0; t < s;) t += yield; };
    if (wait) for (let calm = 0; calm < .3;) { const dt = yield; calm = ground.busy ? 0 : calm + dt; }
    if (whole) yield* pause(1.3);
    if (scrollY > 4 || find.active) return;
    if (!whole) return yield* soon();
    act.lie();
    script.note = true;
    while (sky.lying < 1) yield;
    yield* pause(3); script.note = false;
    yield* pause(4.1);
    form(lines[START].song);
  }
  size();
  const arriving = root.matches('.gd-carry, .gd-fly, .gd-show'), known = memory.has('sky-seen');
  memory.set('sky-seen');
  if (first >= 0) { act.lie(true); sky.scopeNow(first); say(told(first)); }
  else if (sky.still) { act.lie(true); sky.finish(lines[START].song); light(FIGURES); }
  else play(opening(!known, !known || arriving));
  dress(); document.fonts.ready.then(corners);

  // ---------- 每一格畫面 ----------
  let fixed = false, last = 0, raf = 0, visible = true, lost = false, frames = 0, spent = 0, slow = 0;
  const awake = () => visible && !lost && !document.hidden && !root.matches('.universe-on, .gd-leave');
  const wake = () => { if (awake()) { if (!raf) { last = 0; frames = spent = 0; raf = requestAnimationFrame(tick); } } else { cancelAnimationFrame(raf); raf = 0; } };
  let tower = null; makeTower(bed, songs).then(t => { tower = t; }, () => bed.classList.add('bare')).then(() => requestAnimationFrame(() => bed.classList.add('on')));   // 塔畫好了, 字才跟著出現
  function frame(dt) {
    if (script?.run.next(dt).done) script = null;
    const pin = sky.lying > 0 && !scrollY; if (pin !== fixed) root.classList.toggle('sky-pin', fixed = pin);
    sky.step(dt * (script?.pace ?? 1)); sky.paint(dt); climb(dt); reading(); text(); address();
    if (sky.formed === 1 && sky.song !== heard) { if (heard >= 0) say(songs[sky.song].title); heard = sky.song; }   // 推到別首面前, 或從望遠鏡出來停在別首
  }
  /** 小塔跟著走: 人在哪一層, 罩子裡是哪一首, 金色的是哪一句 */
  function climb(dt) { const i = sky.inScope ? sky.scoped : sky.focus; tower?.step(dt, { level, song: lines[i].song, line: i - songs[lines[i].song].ids[0], small, still: sky.still }); }
  function tick(t) {
    const real = last ? (t - last) / 1000 : 0, dt = clamp(real, 0, .05);
    last = t; raf = requestAnimationFrame(tick); frame(dt);
    // 跟不上的電腦自動少畫: 連續兩秒每秒不到 45 格, 先減暗星和尾巴, 再把望遠鏡的格子放大
    frames++; spent += real;
    if (spent >= 1) { slow = frames / spent < 45 ? slow + 1 : 0; frames = spent = 0; if (slow > 1 && sky.thrift < 2) { sky.thrift++; slow = 0; } }
  }
  document.addEventListener('visibilitychange', wake);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; wake(); }).observe(stage);
  new MutationObserver(wake).observe(root, { attributes: true, attributeFilter: ['class'] });
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; wake(); });
  canvas.addEventListener('webglcontextrestored', async () => { sky.revive(await makeGL(canvas, lines.length, PICTURES)); lost = false; wake(); });
  frame(0); root.classList.add('sky-on'); wake();
}
