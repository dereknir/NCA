/**
 * 收納房間的布置 (收納箱打開才載): 從收納箱拿東西出來、轉、鍵盤。觀賞的時候都不會動。
 * 鍵盤: Tab 走到一件, 方向鍵移動 (Shift 細調), R 或 Enter 轉, PageUp / PageDown 換一面, Delete 收回去。
 */
import { between, drift, ready, rise, swing, warm } from './itemTurn';
import './roomPlay';   // 擺放規則的另一半在那一包裡
import { flat, sway } from './quarter';
import { dress, inRoom, rest, wake, type Loose } from './roomFeel';
import { Hand } from './roomHand';
import { walled, type Item, type Where } from './roomLayout';
import type { Pic, Stage } from './stage';
import type { NearKind, StorageRoom } from './storageRoom';
import type { Model } from './townLayout';
import './townMoves';
import type { TownNear } from './townNear';
import type { TrayNear } from './trayNear';

export interface Page {
  room: StorageRoom; box: HTMLElement; lid: HTMLElement; keys: Record<'room' | NearKind, HTMLElement>;
  edit(): boolean; near(): TrayNear | null; town(): TownNear | null;
  onTray(id: string): boolean; can(id: string): boolean;
  save(it?: Item | Model): void; fill(): void; ring(): void; changed(it?: Item | Model): void; details(id: string): Promise<void>;
  openNear(kind: NearKind): Promise<void>; closeNear(): void; own(): Set<string>; fresh(): void;
}

