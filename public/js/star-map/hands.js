/* hands.js — 滑鼠、手指、滾輪。推著天走、點星、點小物、兩指或滾輪拉近退遠。點一下是選, 再點一下才湊近。 */
/** 滾輪退到底再往後這麼多就退一層: 滑鼠滾一格剛好一層, 觸控板一次滑動也只退一層 */
const PUSH = .12;
/** 從這些東西上面按下去不算在碰天空。歌詞和小物的名字不在裡面: 從字上面也拖得動天空 */
const SOLID = 'button:not(#cap-line), a:not(.st-name), input, ul';

/** @param {HTMLElement} stage @param {any} sky @param {{ touch(): void, rise(): void, pick(i: number): void, open(i: number): void, gather(k: number, i?: number): void, back(): void, point(i: number): void }} on */
export function makeHands(stage, sky, on) {
  const { cam } = sky, fingers = new Map();
  let grip = null, picked = 0, moved = 0, dragged = false, spread = 0, push = 0, lastWheel = 0, locked = false;
  const place = e => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const point = i => { if (i !== sky.hover) { sky.hover = i; on.point(i); } };

  function zoom(k, touch) {
    if (sky.inScope) { push = Math.max(0, push + 1 - k); if (push > PUSH) step(); return; }
    const want = cam.zoomTo * k;
    sky.zoomTo(Math.min(Math.max(want, 1), sky.gathered ? 1.7 : 2.6), touch ? .03 : .12);
    if (want < 1) { push += 1 - want; if (push > PUSH) step(); } else push = 0;
  }
  function step() { push = 0; if (!locked) { locked = true; on.back(); } }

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

  stage.addEventListener('pointerdown', e => {
    locked = dragged = false; push = 0;
    if (e.button || !sky.down() || e.target.closest(SOLID)) return;
    on.touch();
    if (sky.lying < 1) { sky.hurry(); return; }
    const [x, y] = place(e), word = e.target.closest('button, a');
    fingers.set(e.pointerId, [x, y]); moved = 0;
    if (!word) stage.setPointerCapture(e.pointerId);   // 按在字上的, 真的拖了才接手, 不然連結自己的點擊會不見
    if (fingers.size === 1) { grip = { x, y, word }; sky.hold(x, y); if (!word && !stage.classList.contains('hot')) stage.classList.add('held'); }
    else { grip = null; sky.release(-1e9); const [a, b] = [...fingers.values()]; spread = Math.hypot(a[0] - b[0], a[1] - b[1]); }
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
      const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      zoom(d / spread, true); spread = d; moved = 99;
    } else if (grip) {
      moved = Math.max(moved, Math.hypot(x - grip.x, y - grip.y));
      if (moved >= 5 && sky.pull(x, y, performance.now())) { point(-1); stage.classList.add('held'); if (!dragged) { dragged = true; stage.setPointerCapture(e.pointerId); } }
    }
  });
  const up = e => {
    if (!fingers.delete(e.pointerId) || !grip) return;
    const { x, y, word } = grip;
    stage.classList.remove('held'); grip = null; sky.release(performance.now()); setTimeout(() => { dragged = false; });
    if (moved < 5 && !word && e.type === 'pointerup') tap(x, y, e.pointerType === 'mouse');
  };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  stage.addEventListener('pointerleave', () => { point(-1); sky.litSong = -1; });

  // 躺著的時候滾輪是拉近、退遠, 退到底就退一層; 站起來以後滾輪又是捲頁面
  addEventListener('wheel', e => {
    if (e.ctrlKey || e.target.closest?.('ul')) return;
    const t = performance.now(), going = t - lastWheel < 260;
    if (locked && going) { lastWheel = t; e.preventDefault(); return; }
    if (!sky.down() && e.deltaY < 0 && !scrollY && stage.contains(e.target)) {   // 站著、頁面已經在最上面還往上滾: 躺下。捲回最上面的那一下不算
      e.preventDefault(); lastWheel = t; if (!going) { locked = true; on.rise(); } return;
    }
    if (!sky.down()) lastWheel = t;
    if (!sky.down() || scrollY > 4 || !stage.contains(e.target)) return;
    e.preventDefault();
    if (!going) { locked = false; push = 0; }
    lastWheel = t;
    if (locked) return;
    on.touch();
    if (sky.lying < 1) { if (e.deltaY > 0) step(); else sky.hurry(); return; }
    zoom(Math.exp(-Math.min(Math.max(e.deltaY * (e.deltaMode === 1 ? 30 : 1), -120), 120) * .0016));
  }, { passive: false });
}
