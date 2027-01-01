/* hands.js — 滑鼠、手指、滾輪。推著天走、點星、點小物; 滾輪、兩指換層。點一下是選, 再點一下才湊近。 */
/** 滾輪滾了這麼多才算一次 (滑鼠一格是 100 上下); 兩指張開、收攏到這個比例才算 */
const ROLL = 40, SPREAD = 1.25;
/** 從這些東西上面按下去不算在碰天空。歌詞和小物的名字不在裡面: 從字上面也拖得動天空 */
const SOLID = 'button:not(#cap-line), a:not(.st-name), input, ul';

/** @param {HTMLElement} stage @param {any} sky @param {{ touch(): void, rise(): void, step(way: number): void, pick(i: number): void, open(i: number): void, gather(k: number, i?: number): void, back(): void, point(i: number): void }} on */
export function makeHands(stage, sky, on) {
  const { cam } = sky, fingers = new Map();
  let grip = null, picked = 0, moved = 0, dragged = false, spread = 0, parted = false, way = 0, rolled = 0, spent = false, last = 0, ctrl = false;
  const place = e => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const point = i => { if (i !== sky.hover) { sky.hover = i; on.point(i); } };

  /** 畫面正在往哪邊走: 1 往裡 (躺下、聚、湊近), -1 往外, 0 是停著 */
  const moving = () => sky.lying > 0 && sky.lying < 1 ? (sky.down() ? 1 : -1) : sky.lens > 0 && sky.lens < 1 ? (sky.inScope ? 1 : -1) : sky.busy() ? (sky.gathered ? 1 : -1) : 0;
  /** 進一層或退一層。還在往那邊走就等走完, 才不會一口氣過兩層; 反方向的隨時可以回頭 */
  function step(way) { if (moving() !== way) on.step(way); }

  /** 手指著哪一顆。選到的那顆畫得比較大, 差不多近的時候算它, 第二下才不會點到隔壁 */
  function aimed(x, y, mouse) {
    const r = mouse ? 18 : 20, i = sky.starAt(x, y, r), f = sky.inScope ? sky.scoped : sky.focus, far = j => Math.hypot(sky.X[j] - x, sky.Y[j] - y);
    return f >= 0 && sky.seen[f] >= .5 && far(f) < r && (i < 0 || far(f) < far(i) + Math.min(6, Math.hypot(sky.X[f] - sky.X[i], sky.Y[f] - sky.Y[i]) / 2)) ? f : i;
  }
  /** 換歌的路上, 新的那一首已經看得清楚: 它的星先選得到, 不用等旁邊的都排好 */
  const ready = i => !sky.busy() || sky.gathered && i >= 0 && sky.lines[i].song === sky.song && sky.songs[sky.song].show > .9;
  /** 手指著哪一句 (i)、哪一首的小物 (k)。亮的小物上沒有剛好指著星, 就是最近的那一句 */
  function under(x, y, mouse) {
    const i = aimed(x, y, mouse), k = !sky.gathered || sky.art < .5 ? sky.songAt(x, y) : i >= 0 ? sky.lines[i].song : sky.songAt(x, y);
    return { i: i < 0 && k >= 0 && k === sky.song && sky.gathered ? sky.lineAt(x, y) : i, k };
  }
  function tap(x, y, mouse) {
    if (sky.inScope) {
      if (Math.hypot(x - cam.W / 2, y - cam.H / 2) > cam.radius) return on.back();
      const i = sky.lens === 1 ? aimed(x, y, mouse) : -1;
      if (i >= 0 && i !== sky.scoped) on.open(i);
      return;
    }
    const { i, k } = under(x, y, mouse), t = performance.now(), again = t - picked < 400;
    if (k >= 0 && k !== sky.song) { picked = t; on.gather(k, i >= 0 && sky.hover === i ? i : -1); }   // 暗的小物: 轉到中間。滑鼠旁邊寫著哪一句, 轉過去就是哪一句
    else if (k >= 0 && again) return;   // 習慣按兩下的: 只算選了它
    else if (!ready(i)) sky.hurry();   // 還在聚或散: 快點收完
    else if (i < 0) return;
    else if (k >= 0 || i === sky.focus) on.open(i);   // 亮的小物: 按在哪裡都湊近最近的那一句
    else on.pick(i);
  }

  const between = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  function part(e) { fingers.set(e.pointerId, place(e)); if (fingers.size === 2) { spread = between(); parted = false; } }
  stage.addEventListener('pointerdown', e => {
    dragged = false;
    if (e.button || e.target.closest(SOLID)) return;
    if (!sky.down()) { if (e.pointerType === 'touch') part(e); return; }
    on.touch();
    if (sky.lying < 1) { sky.hurry(); return; }
    const [x, y] = place(e), word = e.target.closest('button, a');
    part(e); moved = 0;
    if (!word) stage.setPointerCapture(e.pointerId);   // 按在字上的, 真的拖了才接手, 不然連結自己的點擊會不見
    if (fingers.size === 1) { grip = { x, y, word }; sky.hold(x, y); if (!word && !stage.classList.contains('hot')) stage.classList.add('held'); }
    else { grip = null; sky.release(-1e9); }
  });
  // 站著的時候點一下天空就躺下。從字上面拖完放手, 不算點了那個字
  stage.addEventListener('click', e => { if (!sky.down() && !e.target.closest('button, a, input, ul')) { on.rise(); return; } if (dragged) { dragged = false; e.preventDefault(); e.stopPropagation(); } }, true);
  stage.addEventListener('pointermove', e => {
    const [x, y] = place(e);
    if (!fingers.has(e.pointerId)) {
      if (e.pointerType !== 'mouse' || sky.lying < .9 || e.target.closest('button, a, input, ul')) return;
      if (sky.inScope) { const i = sky.lens === 1 ? aimed(x, y, true) : -1; stage.classList.toggle('hot', i >= 0 && i !== sky.scoped && Math.hypot(x - cam.W / 2, y - cam.H / 2) <= cam.radius); return; }
      const at = under(x, y, true), i = ready(at.i) ? at.i : -1;
      point(i); sky.litSong = at.k;
      stage.classList.toggle('hot', i >= 0 || at.k >= 0);
      return;
    }
    if (e.pointerType === 'mouse' && !e.buttons) return up(e);   // 在畫面外面放開的
    fingers.set(e.pointerId, [x, y]);
    if (fingers.size === 2) {
      const k = between() / spread; moved = 99;
      if (parted) return;
      if (k > SPREAD || k < 1 / SPREAD) { parted = true; sky.zoomTo(1, .3); step(k > 1 ? 1 : -1); }
      else if (sky.lying === 1) sky.zoomTo(Math.max(Math.sqrt(k), 1), .03);   // 還沒到的時候跟著手指大一點
    } else if (grip) {
      moved = Math.max(moved, Math.hypot(x - grip.x, y - grip.y));
      if (moved >= 5 && sky.pull(x, y, performance.now())) { point(-1); stage.classList.add('held'); if (!dragged) { dragged = true; stage.setPointerCapture(e.pointerId); } }
    }
  });
  const up = e => {
    if (!fingers.delete(e.pointerId)) return;
    if (spread && !parted) sky.zoomTo(1, .3);
    spread = 0; if (!grip) return;
    const { x, y, word } = grip;
    stage.classList.remove('held'); grip = null; sky.release(performance.now()); setTimeout(() => { dragged = false; });
    if (moved < 5 && !word && e.type === 'pointerup') tap(x, y, e.pointerType === 'mouse');
  };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  stage.addEventListener('pointerleave', () => { point(-1); sky.litSong = -1; });

  // 滾輪: 往上進一層, 往下退一層; 站著往下是捲頁面。一次手勢只走一層, 後面帶出來的慣性不算。
  // 隔多久算新的一次, 看天空的時鐘 (一格最多走 .05 秒): 畫得慢的電腦兩下滾輪中間隔得久, 看真的時間會多走一層
  for (const t of ['keydown', 'keyup']) addEventListener(t, e => { ctrl = e.ctrlKey; });
  addEventListener('wheel', e => {
    if (e.ctrlKey && ctrl || e.target.closest?.('ul') || !e.deltaY) return;   // 按著 Ctrl 滾是瀏覽器的縮放。沒按卻有 ctrlKey 的是觸控板的兩指
    const t = sky.clock, d = -e.deltaY * (e.deltaMode === 1 ? 30 : 1) * (e.ctrlKey ? 8 : 1);
    if (t - last > .26 || Math.sign(d) !== way) { way = Math.sign(d); rolled = 0; spent = false; }
    last = t;
    if (!stage.contains(e.target)) return;
    if (!sky.down() && (way < 0 ? !spent && !sky.lying : scrollY > 0)) { if (way > 0) spent = true; return; }   // 捲回最上面的那一下不算
    if (sky.down() && scrollY > 4) return;
    e.preventDefault();
    rolled += Math.abs(d); if (spent || rolled < ROLL) return;
    spent = true; if (sky.down() || way > 0) step(way);
  }, { passive: false });
}
