/**
 * 播放頁觀眾席的排法 — 一句歌詞一個座位, 從離舞台最近那一排的最左邊往右、往下接。
 * 建站時 (誰坐哪裡、先留多高) 和瀏覽器 (照視窗多寬排) 用同一份。單位是 px, 圖上一格就是 1px。
 * 這裡只管位置和人, 有沒有現場在 liveHall.ts: 多審一支短片, 空椅變成人, 其他座位的人不會跟著換。
 */
export const SEAT = 26;                    // 座位跟座位的間距
export const ROW = 56;                     // 一排跟下一排差多高
const MOST = 26;                           // 一排最多幾個人

/** 這個寬度一排最多坐幾個: 電腦上兩邊要留走道, 手機坐到滿 */
export const perRow = (width: number, phone: boolean) => Math.max(8, Math.min(MOST, Math.floor((width - (phone ? 27 : 136)) / SEAT)));

/** 每一排幾個人, 盡量平均。電腦上剛好三排又除不盡的, 多出來的放中間那排或前後兩排, 置中以後前後自然錯開半個座位 */
export function rowsOf(n: number, per = MOST, phone = false): number[] {
  const r = Math.ceil(n / per), b = Math.floor(n / r), e = n % r;
  if (!phone && r === 3 && e) return e === 1 ? [b, b + 1, b] : [b + 1, b, b + 1];
  return Array.from({ length: r }, (_, i) => b + (i < e ? 1 : 0));
}

export const RAISED = 104;                 // 舉到頂的手離腳底多高
/** 每一排的腳底離觀眾席的上緣 (舞台前緣) 多遠: 第一排的人手舉到頂, 指尖剛好碰到上緣 */
export const feetOf = (rows: number[]) => rows.map((_, r) => RAISED + r * ROW);
/** 觀眾席多高: 最後一排的腳底下面再留 6 */
export const heightOf = (rows: number[]) => feetOf(rows).at(-1)! + 6;

/** 每一排最左邊那個座位在哪: 整塊置中, 隔壁排差半個座位。自然錯不開的 (人數一樣) 兩邊各讓一點, 挑讓得最少的 */
export function leftsOf(rows: number[], width: number): number[] {
  const mid = rows.map(k => Math.round(width / 2 - k * SEAT / 2)), half = SEAT / 2;
  let best: number[] = [], least = Infinity;
  for (let s = -half; s < half; s++) {
    const move = mid.map((x, r) => { const d = ((mid[0] + s + r % 2 * half - x) % SEAT + SEAT) % SEAT; return d > half ? d - SEAT : d; });
    const cost = Math.max(...move.map(Math.abs)) * 100 + Math.abs(s);
    if (cost < least) { least = cost; best = move; }
  }
  return mid.map((x, r) => x + best[r]);
}

/** 一打開就先留好觀眾席的高度 (座位是程式跑起來以後才排的, 不先留的話下面整塊會往下跳): 每種寬度多高, 寫成 CSS */
export function reserveCss(n: number, selector: string): string {
  const rule = (h: number) => `${selector}{--seats:${h}px}`, tall = (w: number) => { const phone = w <= 760; return heightOf(rowsOf(n, perRow(w, phone), phone)); };
  let last = tall(9999), css = rule(last);
  for (let w = 1023; w > 240; w--) { const h = tall(w); if (h !== last) css += `@media(max-width:${w}px){${rule(last = h)}}`; }
  return css;
}

/** 28 種人, 順序跟圖上一列一列的一樣: [衣服, 髮型, 髮色, 站著多高] */
export const PEOPLE: readonly (readonly [string, string, string, number])[] = [
  ['cream', 'long', 'black', 80], ['white', 'mash', 'soft', 86], ['grey', 'bob', 'dark', 82], ['navy', 'crop', 'black', 88],
  ['black', 'highpony', 'brown', 83], ['olive', 'cap', 'dark', 85], ['camel', 'wavy', 'amber', 79], ['sky', 'block', 'black', 87],
  ['brick', 'twin', 'soft', 81], ['denim', 'half', 'dark', 84], ['cream', 'perm', 'dark', 88], ['lavender', 'bun', 'black', 80],
  ['black', 'beanie', 'brown', 85], ['green', 'longer', 'soft', 82], ['white', 'grey', 'ash', 83], ['pink', 'bobflip', 'beige', 79],
  ['black', 'wolf', 'amber', 87], ['white', 'braid', 'black', 82], ['brick', 'mash', 'black', 86], ['camel', 'lowbun', 'dark', 81],
  ['brick', 'crop', 'brown', 84], ['black', 'layer', 'blond', 85], ['cream', 'bozu', 'black', 88], ['mustard', 'bucket', 'brown', 80],
  ['navy', 'pony', 'black', 83], ['grey', 'perm', 'black', 86], ['white', 'capg', 'dark', 81], ['white', 'wavy', 'red', 84],
];
const DARK = new Set(['black', 'char', 'navy']);

/** 固定的亂數: 同一串字每次都抽到一樣的 */
function dice(key: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 這首歌每個座位坐誰 (PEOPLE 的第幾種)。只看歌曲 id 和第幾句, 同一首歌永遠一樣。
 *  前面 16 個位子裡沒有同一種人 (手機一排 12 到 15 個, 正前後就不會重複), 電腦上正前面那一排附近的也不重複;
 *  隔壁和再隔壁的衣服、髮型、身高盡量不一樣, 每一種人出場的次數也差不多 */
export function castOf(id: string, n: number): number[] {
  const at = rowsOf(n).flatMap((m, r) => Array.from({ length: m }, (_, k) => ({ r, x: k - m / 2 })));
  const out: number[] = [], used = PEOPLE.map(() => 0);
  for (let i = 0; i < n; i++) {
    const roll = dice(`${id}/${i}`), here = at[i], near = new Set(out.slice(-16)), front = new Set(out.filter((_, j) => at[j].r === here.r - 1 && Math.abs(at[j].x - here.x) < 1.7));
    let pick = 0, least = Infinity;
    PEOPLE.forEach(([cloth, hair, tone, tall], k) => {
      let cost = used[k] * 1.6 + roll() * 1.2 + (near.has(k) ? 99 : 0) + (front.has(k) ? 60 : 0);
      out.slice(-2).reverse().forEach((j, d) => {
        const [c, h, t] = PEOPLE[j];
        cost += (c === cloth ? 1.4 : 0) / (d + 1) + (h === hair ? .7 : 0) + (t === tone ? .35 : 0) + (DARK.has(c) && DARK.has(cloth) ? .5 : 0);
      });
      const step = i ? Math.abs(PEOPLE[out[i - 1]][3] - tall) : 9;
      cost += step === 0 ? 2.6 : step === 1 ? 1.6 : 0;
      if (cost < least) { least = cost; pick = k; }
    });
    out.push(pick); used[pick]++;
  }
  return out;
}
