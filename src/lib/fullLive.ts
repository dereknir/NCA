/**
 * 完整 Live — 排段規則 (建站時判斷哪些歌能完整播, 瀏覽器播放 / 出錯換片也用同一份)
 *
 * 一句要算「有唱到」, 得知道它從哪一秒唱到哪一秒:
 *   結束 = 同一支 short 下一句的開始; 那支只拍到這句為止, 就用 live 量到的這句長度估, 而且影片要夠長。
 *   (人工確認過「最後一句唱到幾秒」的 short 會帶 end, 那句就直接用 end; 見 data/full_live_overrides.json)
 * 切點 (scripts/full_live_vocals.py 用人聲分離量的 vo / vt; 沒量到的照上面用錨點):
 *   段落開始 = 第一句起音前 LEAD_IN 秒, 但不早於上一句人聲結束 (不吃到上一句尾巴, 也不吃掉這句的頭)
 *   段落結束 = 同一支影片下一句起音前 CUT_GAP 秒 (前一句的尾音 / 換氣完整留著, 不播到下一句);
 *             影片裡沒有下一句: 人聲唱完再留 TAIL 秒, 後面有下一句的頭就切在它之前;
 *             整首最後一句: 唱完再播 OUTRO 秒尾奏。
 * 排段: 每一句照來源的順位挑 — 現場的 shorts → 官方長片的現場 → MV 等其他版本; 前面的順位有人唱完整, 後面的就不拿來唱那一句,
 *       而且一接得回前面的順位就換回去 (多接一刀不是用長片的理由)。
 *       整首用動態規劃找總成本最低的排法: 每段 1 分, 結尾 / 開頭切在沒把握的地方另外罰分 (startPen / endPen),
 *       所以會盡量讓每段結束在「同一支影片下一句也有錨點」的地方 (切在下一句起音前, 最乾淨)。
 *   song.skip 裡的句子 (確認沒有任何 short 拍到, 見 overrides) 沒人唱到就直接跳過, 不算缺; 有人拍到還是照排。
 *   long: true 的是官方長片補段 (overrides 的 extra), 不算進「幾支 shorts」。它標到的句子, 之後有 shorts 唱得完整就自動換成 shorts;
 *     換過去接不起來的 (聲音其實是另一次副歌、尾音被影片切斷之類), 用 overrides 的 avoid 把那支 short 的那幾句排除。
 * 能不能上架: 每句都有人唱到, 而且非 live 的段數不超過總段數 30% 或非 live 的句數不超過總句數 30% (任一成立)。
 *   (只看段數的話, live 段越長、總段數越少, 一兩段 MV 就超標)
 * 照原版時間軸的接法 (song.tl): 上面排出來的是「哪一句用哪支影片」(basePlan)。切點貼著人聲, 句子之間的間奏、前奏、尾奏都沒有,
 *   整首會比原版短兩三成。scripts/experiments/live_timeline 把每支影片對到錄音室版的時間軸, 算出每個接點少了多少音樂,
 *   缺的用同一場的長片 (沒有就用錄音室版) 補上、切點對到拍子。算好的結果放在 song.tl, plan() 在它跟現在的 basePlan 對得上時採用;
 *   對不上 (標記改了、影片播不了、從中間重排) 就照 basePlan, 跟以前一樣。
 * 音量 (song.lv、level()): 每支影片收音、混音不一樣大聲, 換段時音量會跳。song.lv 記著每支影片播出來比錄音室版大聲幾 dB
 *   (scripts/experiments/live_timeline/tl_loud.py 量的, YouTube 播放時自己會調的已經算進去)。排好之後, 大聲的段落調小到跟小聲的一樣 (gain):
 *   播放器的音量只能往下調, 所以是往小聲的靠。只記每支影片量到的值、調多少在這裡才算: 上面兩種排法、哪幾支影片排在一起, 都是同一條規則。
 * 歌詞時間 (short.lc): 一句歌詞亮在哪一秒, 跟切點不是同一份時間。切點跟著標註 (排法是照標註排的); 標註多半比開口早一點, 機器標的偏更多,
 *   歌詞照它亮就會早亮。scripts/full_live_cues.py 不看標註、另外量每一句實際開口的秒數, 有量到的句子歌詞用它 (cues), 沒有的照舊;
 *   只動歌詞, 切點、排法、淡入都還是原本那一份 (seg.voice)。
 * 換手時的尾音 (song.keep → seg.keep): 換到下一段的時候前一句常常還沒唱完, 尾音由下一段的影片接著唱。同一支腳本量它唱到幾秒,
 *   播放器讓前一句亮到那時候, 不跟著段落一起熄。只有照時間軸接好的排法 (tl) 才有: 量的是那些切點。
 * 素材由 scripts/build_full_live.py 產生 (src/data/full_live.json)。
 */

