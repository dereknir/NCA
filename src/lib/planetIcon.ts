/**
 * 選單每一項右邊的小行星 (16×16 畫素): 跟那一頁標題旁的大行星同一組顏色, 取代原本的行星名稱。
 * 大小照真的順序排 (太陽、木星最大, 火星的兩顆衛星最小), 光從左上來; 土星有環, 小行星帶是幾塊石頭, 地球軌道多一顆人造衛星。
 * BaseLayout (建站時) 和 /site-index.json (site-shell.js 補頁首用) 都從這裡拿。
 */
type RGB = number[];
const N = 16;
// 直徑 (畫素)
const SIZE: Record<string, number> = { sun: 14, jupiter: 14, saturn: 9, uranus: 11, neptune: 11, earth: 10, orbit: 10, venus: 10, mars: 9, mercury: 7, moon: 7 };
// 火星的兩顆衛星不是圓的
const LUMPS: Record<string, string[]> = {
  phobos: ['.0011..', '000111.', '0011312', '1111132', '1131122', '.111222', '..222..'],
  deimos: ['.001..', '00111.', '011112', '111132', '.11222', '..22..'],
};
const LAND = ['..........', '..LLL.....', '.LLLL..L..', '.LLL..LLL.', '..L....LL.', '...LL.....', '...LLL..L.', '....LL....', '....L.....', '..........'];
// 石頭: x, y, 一列一列的顏色 (0 最亮)
const ROCKS: [number, number, string[]][] = [[0, 9, ['.01.', '0112', '.22.']], [6, 6, ['011', '122']], [11, 3, ['.01.', '0112', '.122']], [6, 12, ['01', '12']], [12, 9, ['1']], [4, 6, ['2']], [9, 2, ['1']]];

export function planetIcon(id: string, p: { palette: RGB[] }): string {
  const c = p.palette, grid: (RGB | null)[][] = Array.from({ length: N }, () => Array<RGB | null>(N).fill(null));
  const put = (x: number, y: number, k: RGB) => { if (x >= 0 && y >= 0 && x < N && y < N) grid[y][x] = k; };
  const stamp = (x: number, y: number, rows: string[]) => rows.forEach((r, j) => [...r].forEach((k, i) => { if (k !== '.') put(x + i, y + j, c[+k]); }));

  if (id === 'belt') ROCKS.forEach(([x, y, rows]) => stamp(x, y, rows));
  else if (LUMPS[id]) stamp(Math.floor((N - LUMPS[id][0].length) / 2), Math.floor((N - LUMPS[id].length) / 2), LUMPS[id]);
  else {
    const d = SIZE[id] ?? 9, r = d / 2, at = Math.floor((N - d) / 2), wet = id === 'earth' || id === 'orbit';
    const inside = (x: number, y: number) => ((x + .5 - at - r) / r) ** 2 + ((y + .5 - at - r) / r) ** 2 <= 1.01;
    for (let y = at; y < at + d; y++) for (let x = at; x < at + d; x++) {
      if (!inside(x, y)) continue;
      const u = (x + .5 - at - r) / r, v = (y + .5 - at - r) / r;
      if (id === 'sun') { const q = u * u + v * v; put(x, y, q < .36 ? c[0] : q < .8 ? c[1] : c[2]); continue; }
      const lit = -(u + v) * .62 + Math.sqrt(Math.max(0, 1 - u * u - v * v)) * .5;   // 左上亮、右下暗
      let k = lit > .88 ? 0 : lit > .1 ? 1 : lit > -.45 ? 2 : 3;
      if (wet) { put(x, y, LAND[y - at][x - at] === 'L' ? c[k < 2 ? 2 : 3] : c[k === 0 ? 0 : k < 3 ? 1 : 4]); continue; }
      if (id === 'jupiter' && [4, 5, 9].includes(y - at)) k = Math.min(3, k + 1);      // 雲帶
      put(x, y, c[k]);
    }
    if (id === 'jupiter') { put(at + 8, at + 7, c[3]); put(at + 9, at + 7, c[3]); put(at + 8, at + 8, c[3]); put(at + 9, at + 8, c[3]); }   // 大紅斑
    if (id === 'saturn') for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {   // 環斜一點, 後面那半被星球擋住
      const X = x + .5 - 7.5, Y = y + .5 - 7.5, a = X * .94 - Y * .34, b = X * .34 + Y * .94, e = (a / 8.1) ** 2 + (b / 2.5) ** 2;
      if (e > .5 && e <= 1.05 && (b > 0 || !inside(x, y))) put(x, y, b > 0 && inside(x, y) ? c[3] : a < 0 ? c[0] : c[1]);
    }
    if (id === 'orbit') { put(13, 2, c[0]); put(14, 1, c[0]); put(12, 1, c[1]); put(14, 3, c[1]); }
  }

  // 同一列同色的併成一條
  let rects = '';
  grid.forEach((row, y) => {
    for (let x = 0; x < N;) {
      const k = row[x]; let w = 1;
      if (!k) { x++; continue; }
      while (x + w < N && row[x + w] === k) w++;
      rects += `<path fill="rgb(${k.join(' ')})" d="M${x} ${y}h${w}v1h-${w}z"/>`;
      x += w;
    }
  });
  return `<svg class="sh-pl" viewBox="0 0 ${N} ${N}" width="${N}" height="${N}" shape-rendering="crispEdges" aria-hidden="true">${rects}</svg>`;
}
