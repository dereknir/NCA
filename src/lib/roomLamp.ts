/**
 * 收納房間的吊燈: 拉繩、牆上的開關的動作, 和燈開著、剛開、剛關的樣子 (roomNight.ts 用, 碰到燈才載)。
 * 點燈管的日光燈, 開的時候先閃兩下; 關了燈管還會亮一下子。小燈泡不閃。
 */
import type { Night } from './roomNight';
import { SLOP, canvas } from './stage';

const NEXT = [1, 2, 3, 0], STATE = ['關著', '全亮', '亮一圈', '亮小燈泡'], tube = (n: number) => n === 1 || n === 2;
const AFTER = 8000, START = [[260, .06], [310, .62], [440, .08], [500, .74], [660, .1], [760, .84], [900, .93]];   // 燈管留的光退多久; 開燈: 到幾毫秒之前亮幾成

export class RoomLamp {
  private since = -1e9; private tubes = -1e9; private from = 0;   // 什麼時候換的、燈管什麼時候關的、從哪一段換來
  private pulled = 0; private freed = -1e9; private due = 0; private flipped = -1e9; private queued = 0; private later = 0;
  private calm = matchMedia('(prefers-reduced-motion: reduce)');
  constructor(private night: Night) {
    addEventListener('touchmove', e => { if (this.pulled && !this.slid && e.cancelable) e.preventDefault(); }, { passive: false });   // 拉著繩子的時候頁面不跟著捲
  }
  reset() { clearTimeout(this.queued); clearTimeout(this.due); clearTimeout(this.late); this.queued = this.due = 0; this.since = this.tubes = -1e9; this.label(0); }
  private label(n: number) { this.night.cord.ariaLabel = `吊燈的拉繩，${STATE[n]}`; this.night.wall.ariaPressed = String(!!n); }

  /* ---------- 動作 ---------- */
  tap(on: 'cord' | 'wall') { if (on === 'wall') this.flip(); else { this.pull(); this.free(); } }
  down(e: PointerEvent, on: 'cord' | 'wall') {
    const sx = e.clientX, sy = e.clientY, stop = new AbortController(), touch = e.pointerType === 'touch', end = (u: PointerEvent) => { if (u.pointerId !== e.pointerId) return; stop.abort(); if (on === 'cord') { if (touch && u.type === 'pointerup' && !this.slid) this.step(); this.free(u.type === 'pointercancel'); } else if (u.type === 'pointerup' && Math.hypot(u.clientX - sx, u.clientY - sy) < SLOP * 3) this.flip(); };
    addEventListener('pointerup', end, stop); addEventListener('pointercancel', end, stop); addEventListener('blur', () => { stop.abort(); this.free(true); }, stop); if (on !== 'cord') return;
    this.pull(touch); addEventListener('pointermove', u => { if (!touch || u.pointerId !== e.pointerId || this.slid) return; const dx = Math.abs(u.clientX - sx), dy = u.clientY - sy; if (dy < -SLOP || dx > Math.max(SLOP, dy)) { this.slid = true; this.free(true); } }, stop);   // 手指往上、往旁邊滑是要捲頁, 不是拉繩
  }
  private slid = false;
  private step() { this.set(NEXT[this.night.want]); }
  private began = -1e9; private late = 0;
  /** 剛開 (還在閃) 就關掉又開: 等閃完那一段再亮, 一秒裡不會閃超過三次 */
  private set(step: number) {
    const wait = step && !this.night.want ? this.began + 1400 - performance.now() : 0; clearTimeout(this.late); if (wait > 0) this.late = window.setTimeout(() => void this.night.turn(step), wait); else void this.night.turn(step);
  }
  /** 繩子拉到底那一下才換; 手指的等放開才算 */
  private pull(wait = false) { if (this.pulled) return; this.slid = false; this.pulled = performance.now(); if (!wait) this.due = window.setTimeout(() => { this.due = 0; this.step(); }, this.calm.matches ? 0 : 80); this.night.go(); }
  private free(cancel = false) { if (cancel && this.due) { clearTimeout(this.due); this.due = 0; } setTimeout(() => { this.pulled = 0; this.freed = performance.now(); this.night.go(); }, Math.max(0, 110 - (performance.now() - this.pulled))); }
  /** 連按不會一直閃: 兩次至少隔 0.4 秒, 太快的那一下等到時間再換; 等的時候又按一下就抵消 */
  private flip() {
    const t = performance.now(), wait = this.flipped + 400 - t; if (this.queued) { clearTimeout(this.queued); this.queued = 0; return; }
    if (wait > 0) { this.queued = window.setTimeout(() => { this.queued = 0; this.flip(); }, wait); return; } this.flipped = t; this.set(this.night.want ? 0 : 1);
  }