export interface FLShort {
  v: string; title: string; views: number; dur: number | null; live: boolean; type: string; am: [number, number][]; end?: number; long?: boolean;
  vo?: [number, number, number, number?][];                    // [句, 起音, 前一段人聲結束, 換句品質] (人聲分離量的; 品質見 onsetOf)
  vt?: [number, number, number | null, number, number?, number?];  // [最後一句, 唱完, 下一句起音 | null, 人聲唱到影片結束 0/1, 多唱秒數, MMS 分數]
  ci?: [number, number][]; co?: [number, number][];            // 人工確認過的切入 / 切出點 [句, 秒] (overrides 的 cuts)
  no?: number[];                                               // 不准用這支唱的句子 (overrides 的 avoid)
  lc?: [number, number][];                                     // 歌詞時間 [句, 開口秒數] (scripts/full_live_cues.py 量的; 只有量得準的句子)
}
/** 照原版時間軸算好的接法 (scripts/experiments/live_timeline → data/full_live_timeline.json)
 *  base = 算的時候 basePlan 的每一段 [影片, 第幾句, 到第幾句]; segs = 接好的段落:
 *    b = 對到 base 的第幾段到第幾段 (同一支長片連著唱的會併成一段); 沒有 b 的是補的前奏 / 間奏 / 尾奏 (f)
 *    s / e = 幾秒到幾秒; x = 跟上一段重疊 (交叉淡化) 幾秒, s 已經往前含了這段; p = 上一段結束後先空幾秒再進 (兩邊都沒有聲音的小洞, 拍子才不會亂)
 *  src = 補段用到、但不在 shorts 裡的影片 */
export interface FLTimeline {
  base: [string, number, number][];
  segs: { v: string; s: number; e: number; b?: [number, number]; f?: 'intro' | 'inter' | 'outro'; x?: number; p?: number }[];
  src?: Record<string, { title: string; type: string; dur?: number }>;
}
/** lv = 每支影片 (shorts、補段用的長片、錄音室版) 播出來比錄音室版大聲幾 dB; 沒量過的影片不在裡面 (見 level())
 *  keep = 每支影片 [前一句, 這一段的切入點, 前一句唱到幾秒]: 從這個切入點接手的時候, 前一句的尾音由它唱到那一秒 */
export interface FLSong { id: string; title: string; lines: { ja: string; zh: string }[]; L: number[]; shorts: FLShort[]; skip?: number[]; tl?: FLTimeline;
  lv?: Record<string, number>; keep?: Record<string, [number, number, number][]> }
export type FLSeg =
  | { gap: true; from: number; to: number; len: number }
  | { gap?: false; v: string; title: string; views: number; live: boolean; kind: string; from: number; to: number;
      start: number; end: number; safe: number; sung?: number; cues: [number, number][]; voice?: number; keep?: [number, number];
      fill?: 'intro' | 'inter' | 'outro'; xf?: number; pause?: number; gain?: number };
      // safe = 下一段還沒好時, 這段最多能多播到哪 (不會播到下一句); sung = 只有整首最後一段: 人聲唱完的時間 (結尾淡出只淡這之後)
      // fill = 補的純音樂段落 (沒有歌詞: cues 是空的, from = 下一句、to = from − 1); xf / pause 見 FLTimeline 的 x / p
      // gain = 這段的音量要乘多少 (0〜1, 沒有 = 1; 見 level())
      // cues = 每一句歌詞亮起的時間 [句, 秒]; voice = 第一句照切點那一份時間的起音, 淡入 / 重疊算到它之前
      //   (只有第一句的歌詞時間是另外量的才有; 沒有 = cues[0][1])
      // keep = [前一句, 秒]: 這一段開頭還在唱前一句的尾音, 唱到這支影片的第幾秒 (歌詞那一句留到那時候)
