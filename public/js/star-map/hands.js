/* hands.js — 滑鼠、手指、滾輪。拖著轉頭、點星、點小物、兩指或滾輪拉近退遠。 */
/** 滾輪退到底再往後這麼多就退一層: 滑鼠滾一格剛好一層, 觸控板一次滑動也只退一層 */
const PUSH = .12;

/** @param {HTMLElement} stage @param {any} sky @param {{ touch(): void, open(i: number): void, gather(k: number): void, back(): void, point(i: number): void }} on */
export function makeHands(stage, sky, on) {
  const { cam } = sky, fingers = new Map();
  let grip = null, moved = 0, spread = 0, push = 0, lastWheel = 0, locked = false;
  const place = e => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const point = i => { if (i !== sky.hover) { sky.hover = i; on.point(i); } };

  function zoom(k, touch) {
    if (sky.inScope) { push = Math.max(0, push + 1 - k); if (push > PUSH) step(); return; }
    const want = cam.zoomTo * k;
    sky.zoomTo(Math.min(Math.max(want, 1), sky.gathered ? 1.7 : 2.6), touch ? .03 : .12);
    if (want < 1) { push += 1 - want; if (push > PUSH) step(); } else push = 0;
  }
  function step() { push = 0; if (!locked) { locked = true; on.back(); } }

  function tap(x, y, r) {
    if (sky.inScope) {
      if (Math.hypot(x - cam.W / 2, y - cam.H / 2) > cam.radius) return on.back();
      const i = sky.lens === 1 ? sky.starAt(x, y, r) : -1;
      if (i >= 0 && i !== sky.scoped) on.open(i);
      return;
    }
    const k = sky.songAt(x, y);
    if (sky.busy()) { if (k >= 0 && k !== sky.song) on.gather(k); else sky.hurry(); return; }   // 還在聚或散: 點別首就轉過去, 點別的地方就快點收完
    const i = sky.starAt(x, y, r * .8);
    if (i >= 0) { point(-1); on.open(i); } else if (k >= 0 && k !== sky.hero) on.gather(k);
  }

  stage.addEventListener('pointerdown', e => {
    locked = false; push = 0;
    if (e.button || !sky.down() || e.target.closest('button, a, input, ul')) return;
    if (sky.lying < 1) { sky.hurry(); return; }
    on.touch();
    const [x, y] = place(e);
    fingers.set(e.pointerId, [x, y]); stage.setPointerCapture(e.pointerId); moved = 0;
    if (fingers.size === 1) { grip = { x, y }; sky.hold(x, y); }
    else { grip = null; sky.release(-1e9); const [a, b] = [...fingers.values()]; spread = Math.hypot(a[0] - b[0], a[1] - b[1]); }
  });
  stage.addEventListener('pointermove', e => {
    const [x, y] = place(e);
    if (!fingers.has(e.pointerId)) {
      if (e.pointerType !== 'mouse' || sky.lying < .9 || sky.inScope || e.target.closest('button, a, input, ul')) return;
      const i = sky.busy() ? -1 : sky.starAt(x, y, 18);
      point(i); sky.litSong = i < 0 ? sky.songAt(x, y) : sky.art < .5 ? -1 : sky.lines[i].song;
      stage.classList.toggle('hot', i >= 0 || sky.litSong >= 0 && sky.litSong !== sky.hero);
      return;
    }
    fingers.set(e.pointerId, [x, y]);
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      zoom(d / spread, true); spread = d; moved = 99;
    } else if (grip) {
      moved = Math.max(moved, Math.hypot(x - grip.x, y - grip.y));
      if (moved >= 5 && sky.pull(x, y, performance.now())) { point(-1); stage.classList.add('grab'); }
    }
  });
  const up = e => {
    if (!fingers.delete(e.pointerId) || !grip) return;
    const { x, y } = grip;
    stage.classList.remove('grab'); grip = null; sky.release(performance.now());
    if (moved < 5 && e.type === 'pointerup') tap(x, y, e.pointerType === 'mouse' ? 18 : 24);
  };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  stage.addEventListener('pointerleave', () => { point(-1); sky.litSong = -1; });

  // 躺著的時候滾輪是拉近、退遠, 退到底就退一層; 站起來以後滾輪又是捲頁面
  addEventListener('wheel', e => {
    if (e.ctrlKey || e.target.closest?.('ul')) return;
    const t = performance.now(), going = t - lastWheel < 260;
    if (locked && going) { lastWheel = t; e.preventDefault(); return; }
    if (!sky.down() || scrollY > 4 || !stage.contains(e.target)) return;
    e.preventDefault();
    if (!going) { locked = false; push = 0; }
    lastWheel = t;
    if (locked) return;
    if (sky.lying < 1) { if (e.deltaY > 0) step(); else sky.hurry(); return; }
    on.touch();
    zoom(Math.exp(-Math.min(Math.max(e.deltaY * (e.deltaMode === 1 ? 30 : 1), -120), 120) * .0016));
  }, { passive: false });
}
