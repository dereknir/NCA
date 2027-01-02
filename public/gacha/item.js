// 小物的 360 度轉盤和說明 (出處、連結): 扭蛋 (/gacha/) 和收納房間 (/gacha/room/) 共用
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const N = 48, S = 128, RADIUS = 40;          // 轉盤: 48 格、每格 128px; 拖的距離換算角度用的半徑 (格)
// 小物的圖, 網址帶著那張圖自己的版本 (objects.json: 每件轉盤的 v、收藏冊縮圖的 atlas), 換了哪張就只有那張的網址變:
// WebKit (Safari) 在同一個分頁裡重新整理、離開再回來, 會直接沿用記憶體裡的舊圖, 收藏冊的小圖和點開的轉盤會一新一舊
export const objImg = (name, v) => `/gacha/obj/${name}.png?v=${v}`;

/* ---------- 轉盤: 照拖的距離轉 (1:1), 放手後靠軸承摩擦慢慢停 ---------- */
// 角速度 w 每秒少掉 GRIP + DRAG·w (軸承的固定摩擦 + 跟轉速有關的阻力)。coast(w) = 從 w 滑到停, 一共轉過多少
const GRIP = 1.4, DRAG = 0.8;
const coast = w => w / DRAG - GRIP / DRAG ** 2 * Math.log(1 + DRAG * w / GRIP);
const spinning = new Set();
export class Spinner {
  constructor(canvas) {
    Object.assign(this, { canvas, ctx: canvas.getContext('2d'), img: null, theta: 0, omega: 0, dragging: false, lastX: 0, samples: [] });
    this.ctx.imageSmoothingEnabled = false;
    canvas.addEventListener('pointerdown', e => this.down(e));
    canvas.addEventListener('pointermove', e => this.move(e));
    canvas.addEventListener('pointerup', () => this.up());
    canvas.addEventListener('pointercancel', () => this.up());
  }
  // push: 一出來先輕推一下, 看得出是立體的。起點先往回退剛好會滑過的角度, 停下來正好是正面 (第 0 格)
  // still: 只給看正面的小物 (objects.json 的 still), 不推也不能拖
  load(o, push) {
    this.still = !!o.still;
    this.canvas.classList.toggle('still', this.still);
    this.canvas.setAttribute('aria-label', this.still ? o.name : `${o.name} 的 360 度轉盤`);
    if (reduced.matches || this.still) push = 0;
    this.theta = -coast(push); this.omega = 0; this.img = null;
    this.ctx.clearRect(0, 0, 256, 256);
    const img = new Image();
    img.onload = () => {
      if (this.pending !== img) return;
      this.img = img; this.draw();
      if (push) { this.omega = push; this.run(); }
    };
    this.pending = img; img.src = objImg(o.id, o.v);
  }
  radiusPx() { return RADIUS * this.canvas.clientWidth / S; }
  down(e) { if (this.still) return; this.dragging = true; this.omega = 0; this.lastX = e.clientX; this.samples = [{ x: e.clientX, t: performance.now() }]; this.canvas.setPointerCapture(e.pointerId); }
  move(e) {
    if (!this.dragging) return;
    const dx = e.clientX - this.lastX; this.lastX = e.clientX; this.theta += dx / this.radiusPx();
    const now = performance.now(); this.samples.push({ x: e.clientX, t: now });
    while (this.samples.length > 2 && now - this.samples[0].t > 90) this.samples.shift();
    this.draw();
  }
  up() {
    if (!this.dragging) return; this.dragging = false;
    const a = this.samples[0], b = this.samples[this.samples.length - 1], dt = (b.t - a.t) / 1000;
    this.omega = dt > 0.005 && performance.now() - b.t < 60 ? (b.x - a.x) / dt / this.radiusPx() : 0;
    this.run();
  }
  run() { if (!spinning.size) { lastT = performance.now(); requestAnimationFrame(tick); } spinning.add(this); }
  stop() { spinning.delete(this); }
  step(dt) {
    if (this.dragging || this.omega === 0) { if (!this.dragging) spinning.delete(this); return; }
    const w = Math.abs(this.omega), dir = Math.sign(this.omega);
    const next = Math.max(0, (w + GRIP / DRAG) * Math.exp(-DRAG * dt) - GRIP / DRAG);
    this.theta += dir * (coast(w) - coast(next));   // 用算式算, 畫面更新得快或慢都停在同一個角度
    this.omega = dir * next;
    this.draw();
  }
  draw() {
    if (!this.img) return;
    const k = ((Math.round(this.theta / (2 * Math.PI) * N) % N) + N) % N;
    this.ctx.clearRect(0, 0, 256, 256);
    this.ctx.drawImage(this.img, k * S, 0, S, S, 0, 0, 256, 256);
  }
}
reduced.addEventListener('change', () => { if (reduced.matches) for (const s of spinning) s.omega = 0; });   // 轉到一半改成不要動畫: 停在現在這一格
let lastT = 0;
function tick(now) {
  const dt = Math.max(0, Math.min(.05, (now - lastT) / 1000)); lastT = now;
  for (const s of spinning) s.step(dt);
  if (spinning.size) requestAnimationFrame(tick);
}

/* ---------- 小物的說明 (抽到、收藏冊共用) ---------- */
export function fillInfo(box, o, s, tag) {
  box.textContent = '';
  const el = (t, cls, text) => { const e = document.createElement(t); if (cls) e.className = cls; if (text != null) e.textContent = text; box.appendChild(e); return e; };
  if (tag) {
    const p = el('p', 'tag' + (tag.new ? ' new' : '') + (tag.coin ? ' coin' : ''));
    // 重複: 跟「重複」同一行放一片撥片 (跟機台下的撥片數同一張圖)
    if (tag.coin) { const i = new Image(24, 24); i.src = '/gacha/art/coin-pick-24.png'; i.alt = '撥片'; i.className = 'px toss'; p.append('重複', i, '× 1'); }
    else p.append(tag.text);
  }
  el('h2', null, o.name).id = box.id === 'heroInfo' ? 'heroName' : 'itemName';
  const song = el('p', 'song');
  // 有歌詞句的直接連到歌詞頁的那一句 (#L12 會捲過去並標亮)
  const a = document.createElement('a'); a.href = `/translations/${o.song}/${o.l ? `#L${o.l}` : ''}`; a.lang = 'ja'; a.textContent = `〈${s.title}〉`;
  song.append('出現在 ', a);
  // 出處三選一: 歌詞那一句 / MV 裡的那一幕 / 歌名本身
  const span = (text, cls, lang) => { const e = document.createElement('span'); e.textContent = text; if (cls) e.className = cls; if (lang) e.lang = lang; return e; };
  if (o.ja) el('blockquote', 'line').append(span(o.ja, '', 'ja'), span(o.zh || ''));
  else if (o.scene) el('blockquote', 'line').append(span('MV 裡的這一幕', 'lbl'), span(o.scene));
  else if (o.title) el('blockquote', 'line').append(span('出自歌名', 'lbl'), span(s.title, '', 'ja'));
  const links = el('p', 'links');
  const listen = document.createElement('a');
  listen.href = s.full ? `/live/full/${o.song}/` : `/translations/${o.song}/`;
  listen.textContent = s.full ? '▶ 聽這首的現場' : '▶ 看這首的歌詞';
  links.append(listen);
  if (o.mv) { const m = document.createElement('a'); m.href = o.mv; m.target = '_blank'; m.rel = 'noopener'; m.textContent = 'MV 裡的這一段 ↗'; links.append(m); }
}