export type FLReal = Extract<FLSeg, { v: string }>;

export const NON_LIVE_MAX = 0.3;
const PRE = 0.2;                        // 沒量到起音: 從錨點前多少秒切入 (實測三成錨點比起音晚, 最多約 0.3 秒)
const LEAD_IN = 0.15;                   // 量到起音: 從起音前多少秒切入
const FIRST_LEAD = 0.5;                 // 整首第一句多留一點前奏
const CUT_GAP = 0.05;                   // 下一句起音前多少秒切掉
const NO_ON_CUT = 0.12;                 // 下一句沒量到起音 (連唱沒換氣): 切在它錨點前多少秒
const TAIL = 0.6;                       // 影片裡沒有下一句: 唱完後再留多久餘韻
const OUTRO = 3;                        // 整首最後一句: 唱完後再播多久尾奏
const ON_OK: [number, number] = [-0.8, 0.5];   // 量到的起音要落在錨點 -0.8〜+0.5 秒內才採用 (之外當成量錯; 細的規則在 full_live_vocals.py)
export const LV_DROP = 3;               // 音量的基準最多比中間值低幾 dB (一支特別小聲的影片不把整首歌拖下去)
export const LV_CAP = 9;                // 一段最多調小幾 dB
export const KIND: Record<string, string> = { mv: 'MV', other: '其他版本', tft: 'THE FIRST TAKE', acoustic: '不插電版', audio: '錄音室版' };

/** 這支影片在 YouTube 上的網址: shorts 開 Shorts 頁; 長片 (官方長片補段 / 時間軸補段用到的影片) 開一般播放頁, 從 t 秒開始 */
export function ytUrl(song: FLSong, v: string, t = 0): string {
  const sh = song.shorts.find(x => x.v === v);
  return sh && !sh.long ? `https://www.youtube.com/shorts/${v}`
    : `https://www.youtube.com/watch?v=${v}${t >= 1 ? `&t=${Math.floor(t)}s` : ''}`;
}

type Prepared = FLShort & { at: Map<number, number>; last: number; on: Map<number, [number, number, number]>;
  cin: Map<number, number>; cout: Map<number, number>; ban: Set<number>; lit: Map<number, number> };
const prepared = new WeakMap<FLShort, Prepared>();
const prep = (s: FLShort): Prepared => {
  let p = prepared.get(s);
  if (!p) prepared.set(s, p = { ...s, at: new Map(s.am), last: s.am.length ? s.am[s.am.length - 1][0] : -1,
    on: new Map((s.vo ?? []).map(([l, on, gap, q]) => [l, [on, gap, q ?? 2]])),
    cin: new Map(s.ci ?? []), cout: new Map(s.co ?? []), ban: new Set(s.no ?? []), lit: new Map(s.lc ?? []) });
  return p;
};

/** 第 l 句量到的 [起音, 前一段人聲結束, 換句品質] — 離錨點太遠的不採用; 長片那一塊的下一句 (沒錨點) 拿 end 當參考
 *  品質 2 = 換氣 ≥ 0.15 秒 / 1 = 換氣很短 / 0 = 連唱沒換氣 (起音 = 錨點附近最小聲的地方) / -1 = 影片一開頭就在唱 (頭被切掉) */
function onsetOf(s: Prepared, l: number): [number, number, number] | null {
  const o = s.on.get(l);
  const ref = s.at.get(l) ?? (s.long && l === s.last + 1 ? s.end : undefined);
  if (!o || ref == null) return null;
  const prev = s.at.get(l - 1);
  if (prev != null && o[0] < prev + 0.25) return null;        // 比上一句的錨點還早: 量到的是上一句 (上一句很短又連唱時會這樣)
  return o[0] - ref >= ON_OK[0] && o[0] - ref <= ON_OK[1] ? o : null;
}

