/** 布置的時候, 晚上多畫的 (nightLight.ts 用, 打開箱子才載): 手上和正在動的東西多亮、挪走之後露出來的地方、能動的一圈亮邊 */
import { AMB, BULB, ON_THING, POWER, inside, spotKey, type Lit, type NightLight, type Thing } from './nightLight';
import type { Tone, V3 } from './roomNight';
import { blit, canvas, loose, type Pic } from './stage';

type Entry = NightLight['room']['stack'][0];

/** 一個點大概多亮 (手上的、正在動的東西整件用一個顏色) */
export function glint(N: NightLight, b: number[], tone: Tone, step: number): V3 {
  const { lamps } = N, x = (b[0] + b[3]) / 2, y = (b[1] + b[4]) / 2, z = b[2] + (b[5] - b[2]) * .6, up = step === 1 || step === 2, out: V3 = [0, 0, 0], e = up && tone !== 'h' ? ON_THING[step][0] + ON_THING[step][1] * N.under(x, y, z, 0, .6, .8, .35, 1.15, 300) : 0, bean = step ? N.under(x, y, z, 0, .6, .8, .25, 1.1, 300) * .3 * (tone === 'h' ? .3 : 1) : 0, hue = BULB[up && tone === 'h' ? 1 : 3];
  for (let a = 0; a < 3; a++) {
    let s = 0; for (const l of lamps) { const R = l.g.r * 1.3, d2 = (l.at[0] - x) ** 2 + (l.at[1] - y) ** 2 + (l.at[2] - z) ** 2; if (d2 < R * R) s += l.g.p * (1 - d2 / (R * R)) ** 2 / (1 + d2 / (l.g.r * .5) ** 2) * .7 * l.col[a] * POWER[tone]; }
    out[a] = Math.min(.97, Math.max(up ? e * BULB[step][a] + s * .5 : 0, AMB[tone].thing[a] + bean * hue[a] + s));
  }
  return out;
}

const papers = new WeakMap<NightLight, Map<string, HTMLCanvasElement>>();
/** 挪走、拿在手上、跳起來的: 光圖在它原來的地方還是小物的亮度, 露出來的牆和地會太亮, 先乘回差多少 */
export function vacate(N: NightLight, g: CanvasRenderingContext2D, lit: Lit, tone: Tone, step: number) {
  const { room } = N, mine = papers.get(N) ?? papers.set(N, new Map()).get(N)!, now = new Map(room.stack.flatMap(e => { const i = inside(e); return i ? [[i.id, e] as [string, Entry]] : []; })), same = (t: Thing) => { const e = now.get(t.id); return !!e && lit.snap.get(t.id) === spotKey(inside(e)!); };
  const off = lit.things.filter(t => lit.snap.has(t.id) && !same(t)), all = off.map(t => t.id).join(), key = `${tone}${step === 1 || step === 2 ? step : 0}`, white = [1, 1, 1] as V3;
  for (const t of lit.things) {
    const moved = off.includes(t), e = now.get(t.id); if (!moved && (!e || !lit.snap.has(t.id) || (e.x === t.x && e.y === t.y))) continue;
    const name = `${t.id} ${moved ? all : ''}`; let c = lit.left.get(name);
    if (!c) {
      let paper = mine.get(key); if (!paper) { const [wall, wood, thing] = N.about(tone, step), part = (v: V3) => v.map((q, a) => Math.min(1, q / thing[a])) as V3; mine.set(key, paper = N.paper(part(wall), part(wood), white).canvas); }
      const at = lit.things.indexOf(t), { w, h } = t.pic, s = N.cut(t.pic, t.x, t.y, t.clip, lit.things.slice(at + 1).map(o => ({ pic: o.pic, x: o.x, y: o.y, cell: o.clip }))); s.globalCompositeOperation = 'source-in'; s.drawImage(paper, -t.x, -t.y);
      for (const o of lit.things.slice(0, at)) if (!(moved && off.includes(o)) && o.x < t.x + w && o.y < t.y + h && o.x + o.pic.w > t.x && o.y + o.pic.h > t.y) { const q = canvas(w, h); blit(q, o.pic, o.x - t.x, o.y - t.y); q.globalCompositeOperation = 'source-in'; q.fillStyle = '#fff'; q.fillRect(0, 0, w, h); s.globalCompositeOperation = 'source-atop'; s.drawImage(q.canvas, 0, 0); }   // 後面是別的東西: 一樣亮
      lit.left.set(name, c = s.canvas);
    }
    g.globalCompositeOperation = 'multiply'; g.drawImage(c, t.x, t.y); g.globalCompositeOperation = 'source-over';
  }
}

const sheet = canvas();   // 亮邊和格線, 每次重複用
/** 布置: 能動的一圈亮邊、地板的格線 (roomFeel.ts)。光是乘上去的, 先畫會跟著暗掉, 所以最後才疊; 被擋住的挖掉 */
export function trim(N: NightLight, g: CanvasRenderingContext2D, step: number) {
  const { room } = N, c = sheet, { rim, mat } = loose, s = room.zoom.s; if (!rim) return;
  const { width: W, height: H } = g.canvas; if (c.canvas.width !== W || c.canvas.height !== H) { c.canvas.width = W; c.canvas.height = H; } else c.clearRect(0, 0, W, H);
  const cut = (g: CanvasRenderingContext2D, p: Pic, x: number, y: number) => { g.globalCompositeOperation = 'destination-out'; blit(g, p, x, y); g.globalCompositeOperation = 'source-over'; };
  if (mat) { mat(c); c.globalCompositeOperation = 'destination-in'; c.fillStyle = 'rgb(0 0 0 / .6)'; c.fillRect(0, 0, W, H); c.globalCompositeOperation = 'source-over'; }
  for (const e of room.stack) {
    const { it, x, y, cell } = e, pic = N.shape(e); if (!cell) { if (it) rim(c, pic, x, y, s); cut(c, pic, x, y); continue; }
    const q = canvas(cell.pic.w, cell.pic.h); rim(q, pic, x - cell.x, y - cell.y, s); cut(q, pic, x - cell.x, y - cell.y); q.globalCompositeOperation = 'destination-in'; blit(q, cell.pic, 0, 0); c.drawImage(q.canvas, cell.x, cell.y);
  }
  g.globalAlpha = step === 1 || step === 2 ? .9 : .6; g.drawImage(c.canvas, 0, 0); g.globalAlpha = 1;
}

/** 指著收藏盤、情景箱的亮邊, 前面的東西擋掉的挖掉 */
export function halo(N: NightLight, g: CanvasRenderingContext2D) {
  const { room } = N; for (const e of room.stack) if (e.near && e.near === room.glow && e.pic === room.artOf(e.near)?.body[0]) { const c = canvas(e.pic.w + 16, e.pic.h + 16); room.edge(e.pic, 8, 8, c); c.globalCompositeOperation = 'destination-out'; for (const o of room.stack.slice(room.stack.indexOf(e) + 1)) if (o.near !== e.near) blit(c, N.shape(o), o.x - e.x + 8, o.y - e.y + 8); g.drawImage(c.canvas, e.x - 8, e.y - 8); }
}
