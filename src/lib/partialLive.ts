/**
 * 未完 Live — 還湊不齊的歌: 錄音室版當底, 有現場的句子換成現場 shorts。
 *
 * 排段、切點、時間軸都沿用完整 Live (fullLive.ts):
 *   有現場的句子一定用現場, 選哪一支照 basePlan (只給它現場的 shorts); 沒有的句子整段用錄音室版。
 *   MV 等其他版本不拿來補句子 — 底已經是錄音室版。
 *   接點照錄音室版的時間軸對拍 (scripts/experiments/partial_live → data/partial_live_timeline.json)。
 * 素材 = src/data/full_live.json 的歌 + src/data/partial_live.json 多出來的部分 (兩個都是 scripts/build_full_live.py 產生)。
 * 哪些歌算「未完」由 partialSongs() 當場判斷: 完整 Live 收得進去的 (summary().complete) 就不在這裡,
 * 所以補到夠的 shorts 之後會自己換過去, 不用另外搬。
 */
import { basePlan, plan, summary, KIND, type FLReal, type FLSeg, type FLShort, type FLSong, type FLTimeline } from './fullLive.ts';

/** 錄音室版: v = 播的那支影片, dur = 影片長度, s / e = 有聲音的範圍 (前後的靜音不播) */
export interface PLRef { v: string; title: string; dur: number; s: number; e: number }
/** 跟 FLTimeline 一樣, 多一個 g = 這段要調小幾 dB (≤ 0; 沒有 = 0)。base 裡錄音室版唱的句子也各佔一項, 影片是 ref.v */
export interface PLTimeline extends Omit<FLTimeline, 'segs'> { segs: (FLTimeline['segs'][number] & { g?: number })[] }
/** partial_live.json 一首歌多出來的資料 */
export interface PLExtra {
  ref: PLRef;
  at: number[];                                             // 每句在錄音室版第幾秒開始唱
  wait?: number[];                                          // at 是機器量的、還沒人工確認過的句子
  vocals?: Record<string, { on?: FLShort['vo']; tail?: FLShort['vt'] }>;   // 人聲量到的切點 (完整 Live 的 vo / vt)
  no?: Record<string, number[]>;                            // 不用某支唱的句子 (頭或尾沒拍到, 會掉字)
  tl?: PLTimeline;
}
export interface PLSong extends FLSong { ref?: PLRef; at?: number[]; wait?: number[]; tl?: PLTimeline; need: number }
/** 比 FLSeg 多兩個: studio = 錄音室版 (唱歌詞或純音樂都算), gain = 音量要乘多少 (0〜1, 沒有 = 1) */
export type PLSeg = Extract<FLSeg, { gap: true }> | PLReal;
export type PLReal = FLReal & { studio?: true; gain?: number };

/** 還沒進完整 Live 的歌, 併上 partial_live.json 的資料。有 tl 的可以播 (playable) */
export function partialSongs(songs: FLSong[], extra: Record<string, PLExtra>): PLSong[] {
  return songs.filter(s => !summary(s).complete).map(s => {
    const x = extra[s.id], need = shortsNeeded(s);
    if (!x) return { ...s, need };
    const shorts = s.shorts.map(sh => {
      const v = x.vocals?.[sh.v], here = new Set(sh.am.map(a => a[0])), last = sh.am.at(-1)?.[0];
      const vo = v?.on?.filter(o => here.has(o[0])), no = x.no?.[sh.v];
      return { ...sh, ...(vo?.length ? { vo } : {}), ...(v?.tail && v.tail[0] === last ? { vt: v.tail } : {}),
        ...(no ? { no: [...new Set([...(sh.no ?? []), ...no])].sort((a, b) => a - b) } : {}) };
    });
    return { ...s, shorts, need, ref: x.ref, at: x.at, wait: x.wait ?? [], ...(x.tl ? { tl: x.tl } : {}) };
  });
}
export const playable = (song: PLSong) => !!song.tl;

/** 哪一句用什麼唱: 現場的段落照 basePlan; 沒有現場的句子連成一段一段的錄音室版 (切點照每句的時間, 還沒對拍) */
export function partialBase(song: PLSong, bad: Set<string> = new Set(), from = 0): PLSeg[] {
  const live = basePlan({ ...song, tl: undefined, shorts: song.shorts.filter(s => s.live) }, bad, from);
  const { ref, at } = song, n = song.lines.length;
  if (!ref || !at || bad.has(ref.v)) return live;
  const out: PLSeg[] = [];
  for (const s of live) {
    const prev = out.at(-1);
    if (!s.gap) out.push(s);
    else if (prev && !prev.gap && prev.studio && prev.to === s.from - 1) prev.to = s.to;
    else out.push({ v: ref.v, title: ref.title, views: 0, live: false, kind: KIND.audio, studio: true, from: s.from, to: s.to, start: 0, end: 0, safe: 0, cues: [] });
  }
  for (const s of out) {
    if (s.gap || !s.studio) continue;
    s.start = s.from === 0 ? ref.s : Math.max(0, at[s.from] - 0.15);
    s.end = s.safe = s.to === n - 1 ? ref.e : at[s.to + 1] - 0.05;
    s.cues = Array.from({ length: s.to - s.from + 1 }, (_, d) => [s.from + d, at[s.from + d]]);
  }
  return out;
}

