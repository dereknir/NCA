/**
 * 收納房間碰到才用得到的 (/gacha/room/): 近看收藏盤和情景箱、看出處、換一間、存檔、鍵盤走到哪一件。
 * index.astro 在滑鼠、手指、鍵盤碰到這一頁的時候載, 都沒碰就等閒下來; 還沒載到的那一下會記著, 載到照做。
 */
import { RoomLayout, TABLE, cellAt, type Item } from './roomLayout';
import './roomMoves';
import type { Page, start as startEdit } from './roomEdit';
import type { Night } from './roomNight';
import type { Open } from './roomStore';
import type { Thing, Things } from './roomThings';
import type { RoomTower } from './roomTower';
import type { NearKind, StorageRoom, View } from './storageRoom';
import type { Model } from './townLayout';
import type { TownNear } from './townNear';
import type { TrayNear } from './trayNear';

type Spinner = { load(o: Thing, push: number): void; stop(): void };
type ItemCode = { Spinner: new (c: HTMLElement) => Spinner; fillInfo(box: HTMLElement, o: Thing, song: unknown): void };
/** 這一間有哪些小物、擺法從哪裡讀、存到哪裡 */
export interface Store { own(): (id: string) => boolean; read(): any; write(s: object): void }
export type Play = ReturnType<typeof start>;
/** 這一頁現在的樣子 (index.astro) */
export interface State {
  readonly room: StorageRoom; readonly root: HTMLElement; readonly box: HTMLElement; readonly lid: HTMLElement; readonly keys: HTMLElement;
  readonly name: Map<string, Thing>; readonly songs: { id: string }[];
  built: Open; at: number; want: number;   // 開了幾間; 現在這間; 要去的那一間 (圖載好之前還在 at)
  store: Store; own: Set<string>;
  lost: unknown[][]; lostTown: unknown[]; lostBoxed: string[];   // 存檔裡有、現在沒有的小物 (紀錄被換掉了), 照樣留在存檔裡
  edit: boolean;    // 收納箱開著
  inner: boolean;   // 近看的時候才打開的: Esc 先蓋箱子, 再回房間
  stale: boolean;   // 手上拿著東西的時候, 別的分頁改了存檔
  going: boolean;   // 瀏覽紀錄正在退
  // 用到才載的
  things: Things | null; tools: ReturnType<typeof startEdit> | null; near: TrayNear | null; town: TownNear | null; tower: RoomTower | null; night: Night | null; play: Play | null;
  /** 哪一個近看開著 */
  opened(): NearKind | null;
  holding(): boolean;
  floor(n: number): Store; restore(): View | null; fill(): void; setEdit(on: boolean): Promise<void>; zoomUi(): void; again(e: unknown): Promise<void>;
}

