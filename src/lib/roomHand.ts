/**
 * 收納房間的手 (收納箱打開才載, 由 roomEdit.ts 接上): 拿起來、移動、轉、從收納箱拿出來、拖回去收好。觀賞的時候沒有這一份, 什麼都搬不動。
 * 點一下 = 轉四分之一圈; 按著拖 = 移動; 按住不動 = 拿起來, 再橫拖 = 一格一格轉。
 * 吊的小物拖的時候換樣子, 手一直抓著本人: 掛著的碰到地板、指標離開牆就放下來, 底座落在本人下面; 放下來的看底座, 過了牆腳才掛上去。兩邊看的不一樣, 在牆腳來回也不會一直換。
 */
import { CELLS, SHELF, TABLE_Z, TOWN, TRAY, clamp, walled, type Item, type Where } from './roomLayout';
import { SLOP, solid } from './stage';
import { BACK, HOLD, LIGHT, TURN, TURN_BACK, type NearKind, type StorageRoom } from './storageRoom';

const KEEP = 4, WIDE = .4, TALL = .3;   // 換一面要多過去幾公分; 掛上去的時候指標最多離小物本人的中心多遠 (圖寬、圖高的幾成)

interface Press {
  was: Item[];   // 按下去的時候擺的樣子
  pid: number; it: Item | null; kids: Item[]; sx: number; sy: number; cx: number; cy: number;
  dx: number; dy: number; mode: 'pending' | 'move' | 'lift' | 'model'; n: number; done: number; rx: number; timer: number;
  model?: string;   // 手上是街景模型
  raised?: NearKind;   // 為了手上這一件才擺上櫃頂的; 沒放進去就收回去
  wait?: boolean;  // 另一種樣子的圖還在載
  late?: boolean;   // 圖還沒載到就放手了: 載到再放下去
}

export class Hand {
  private press: Press | null = null;
  constructor(private room: StorageRoom) {
    addEventListener('pointermove', e => this.move(e));
    addEventListener('pointerup', e => this.up(e));
    addEventListener('pointercancel', e => this.up(e));
  }
  get holding() { return !!this.press; }
  private hold(p: Press | null) { this.press = p; this.room.held = p?.it ?? null; this.room.dip = 0; }
  private get layout() { return this.room.layout; }
  /** 圖上的一點落在高 z 公分的那一面的哪裡 */
  private ground(px: number, py: number, z: number): [number, number] {
    const { data, view } = this.room, [ax, ay] = data.views[view].at, u = (px - ax) / 2, v = py - ay + z * LIGHT[view].up;
    return view === 'iso' ? [(v + u) / 2, (v - u) / 2] : [u, (v / .4 - BACK) / 2];
  }
  private ghost(id: string | null, p?: Press) { this.room.on.ghost(id, p?.cx ?? 0, p?.cy ?? 0); }

  /** 圖上的一點在牆上的哪裡 (後牆 x、z, 左牆 y、z) */
  private onWall(on: Where, X: number, Y: number): [number, number] {
    const { data, view } = this.room, [ax, ay] = data.views[view].at, u = (X - ax) / (on === 'left' ? -2 : 2); return [u, (ay + (view === 'iso' ? u : 6) - Y) / LIGHT[view].up];
  }
  /** 佔位的中心離佔位的角幾個像素 */
  private middle(i: Item): [number, number] { const [w, d] = this.layout.dims(this.layout.as(i), i.k); return this.room.view === 'iso' ? [w - d, (w + d) / 2] : [w, .4 * d]; }
  /** 小物本人的中心離佔位的角幾個像素; 沒有記的用圖的中心 */
  private heart(i: Item): [number, number] {
    const { room } = this, g = room.data.things[this.layout.as(i)].grip?.[room.view], b = room.body(i)!, [x, y] = g ? g[i.k % g.length] : [b.w / 2 - b.ax, b.h / 2 - b.ay]; return [x, y];
  }
  /** 同一件換成另一種樣子, 本人要留在原來的地方: 佔位的角差幾個像素 */
  private shift(a: Item, b: Item) { const p = this.heart(a), q = this.heart(b); return [p[0] - q[0], p[1] - q[1]]; }
  /** 掛著的 (up)、放下來的, 接觸點在 (x, y): 該掛在哪一面牆; null = 不是牆 */
  private wall(i: Item, x: number, y: number): 'wall' | 'left' | null {
    const { room, layout } = this, up = walled(i.on); if (!layout.hung(i.id)) return null;
    const side = room.view === 'iso' && (x - room.data.views.iso.at[0]) / 2 < (i.on === 'left' ? KEEP : i.on === 'wall' ? -KEEP : 0), on = side && layout.takes(i.id, 'left') ? 'left' : 'wall';
    return !layout.stands(i.id) || (this.onWall(side ? 'left' : 'wall', x, y)[1] > (up ? 0 : KEEP) && !this.shelf(x, y)) ? on : null;
  }
  /** 這一點是不是長邊櫃 (櫃子的正面、側板不算牆) */
  private shelf(x: number, y: number) { const s = this.room.stack.find(e => !e.it && !e.near); return !!s && solid(s.pic, Math.floor(x) - s.x, Math.floor(y) - s.y); }