/** 量到的起音能不能直接拿來切: 換氣 ≥ 0.15 秒的一定是起音; 換氣很短的要離錨點 0.25 秒內 (不然可能是上一句最後一個字) */
function trusted(o: [number, number, number], ref: number | undefined): boolean {
  return o[2] === 2 || (o[2] === 1 && (ref == null || Math.abs(o[0] - ref) <= 0.25));
}

/** 這支影片第 i 句從哪裡切入 */
function startOf(s: Prepared, i: number): number {
  const ci = s.cin.get(i);
  if (ci != null) return ci;                                   // 人工確認過
  const o = onsetOf(s, i), lead = i === 0 ? FIRST_LEAD : LEAD_IN;
  if (o && o[2] >= 1 && trusted(o, s.at.get(i))) return Math.max(0, o[1] + 0.02, o[0] - lead);
  if (o && o[2] === 0) return Math.max(0, o[0]);              // 連唱: 從最小聲的地方切入
  if (o && o[2] === -1) return Math.max(0, o[0]);             // 影片一開頭就在唱: 從頭
  return Math.max(0, s.at.get(i)! - (i === 0 ? FIRST_LEAD : PRE));
}

/** 這支影片第 l 句唱完要切在哪 (null = 這支沒完整唱到這句); n = 整首句數 */
function endOf(s: Prepared, l: number, L: number[], n: number): number | null {
  const t = s.at.get(l);
  if (t == null || s.ban.has(l)) return null;
  const co = s.cout.get(l);
  if (co != null) return co;                                   // 人工確認過
  const nx = s.at.get(l + 1);
  if (nx != null && nx > t) {                                  // 同一支影片有下一句: 切在它起音前
    const o = onsetOf(s, l + 1);
    const cut = !o ? nx - NO_ON_CUT : o[2] === 0 ? o[0] : o[2] >= 1 && trusted(o, nx) ? o[0] - CUT_GAP : nx - NO_ON_CUT;
    return Math.max(t + 0.3, cut);
  }
  const final = l === n - 1;
  if (l === s.last && s.long) {                                // 長片補段: 下一句的起音 (量到的) 或 end
    const o = onsetOf(s, l + 1);
    return !final && o ? o[0] - CUT_GAP : s.end ?? null;
  }
  const dur = s.dur ?? Infinity;
  const oldOk = !!s.dur && s.dur >= t + L[l] - 0.3;
  if (l === s.last && s.end != null && s.end > t) return s.end;   // 人工確認過唱完的時間 (overrides 的 ends)
  if (l === s.last && s.vt && s.vt[0] === l) {                 // 影片裡沒有下一句: 看人聲唱到哪
    const [, sung, next, touches] = s.vt;
    // 唱完之前影片就結束 (人聲一路到最後) 又不夠長 → 沒唱完; 人工確認過 (end) 的除外
    if (!(oldOk || !touches || next != null || s.end != null)) return null;
    const e = final ? Math.min(dur, sung + OUTRO) : next != null ? next - CUT_GAP : Math.min(dur, sung + TAIL);
    return Math.max(e, t + 0.3);
  }
  if (!oldOk) return null;
  return final ? Math.min(dur, t + L[l] * 1.5 + 2) : t + L[l];   // 沒量過: 最後一句多留一點 (後面沒有別句, 不怕重疊)
}

/** 下一段還沒開始播時, 這段最多能多播到哪: 只有「影片裡後面沒有下一句」才能多播
 *  (人工切點 / 人聲一路唱到影片結束的不准: 切點後面可能還有人聲) */
function safeOf(s: Prepared, l: number, end: number, n: number): number {
  if (l === n - 1 || (l === s.last && !s.long && s.vt && s.vt[0] === l && s.vt[2] == null && !s.cout.has(l) && !s.vt[3]))
    return Math.max(end, s.dur ?? end);
  return end;
}

