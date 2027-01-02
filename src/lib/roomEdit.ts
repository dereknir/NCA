/**
 * 收納房間的布置 (收納箱打開才載): 從收納箱拿東西出來、轉、鍵盤。觀賞的時候都不會動。
 * 鍵盤: Tab 走到一件, 方向鍵移動 (Shift 細調), R 或 Enter 轉, PageUp / PageDown 換一面, Delete 收回去。
 */
import './roomPlay';   // 擺放規則的另一半在那一包裡
import { flat, quarter, sway, tall, type Side } from './quarter';
import { dress, inRoom, rest, wake, type Loose } from './roomFeel';
import { Hand } from './roomHand';
import { type Item, type Where } from './roomLayout';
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
  const L = room.layout, T = room.town, hand = room.hand = new Hand(room), still = matchMedia('(prefers-reduced-motion: reduce)'), wait = { quarter: 260, sway: 380 };
  const find = (el: HTMLElement, id: string) => el.querySelector<HTMLElement>(`[data-id="${id}"]`);

  /* ---------- 轉 ---------- */
  const ease = (t: number) => t * t * (3 - 2 * t);
  /** 從第 k 面轉 n 個四分之一圈: look 是每一面的樣子; go(t) 是佔位的中心離終點多遠 (像素) */
  const play = (stage: Stage, it: Item | Model, view: 'iso' | 'front' | 'town', k0: number, n: number, look: (k: number) => Side, P: ReturnType<typeof flat>, go: (t: number) => number[]) => {
    if (still.matches) return;
    const ks = path(k0, n), sides = ks.map(look), end = sides.at(-1)!, [cx, cy] = P(end.w / 2, end.d / 2), all = sides.length - 1;
    stage.play(it, wait.quarter * Math.sqrt(all), u => {
      const t = ease(u), k = Math.min(all - 1, Math.floor(t * all)), f = t * all - k, p = room.between?.({ id: it.id, view, from: ks[k], to: ks[k + 1], t: f, P }) ?? (n > 0 ? quarter(sides[k], sides[k + 1], f, P) : quarter(sides[k + 1], sides[k], 1 - f, P));
      return { ...p, ax: p.ax - Math.round(cx), ay: p.ay - Math.round(cy) };
    }, u => go(ease(u)));
  };
  const shake = (stage: Stage, it: object, p: Pic | undefined, hung = false) => { if (still.matches) return; if (stage.sway) stage.sway(it, wait.sway); else if (p) stage.play(it, wait.sway, t => sway(p, t, hung)); };
  const path = (k: number, n: number) => Array.from({ length: Math.abs(n) + 1 }, (_, m) => (k + m * Math.sign(n) + 8) % 4);
  /** h: 高 (公分); 沒有的從圖量 */
  const side = (p: Pic, [w, d, h]: number[], P: ReturnType<typeof flat>): Side => { const c = P(w / 2, d / 2), s = { p, x: p.ax + c[0], y: p.ay + c[1], w, d }; return { ...s, low: h ? h < .7 * Math.min(w, d) : tall(s, P) < .3 * p.w }; };

  function turnItem(it: Item, dk: number) {
    const P = flat(room.view === 'iso', 2), all = [it, ...L.kids(it)], mid = (o: Item) => { const [w, d] = L.dims(o.id, o.k); return [o.x + w / 2, o.y + d / 2]; };
    const was = all.map(o => ({ k: o.k, at: mid(o), ready: room.body(o) })), n = L.spin(it, dk), from = was[0].at, to = mid(it);
    if (!n) shake(room, it, was[0].ready, ['wall', 'hook', 'hang'].includes(L.kinds[it.id].rest));
    else all.forEach((o, m) => {   // 桌上的繞著桌子走
      const a = was[m], b = mid(o), x = a.at[0] - from[0], y = a.at[1] - from[1]; if (!a.ready) return;
      const on = (t: number) => { const r = t * n * Math.PI / 2, c = Math.cos(r), s = Math.sin(r); return [from[0] + (to[0] - from[0]) * t + x * c - y * s, from[1] + (to[1] - from[1]) * t + x * s + y * c]; }, [ex, ey] = on(1);
      play(room, o, room.view, a.k, n, k => side(room.body({ ...o, k })!, L.dims(o.id, k), P), P, t => { const q = on(t); return P(q[0] + (b[0] - ex) * t - b[0], q[1] + (b[1] - ey) * t - b[1]); });
    });
    return n;
  }
  function turnModel(it: Model, dk: number) {
    const near = page.town()!, P = flat(true, 12), mid = () => [(it.box[0] + it.box[2]) / 2, (it.box[1] + it.box[3]) / 2], k = it.k, from = mid(), ready = near.pics(it)?.[0], n = near.rotate(it, dk), to = mid();
    if (!n) shake(near, it, ready);
    else if (ready) play(near, it, 'town', k, n, k => side(near.pics({ ...it, k })![0], T.turn({ id: it.id, k }).fp, P), P, t => P((from[0] - to[0]) * (1 - t), (from[1] - to[1]) * (1 - t)));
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
    if (!it && !room.taking.has(id)) { page.fill(); find(box, id)?.classList.add('no'); }
    if (it?.on === 'tray') { await page.openNear('tray'); if (!e.detail) find(keys.tray, it.id)?.focus(); return; }
    if (it) page.closeNear();
    if (it && !e.detail) find(keys.room, it.id)?.focus();   // 鍵盤拿出來的: 接著就能移動它
  });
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
    const dir = arrow(e, e.shiftKey ? 1 : 5), wall = i.on === 'wall';
    if (dir) L.slide(i, i.x + dir[0], (wall ? i.z : i.y) + (wall ? -dir[1] : dir[1]));
    else if (e.key === 'PageUp' || e.key === 'PageDown') {
      const faces: Where[] = ['floor', 'table', 1, 2, 3, 4, 5, 6, 7, 8, 'top'], n = faces.indexOf(i.on), s = e.key === 'PageUp' ? 1 : -1;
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