  /** 東西在哪一面的哪裡: (X, Y) 是佔位的角, (x, y) 是指標。放下來的看佔位的中心, 掛著的看指標 (放下來的話中心就在指標) */
  private aim(i: Item, X: number, Y: number, x: number, y: number): [Where, number, number] {
    const { room, layout } = this, up = walled(i.on), stand: Item = up ? { ...i, on: 'floor' } : i, [w, d] = layout.dims(layout.as(stand), i.k), mid = this.middle(stand), [px, py] = up ? [x, y] : [X + mid[0], Y + mid[1]], m = up ? KEEP : 0;
    const t = layout.table, at = (on: Where, z: number): [Where, number, number] => { const [x, y] = this.ground(px, py, z); return [on, x - w / 2, y - d / 2]; };
    const over = (on: Where, z: number, inside: (x: number, y: number) => boolean) => layout.takes(i.id, on, i.k) && inside(...this.ground(px, py, z));
    if (t && over('table', TABLE_Z, (x, y) => Math.hypot(x - t.x - 40, y - t.y - 40) <= 40 - m)) return at('table', TABLE_Z);
    if (over('top', SHELF.h, (x, y) => x >= SHELF.x + m && x <= SHELF.x + SHELF.w - m && y >= SHELF.y - 2 + m && y <= SHELF.y + SHELF.d)) return at('top', SHELF.h);
    const n = room.cells.findIndex(c => solid(c.pic, Math.floor(px) - c.x, Math.floor(py) - c.y));
    if (n >= 0 && layout.takes(i.id, n + 1, i.k)) return at(n + 1, CELLS[n].z);
    const wall = this.wall(i, px, py); if (wall) return [wall, ...this.onWall(wall, X, Y)];
    if (layout.hung(i.id) && (up || i.on === 'floor') && this.shelf(px, py)) { const f = SHELF.y + SHELF.d, [ax] = room.data.views[room.view].at; return ['floor', (px - ax) / 2 + (room.view === 'iso' ? f : 0) - w / 2, f]; }   // 指著櫃子的正面: 站在櫃子前面
    return at('floor', 0);
  }