export function start({ room, box, lid, keys, ...page }: Page) {
  const L = room.layout, T = room.town, hand = room.hand = new Hand(room), still = matchMedia('(prefers-reduced-motion: reduce)'), wait = { turn: 350, sway: 380 };
  const find = (el: HTMLElement, id: string) => el.querySelector<HTMLElement>(`[data-id="${id}"]`);

  /* ---------- 轉 ---------- */
  room.between = between; room.warm = () => {
    warm(L.items.filter(i => i.on !== 'tray' && !walled(i.on)).map(i => L.as(i)), room.view);
    for (const { id } of L.items) if (L.hung(id) && L.stands(id)) for (const on of ['wall', 'floor'] as const) void room.fetch(L.as({ id, on })).catch(() => {});   // 掛著的、放下來的兩種都先載好, 拖過去才不會空一格
  }; room.warm();
  /** 從第 k 面轉 n 個四分之一圈, 中間的樣子是 room.between; 還沒載到就直接換面。go(t): 佔位的中心離終點多遠 (像素); h: 提起來多高照誰 */
  const play = (it: Item, k: number, n: number, h: number, P: ReturnType<typeof flat>, go: (t: number) => number[]) => {
    const { view } = room, all = Math.abs(n), one = (m: number) => (k + m * Math.sign(n) + 8) % 4; if (still.matches || !ready(L.as(it), view)) return;
    const half = (k: number) => { const [w, d] = L.dims(L.as(it), k); return P(w / 2, d / 2); };
    for (let m = 0; m < all; m++) {
      const end = go((m + 1) / all);
      room.play(it, wait.turn / Math.sqrt(all), (u, [x, y]) => {
        const { t, up } = swing(u, h), at = half(it.k), to = t < .5 ? one(m) : one(m + 1), c = half(to), art = room.look(it)!, [dx, dy] = drift(view, up).map(Math.round);
        /** 佔位的中心在 (cx, cy) 的圖 → 這件現在站的地方 */
        const put = (p: Pic, cx: number, cy: number) => ({ ...p, ax: p.ax - cx, ay: p.ay - cy });
        if (t && t < 1) { const X = x + at[0], Y = y + at[1], cx = Math.floor(X), cy = Math.floor(Y), p = room.view === view && room.between?.({ id: L.as(it), view, from: one(m), to: one(m + 1), t, up, at: [X - cx, Y - cy] }); if (p) return { ...put(p, cx, cy), shadow: put(p.shadow, cx, cy) }; }
        const cx = Math.round(x + at[0] - c[0]), cy = Math.round(y + at[1] - c[1]);   // 提起來、放下的時候還沒轉: 用原本的圖
        return { ...put(art.body[to], cx, cy - Math.round(rise(view, up))), shadow: put(art.shadow[to], cx + dx, cy + dy) };
      }, u => { const q = go((m + swing(u, h).t) / all); return [q[0] - end[0], q[1] - end[1]]; });
    }
  };
  const shake = (stage: Stage, it: object, p: Pic | undefined, hung = false) => { if (still.matches) return; if (stage.sway) stage.sway(it, wait.sway); else if (p) stage.play(it, wait.sway, t => sway(p, t, hung)); };

  function turnItem(it: Item, dk: number) {
    const P = flat(room.view === 'iso', 2), all = [it, ...L.kids(it)], mid = (o: Item) => { const [w, d] = L.dims(L.as(o), o.k); return [o.x + w / 2, o.y + d / 2]; };
    const was = all.map(o => ({ k: o.k, at: mid(o), pic: room.body(o) })), n = L.spin(it, dk), from = was[0].at, to = mid(it);
    if (!n) shake(room, it, was[0].pic, walled(it.on) && L.kinds[it.id].rest !== 'lean');
    else all.forEach((o, m) => {   // 桌上的繞著桌子走
      const a = was[m], b = mid(o), x = a.at[0] - from[0], y = a.at[1] - from[1]; if (!a.pic) return;
      const on = (t: number) => { const r = t * n * Math.PI / 2, c = Math.cos(r), s = Math.sin(r); return [from[0] + (to[0] - from[0]) * t + x * c - y * s, from[1] + (to[1] - from[1]) * t + x * s + y * c]; }, [ex, ey] = on(1);
      play(o, a.k, n, L.kinds[L.as(it)].size[2], P, t => { const q = on(t); return P(q[0] + (b[0] - ex) * t - b[0], q[1] + (b[1] - ey) * t - b[1]); });
    });
    return n;
  }
  function turnModel(it: Model, dk: number) {
    const near = page.town()!, pic = near.pics(it)?.[0], n = near.rotate(it, dk); if (!n) shake(near, it, pic);   // 轉過去的樣子在 townTurn.ts
    return n;
  }
  /** 轉 dk 個四分之一圈, 轉不了的晃一下。回傳真的轉了幾個 */
  function turn(it: Item | Model, dk: number) {
    let n = 0; const near = page.near(); room.calm = 0;
    if (T.items.includes(it as Model)) n = turnModel(it as Model, dk);
    else if ((it as Item).on === 'tray') shake(near!, it, near?.body(it.id));
    else n = turnItem(it as Item, dk);
    if (n) { page.save(it); room.paint(); page.town()?.paint(); }
    return n;
  }

  /** 放進情景箱。第一次: 箱子擺上來, 有的都照預設的位置擺好; 收起來過的: 回到預設的位置, 被占了就在旁邊。回傳放不放得下 */
  async function moveIn(id: string, first = !L.town) {
    page.fresh(); if (!L.town) L.raise('town');
    if (first) T.fill(page.own(), []); else if (!T.items.some(i => i.id === id) && !T.join(T.spare(id))) return false;
    page.changed(); await page.openNear('town'); return true;
  }

  /* ---------- 收納箱: 拖出來, 或點一下 (鍵盤的 Enter 也是) 放到空位 ---------- */
  let from: PointerEvent | null = null, dragged = false;
  const thumb = (e: Event) => (e.target as Element).closest<HTMLButtonElement>('button[data-id]');
  box.addEventListener('pointerdown', e => {
    const b = thumb(e), id = b?.dataset.id, near = page.near(); dragged = false; from = e.button === 0 && id && page.can(id) ? e : null;
    if (from) void (page.onTray(id!) && near?.opened ? near : room).fetch(T.has(id!) ? 'town' : id!).catch(() => {});
  });
  addEventListener('pointermove', e => {
    if (!from || e.pointerId !== from.pointerId) return;
    if (e.pointerType === 'mouse' && !e.buttons) { from = null; return; }   // 放開的那一下沒有送到
    const dx = Math.abs(e.clientX - from.clientX), dy = Math.abs(e.clientY - from.clientY);
    if (Math.max(dx, dy) < 5 || (e.pointerType !== 'mouse' && !box.classList.contains('still') && (getComputedStyle(box).touchAction === 'pan-y' ? dy > dx : dx > dy))) return;   // 順著收納箱捲的方向是在捲它
    const b = thumb(from)!, id = b.dataset.id!, near = page.near(); from = null; b.classList.add('out'); dragged = true;
    if (near?.opened && page.onTray(id)) { near.takeOut(id, e); return; }
    const town = page.town(); if (town?.opened && T.has(id)) { town.takeOut(id, e); return; }
    page.closeNear(); if (T.has(id)) hand.takeModel(id, e); else void hand.takeOut(id, e);
  });
  for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { from = null; });
  box.addEventListener('click', async e => {
    const b = thumb(e), id = b?.dataset.id; if (!id || (e.detail && dragged) || e.detail > 1) return;   // 連點的第二下會落在遞補上來的下一件
    if (T.has(id)) { if (!await moveIn(id)) find(box, id)?.classList.add('no'); else if (!e.detail) find(keys.town, id)?.focus(); return; }
    if (!room.has(id)) { void page.details(id); return; }
    b.classList.add('out'); const it = await hand.putOut(id);
    if (it === null && !room.taking.has(id)) { page.fill(); const b = find(box, id); b?.classList.add('no'); if (!e.detail) b?.focus(); }
    if (it?.on === 'tray') { await page.openNear('tray'); if (!e.detail) find(keys.tray, it.id)?.focus(); return; }
    if (it) page.closeNear();
    if (it && !e.detail) find(keys.room, it.id)?.focus();   // 鍵盤拿出來的: 接著就能移動它
  });
  // iPhone: 箱子要橫的捲, 樣式擋不住連點兩下把整頁放大。同一個地方很快的第二下本來就不算, 直接擋掉
  let tap = { t: -1e9, x: 0, y: 0 };
  box.addEventListener('touchend', e => { const { clientX: x, clientY: y } = e.changedTouches[0], t = e.timeStamp; if (e.cancelable && t - tap.t < 400 && Math.hypot(x - tap.x, y - tap.y) < 40) e.preventDefault(); tap = { t, x, y }; }, { passive: false });
  box.addEventListener('dragstart', e => e.preventDefault());
  box.addEventListener('wheel', e => { if (!e.deltaX && box.scrollWidth > box.clientWidth) { box.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });

  /* ---------- 鍵盤 ---------- */
  const arrow = (e: KeyboardEvent, d: number) => ({ ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] } as Record<string, number[]>)[e.key];
  /** act 回傳這個鍵有沒有用到 */
  const on = <I extends Item | Model>(el: HTMLElement, list: () => I[], act: (i: I, e: KeyboardEvent) => boolean | void) => el.addEventListener('keydown', e => {
    const i = list().find(i => i.id === (e.target as HTMLElement).dataset.id); if (!i || !page.edit() || e.ctrlKey || e.metaKey || e.altKey) return;
    const away = e.key === 'Delete' || e.key === 'Backspace';
    if (away) { if (el === keys.town) { T.items = T.items.filter(o => o !== i); page.changed(i); page.town()!.paint(); } else if (el === keys.tray) { L.remove(i as Item); page.changed(); page.near()!.paint(); } else hand.putAway(i as Item); find(box, i.id)?.focus(); e.preventDefault(); return; }
    if (!act(i, e)) return;
    e.preventDefault(); e.stopPropagation(); page.ring(); page.save(i);
  });
  const turnKey = (i: Item | Model, e: KeyboardEvent) => e.key.toLowerCase() === 'r' && (turn(i, e.shiftKey ? -1 : 1), true);
  on(keys.room, () => L.items, (i, e) => {
    const dir = arrow(e, e.shiftKey ? 1 : 5), [, u, v] = L.spotOf(i);
    if (dir) L.slide(i, u + (i.on === 'left' ? -dir[0] : dir[0]), v + (walled(i.on) ? -dir[1] : dir[1]));   // 左牆的 y 在畫面上是往左
    else if (e.key === 'PageUp' || e.key === 'PageDown') {
      const faces: Where[] = ['floor', 'table', 1, 2, 3, 4, 5, 6, 7, 8, 'top', 'wall', ...room.view === 'iso' ? ['left'] as const : []], n = faces.indexOf(i.on), s = e.key === 'PageUp' ? 1 : -1;
      for (let m = n + s; m >= 0 && m < faces.length; m += s) if (hand.toFace(i, faces[m])) break;
    } else if (!turnKey(i, e)) return;
    room.paint(); room.reveal(i); return true;
  });
  on(keys.tray, () => L.items, (i, e) => {   // 隔板和別件跳過去; 正對著的都滿了才往旁邊繞
    const near = page.near()!, go = near.way(arrow(e, e.shiftKey ? .2 : 1)); if (!go) return turnKey(i, e);
    const { u, v } = i, on = (x: number, y: number) => (x - u!) * go[0] + (y - v!) * go[1] > 1e-6, to = [u! + go[0], v! + go[1]] as const;
    if (!L.seat(i, ...to, (x, y) => on(x, y) && (go[0] ? y === v : x === u))) L.seat(i, ...to, on);
    near.paint(); room.paint(); near.reach(near.rect(i)); return true;
  });
  on(keys.town, () => T.items, (i, e) => {
    const near = page.town()!, go = near.way(arrow(e, e.shiftKey ? .5 : 2));
    if (go) near.nudge(i, go[0], go[1]); else if (!turnKey(i, e)) return;
    near.reach(near.rect(i)); return true;
  });
  /** 打開、蓋上收納箱: 現在看到的那一個 (房間、近看) 裡的東西醒過來、落定; 亮邊和格線三個地方都有 */
  function edit(on: boolean) {
    dress(room, on); room.calm = performance.now() + 600;
    const near = page.near(), town = page.town(), [stage, list]: [Stage, Loose[]] = near?.opened ? [near, near.items.map(i => ({ it: i, pic: () => near.body(i.id), rect: near.rect(i) }))]
      : town?.opened ? [town, T.items.map(i => ({ it: i, pic: () => town.pics(i)?.[0], rect: town.rect(i) }))] : [room, inRoom(room)], r = lid.getBoundingClientRect();
    if (on) wake(stage, list, r.left + r.width / 2, r.top + r.height / 2); else rest(stage, list);
    room.paint(); near?.paint(); town?.paint();
  }
  return { turn, edit, moveIn };
}