/** 整首最後一句唱完的時間 (播放器結尾的淡出只放在這之後, 不把最後一個字淡掉); undefined = 不知道, 照舊淡出 */
function sungOf(s: Prepared, l: number, end: number, L: number[]): number | undefined {
  const t = s.at.get(l)!;
  if (s.cout.has(l) || s.long) return undefined;                          // 人工切點 / 長片: 不知道唱到哪
  if (l === s.last && s.end != null && s.end > t) return Math.min(end, s.end);   // 人工確認過唱完的時間
  if (l === s.last && s.vt && s.vt[0] === l)                              // live 最後一句的 vt 會把唱完後的觀眾聲 / MC 也算進去 → 用句長封頂
    return Math.min(end, s.vt[1], s.live ? (onsetOf(s, l)?.[0] ?? t) + 2.5 * L[l] : Infinity);
  return Math.min(end, t + L[l]);                                          // 沒量過: 句長估
}

/** 這支影片第 i〜j 句歌詞亮起的時間: 另外量過的 (lit) 用量的, 沒有的用切點那一份 (量到起音就用起音, 沒有就用錨點)。
 *  沒量過的句子夾在量過的中間, 舊的時間有可能跑到隔壁那一句的另一邊 (它就是偏的那種): 收進前後量過的句子之間, 不然會有一句永遠不亮 */
const LIT_GAP = 0.2;
function cuesOf(s: Prepared, i: number, j: number): [number, number][] {
  const voice = (l: number) => onsetOf(s, l)?.[0] ?? s.at.get(l)!;
  const out = Array.from({ length: j - i + 1 }, (_, d) => [i + d, s.lit.get(i + d) ?? voice(i + d)] as [number, number]);
  let lo = -Infinity;
  out.forEach((c, k) => {
    if (s.lit.has(c[0])) { lo = c[1]; return; }
    const nx = out.slice(k + 1).find(x => s.lit.has(x[0])), hi = nx ? nx[1] : Infinity;
    if (c[1] < lo + LIT_GAP || c[1] > hi - LIT_GAP) c[1] = hi - lo < 2 * LIT_GAP ? (lo + hi) / 2 : Math.min(Math.max(c[1], lo + LIT_GAP), hi - LIT_GAP);
  });
  return out;
}

/* 排段的成本: 每段 1, 加上「切點不乾淨」的罰分 — 寧可多換一段, 也不要結尾切在沒把握的地方 */
const GAP_PEN = 10;
const Q_PEN: Record<number, number> = { 2: 0, 1: 0.1, 0: 0.6, [-1]: 0.6 };   // 換句品質 → 罰分 (影片一開頭就唱: 字頭多半還在, 只是沒換氣空間)
function startPen(s: Prepared, i: number): number {
  if (s.long || s.cin.has(i)) return 0;
  const o = onsetOf(s, i);
  if (o) return Q_PEN[o[2]] ?? 0.3;                            // 換氣夠長最乾淨; 連唱 / 影片一開頭就在唱 (頭被切掉) 重罰
  return s.at.get(i)! < 0.25 ? 1 : 0.3;                        // 沒量過
}
function endPen(s: Prepared, l: number, n: number): number {
  if (s.cout.has(l)) return 0;
  if (s.at.has(l + 1)) {                                       // 同一支有下一句: 切在它起音前
    const o = onsetOf(s, l + 1);
    return o ? Q_PEN[o[2]] ?? 0.3 : 0.3;
  }
  if (s.long) return 0;
  const vt = s.vt && s.vt[0] === l ? s.vt : null;
  if (l === n - 1) return vt && vt[3] ? 0.5 : 0;               // 整首最後一句: 後面沒有別句
  if (s.end != null) return 0.2;                               // 人工確認過唱完的時間
  if (!vt) return 1.5;                                         // 沒量過, 只能用句長估
  if ((vt[5] ?? 0) >= 0.15) return vt[3] ? 1 : 0.3;            // MMS 對齊確認過唱到哪 (人聲一路到影片結束仍重罰)
  if (vt[3] || (vt[4] ?? 0) > 0) return 1.5;                   // 人聲一路唱到影片結束 / 比句長多唱一大段: 可能有下一句的頭
  return vt[2] != null ? 1.2 : 0.4;                            // 後面疑似有下一句的頭 / 唱完就沒了 (乾淨)
}

/** 來源的順位 (小的優先): 現場的 shorts → 官方長片的現場 → 其他版本 (MV、錄音室版等) */
const rank = (s: Prepared): number => !s.live ? 2 : s.long ? 1 : 0;