/** 實際要播的排法: tl 跟現在的 partialBase 對得上就用它 (接點對過拍), 不然就是 partialBase — 規則同 fullLive.ts 的 plan() */
export function partialPlan(song: PLSong, bad: Set<string> = new Set(), from = 0): PLSeg[] {
  const base = partialBase(song, bad, from), { tl, ref } = song;
  if (!tl || !ref || from !== 0 || base.some(s => s.gap)) return base;
  const real = base as PLReal[];
  if (real.length !== tl.base.length || real.some((s, i) => s.v !== tl.base[i][0] || s.from !== tl.base[i][1] || s.to !== tl.base[i][2])
    || tl.segs.some(t => bad.has(t.v))) return base;
  let next = 0;                                              // 下一個還沒唱的句子 (補的段落掛在它前面)
  return tl.segs.map((t): PLReal => {
    const cut = { start: t.s, end: t.e, safe: t.e, sung: undefined, ...(t.x != null ? { xf: t.x } : {}), ...(t.p ? { pause: t.p } : {}),
      ...(t.g ? { gain: +(10 ** (t.g / 20)).toFixed(3) } : {}), ...(t.v === ref.v ? { studio: true as const } : {}) };
    if (t.b) {
      const a = real[t.b[0]], z = real[t.b[1]];
      next = z.to + 1;
      return { ...a, to: z.to, cues: real.slice(t.b[0], t.b[1] + 1).flatMap(s => s.cues), ...cut };
    }
    const sh = song.shorts.find(x => x.v === t.v);
    return { v: t.v, title: sh?.title ?? ref.title, views: sh?.views ?? 0, live: !!sh?.live, kind: KIND[sh?.type ?? 'audio'] || '其他版本',
      from: next, to: next - 1, cues: [], fill: t.f ?? 'inter', ...cut };
  });
}

/** 播放器用的入口: 有錄音室版資料的走 partialPlan, 完整 Live 的歌照舊 */
export const planOf = (song: FLSong | PLSong, bad?: Set<string>, from?: number): PLSeg[] =>
  'ref' in song && song.ref ? partialPlan(song as PLSong, bad, from) : plan(song, bad, from);

/** 每一句: true = 有現場, false = 沒有 (可以播的歌由錄音室版唱) */
export function liveLines(song: PLSong): boolean[] {
  const a = new Array<boolean>(song.lines.length).fill(false);
  for (const s of partialBase(song)) if (!s.gap && s.live) a.fill(true, s.from, s.to + 1);
  return a;
}

export function partialSummary(song: PLSong) {
  const lit = liveLines(song), segs = partialPlan(song), real = segs.filter((s): s is PLReal => !s.gap);
  return {
    lines: lit.length,
    live: lit.filter(Boolean).length,
    need: song.need,
    playable: playable(song),
    liveSegs: real.filter(s => s.live && !s.fill).length,
    studioSegs: real.filter(s => s.studio && !s.fill).length,
    duration: segs.reduce((a, s) => a + (s.gap ? s.len : s.end - s.start - (s.xf ?? 0) + (s.pause ?? 0)), 0),
  };
}

const NEED_LINES = 6;                                        // 一支現場 short 大概唱幾句 (764 支的中位數)
/** 估計還差幾則: 完整 Live 的上架條件不動, 每次假設多一支 6 句的現場 short、放在補得最多的位置, 補到收得進去為止 */
export function shortsNeeded(song: FLSong): number {
  const n = song.lines.length, size = Math.min(NEED_LINES, n);
  let cur: FLSong = { ...song, tl: undefined, shorts: [...song.shorts] }, k = 0;
  while (k < 40 && !summary(cur).complete) {
    const w = new Array<number>(n).fill(0);                  // 沒人拍到的句子最優先, 其次是只有非現場版本的
    for (const g of basePlan(cur)) w.fill(g.gap ? 10 : g.live ? 0 : 1, g.from, g.to + 1);
    let best = 0, at = -1;
    for (let i = 0; i + size <= n; i++) {
      const v = w.slice(i, i + size).reduce((a, b) => a + b, 0);
      if (v > best) { best = v; at = i; }
    }
    if (at < 0) break;
    let t = 0.5;
    const am = Array.from({ length: size }, (_, d): [number, number] => { const a: [number, number] = [at + d, t]; t += song.L[at + d]; return a; });
    cur = { ...cur, shorts: [...cur.shorts, { v: `need-${k}`, title: '', views: 0, dur: t + 5, live: true, type: 'live', am, end: t }] };
    k++;
  }
  return k;
}
