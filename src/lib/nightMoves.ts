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

const papers = new WeakMap<NightLight, Map<string, HTMLCanvasElement>>(), PAD = 40;
const at4 = (d: Float32Array, W: number, H: number, x: number, y: number, a: number) => {   // 四格之間照距離取
  x = Math.min(W - 1, Math.max(0, x)); y = Math.min(H - 1, Math.max(0, y)); const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, I = Math.min(W - 1, i + 1), J = Math.min(H - 1, j + 1);
  return (d[(j * W + i) * 3 + a] * (1 - u) + d[(j * W + I) * 3 + a] * u) * (1 - v) + (d[(J * W + i) * 3 + a] * (1 - u) + d[(J * W + I) * 3 + a] * u) * v;
};
/** 露出來的地方該有的光: 牆、木頭、長邊櫃本來的夜色, 加上旁邊的燈和月光 (扣掉夜色剩下的, 往洞裡補) */
function patch(N: NightLight, lit: Lit, t: Thing, tone: Tone, step: number) {
  const W = t.pic.w + PAD * 2, H = t.pic.h + PAD * 2, dx = PAD - t.x, dy = PAD - t.y, up = step === 1 || step === 2, [wall, wood, thing] = N.about(tone, step), get = (g: CanvasRenderingContext2D) => g.getImageData(0, 0, W, H).data;
  const p = canvas(W, H), l = canvas(W, H), k = canvas(W, H); p.drawImage(N.paper(wall, wood, thing).canvas, dx, dy); l.drawImage(lit.light, dx, dy);
  for (const o of lit.things) { if (o.x + dx > W || o.y + dy > H || o.x + dx + o.pic.w < 0 || o.y + dy + o.pic.h < 0) continue; if (lit.snap.has(o.id)) { blit(k, o.pic, o.x + dx, o.y + dy); continue; } const q = canvas(o.pic.w, o.pic.h); blit(q, o.pic, 0, 0); q.globalCompositeOperation = 'source-in'; q.fillStyle = `rgb(${(up ? thing : AMB[tone].shelf ?? thing).map(v => Math.round(v * 255))})`; q.fillRect(0, 0, o.pic.w, o.pic.h); p.drawImage(q.canvas, o.x + dx, o.y + dy); }
  const P = get(p), L = get(l), K = get(k), levels: { w: number; h: number; d: Float32Array; n: Float32Array }[] = [];
  let w = Math.ceil(W / 4), h = Math.ceil(H / 4), d = new Float32Array(w * h * 3), n = new Float32Array(w * h);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = (y * W + x) * 4; if (K[o + 3] || !L[o + 3] || P[o + 3] < 255) continue; const q = (y >> 2) * w + (x >> 2); n[q]++; for (let a = 0; a < 3; a++) d[q * 3 + a] += L[o + a] - P[o + a]; }
  for (; ;) {
    levels.push({ w, h, d, n }); if (w * h === 1) break; const w2 = Math.ceil(w / 2), h2 = Math.ceil(h / 2), d2 = new Float32Array(w2 * h2 * 3), n2 = new Float32Array(w2 * h2);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * w + x, q = (y >> 1) * w2 + (x >> 1); n2[q] += n[o]; for (let a = 0; a < 3; a++) d2[q * 3 + a] += d[o * 3 + a]; } w = w2; h = h2; d = d2; n = n2;
  }
  for (let v = levels.length; v--;) { const { w, h, d, n } = levels[v], far = levels[v + 1]; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * w + x, c = Math.min(1, n[o] / 8); for (let a = 0; a < 3; a++) d[o * 3 + a] = (n[o] ? d[o * 3 + a] / n[o] * c : 0) + (c < 1 && far ? at4(far.d, far.w, far.h, (x - .5) / 2, (y - .5) / 2, a) * (1 - c) : 0); } }
  const im = p.getImageData(0, 0, W, H), { d: near, w: nw, h: nh } = levels[0]; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = (y * W + x) * 4; if (K[o + 3]) for (let a = 0; a < 3; a++) im.data[o + a] = P[o + a] + at4(near, nw, nh, (x - 1.5) / 4, (y - 1.5) / 4, a); }
  p.putImageData(im, 0, 0); return p.canvas;
}
/** 挪走、拿在手上、跳起來的: 光圖在它原來的地方還是小物的亮度, 露出來的牆和地要換成那裡的光 */
export function vacate(N: NightLight, g: CanvasRenderingContext2D, base: HTMLCanvasElement, lit: Lit, tone: Tone, step: number) {
  const { room } = N, mine = papers.get(N) ?? papers.set(N, new Map()).get(N)!, now = new Map(room.stack.flatMap(e => { const i = inside(e); return i ? [[i.id, e] as [string, Entry]] : []; })), same = (t: Thing) => { const e = now.get(t.id); return !!e && lit.snap.get(t.id) === spotKey(inside(e)!); };
  const small = (t: Thing) => lit.snap.has(t.id), off = lit.things.filter(t => small(t) && !same(t)), all = off.map(t => t.id).join(), key = `${tone}${step === 1 || step === 2 ? step : 0}`, white = [1, 1, 1] as V3;
  for (const t of lit.things) {
    const moved = off.includes(t), e = now.get(t.id); if (!moved && (!e || !small(t) || (e.x === t.x && e.y === t.y))) continue;
    const name = `${t.id} ${moved ? all : ''}`, at = lit.things.indexOf(t), { w, h } = t.pic; let c = lit.left.get(name);
    if (!c) {
      const s = N.cut(t.pic, t.x, t.y, t.clip, lit.things.slice(at + 1).map(o => ({ pic: o.pic, x: o.x, y: o.y, cell: o.clip }))), near = (o: Thing) => o.x < t.x + w && o.y < t.y + h && o.x + o.pic.w > t.x && o.y + o.pic.h > t.y;
      if (moved) {   // 拿走了: 旁邊的光補過來; 後面是別的小物的照舊
        s.globalCompositeOperation = 'destination-out'; for (const o of lit.things.slice(0, at)) if (small(o) && !off.includes(o) && near(o)) blit(s, o.pic, o.x - t.x, o.y - t.y);
        s.globalCompositeOperation = 'source-in'; s.drawImage(patch(N, lit, t, tone, step), -PAD, -PAD);
      } else {
        let paper = mine.get(key); if (!paper) { const [wall, wood, thing] = N.about(tone, step), part = (v: V3) => v.map((q, a) => Math.min(1, q / thing[a])) as V3; mine.set(key, paper = N.paper(part(wall), part(wood), white).canvas); }
        s.globalCompositeOperation = 'source-in'; s.drawImage(paper, -t.x, -t.y);
        for (const o of lit.things.slice(0, at)) if (near(o)) { const q = canvas(w, h); blit(q, o.pic, o.x - t.x, o.y - t.y); q.globalCompositeOperation = 'source-in'; q.fillStyle = '#fff'; q.fillRect(0, 0, w, h); s.globalCompositeOperation = 'source-atop'; s.drawImage(q.canvas, 0, 0); }   // 後面是別的東西: 一樣亮
      }
      lit.left.set(name, c = s.canvas);
    }
    if (!moved) { g.globalCompositeOperation = 'multiply'; g.drawImage(c, t.x, t.y); g.globalCompositeOperation = 'source-over'; continue; }
    const q = canvas(w, h); q.drawImage(base, -t.x, -t.y); q.globalCompositeOperation = 'multiply'; q.drawImage(c, 0, 0); q.globalCompositeOperation = 'destination-in'; q.drawImage(c, 0, 0); g.drawImage(q.canvas, t.x, t.y);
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