/** 從第 from 句排到最後; bad = 播不了要跳過的 videoId
 *  動態規劃: 整首一起找總成本最低的排法 (每一句只用唱得完整的來源裡順位最前面的那一級; 一段不會延伸到有更前面順位的句子) */
export function basePlan(song: FLSong, bad: Set<string> = new Set(), from = 0): FLSeg[] {
  const n = song.lines.length, L = song.L, skip = new Set(song.skip ?? []);
  const pool = song.shorts.filter(s => !bad.has(s.v)).map(prep);
  const memo = new Map<Prepared, (number | null | undefined)[]>();
  const E = (s: Prepared, l: number) => {
    let a = memo.get(s);
    if (!a) memo.set(s, a = new Array(n));
    if (a[l] === undefined) a[l] = endOf(s, l, L, n);
    return a[l] as number | null;
  };
  const top = Array.from({ length: n }, (_, l) => pool.reduce((r, s) => E(s, l) != null ? Math.min(r, rank(s)) : r, Infinity));
  const best = new Array<number>(n + 1).fill(Infinity);
  const choice = new Array<{ s: Prepared; j: number } | null>(n + 1).fill(null);
  best[n] = 0;
  for (let i = n - 1; i >= from; i--) {
    for (const s of pool) {
      if (rank(s) !== top[i] || E(s, i) == null) continue;
      const sp = startPen(s, i);
      for (let j = i; j < n; j++) {
        if (j > i && (E(s, j) == null || rank(s) !== top[j])) break;
        const c = 1 + sp + endPen(s, j, n) + best[j + 1] - s.views * 1e-12;
        if (c < best[i]) { best[i] = c; choice[i] = { s, j }; }
      }
    }
    if (!choice[i]) best[i] = (skip.has(i) ? 0 : GAP_PEN) + best[i + 1];
  }
  const segs: FLSeg[] = [];
  for (let i = from; i < n;) {
    const c = choice[i];
    if (!c) { if (!skip.has(i)) segs.push({ gap: true, from: i, to: i, len: L[i] }); i++; continue; }
    const { s, j } = c;
    const end = E(s, j)!;
    segs.push({
      v: s.v, title: s.title, views: s.views, live: s.live, kind: KIND[s.type] || '其他版本', from: i, to: j,
      start: startOf(s, i), end, safe: safeOf(s, j, end, n), ...(j === n - 1 ? { sung: sungOf(s, j, end, L) } : {}),
      cues: cuesOf(s, i, j), ...(s.lit.has(i) ? { voice: onsetOf(s, i)?.[0] ?? s.at.get(i)! } : {}),
    });
    i = j + 1;
  }
  return segs;
}

/** 排好的段落各自要調小多少 (gain), 換段時音量才不會跳。song.lv = 每支影片播出來比錄音室版大聲幾 dB。
 *  基準 = 這份排法裡最小聲的那一段, 但最多比中間值低 LV_DROP dB (一支特別小聲的不把整首拖下去, 它自己就維持比較小聲);
 *  比基準大聲的調小到基準, 一段最多調 LV_CAP dB; 比基準小聲的沒辦法調大, 不動。
 *  同一支影片在同一份排法裡只有一個值: 調的是影片之間收音的差, 同一場演出自己的強弱不動。
 *  沒量過的影片當成中間值。整首都沒量過 (song.lv 沒有) 就不調。 */
export function level(song: FLSong, segs: FLSeg[]): FLSeg[] {
  const lv = song.lv;
  const known = lv ? segs.flatMap(s => s.gap || lv[s.v] == null ? [] : [lv[s.v]]).sort((a, b) => a - b) : [];
  if (!lv || !known.length) return segs;
  const h = known.length >> 1, mid = known.length % 2 ? known[h] : (known[h - 1] + known[h]) / 2;
  const low = Math.max(known[0], mid - LV_DROP);
  return segs.map(s => {
    const g = s.gap ? 0 : Math.max(-LV_CAP, Math.min(0, low - (lv[s.v] ?? mid)));
    return g < 0 ? { ...s, gain: +(10 ** (g / 20)).toFixed(3) } as FLReal : s;
  });
}