  /* ---------- 拿 ---------- */
  /** 第二根手指碰到: 放回原位, 換成兩指放大縮小 */
  cancel() { const p = this.press; if (!p) return; if (p.it) this.layout.items = p.was; this.undo(p); this.up({ type: 'pointercancel', pointerId: p.pid } as PointerEvent); p.late = false; }
  /** 按在房間裡的一件上, (x, y) 是圖上的哪裡 */
  take(e: PointerEvent, it: Item, x: number, y: number) {
    const { room } = this, p = this.grab(e, it), [X, Y] = room.corner(it.x, it.y, it.z); p.dx = X - x; p.dy = Y - y;
    if (!walled(it.on)) p.timer = window.setTimeout(() => { if (this.press === p && p.mode === 'pending') { p.mode = 'lift'; p.rx = p.cx; room.lifted = it; room.vp.classList.add('holding'); room.paint(); } }, HOLD);
  }
  private grab(e: PointerEvent, it: Item | null) {
    const p: Press = { pid: e.pointerId, it, was: this.layout.items.map(i => ({ ...i })), kids: [], sx: e.clientX, sy: e.clientY, cx: e.clientX, cy: e.clientY, dx: 0, dy: 0, mode: 'pending', n: 0, done: 0, rx: 0, timer: 0 };
    this.hold(p); return p;
  }
  /** 從收納箱拖出來: 圖的中心跟著指標, 進了房間就是平常的移動 */
  async takeOut(id: string, e: PointerEvent) {
    const { room } = this; if (room.taking.has(id) || this.layout.items.some(i => i.id === id)) return;
    const it: Item = { id, on: this.layout.hung(id) ? 'wall' : 'floor', x: 0, y: 0, z: 0, k: 0 }, p = this.grab(e, it);   // 吊的先當成掛著的
    p.mode = 'move'; room.vp.classList.add('holding'); this.ghost(id, p); if (this.layout.kinds[id].tray) { this.raise(p, 'tray'); room.light('tray'); }
    room.taking.add(id);
    const both = [id, `${id}-stand`].filter(k => room.has(k));   // 掛著的、放下來的都要有: 還沒載到就放手, 也知道要放成哪一種
    try { do await Promise.all(both.map(k => room.fetch(k))); while (!both.every(k => room.artOf(k))); }   // 載的時候換了視角: 再載那一張
    catch { if (!room.taking.delete(id)) return; this.undo(p); if (this.press === p) this.hold(null); room.vp.classList.remove('holding'); this.ghost(null); room.on.changed(); return; }
    if (!room.taking.delete(id)) return;   // 等太久, 已經換到別間了
    // 第二根手指碰到, 放回去了 / 載的時候別的分頁擺了同一件: 照那邊的
    if ((this.press !== p && !p.late) || this.layout.items.some(i => i.id === id)) { if (this.press !== p) room.on.changed(); return; }
    const b = room.body(it)!; p.dx = b.ax - b.w / 2; p.dy = b.ay - b.h / 2;
    if (this.press === p || p.late) this.drag(p);
    if (p.late) { this.settle(p); this.ghost(null); room.on.changed(it); }
  }
  /** 從收納箱拖出街景模型: 情景箱還沒有的話先擺上來, 放到上面才算 */
  takeModel(id: string, e: PointerEvent) {
    const p = this.grab(e, null); p.mode = 'model'; p.model = id; this.raise(p, 'town'); this.room.light('town'); this.room.vp.classList.add('holding'); this.ghost(id, p);
  }
  private raise(p: Press, kind: NearKind) { if (!this.layout[kind]) { p.raised = kind; this.layout.raise(kind); this.room.paint(); } }
  private undo(p: Press) { if (p.raised) { this.layout[p.raised] = false; this.layout.items = p.was; p.raised = undefined; this.room.paint(); } }
  private settle(p: Press) { if (p.it?.on !== 'tray' || !this.layout.items.includes(p.it)) this.undo(p); }
  /** 螢幕上這一點在不在情景箱上 (旁邊一點也算) */
  private onTown(cx: number, cy: number) {
    const { room } = this, [x, y] = room.artXY(cx, cy), m = 20 / room.zoom.s, q = Array.from({ length: 8 }, (_, n) => room.corner(TOWN.x + (n & 1) * TOWN.w, TOWN.y + (n >> 1 & 1) * TOWN.d, SHELF.h + (n >> 2) * TOWN.h)), X = q.map(a => a[0]), Y = q.map(a => a[1]);
    return x >= Math.min(...X) - m && x <= Math.max(...X) + m && y >= Math.min(...Y) - m && y <= Math.max(...Y) + m;
  }

  /* ---------- 不用拖的 (點一下、鍵盤) ---------- */
  /** 從收納箱拿出來, 放在找得到的空位 */
  async putOut(id: string) {
    const { room, layout } = this; if (room.taking.has(id) || layout.items.some(i => i.id === id)) return null;
    room.taking.add(id);
    const got = await room.fetch(id).catch(() => null); if (!room.taking.delete(id)) return;   // 等太久, 已經換到別間了
    if (!got) return null;
    if (layout.items.some(i => i.id === id)) return null;   // 載的時候別的分頁擺了同一件
    const it: Item = { id, on: 'floor', x: 0, y: 0, z: 0, k: 0 };
    if (layout.kinds[id].tray && !layout.tray) layout.raise('tray');
    if (!layout.spot(it) && !(room.view === 'iso' && layout.put(it, 'left', 60, 100, 200))) return null;   // 後牆滿了掛左牆 (正面看不到, 就不掛)
    layout.add(it); room.paint(); room.on.changed(it); return it;
  }
  /** 換到另一面上的空位 */
  toFace(it: Item, on: Where) {
    if (walled(on)) return this.layout.put(it, on, on === 'wall' ? 80 : 60, 100, 200);
    const t = this.layout.table, [x, y] = on === 'table' && t ? [t.x + 30, t.y + 30] : on === 'top' ? [250, 15] : typeof on === 'number' ? [CELLS[on - 1].x, 0] : [150, 165];
    return this.layout.put(it, on, x, y, on === 'floor' ? 200 : on === 'top' ? 90 : 36);
  }
  putAway(it: Item) { this.layout.remove(it, ...this.layout.kids(it)); this.room.paint(); this.room.on.changed(); }