export function start(page: State) {
  const { room, root, box, lid, keys, name, opened, holding, fill, setEdit, zoomUi } = page, { vp, layout: L, data } = room;
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T, ghost = $('srGhost');
  const UI = { tray: { vp: $('srNear'), cv: 'srNearCv', keys: $('srNearKeys') }, town: { vp: $('srTown'), cv: 'srTownCv', keys: $('srTownKeys') } };

  let waving = 0;
  const hooks = {
    edit: () => page.edit && !!page.tools,
    turn: (it: Item | Model, dk: number) => page.tools?.turn(it, dk) ?? 0,
    /** 還蓋著就想拖: 蓋子自己掀一下、晃一晃 */
    tug() { lid.classList.remove('tug', 'shut'); void lid.offsetWidth; lid.classList.add('tug'); clearTimeout(waving); waving = window.setTimeout(() => lid.classList.remove('tug'), 800); },
    overBox(x: number, y: number) {
      return [lid, box].some(el => { const r = el.getBoundingClientRect(); return x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 8 && y <= r.bottom + 8; });
    },
    ghost(id: string | null, x: number, y: number) {
      ghost.hidden = !id;
      if (id) { page.things!.art(ghost.firstElementChild as HTMLElement, id); ghost.style.transform = `translate(${x}px, ${y}px)`; }
    },
    open: (id: string) => void details(id),
    changed(it?: Item | Model) { save(it); fill(); room.paint(); },
    ran() { ring(); },   // 電車自己開走了: 框跟著
  };
  const { turn, overBox, ghost: drift, changed } = hooks;
  Object.assign(room.on, { turn, overBox, ghost: drift, changed, moveIn: (id: string, first: boolean) => void page.tools?.moveIn(id, first) });
  /** 布置 (roomEdit.ts) 要的 */
  const forEdit = (): Page => ({
    room, box, lid, keys: { room: keys, tray: UI.tray.keys, town: UI.town.keys }, edit: () => page.edit, near: () => page.near, town: () => page.town, onTray: page.things!.onTray, can: page.things!.can,
    save, fill, ring, changed, details, openNear, closeNear, own: () => page.own, fresh() { if (page.stale) refresh(); },
  });

  /* ---------- 存檔 ---------- */
  /** 手上拿著的時候不存, 放下再存。拿著的時候別的分頁改過: 先照那邊的擺, 再放回這一件 */
  function save(it?: Item | Model) {
    if (holding()) return; if (page.stale) refresh(it);
    const T = room.town, items = L.items.map(i => [i.id, ...L.spotOf(i), i.k]);
    const boxed = [...L.town ? [...page.own].filter(id => T.has(id) && !T.items.some(i => i.id === id)) : [], ...page.lostBoxed];   // 訪客自己從情景箱收起來的: 下次不自動擺回去
    const s = { v: 1, view: room.view, items: [...items, ...page.lost.filter(r => !L.items.some(i => i.id === r[0]))], town: [...T.items.map(i => [i.id, i.x, i.y, i.k]), ...page.lostTown], ...boxed.length && { boxed } };
    page.store.write(s);
    void page.tower?.update(page.at, Object.assign(new RoomLayout(data.things), { items: L.items.map(i => ({ ...i })), tray: L.tray, town: L.town, models: T.items.map(i => ({ ...i })) })).catch(() => {});
    if (page.want >= page.built.rooms) void go(0);   // 手上拿著的時候件數變少, 這一間關了
  }

  /** 照別的分頁存的擺, 再放回剛放手的那一件。正在開的電車照這一頁的 */
  function merge(it?: Item | Model) {
    const T = room.town, mine = it && L.items.includes(it as Item) ? { ...it as Item } : null, v = (i: Item) => i.on === 'wall' ? i.z : i.y, cars = T.items.filter(i => i !== it && i.run), model = it && T.has(it.id) ? it as Model : null, inside = !!model && T.items.includes(model);
    page.stale = false; page.restore(); for (const c of cars) T.keep(c);
    if (model && L.town) { if (!inside) T.items = T.items.filter(i => i.id !== model.id); else if (page.own.has(model.id)) T.keep(model, true); }   // 剛收起來的、剛放進去的, 也照這一頁的
    const old = it && L.items.find(i => i.id === it.id);
    if (old && mine && old.id === TABLE) { L.turn(old, mine.k - old.k); L.hop(old, mine.x, v(mine)) || L.slide(old, mine.x, v(mine)); return; }
    if (old) L.remove(old, ...L.kids(old));
    if (mine?.on === 'tray' && !L.tray) L.raise('tray');
    if (mine && page.own.has(mine.id) && (mine.on === 'tray' ? L.seat(mine, mine.u, mine.v) : L.put(mine, mine.on, mine.x, v(mine), 20))) L.add(mine);
  }

  function refresh(it?: Item | Model) {
    const was = root.contains(document.activeElement);
    merge(it); const kind = opened(); if (kind && !L[kind]) closeNear();
    fill(); room.paint(); page.near?.paint(); page.town?.paint();
    if (was && document.activeElement === document.body) (opened() ? $('srBack') : lid).focus({ preventScroll: true }); else ring();   // 焦點那一件不在了
  }

  /* ---------- 小樓: 點別間, 大畫面就換成那一間 (roomTower.ts) ---------- */
  /** 換一組擺法, 整間重畫。回傳原本的那一組 */
  function swap(to: Store) { const was = page.store; closeNear(); page.store = to; page.night?.enter(); refresh(); return was; }

  const wait = (ms: number) => new Promise(r => setTimeout(r, ms)), calm = matchMedia('(prefers-reduced-motion: reduce)');
  let trip = 0;   // 又點了別間, 前一次的就不算
  async function go(n: number) {
    if (n === page.want || n >= page.built.rooms || holding() || opened()) return;
    page.want = n; page.tower?.walk(n); const away = n !== page.at, now = ++trip; vp.inert = box.inert = away; root.classList.toggle('leaving', away); if (!away) { room.door.slide(0); room.paint(); return; }
    const to = page.floor(n), mine = to.own(), rows = to.read()?.items, ids = (Array.isArray(rows) ? rows : []).map(r => r?.[0]).filter(id => room.has(id) && mine(id));
    await Promise.all([calm.matches || wait(170), Promise.race([Promise.allSettled(ids.map(id => room.fetch(id))), wait(2500)])]);   // 太慢就先換過去, 圖到了再補上
    while (room.taking.size && now === trip) await wait(20);   // 剛從收納箱點出來的還在載: 先放進這一間
    if (now !== trip) return;
    page.at = n; swap(to); room.door.slide(0); if (page.edit === !!L.items.length) void setEdit(!page.edit); room.draw(); save(); zoomUi();   // 空的房間一進去就是打開的, 其他是觀賞
    vp.inert = box.inert = false; root.classList.remove('leaving');
  }

  /* ---------- 近看: 收藏盤、情景箱, 一次開一個 ---------- */
  /** 情景箱擺上櫃頂, 有的模型都站進去, 靠近看 */
  async function openNear(kind: NearKind) {
    if (opened() === kind) { page[kind === 'tray' ? 'near' : 'town']!.paint(); return; }
    closeNear(true); page.inner = false; const here = page.store, from = document.activeElement as HTMLElement;
    const r = room.nearRect(kind), { vp: el, cv } = UI[kind], c = $<HTMLCanvasElement>(cv);
    if (r) { el.style.setProperty('--ox', `${r.x + r.w / 2}px`); el.style.setProperty('--oy', `${r.y + r.h / 2}px`); }
    try {
      let n: TrayNear | TownNear;
      if (kind === 'tray') n = page.near ??= await (await import('./turn')).tray(L, el, c, { ...hooks, close: closeNear });
      else n = page.town ??= await (await import('./turn')).town(room.town, el, c, { ...hooks, close: closeNear, save });
      Object.assign(window, { [`__${kind}`]: n });
      await left(); if (opened() || page.store !== here || page.want !== page.at) return;   // 載的時候去了別間
      const ready = n.open(); nearUi(kind, true); step(); await ready; listNear(); } catch (e) { if (opened() === kind) closeNear(); if (document.activeElement === document.body && keys.contains(from)) from.focus(); void page.again(e); }
  }
  function nearUi(kind: NearKind, on: boolean) { swapped = performance.now(); UI[kind].vp.hidden = $('srDim').hidden = !on; vp.inert = on; $('srViews').hidden = on; $('srBack').hidden = !on; $('srTower').hidden = on; zoomUi();
    const g = box.querySelector<HTMLElement>('.' + kind), to = on ? [(g?.offsetLeft ?? 0) - 6, (g?.offsetTop ?? 0) - 6] : scrolled; if (on) scrolled = [box.scrollLeft, box.scrollTop]; box.scrollTo(to[0], to[1]);   // 捲到亮著的那一塊
  }
  let scrolled = [0, 0], swapped = -1e9;   // 上一次換畫面的時間
  /** pop: 瀏覽紀錄不用退 (按上一頁來的, 或是要換開另一個) */
  function closeNear(pop = false) {
    const kind = opened(), held = page.near?.holding; if (!kind) return;
    const back = UI[kind].vp.contains(document.activeElement) || document.activeElement === $('srBack');
    (kind === 'tray' ? page.near : page.town)!.close(); nearUi(kind, false); if (held) fill(); room.paint(); if (back) keys.querySelector<HTMLElement>(`[data-id="${kind}"]`)?.focus();
    if (!pop) step();
  }
  // 近看和小卡在瀏覽紀錄裡各記一步, 按一次上一頁關一層。都在點下去的時候記: 沒有點過、網頁自己補的, Chrome 的上一頁會跳過
  const depth = () => history.state?.depth ?? 0, layers = () => +!!opened() + +dlg.open;
  /** 紀錄跟上現在開了幾層: 多開的記一步, 自己關掉的退回去 (重新整理之後沒了的, index.astro 開頁就退) */
  const step = () => { const n = layers(), d = n - depth(); if (d > 0) history.pushState({ depth: n }, ''); else if (d && !page.going) { page.going = true; history.go(d); } };
  /** 等它退完, 才能再記下一步 */
  const left = async () => { for (let n = 50; page.going && n--;) await new Promise(r => setTimeout(r, 9)); page.going = false; };
  addEventListener('popstate', () => { page.going = false; while (depth() < layers()) if (dlg.open) dlg.close(); else closeNear(true); step(); });
  $('srBack').onclick = $('srDim').onclick = () => closeNear();

  /* ---------- 點一下看出處 (轉盤和說明跟扭蛋頁同一支, 第一次點才載) ---------- */
  const dlg = $<HTMLDialogElement>('srDlg'), code = `${location.origin}/gacha/item.js`;
  let spin: Spinner | null = null;
  async function details(id: string) {
    const m = await import(/* @vite-ignore */ code).catch(page.again) as ItemCode | void, o = name.get(id)!; if (!m) return;
    const { Spinner, fillInfo } = m;
    await left(); if (dlg.open) return;
    spin ??= new Spinner($('srSpin'));
    fillInfo($('srInfo'), o, page.songs.find(s => s.id === o.song)); spin.load(o, 2.4); swapped = performance.now(); dlg.showModal(); step(); dlg.focus();   // 不要一打開就框住關閉鈕
  }
  // 手指放開就開了, 瀏覽器補的那一下 click 才到, 會落在剛開的小卡上 (關掉它, 或走它的連結): 沒有重新按下去的不算
  addEventListener('pointerdown', () => { swapped = -1e9; }, true);
  addEventListener('click', e => { if (e.detail && e.timeStamp - swapped < 500) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  dlg.addEventListener('click', e => { if ((e.target === dlg && e.detail < 2) || (e.target as Element).closest('.sh-x')) dlg.close(); });
  dlg.addEventListener('close', () => { spin?.stop(); step(); });

  /* ---------- 鍵盤: Tab 走到一件, Enter 看出處。布置的時候 Enter 是轉, 其他的鍵在 roomEdit.ts ---------- */
  function listNear() {
    const { near, town } = page;
    if (near?.opened) page.things!.sync(UI.tray.keys, near.items.map(i => [i.id, name.get(i.id)!.name, 'ArrowUp ArrowDown ArrowLeft ArrowRight Delete'])); if (town?.opened) page.things!.sync(UI.town.keys, room.town.items.map(i => [i.id, name.get(i.id)!.name, 'ArrowUp ArrowDown ArrowLeft ArrowRight R Delete']));
  }
  const place = (i: Item) => typeof i.on === 'number' ? `長邊櫃第 ${i.on} 格` : { floor: '地上', table: '矮桌', top: '長邊櫃上', wall: '牆上', tray: `收藏盤第 ${i.on === 'tray' ? cellAt(i.u!, i.v!) + 1 : 0} 格` }[i.on];
  const ring = () => {
    const open = opened(), b = (open ? UI[open].keys : keys).querySelector<HTMLElement>(':focus');
    if (b && open === 'town') { const r = page.town!.rect(room.town.items.find(i => i.id === b.dataset.id)!); if (r) b.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`; return; }
    const i = b && L.items.find(i => i.id === b.dataset.id), r = i ? (page.near?.opened ? page.near : room).rect(i) : b && room.nearRect(b.dataset.id as NearKind);
    if (b && i) b.ariaLabel = `${name.get(i.id)!.name}，${place(i)}`;
    if (b && r) b.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`;
  };
  const press = (i?: Item | Model) => { if (i) if (page.edit) { turn(i, 1); ring(); } else void details(i.id); };
  root.addEventListener('keydown', e => { if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault(); }, true);   // 按住不放只算一下
  const focused = (el: EventTarget | null) => L.items.find(i => i.id === (el as HTMLElement).dataset.id);
  /** 房間裡的: 走到 (el), 或按下去 (click) */
  function key(el: HTMLElement, click: boolean) {
    const i = focused(el), id = el.dataset.id as NearKind;
    if (!click) { vp.scrollTo(0, 0); if (i) room.reveal(i); else room.reach(room.nearRect(id)); ring(); }
    else if (id === 'tray' || id === 'town') void openNear(id).then(() => (UI[id].keys.firstElementChild as HTMLElement | null ?? $('srBack')).focus()); else press(i);
  }
  for (const { vp } of Object.values(UI)) vp.addEventListener('zoom', () => { ring(); zoomUi(); });
  UI.tray.keys.addEventListener('focusin', e => { UI.tray.vp.scrollTo(0, 0); const i = focused(e.target); if (i) page.near!.reach(page.near!.rect(i)); ring(); });
  UI.tray.keys.addEventListener('click', e => press(focused(e.target)));
  const model = (e: Event) => room.town.items.find(i => i.id === (e.target as HTMLElement).dataset.id);
  UI.town.keys.addEventListener('focusin', e => { UI.town.vp.scrollTo(0, 0); const i = model(e); if (i) page.town!.reach(page.town!.rect(i)); ring(); });
  UI.town.keys.addEventListener('click', e => press(model(e)));

  Object.assign(window, { __swap: swap });
  return { tug: hooks.tug, details, openNear, closeNear, go, save, refresh, ring, listNear, key, forEdit };
}