/** 實際要播的排法: song.tl (照原版時間軸接好的) 跟現在的 basePlan 對得上就用它, 不然就是 basePlan; 兩種都照 level() 調好音量 */
export function plan(song: FLSong, bad: Set<string> = new Set(), from = 0): FLSeg[] {
  const base = basePlan(song, bad, from), tl = song.tl;
  if (!tl || from !== 0 || base.some(s => s.gap)) return level(song, base);
  const real = base as FLReal[];
  if (real.length !== tl.base.length || real.some((s, i) => s.v !== tl.base[i][0] || s.from !== tl.base[i][1] || s.to !== tl.base[i][2])
    || tl.segs.some(t => bad.has(t.v))) return level(song, base);
  let next = 0;                                              // 下一個還沒唱的句子 (補的段落掛在它前面)
  return level(song, tl.segs.map((t, i): FLReal => {
    // 前一句的尾音由這一段接著唱 (song.keep): 前一句和切入點都要跟量的時候一樣
    const h = next > 0 ? song.keep?.[t.v]?.find(h => h[0] === next - 1 && Math.abs(h[1] - t.s) < 0.05 && h[2] > t.s) : undefined;
    const cut = { start: t.s, end: t.e, safe: t.e, ...(t.x != null ? { xf: t.x } : {}), ...(t.p ? { pause: t.p } : {}),
      ...(h ? { keep: [h[0], h[2]] as [number, number] } : {}) };
    if (t.b) {
      const a = real[t.b[0]], z = real[t.b[1]];
      next = z.to + 1;
      // 最後一段接著播尾奏的: 不知道人聲唱到哪 (結尾照一般淡出); 切點沒動的才沿用原本量到的
      return { ...a, to: z.to, cues: real.slice(t.b[0], t.b[1] + 1).flatMap(s => s.cues), ...cut,
        sung: i === tl.segs.length - 1 && Math.abs(t.e - z.end) < 0.3 ? z.sung : undefined };
    }
    const sh = song.shorts.find(x => x.v === t.v), meta = tl.src?.[t.v];
    const type = sh?.type ?? meta?.type ?? 'other';
    return { v: t.v, title: sh?.title ?? meta?.title ?? '', views: sh?.views ?? 0, live: sh ? sh.live : type === 'live', kind: KIND[type] || '其他版本',
      from: next, to: next - 1, cues: [], fill: t.f ?? 'inter', ...cut };
  }));
}

/** 能不能上架、非現場佔多少: 只看有唱歌的段落 (basePlan); 補的前奏 / 間奏 / 尾奏不算。段數、長度照實際要播的排法 */
export function summary(song: FLSong) {
  const segs = basePlan(song), full = plan(song);
  const real = segs.filter((s): s is FLReal => !s.gap);
  const played = full.filter((s): s is FLReal => !s.gap);
  const nonLive = real.filter(s => !s.live);
  const missing = segs.filter(s => s.gap).map(s => s.from);
  const nonLiveLines = nonLive.reduce((a, s) => a + s.to - s.from + 1, 0);
  const sung = new Set(real.flatMap(s => Array.from({ length: s.to - s.from + 1 }, (_, d) => s.from + d)));
  return {
    skipped: (song.skip ?? []).filter(l => !sung.has(l)),
    segs: played.filter(s => !s.fill).length,
    fills: played.filter(s => s.fill).length,
    studioFills: played.filter(s => s.fill && !s.live).length,
    nonLive: nonLive.length,
    nonLiveLines,
    liveShorts: song.shorts.filter(s => s.live && !s.long).length,
    longSegs: real.filter(s => song.shorts.some(x => x.long && x.v === s.v)).length,
    missing,
    duration: full.reduce((a, s) => a + (s.gap ? s.len : s.end - s.start - (s.xf ?? 0) + (s.pause ?? 0)), 0),
    complete: missing.length === 0 && real.length > 0
      && (nonLive.length <= real.length * NON_LIVE_MAX || nonLiveLines <= song.lines.length * NON_LIVE_MAX),
  };
}