  /* ---------- 拖 ---------- */
  /** 螢幕上這一點在收藏盤的哪裡 (從盤子的左後角算; 盤子很小, 旁邊也算); null = 不在附近 */
  private trayAt(cx: number, cy: number) {
    const { room } = this, [gx, gy] = this.ground(...room.artXY(cx, cy), SHELF.h + TRAY.felt), x = gx - TRAY.x, y = gy - TRAY.y, near = Math.max(6, 28 / room.zoom.s / 2);
    return x < -near || y < -near * 1.5 || x > TRAY.w + near || y > TRAY.d + near * 1.5 ? null : [x, y];
  }
  private drag(p: Press) {
    const { room, layout: L } = this, it = p.it!, inside = L.items.includes(it);
    if (room.on.overBox(p.cx, p.cy)) {
      if (inside) { p.kids = L.kids(it).map(o => ({ ...o, x: o.x - it.x, y: o.y - it.y })); L.remove(it, ...L.kids(it)); room.paint(); }
      this.ghost(it.id, p); return;
    }
    if (room.taking.has(it.id) || !room.look(it)) { this.ghost(it.id, p); return; }
    if (L.kinds[it.id].tray) {   // 只進收藏盤: 靠近就落進格子, 離開就回到手上
      const at = this.trayAt(p.cx, p.cy), [w, d] = L.kinds[it.id].size;
      if (at && L.seat(it, at[0] - w / 2, at[1] - d / 2)) { if (!inside) L.add(it); } else if (inside) L.remove(it);
      this.ghost(at ? null : it.id, p); room.paint(); return;
    }
    const [x, y] = room.artXY(p.cx, p.cy), X = x + p.dx, Y = y + p.dy, [w, d] = L.dims(L.as(it), it.k); let [on, tx, tv] = this.aim(it, X, Y, x, y);
    if (inside && walled(it.on) && L.stands(it.id)) {   // 掛著的要放下來: 落在哪裡看本人下面的底座。底座還在牆上、後面會卡進牆裡就不換
      const hang = this.onWall(it.on, X, Y);
      if (!walled(on) || (on === it.on && hang[1] < 0)) { const stand: Item = { ...it, on: 'floor' }, [a, b] = this.shift(it, stand); [on, tx, tv] = this.aim(stand, X + a, Y + b, x, y); if (walled(on) || (on === 'floor' && (it.on === 'left' ? tx : tv) < 0)) [on, tx, tv] = [it.on, ...hang]; }
    }
    if (on !== it.on && (walled(on) || walled(it.on))) {   // 換樣子 (或換一面牆)。換不了就照原來的樣子跟著走
      if (this.change(p, it, on, tx, tv, x, y)) { if (!inside) { L.add(it); this.ghost(null); } }
      else if (!inside) this.ghost(it.id, p);
      else if (walled(it.on)) { const [u, v] = this.onWall(it.on, X, Y); L.hop(it, u, v) || L.slide(it, Math.round(u), Math.round(v)); }
    } else if (!inside) {
      if (!L.put(it, on, tx, tv, Math.max(w, d) / 2)) { this.ghost(it.id, p); return; }
      L.add(it); for (const o of p.kids) { o.x += it.x; o.y += it.y; if (L.put(o, 'table', o.x, o.y, 6)) L.add(o); }
      p.kids = []; this.ghost(null);
    } else if (on === it.on) L.hop(it, tx, tv) || L.slide(it, Math.round(tx), Math.round(tv));
    else L.put(it, on, tx, tv, 8);
    // 牆腳那一段沒有地方掛, 矮的架子也還站不到地上: 畫的時候先跟著手往下
    const { up } = LIGHT[room.view], low = walled(it.on) && L.stands(it.id) ? Math.min(...L.areas(it.id, it.on).map(a => a[2])) : -1; room.dip = it.z === low ? clamp(Math.round((low - this.onWall(it.on, x + p.dx, y + p.dy)[1]) * up), 0, low * up) : 0;
    room.paint();
  }
  /** 掛著的和放下來的互換, 或換到另一面牆: 圖載好了、那裡放得下才換。本人留在畫面上原來的地方; 剛從收納箱拖出來就放下來的, 底座在指標 */
  private change(p: Press, it: Item, on: Where, tx: number, tv: number, x: number, y: number) {
    const { room, layout: L } = this, next: Item = { ...it, on, k: on === 'left' ? 3 : on === 'wall' ? 0 : it.k };
    if (!room.look(next)) { if (!p.wait) { p.wait = true; void room.fetch(L.as(next)).then(() => { p.wait = false; if (this.press === p && p.mode === 'move') this.drag(p); }, () => { p.wait = false; }); } return false; }
    let dx: number, dy: number;
    if (walled(on)) {
      const [X, Y] = L.items.includes(it) ? room.corner(it.x, it.y, it.z) : [x + p.dx, y + p.dy], a = this.heart(it), b = this.heart(next), { w, h } = room.body(next)!;
      dx = clamp(X + a[0] - x, -w * WIDE, w * WIDE) - b[0]; dy = clamp(Y + a[1] - y, -h * TALL, h * TALL) - b[1]; [tx, tv] = this.onWall(on, x + dx, y + dy);
    } else if (L.items.includes(it)) { const [a, b] = this.shift(it, next); dx = p.dx + a; dy = p.dy + b; }
    else [dx, dy] = this.middle(next).map(n => -n);
    const [w, d] = L.dims(L.as(next), next.k); if (!L.put(it, on, tx, tv, walled(on) ? 40 : Math.max(w, d) / 2 + 4)) return false;
    Object.assign(p, { dx, dy }); return true;
  }
  private move(e: PointerEvent) {
    const p = this.press; if (!p || e.pointerId !== p.pid) return;
    if (e.pointerType === 'mouse' && !e.buttons) { this.up(e); return; }   // 放開的那一下沒有送到
    p.cx = e.clientX; p.cy = e.clientY;
    if (p.model) { this.ghost(p.model, p); return; }
    if (p.mode === 'pending') { if (Math.hypot(p.cx - p.sx, p.cy - p.sy) < SLOP) return; clearTimeout(p.timer); p.mode = 'move'; this.room.vp.classList.add('holding'); }
    if (p.mode === 'move') this.drag(p);
    else if (p.mode === 'lift') {
      // 離開 0 要滿一格才轉, 往回多退一點才轉回來: 停在邊界上不會抖
      const u = (p.cx - p.rx) / TURN, back = TURN_BACK / TURN;
      for (;;) { if (u >= (p.n >= 0 ? p.n + 1 : p.n + back)) p.n++; else if (u <= (p.n <= 0 ? p.n - 1 : p.n - back)) p.n--; else break; }
      while (p.done !== p.n) { const s = Math.sign(p.n - p.done); this.room.on.turn(p.it!, -s); p.done += s; }   // 往右拖, 靠鏡頭那一側跟著手往右
    }
  }
  private up(e: PointerEvent) {
    const p = this.press, { room } = this; if (!p || e.pointerId !== p.pid) return;
    this.hold(null); room.lifted = null; clearTimeout(p.timer); room.vp.classList.remove('holding'); this.ghost(null); room.light(null);
    if (!p.it) { if (e.type === 'pointerup' && !room.on.overBox(p.cx, p.cy) && this.onTown(p.cx, p.cy)) room.on.moveIn(p.model!, !!p.raised); else { this.undo(p); room.on.changed(); } return; }
    p.late = room.taking.has(p.it.id) || !room.look(p.it);
    if (room.tapped(p)) { room.paint(); if (e.type === 'pointerup') room.on.turn(p.it, 1); return; }
    if (!p.late) this.settle(p);
    room.paint(); room.on.changed(p.it);
    if (p.it.on === 'tray' && this.layout.items.some(i => i.id === p.it!.id)) room.on.near('tray');   // 放上去了: 靠近看
  }
}