  private soon = 0;
  /** 指著燈停一下, 就變成淡淡的框, 看得到後面 */
  hover(e: PointerEvent) {
    const { room, data } = this.night, [x, y] = room.artXY(e.clientX, e.clientY), [a, b, w, h] = data.lamp[room.view].box;
    this.haze(e.pointerType === 'mouse' && x > a && x < a + w && y > b && y < b + h && this.night.cell(room.view, 0).getContext('2d')!.getImageData(x - a, y - b, 1, 1).data[3] > 0);
  }
  haze(on: boolean) {
    const { night } = this, set = (v: boolean) => { night.ghost = v; night.go(); }; if (on && (night.ghost || this.soon)) return;
    clearTimeout(this.soon); this.soon = on ? window.setTimeout(() => { this.soon = 0; set(true); }, 220) : 0; if (!on && night.ghost) set(false);
  }

  /* ---------- 樣子 ---------- */
  /** 換了一段。剛關掉又開: 不閃, 一直按才不會刺眼 */
  changed(step: number, want: number) {
    const t = performance.now(); this.since = (!tube(step) && tube(want) && t - this.tubes > 2000) || (step === 3 && !want) ? t : -1e9; if (tube(step) && !tube(want)) this.tubes = t; if (want === 1 && this.since === t && !this.calm.matches) this.began = t; this.from = step; this.label(want);
  }
  /** 現在亮到幾成 */
  on(now: number) {
    const ms = now - this.since, { step } = this.night; return this.calm.matches ? 1 : step === 1 && ms < 900 ? START.find(([t]) => ms < t)![1] : !step && ms < 160 ? (1 + Math.floor(ms / 40)) / 5 : 1;
  }
  private left(now: number) { return 1 - (now - this.tubes) / AFTER; }
  /** 還在動就再畫一格 */
  next(now: number, on: number) {
    clearTimeout(this.later); if (on < 1 || this.pulled || now - this.freed < 180) this.night.go(); else if (!this.night.step && this.left(now) > 0 && !this.calm.matches) this.later = window.setTimeout(() => this.night.go(), 250);
  }
  /** 繩子往下幾格 */
  sway(now: number) { const s = now - this.freed; return this.calm.matches ? 0 : this.pulled ? Math.round(7 * Math.min(1, (now - this.pulled) / 80)) : s < 50 ? 4 : s < 110 ? -2 : s < 170 ? 1 : 0; }
  glow(c: CanvasRenderingContext2D, put: (n: number, a?: number) => void, on: number, now: number) {
    const { step } = this.night, left = this.left(now); if (on < 1) { put(0); put(tube(step) ? step : this.from || 3, tube(step) ? Math.min(1, on * 1.15) : 1 - on); return; }
    put(step); if (!step && left > 0 && !this.calm.matches) { c.globalCompositeOperation = 'lighter'; put(4, Math.ceil(left * left * 8) / 8); c.globalCompositeOperation = 'source-over'; }
  }
  /** 開著的燈罩不會比關著暗: 天還亮的時候小燈泡是白的燈罩中間透一點橘, 晚上是整片燈罩透一點點暖色 */
  bright(g: CanvasRenderingContext2D, im: HTMLImageElement, w: number, h: number, n: number, a: number[]) {
    const o = canvas(w, h); o.drawImage(im, 0, 0); const q = o.getImageData(0, 0, w, h), d = q.data, b = g.getImageData(0, 0, w, h).data;
    const sun = a[0] > .7;
    for (let i = 0; i < d.length; i += 4) {
      const warm = b[i] - b[i + 2] - 60, t = n < 3 ? 0 : Math.min(1, Math.max(0, warm / 80)), tint = sun ? [1, 1 - .14 * t, 1 - .42 * t] : n === 3 && warm > 0 ? [1.1, 1, .7] : [1, 1, 1];
      for (let k = 0; k < 3; k++) d[i + k] = Math.max(b[i + k] * (n === 2 ? 1.03 : 1), d[i + k] * (sun ? a[k] + (1 - a[k]) * (n < 3 ? .6 : t) : a[k]) * tint[k]);
    }
    g.putImageData(q, 0, 0);
  }
}
