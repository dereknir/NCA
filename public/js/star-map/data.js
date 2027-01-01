/* data.js — 頁面裡的資料 (scripts/build_star_map.py 灌進去的) → 每顆星在天球上的兩個位置: 散在天上的、排成小物的。
   天球的座標: z 指向天空繞著轉的那一點, x 是從那一點經過天頂往前的方向。世界 = M · Rz(天空轉了多少) · 天球。 */
import { RAD, cross, dot, hash, spin, unit } from './math.js';

/** 焦距, 單位是格: 從天衛五看天王星約 22.7 度寬, 地面圖上畫 92 格。站著、躺著、聚起來都是同一個鏡頭 */
export const F = 204, DETAIL = 3;   // 焦距是幾格; 小物的圖三點是一格
/** 站著的畫面上的一格 (地平線正前方是 0,0) 對到哪個方向。立體投影, 小範圍的形狀不變形 */
const plate = (x, y) => { const a = x / (2 * F), b = y / (2 * F), k = a * a + b * b; return [2 * a / (1 + k), (1 - k) / (1 + k), 2 * b / (1 + k)]; };

// 天衛五永遠同一面朝著天王星, 天空繞著天王星的自轉軸轉。軸的方向從圖上那條環的斜度算出來 (環就是赤道, 離軸 90 度)
const URANUS = plate(150, 7.5);
const along = plate(150 - 5.6, 7.5 + 13).map((v, i) => v - URANUS[i]), off = dot(along, URANUS);
const axis = unit(cross(URANUS, unit(along.map((v, i) => v - URANUS[i] * off))));
const pole = axis[2] > 0 ? axis : axis.map(v => -v);
const front = unit([-pole[0] * pole[2], -pole[1] * pole[2], 1 - pole[2] * pole[2]]), side = cross(pole, front);
export const M = [0, 1, 2].map(r => [front[r], side[r], pole[r]]);
/** 天空往哪一邊轉: 星星從天王星旁邊往上升 */
export const TURN = cross(pole, URANUS)[2] > 0 ? 1 : -1;
/** 天球 → 世界 @param {number} a 天空轉了多少 */
export const toWorld = (v, a) => { const [x, y, z] = spin(v, a); return M.map(m => m[0] * x + m[1] * y + m[2] * z); };
/** 只有感嘆詞的句子 (Ah、Oh oh、あーあー): 不拿來當一首歌的代表 */
const CRY = /^(?:[\s\p{P}ー~]|a+h*|o+h+|u+h+|wo+w*|hey+|ay+|ye+a+h*|l+a+|[あぁおぉうぅえぇらっ])+$/u;
const isCry = ja => CRY.test(ja.normalize('NFKC').toLowerCase());
const toSky = v => [0, 1, 2].map(c => M[0][c] * v[0] + M[1][c] * v[1] + M[2][c] * v[2]);

/** 赤經、赤緯 (度) → 天球上的方向 */
export const point = (ra, dec) => { const r = ra * RAD, d = dec * RAD; return [Math.cos(d) * Math.cos(r), Math.cos(d) * Math.sin(r), Math.sin(d)]; };
/** 小物放在這裡的時候, 哪邊是正的: c 中心、r 右、u 上。同一圈的並排著, 鄰居之間差不多都是正的 */
export function place(ra, dec) {
  const d = toWorld(point(0, dec), 0), s = Math.sqrt(1 - d[1] * d[1]), a = Math.atan2(d[0], d[2]);
  const at = v => spin(toSky(v), ra * RAD);
  return { ra, dec, c: at(d), r: at([Math.cos(a), 0, -Math.sin(a)]), u: at([d[1] * Math.sin(a), -s, d[1] * Math.cos(a)]) };
}

/** @param {{ songs: any[], echo: number[][] }} data echo 一條: 兩句的號碼, 各自呼應的字從第幾個字開始、到第幾個字 */
export function readData(data) {
  const lines = [], albums = [...new Set(data.songs.map(s => s.album))];
  const songs = data.songs.map((s, k) => {
    const first = lines.length, [x, y, w, h] = s.fig;
    for (const [idx, ja, zh, n, mag, ra, dec, gx, gy] of s.lines) {
      const i = lines.length, r = hash(i);
      lines.push({ ja, zh, n, mag, song: k, key: `${s.id.replace('nishina-', '')}.${idx}`, dome: point(ra, dec),
        grid: [(gx - (w - 1) / 2) / (2 * F * DETAIL), ((h - 1) / 2 - gy) / (2 * F * DETAIL)],
        // 多亮的時候才看得到 (越小越先出來)、亮度
        faint: [9, 3.3 + r * 1.1, 2.5, 1.7, 1, .3][mag], light: mag > 1 ? 1 : .74 + .26 * hash(i + 5) });
    }
    const ids = lines.map((_, i) => i).slice(first), words = ids.filter(i => !isCry(lines[i].ja)), home = place(...s.at);
    return { k, id: s.id, title: s.title, tint: Math.min(albums.indexOf(s.album), 2), w: w / DETAIL, h: h / DETAIL, art: { from: [x, y], wh: [w, h] }, small: { box: s.small, stars: s.lines.map(l => [l[7], l[8]]) }, ids, home, slot: home,
      brightest: (words.length ? words : ids).reduce((a, b) => lines[b].mag > lines[a].mag ? b : a) };
  });
  const echo = lines.map(() => []);
  for (const [a, b, p, n, q, m] of data.echo) { const mine = lines[a].ja.slice(p, n), theirs = lines[b].ja.slice(q, m); echo[a].push({ i: b, mine, theirs }); echo[b].push({ i: a, mine: theirs, theirs: mine }); }
  // 三圈是歌的位置; 其他空位鋪滿整片天, 推到哪裡都有地方放小物
  const spare = [[-22, 15], [66, 7], [-44, 12], [88, 1], [-66, 7], [-88, 1]].flatMap(([dec, n]) => Array.from({ length: n }, (_, i) => place((i + .5) * 360 / n, dec)));
  return { songs, lines, echo, slots: [...songs.map(s => s.home), ...spare] };
}
