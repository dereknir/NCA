/**
 * 播放頁的廳 (HallStage.astro) — 聽播放器的事件, 決定幕、燈、觀眾現在是什麼樣子。播放器不知道有廳: 這裡壞了照樣能聽。
 *
 * 樣子都是當場算的 (按了播放之後第幾秒、唱到第幾句、正在播的那一段是不是現場), 暫停、跳段、縮放視窗、切走分頁再回來, 重算一次就是對的。
 * 只有背光和舉著的手會看上一刻。手: 從現在的位置往下一個姿勢過去 (hallWave.ts), 才不會跳。背光: 轉過去以後就留著, 到唱歌詞才亮回來, 換到另一段沒有歌詞的音樂不會先亮一下; 所以同一段短的尾奏, 從唱歌的地方播過來是亮的, 從背光的間奏跳過來還是背光。
 *   燈: 正在播現場, 舞台的燈就亮; MV 和錄音室版, 舞台的燈全關, 只剩影片的光
 *       完整 Live 的現場播到沒有歌詞的音樂 (前奏、間奏、尾奏), 舞台轉成背光: 台上的燈關掉, 只剩後面幾圈光, 樂手是剪影; 一唱歌詞就亮回來。
 *       換到 MV 或錄音室版, 現場停了、等影片的時候也是背光, 出聲才全關: 燈只會越來越暗, 中間不亮。影片很快就出聲的 (WAIT) 不經過背光, 直接全關
 *   幕: 完整 Live 在第一段現場出聲的那一刻落下, 之後一直開著; 留席從頭到尾掛著, 播現場的時候樂手的影子映在幕上
 *       完整 Live 開演前幕後就打著光, 樂手的影子映在幕上: 客席的燈還亮著的時候淡一點, 客席一暗就最清楚 (照真的順序: 客席先暗, 影子在幕上, 出聲才落幕);
 *       開頭是 MV 或錄音室版的歌, 影片一出聲幕後的燈就關掉, 等現場
 *   人: 一句一個。第一段現場出聲以後站起來, 唱到的那一句舉手, 跟著拍子揮; 那一句不是現場的一直坐著, 唱到就抬頭; 沒有現場的是空椅
 */
import { feetOf, heightOf, leftsOf, perRow, RAISED, ROW, rowsOf, SEAT } from './hallStageSeats';
import type { ArmTone } from './hallArm';
import { Curtain, DROP_TIME, noise } from './hallCurtain';
import type { Arm, Look } from './hallWave';
import type { Seat } from './liveHall';

/** 建站時算好放在 data-hall 的: complete 完整 Live 或留席; mixed 有沒有不是現場的段落; 每一句的座位、坐誰、多高、不是現場的話是什麼、在哪幾個字前面可以換行; beat 這首歌一分鐘幾拍, 每一支影片幾拍、第一拍在第幾秒 (沒有算過的不在裡面) */
export interface HallData { complete: boolean; mixed: boolean; seats: Seat[]; cast: number[]; tall: number[]; kinds: string[]; breaks: number[][]; beat: { tempo: number; at: Record<string, [number, number]> } }
/** 沒有任何版本可以播的句子 */
export const NO_CUT = '還沒有人拍到';

/** pre 客席的燈還亮著 / dim 客席暗了, 在等影片出聲 / studio 只有影片的光 / live 舞台的燈亮 */
type Light = 'pre' | 'dim' | 'studio' | 'live';
/** 人和椅子身上的光: live 舞台直接照過來, veil 隔著幕; tv (影片照的) 和 hot (舉起來的手) 疊在別的上面 */
type Tone = 'pre' | 'dim' | 'veil' | 'live' | 'tv' | 'hot';
interface Spot { r: number; x: number; y: number; who: number; side: number; seed: number; up: number }
interface Person extends Spot { state: Seat; tall: number; glow: number; on: number; off: number; aim: number; pose: string; button: HTMLButtonElement; wave: Waving | null }
/** 舉著手的人: 手臂現在到哪, 他自己數到第幾拍; look 這一刻的樣子, key 上一次畫的是哪一個, art 每一種光一張手臂 */
interface Waving { arm: Arm; beat: number; look: Look; key: string; art: Partial<Record<ArmTone, HTMLCanvasElement>> }

const ART = '/img/hall/play/';
const [CW, CH, CHAIR, AISLE, FLAT, TREAD, LIP] = [36, 112, 48, 52, 84, 80, 22];   // 一個人的格子、椅子的高、走道的寬、第一階前面的平地、一階最多幾列、階緣在腳底上面幾格
const SITTING = 64;                                        // 坐著的人離腳底多高
const OFF = .15, GO = .45, FADE = .3;                      // 按下去 .15 秒客席開始暗, 最早 .45 秒開燈放幕; 一次換燈 .3 秒, 分五格
/** 沒有歌詞的音樂多長才轉背光 (秒)。補的前奏、間奏、尾奏在時間軸上看得到多長: LONG 以上的一出聲就轉, 比它短的不轉 (轉過去馬上又要亮回來)。
 *  影片自己帶的前奏不知道多長: 播了 REST 秒還沒唱才轉。換段、換氣的空檔最長一秒半, 不會閃 */
const REST = 3, LONG = 6;
/** 換到不是現場的一段, 過了幾秒還沒出聲才轉背光: 太快轉的話, 影片馬上出聲會閃一下; 自己接下去的時候, 上一段現場還有一點尾巴在淡出 (最多 .4 秒), 也要等它完全停 */
const WAIT = .6;
/** 背光的時候照到客席的光少了多少 */
const DUSK = .42;
/** 完整 Live 的幕還掛著的時候, 幕後的燈透過來多少 */
const BACK: Record<Light, number> = { pre: .6, dim: 1, studio: 0, live: 1 };
const RISE = ['r1', 'r2', 'r3'], ARM = ['body', 'head'], STAND = ['sit', ...RISE, 'stand', ...ARM], SHOW = [...STAND, 'hands', 'clap1', 'clap2'];
/** 每一張人的圖, 一種人由左到右是哪幾個姿勢。body、head 是舉著手的人拆成的兩層, 手臂當場畫, 夾在中間 */
const POSES: Record<Tone, string[]> = { pre: ['sit'], dim: STAND, veil: SHOW, live: SHOW, tv: ['sit', 'look', 'nod', 'stand'], hot: ARM };

/** said = 這支程式還沒到的時候播放器說過的話 (見 HallStage.astro) */
export function mountHall(root: HTMLElement, said: Map<string, unknown>) {
  const D: HallData = JSON.parse(root.dataset.hall!), lines: { ja: string; zh?: string }[] = JSON.parse(root.dataset.song!).lines, n = D.seats.length;
  const $ = <T extends HTMLElement = HTMLElement>(q: string) => root.querySelector<T>(q)!;
  const back = $('.hl-bg'), open = $('.hl-open'), crowd = $<HTMLCanvasElement>('.hl-crowd'), title = $('.hl-title'), box = $('.hl-seats'), stage = $('[data-stage]'), track = $('[data-track]'), start = $('[data-start]');
  const still = matchMedia('(prefers-reduced-motion: reduce)'), narrow = matchMedia('(max-width: 760px)'), small = matchMedia('(max-width: 440px)');      // narrow 由上往下排, 舞台 440 寬; small 看不到舞台兩邊的牆

  /* ---------- 歌詞換行 ---------- */
  /** 一句歌詞, 換行的位置中間包成一塊一塊 (.nb), 塊裡面不換行。負的位置只有比 360 窄的手機能換: 包在裡面再拆一層 */
  function phrases(i: number): (Node | string)[] {
    const { ja } = lines[i], at = D.breaks[i]; if (!at.length) return [ja];
    const split = (from: number, to: number, sign: 1 | -1): (Node | string)[] => {
      const cuts = at.map(x => x * sign).filter(x => x > from && x < to); if (sign < 0 && !cuts.length) return [ja.slice(from, to)];
      return [from, ...cuts].flatMap((a, k) => {
        const b = cuts[k] ?? to, end = ja[b - 1] === ' ' ? b - 1 : b, block = document.createElement('span');
        block.className = 'nb'; block.append(...(sign > 0 ? split(a, end, -1) : [ja.slice(a, end)]));
        return [...(k ? [document.createElement('wbr')] : []), block, ...(end < b ? [' '] : [])];
      });
    };
    return split(0, ja.length, 1);
  }
  const words = $('[data-lyr-in]'), wrap = () => words.querySelectorAll<HTMLElement>('.flp-ln').forEach(e => e.querySelector('.ja')?.replaceChildren(...phrases(+e.dataset.l!)));
  wrap(); new MutationObserver(wrap).observe(words, { childList: true });      // 影片放不出來的時候播放器會把歌詞重排一次, 要再放一次

  /* ---------- 圖 ---------- */
  const art: Record<string, HTMLImageElement | HTMLCanvasElement> = {}, asked: Record<string, Promise<void>> = {}, settled = new Set<string>();
  /** 揮手的程式, 按了播放才抓 (開頁用不到) */
  let hand: typeof import('./hallWave') | null = null;
  /** 抓圖 (和揮手的程式)。抓不到的也算到了: 那一層不畫, 其他照常。揮手的程式抓不到就沒有人舉手, 唱到的那個人改用影片的光照亮 */
  const load = (names: string[]) => Promise.all(names.map(f => asked[f] ??= (async () => {
    const im = new Image(); try { if (f === 'wave') hand = await import('./hallWave'); else { im.src = `${ART}${f}.webp`; await im.decode(); art[f] = im; } } catch (e) { if (f === 'wave') load(['crowd-tv']); }
    settled.add(f); drawn = around = ''; touch();
  })()));
  /** 這種燈要用到的圖 */
  const needs = (l: Light): string[] => l === 'pre' ? [] : l === 'dim' ? (D.mixed ? ['crowd-dim', 'seats-play'] : ['crowd-pre', 'seats-pre'])
    : l === 'studio' ? ['crowd-dim', 'crowd-tv', 'seats-play'] : ['crowd-' + tone('live'), 'crowd-hot', 'wave', 'seats-play', narrow.matches && !small.matches ? 'mid-lit' : 'lit', ...(D.complete ? ['live', 'off', 'back', 'rig'] : ['silhouette']).map(sized)];
  /** 舞台的圖, 手機有另一張 */
  const sized = (f: string) => narrow.matches ? f + '-sp' : f;
  const tone = (l: Light): Tone => l === 'live' ? (D.complete ? 'live' : 'veil') : l === 'pre' ? 'pre' : 'dim';
  /** 椅子和地板在哪一張圖、從第幾列開始 (地板 164 列, 下面是椅子)。隔著幕和影片照的只有椅子, 地板跟舞台亮的時候共用 */
  const FLOOR: Partial<Record<Tone, [string, number]>> = { pre: ['seats-pre', 0], dim: ['seats-play', 0], live: ['seats-play', 212], veil: ['seats-play', 212] };
  const ROWS: Partial<Record<Tone, [string, number]>> = { pre: ['seats-pre', 164], dim: ['seats-play', 164], live: ['seats-play', 376], veil: ['seats-play', 424], tv: ['seats-play', 472] };
  /** 整首都是現場的歌, 客席暗下來只有開頭等影片的那幾秒: 不另外抓一套, 把開演前的圖壓暗 */
  function dusk() {
    const tint = (from: string, to: string, areas: [number, number, number, number, string][]) => {
      const im = art[from], c = document.createElement('canvas'), g = c.getContext('2d')!; if (!im) return; c.width = im.width; c.height = im.height; g.drawImage(im, 0, 0);
      g.globalCompositeOperation = 'multiply'; for (const [x, y, w, h, color] of areas) { g.fillStyle = color; g.fillRect(x, y, w, h); }
      g.globalCompositeOperation = 'destination-in'; g.drawImage(im, 0, 0); art[to] = c;
    };
    tint('crowd-pre', 'crowd-dim', [[0, 0, 9999, 9999, '#444e64']]); tint('seats-pre', 'seats-dim', [[0, 0, 2560, 164, '#a1aaae'], [0, 164, 1100, 48, '#4a586e'], [1100, 164, 52, 48, '#a4a8b6']]); FLOOR.dim = ['seats-dim', 0]; ROWS.dim = ['seats-dim', 164];
  }

  /* ---------- 現在怎麼樣 ---------- */
  // t 按了播放之後第幾秒 (-1 還沒按); line 唱到第幾句 (-1 沒有); on 最後出聲的那一段是不是現場 (null 還沒有聲音); tLive 第一段現場幾秒出聲, back 那一刻幕後的燈有多亮; sung 唱過歌詞了沒; end 幾秒唱完
  // heard 排到的這一段出聲了沒, fill 它是不是補的純音樂, len 它多長, quiet 它播了幾秒 (時間軸真的往前走的才算, 暫停、轉圈都不算); rest 舞台現在是不是背光, B.since 幾秒換的; cut 幾秒的時候換到不是現場的一段 (還沒出聲又換到另一段不是現場的, 從第一次算)
  const S = { t: -1, line: -1, on: null as 'live' | 'studio' | null, tLive: -1, back: 0, sung: false, end: -1, heard: false, fill: false, len: 0, quiet: 0, rest: false, cut: -1 }, L = { from: 'pre' as Light, to: 'pre' as Light, since: -99 }, B = { since: -99 };
  // 拍子。song 這首歌一分鐘幾拍, tempo 這一段幾拍 (沒算過的照整首), beat 影片現在在第幾拍; v 正在播哪一支, 從它的第 start 秒開始、幾倍速; at 上一次看到它播到第幾秒, seen 那是什麼時候; moving 影片真的在走
  const M = { song: D.beat.tempo, tempo: D.beat.tempo, beat: 0, v: '', start: 0, rate: 1, at: 0, seen: -9999, moving: false };
  let t0 = -1, singing = -1, point = -1;                   // singing 上一次畫的時候唱到誰; point 指到的那個座位
  const clock = () => t0 < 0 ? -1 : (performance.now() - t0) / 1000;
  /** 燈一格一格變, 不做平滑的漸層 */
  const step = (u: number) => still.matches || u >= 1 ? 1 : u <= 0 ? 0 : Math.ceil(u * 5) / 5;
  /** 照現在的狀況換燈、放幕。要用的圖還沒到就停在現在的樣子, 燈一暗人才不會不見 */
  function advance() {
    const t = S.t = clock(), want: Light = t < OFF ? 'pre' : S.end >= 0 ? 'live' : t < GO || !S.on ? 'dim' : S.on;
    if (want !== L.to) {
      if (!needs(want).every(f => settled.has(f))) return void load(needs(want));
      if (want === 'dim' && !D.mixed) dusk(); if (step((t - L.since) / FADE) >= .5) L.from = L.to; L.to = want; L.since = t; root.dataset.light = want;
    }
    if (L.to === 'live' && S.on === 'live' && S.tLive < 0 && S.end < 0) { S.tLive = t; S.back = BACK[L.from]; reach(); if (!tip.hidden) showTip(point); }      // 大家要站起來了: 按鈕跟著變高, 浮著的那一句往上讓
    // 沒有歌詞的音樂: 幕落完才算; 轉過去以後一直到唱歌詞 (或換成不是現場的、唱完) 才亮回來, 中間換段不閃。
    // 排到的下一段不是現場、還沒出聲 (next): 播放器先報了它的第一句, 可是還沒開始唱, 背光留著; 原本亮著的, 等了 WAIT 秒也轉過去
    const lull = D.complete && L.to === 'live' && S.on === 'live' && (S.line < 0 || next === 'studio') && S.end < 0 && S.tLive >= 0 && (still.matches || t - S.tLive > DROP_TIME);
    const rest = lull && (S.rest || (next === 'studio' && t - S.cut >= WAIT) || (S.heard && (S.fill ? S.len >= LONG : S.quiet >= REST)));
    if (rest !== S.rest) { S.rest = rest; B.since = t; root.toggleAttribute('data-rest', rest); }
  }
  const touch = () => { advance(); wake(); };

  /* ---------- 座位 ---------- */
  let W = 0, H = 0, rows: number[] = [], feet: number[] = [], aisles = [0, 0], wings: Spot[] = [];
  const people: Person[] = D.seats.map((state, i) => {
    const button = document.createElement('button'), say = document.createElement('span'), ja = document.createElement('span'), kind = D.kinds[i];
    say.className = 'flp-sr'; ja.lang = 'ja'; ja.textContent = lines[i].ja; say.append(`第 ${i + 1} 句 `, ja, kind && `（${kind}）`);
    button.type = 'button'; button.dataset.i = String(i); button.dataset.seat = state; button.tabIndex = i ? -1 : 0; button.append(say); if (kind === NO_CUT) button.setAttribute('aria-disabled', 'true');
    return { r: 0, x: 0, y: 0, who: D.cast[i], side: 1, seed: i * 5 % 7, up: 0, state, tall: state === 'none' ? CHAIR : state === 'other' ? SITTING : D.tall[i], glow: 0, on: -99, off: -99, aim: -99, pose: 'sit', button, wave: null };
  });
  box.append(...people.map(s => s.button));
  // 站起來的先後: 幾個人先站, 旁邊的人跟著
  const eager = people.map((_, i) => i).filter(i => people[i].state === 'live').sort((a, b) => noise(a * 7.3 + .5, 1.5, 31) - noise(b * 7.3 + .5, 1.5, 31)).slice(0, Math.max(3, Math.round(n / 9)));
  people.forEach((s, i) => { s.up = Math.min(...eager.map(f => Math.abs(f - i) * .11 + noise(f * 3.1, .5, 5) * .5)) + noise(i * 5.7 + .5, 2.5, 37) * .28; });

  /** 現在多高: 第一段現場出聲以前大家都坐著, 空椅是椅背的高 */
  const tallNow = (s: Person) => S.tLive < 0 ? Math.min(s.tall, SITTING) : s.tall;
  /** 看不見的按鈕跟看得到的人一樣高: 做得比人高, 就會蓋住前一排的椅背, 指到的變成後面那個人 */
  function reach() {
    for (const s of people) {
      const h = tallNow(s);
      s.button.style.top = `${s.y - h}px`; s.button.style.height = `${h}px`;
    }
  }
  /** 照現在的寬度排座位; 走道外面的人只有輪廓, 不是句子, 讓觀眾席橫跨整個視窗 */
  function seatAll() {
    const phone = narrow.matches; rows = rowsOf(n, perRow(W, phone), phone); feet = feetOf(rows); H = heightOf(rows); root.style.setProperty('--seats', H + 'px');
    const lefts = leftsOf(rows, W); let i = 0;
    rows.forEach((c, r) => { for (let k = 0; k < c; k++) {
      const s = people[i++], x = lefts[r] + k * SEAT, mid = x + 12 - W / 2;
      // glow: 影片的光照到多少, 前排、越靠近影片越亮
      Object.assign(s, { r, x, y: feet[r], side: mid < -170 ? 0 : mid > 170 ? 2 : 1, glow: phone ? 0 : Math.round(Math.max(0, 1 - Math.abs(mid) / 430) * [.34, .20, .12, .08][Math.min(r, 3)] * 15) / 15 });
      s.button.style.left = `${x - 1}px`;
    } });
    reach();
    const l = Math.min(...lefts) - 4, right = Math.max(...lefts.map((x, r) => x + rows[r] * SEAT)) + 2; aisles = [l - AISLE, right]; wings = [];
    if (!phone) rows.forEach((_, r) => { for (const d of [-1, 1]) for (let k = 0, last = -1; ; k++) {
      const x = d < 0 ? l - AISLE - 4 - (k + 1) * SEAT - r % 2 * 13 : right + AISLE + 4 + k * SEAT + r % 2 * 13; if (x < -SEAT || x > W) break;
      let who = Math.floor(noise(k * 3.7 + r * 11.3 + .5, d * 5.1 + .5, 71) * 28) % 28; if (who === last) who = (who + 5) % 28; last = who;
      wings.push({ r, x, y: feet[r], who, side: d < 0 ? 0 : 2, seed: (k * 3 + r) % 7, up: .15 + 1.7 * noise(k / 3.1 + r * 4.3, d * 2 + .5, 53) + .35 * noise(k * 5.7, r + .5, 59) });
    } });
    crowd.width = shade.width = W; crowd.height = shade.height = H; drawn = around = '';
  }

  /* ---------- 觀眾席: 地板、走道、人、椅子畫在同一張 canvas ---------- */
  type Ctx = CanvasRenderingContext2D;
  const shade = document.createElement('canvas'), g = crowd.getContext('2d')!, sg = shade.getContext('2d')!; let drawn = '', around = '', held = '';      // shade 走道外面的人; drawn、around、held (舉著的手) 上一次畫的是什麼樣子
  /** 一個人。圖是轉過來存的 (橫的是由上往下), 畫的時候轉回來。x、y: 椅背以上的身體往右、往下挪幾格 (換重心、揮手), 腳不動 */
  function man(c: Ctx, light: Tone, pose: string, s: Spot, x = 0, y = 0) {
    const part = light === 'tv' && ARM.includes(pose), im = part ? snip(pose, s) : art['crowd-' + light] ?? (light === 'tv' || light === 'hot' ? null : art['crowd-pre']); if (!im) return;
    const P = POSES[light], k = P.indexOf(pose), u = im.width > CH ? (s.side * P.length + (k >= 0 ? k : P.indexOf(pose === 'look' || pose === 'nod' ? 'sit' : 'stand'))) * CH : 0, v = part ? 0 : s.who * CW, cut = x || y ? CH - 46 : 0;
    if (cut) { c.setTransform(0, 1, 1, 0, s.x - 6 + x, s.y - CH + y); c.drawImage(im, u, v, cut, CW, 0, 0, cut, CW); }
    if (pose !== 'head' || !cut) { c.setTransform(0, 1, 1, 0, s.x - 6, s.y - CH); c.drawImage(im, u + cut, v, CH - cut, CW, cut, 0, CH - cut, CW); } c.setTransform(1, 0, 0, 1, 0, 0);
  }
  /** 影片照的光只有整個人站著的圖, 手已經垂著。舉著手的人用少一隻手臂的身體、頭的形狀各剪一塊下來, 才不會多一隻手 */
  const snips: Record<string, HTMLCanvasElement> = {};
  function snip(pose: string, s: Spot) {
    const tv = art['crowd-tv'], form = art['crowd-dim'], P = POSES.dim; if (!tv || !form || form.width <= CH) return null;
    return snips[`${pose} ${s.who} ${s.side}`] ??= (() => {
      const c = Object.assign(document.createElement('canvas'), { width: CH, height: CW }), g = c.getContext('2d')!; g.drawImage(form, (s.side * P.length + P.indexOf(pose)) * CH, s.who * CW, CH, CW, 0, 0, CH, CW);
      g.globalCompositeOperation = 'source-in'; g.drawImage(tv, (s.side * POSES.tv.length + POSES.tv.indexOf('stand')) * CH, s.who * CW, CH, CW, 0, 0, CH, CW); return c;
    })();
  }
  /** 觀眾席裡的一個人, 舉著手的是三層疊起來: 身體、手臂、頭 */
  function one(c: Ctx, light: Tone, s: Person, sway: number) {
    if (!s.wave || !hand) return man(c, light, s.pose, s, sway); const { ARM_W, ARM_H, ARM_X } = hand;
    if (c.globalAlpha < 1) { const sheer = blank ??= sheet().getContext('2d')!; sheer.clearRect(0, 0, ARM_W, ARM_H); one(sheer, light, { ...s, x: ARM_X - 12, y: CH }, sway); return c.drawImage(sheer.canvas, s.x + 12 - ARM_X, s.y - CH); }      // 半透明的要先疊好, 不然底下那幾層會透出來
    const { look: { body, head }, art } = s.wave, x = body[0] + sway, y = body[1], arm = art[light as ArmTone];
    man(c, light, 'body', s, x, y); if (arm) c.drawImage(arm, s.x + 12 - ARM_X + x, s.y - CH + y); man(c, light, 'head', s, x + head[0], y + head[1]);
  }
  /** 從放椅子的那一列拿一塊: 椅子 (七種深淺, 三邊, 有沒有留席的布) 在前面, 1092 是一排兩頭的側板, 1100 是走道 */
  const piece = (c: Ctx, light: Tone, x: number, w: number, h: number, dx: number, dy: number) => { const at = ROWS[light], im = at && art[at[0]]; if (im) c.drawImage(im, x, at[1], w, h, dx, dy, w, h); };
  const chair = (c: Ctx, light: Tone, s: Spot, empty = false) => piece(c, light, ((s.side + (empty ? 3 : 0)) * 7 + s.seed) * SEAT, SEAT, CHAIR, s.x, s.y - CHAIR);
  const side = (c: Ctx, light: Tone, x: number, y: number, right: boolean) => piece(c, light, right ? 1096 : 1092, 4, CHAIR, x, y - CHAIR);
  function ground(light: Tone) {
    const at = FLOOR[light], im = at && art[at[0]]; if (!im) return; const sx = (im.width - W) >> 1, top = feet[0] - LIP;
    g.drawImage(im, sx, at[1], W, top, 0, 0, W, top); for (const y of feet) g.drawImage(im, sx, at[1] + FLAT, W, TREAD, 0, y - LIP, W, TREAD);
    feet.forEach((y, r) => { const p = (feet[r + 1] ?? y + ROW) - y; for (const j of [0, 1]) for (const x of aisles) g.drawImage(im, 1100, at[1] + 164, AISLE, 40, x, y - LIP + Math.round(j * p / 2), AISLE, 40); });
  }
  /** 走道兩邊的足元燈 */
  const lamps = (pre: CanvasImageSource) => { for (const y of feet) for (const x of aisles) { g.drawImage(pre, 1190, 164, 38, 11, x, y - 11, 38, 11); g.drawImage(pre, 1152, 164, 38, 11, x + AISLE - 38, y - 11, 38, 11); } };
  /** 一個舉著手的人會動到的範圍 */
  const zone = (s: Spot) => [s.x + 12 - hand!.ARM_X - 3, s.y - CH, hand!.ARM_W + 6, CH] as const;
  /** a、b 兩種光疊在一起, b 佔 k; tv 影片的光有多少; lit 照亮哪一張空椅; sway 每個人的重心; dark 舞台轉成背光, 照到客席的光少了幾成; only 只有這幾個人的手在動, 只重畫他們那一塊 */
  function paint(a: Tone, b: Tone, k: number, tv: number, sway: number[], lit: number, dark: number, only?: Person[]) {
    g.save(); if (only) { g.beginPath(); for (const s of only) g.rect(...zone(s)); g.clip(); }
    const near = (s: Spot) => !only || only.some(q => Math.abs(q.x - s.x) < hand!.ARM_W + 6 && s.y > q.y - CH && s.y - CH < q.y);
    const both = (f: (l: Tone) => void) => { if (k < 1) f(a); if (k > 0) { g.globalAlpha = k; f(b); } g.globalAlpha = 1; }, play = art['seats-play'], pre = art['seats-pre'];
    g.globalAlpha = 1; g.clearRect(0, 0, W, H); both(ground); g.globalCompositeOperation = 'lighter';
    if (play && tv) { g.globalAlpha = tv; g.drawImage(play, 1200, 472, 960, 84, Math.round(W / 2 - 480), 0, 960, 84); g.globalAlpha = 1; }
    if (pre) lamps(pre);
    g.globalCompositeOperation = 'source-over'; if (wings.length) g.drawImage(shade, 0, 0);
    const dots: [number, number][] = []; let i0 = 0; rows.forEach((c, r) => {
      const R = people.slice(i0, i0 + c), y = feet[r], end = R[c - 1].x + SEAT, me = people[S.line];
      both(l => R.forEach((s, j) => { if (s.state !== 'none' && near(s)) one(g, l, s, sway[i0 + j]); }));
      if (tv) R.forEach((s, j) => { if (s.state !== 'none' && s.glow && near(s) && (s.wave || s.pose === 'sit' || s.pose === 'stand')) { g.globalAlpha = s.glow * tv; one(g, 'tv', s, sway[i0 + j]); } });
      for (const [j, s] of R.entries()) {                  // 正在唱的那一個: 現場是舞台的光掃過來, 不是現場的是影片的光照到
        if (s.state === 'none' || (s !== me && s !== people[point])) continue; g.globalAlpha = s === me ? 1 : .5;
        if (s.pose === 'look' || s.pose === 'nod' || (!hand && s.pose === 'stand')) man(g, 'tv', s.pose, s, sway[i0 + j]); else if (s.wave && near(s) && (s !== me || (b !== 'dim' && k === 1))) one(g, 'hot', s, sway[i0 + j]);
      }
      g.globalAlpha = 1; both(l => R.forEach(s => { if (near(s)) chair(g, l, s, s.state === 'none'); }));
      if (tv) for (const s of R) if (s.glow && near(s)) { g.globalAlpha = s.glow * tv; chair(g, 'tv', s, s.state === 'none'); }
      if (R.includes(me) && (me.pose === 'look' || me.pose === 'nod')) { g.globalAlpha = .4; chair(g, 'tv', me); }
      g.globalAlpha = 1; both(l => { side(g, l, R[0].x - 4, y, false); side(g, l, end - 2, y, true); });
      for (const [i, alpha] of [[lit, 1], [point === lit ? -1 : point, .6]]) { const s = people[i]; if (play && s?.r === r && s.state === 'none') { g.globalAlpha = alpha; g.drawImage(play, 1160, 424, 34, CHAIR, s.x - 4, y - CHAIR, 34, CHAIR); } }
      g.globalAlpha = 1; g.fillStyle = '#e8d9a8'; for (const x of [R[0].x - 5, end + 2]) { g.fillRect(x, y - 8, 2, 2); dots.push([x, y - 8]); } i0 += c;
    });
    if (!dark) return g.restore();                         // 整片壓暗; 自己會亮的不跟著暗: 排頭的小燈留著, 足元燈補回來
    g.save(); g.beginPath(); g.rect(0, 0, W, H); for (const [x, y] of dots) g.rect(x, y, 2, 2); g.clip('evenodd');
    g.globalCompositeOperation = 'source-atop'; g.globalAlpha = DUSK * dark; g.fillStyle = '#06060e'; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'lighter'; if (pre) lamps(pre); g.restore(); g.restore();
  }
  /** 走道外面的人: 用同一套圖畫好再整個壓暗, 越靠邊越暗 */
  function paintWings(light: Tone, P: string[]) {
    sg.globalCompositeOperation = 'source-over'; sg.clearRect(0, 0, W, H);
    rows.forEach((_, r) => { const R = wings.map((s, k) => ({ s, k })).filter(q => q.s.r === r); R.forEach(q => man(sg, light, P[q.k], q.s)); R.forEach(q => chair(sg, light, q.s));
      for (const left of [true, false]) { const s = R.find(q => (q.s.side === 0) === left)?.s; if (s) side(sg, light, left ? s.x + SEAT - 2 : s.x - 4, s.y, left); } });      // 靠走道的那一個旁邊有側板
    const d = light === 'pre' ? .70 : .80, f = sg.createLinearGradient(0, 0, W, 0), dark = (v: number) => `rgb(6 6 14 / ${v})`;
    f.addColorStop(0, dark(d + .12)); f.addColorStop(Math.max(0, aisles[0] / W), dark(d)); f.addColorStop(Math.min(1, (aisles[1] + AISLE) / W), dark(d)); f.addColorStop(1, dark(d + .12));
    sg.globalCompositeOperation = 'source-atop'; sg.fillStyle = f; sg.fillRect(0, 0, W, H);
  }

  /** 站起來幾秒了 (−1 還沒) */
  const risen = (s: Spot) => S.tLive < 0 ? -1 : still.matches ? 9 : S.t - S.tLive - .35 - s.up;
  const rising = (u: number) => u < 0 ? 'sit' : u < .20 ? 'r1' : u < .40 ? 'r2' : 'r3';
  /** 唱完的 6 秒: 大家拍手, 有些人兩手舉著 */
  const cheering = () => S.end >= 0 && S.t - S.end < 6;
  function poseOf(s: Person, i: number): string {
    const { t } = S, calm = still.matches, aimed = i === point, u = risen(s);
    if (s.state === 'none') return ''; if (s.state === 'other' && i === S.line) return calm || (t - s.on) % 1.7 < 1.1 ? 'look' : 'nod';      // 坐著唱到的: 抬頭, 跟著點頭
    if (s.state === 'other' || u < 0) return aimed ? 'look' : 'sit'; if (u < .56) return rising(u);
    if (S.end >= 0) return !cheering() ? 'stand' : calm ? 'clap1' : noise(i * 9.1 + .5, 3.5, 73) < .22 ? 'hands' : (t * 4.4 + s.seed * .37) % 1 < .5 ? 'clap1' : 'clap2';
    return s.wave ? 'wave' : 'stand';
  }
  /** 影片現在在第幾拍: 知道第一拍在哪的照影片的時間算, 不知道的自己往下數 */
  function count(dt: number) {
    const since = (performance.now() - M.seen) / 1000, at = D.beat.at[M.v]; M.moving = since < .45; M.tempo = at?.[0] ?? M.song; if (!M.moving) return;
    if (at) M.beat = (M.at + since * M.rate - at[1]) * M.tempo / 60; else M.beat += dt * M.tempo * M.rate / 60;
  }
  /** 舉手、揮、放下。唱到的人一直跟著拍子揮; 指到的人揮個一兩下, 就舉著停在那裡。音樂停了 (暫停、轉圈) 手慢慢收住, 還舉著 */
  function gesture(s: Person, i: number, dt: number) {
    if (!hand) return; const { newArm, move, atRest, lookOf } = hand, { t } = S, sung = i === S.line, up = s.state === 'live' && S.end < 0 && risen(s) >= .56 && (sung || i === point || t - s.off < .12);      // 唱完了晚一點點才放
    if (!up && !s.wave) return; const fresh = !s.wave, w = s.wave ??= { arm: newArm(t, still.matches ? 1 : 0), beat: sung ? M.beat : .5, look: null!, key: '', art: {} };
    if (still.matches) { if (!up) return void (s.wave = null); if (!fresh) w.arm = newArm(t, 1); }      // 減少動態: 直接舉著, 不揮
    else if (!fresh) move(w.arm, dt, up, sung ? M.moving : t - s.aim < Math.max(1.6, 150 / M.tempo));
    if (!up && atRest(w.arm)) return void (s.wave = null);
    // 每個人自己數拍子, 唱到的往影片的拍子靠過去; 還沒開始揮的直接對上
    w.beat += dt * M.tempo * M.rate / 60; if (sung) { const d = M.beat - w.beat; w.beat += w.arm.wave[0] < .02 ? d : (d - Math.round(d)) * (1 - Math.exp(-dt * 5)); }
    w.look = lookOf(w.arm, s.who, i, w.beat, M.song, t - w.arm.since);
  }
  /** 手臂畫成小圖, 樣子沒變就不重畫 */
  function drawArms(tones: ArmTone[]) {
    if (!hand) return; const { armKey, drawArm, ARM_W, ARM_H } = hand;
    for (const s of people) { const w = s.wave; if (!w) continue; const key = `${armKey(s.who, w.look.q)} ${s.side} ${tones}`; if (key === w.key) continue; w.key = key;
      drawArm(s.who, w.look.q, [.7, 0, -.7][s.side], tones, tones.map((_, k) => ink[k] ??= new Uint32Array(ARM_W * ARM_H)));
      tones.forEach((l, k) => { const c = w.art[l] ??= sheet(); c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(ink[k].buffer), ARM_W, ARM_H), 0, 0); }); }
  }
  const ink: Uint32Array<ArrayBuffer>[] = [], sheet = () => Object.assign(document.createElement('canvas'), { width: hand!.ARM_W, height: hand!.ARM_H }); let blank: Ctx | undefined;      // ink 剛畫好的手臂, blank 疊半透明的人用的
  /** 站久了換重心: 一次 1 格, 各自錯開。每 0.25 秒才換一次, 不然幾乎每一格都有人在動, 整片要一直重畫 */
  const swayOf = (s: Person, i: number) => {
    if (still.matches || S.t < 0 || (s.pose !== 'stand' && s.pose !== 'hands' && s.pose !== 'wave')) return 0;
    const u = (Math.floor(S.t * 4) / 4 / (6 + 5 * noise(i * 3.3 + .5, .5, 61)) + noise(i * 7.9 + .5, 1.5, 67)) % 1; return u < .17 ? 1 : u > .5 && u < .63 ? -1 : 0;
  };

  /* ---------- 幕 ---------- */
  let cloth: Curtain | null = null, hung = '', projected = '';
  /** 手機: 歌名投在影片上面那一塊幕上。字排在哪裡照瀏覽器排好的, 一個一個描到幕上, 描好才把原本的字藏起來 */
  function project(on: boolean) {
    const key = on ? `${cloth!.w} ${cloth!.h}` : ''; if (key === projected) return; projected = key; hung = ''; root.toggleAttribute('data-projected', on); if (!on) return cloth!.project();
    const o = open.getBoundingClientRect(), box = title.getBoundingClientRect(), r = document.createRange(), marks: [string, number, number, string][] = []; let top = Infinity, low = 0;
    const walk = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
    for (let q = walk.nextNode() as Text | null; q; q = walk.nextNode() as Text | null) { const { font } = getComputedStyle(q.parentElement!); for (let i = 0; i < q.length; i++) {
      r.setStart(q, i); r.setEnd(q, i + 1); const b = r.getBoundingClientRect(); if (!b.width) continue;
      const y = Math.round(b.top - o.top); marks.push([q.data[i], Math.round(b.left - o.left), y + b.height / 2 + .5, font]); top = Math.min(top, y); low = Math.max(low, y + b.height);
    } }
    cloth!.project(c => { c.textBaseline = 'middle'; for (const [ch, x, y, font] of marks) { c.font = font; c.fillText(ch, x, y); } }, [Math.round(box.left - o.left) - 6, Math.round(top - 14), Math.round(box.right - o.left) + 6, Math.round(low + 14)]);
  }
  /** 現在的幕。k = 這次換燈換到幾成 */
  function drape(k: number) {
    const falling = D.complete && S.tLive >= 0, u = S.t - S.tLive, gone = falling && (still.matches || u > DROP_TIME);
    // 歌名: 開演前一直在, 按了播放以後留到唱第一句、第一段現場或播完
    const name = !falling && (S.t < OFF || (S.on !== 'live' && S.line < 0 && !S.sung && S.end < 0)); root.toggleAttribute('data-title', name);
    const state = gone ? 'open' : falling ? 'falling' : 'closed'; if (root.dataset.curtain !== state) root.dataset.curtain = state; if (gone) { cloth = null; return; }
    const { width, height } = open.getBoundingClientRect(), w = Math.round(width), h = Math.round(height);
    if (cloth?.w !== w || cloth.h !== h) { cloth = new Curtain($<HTMLCanvasElement>('.hl-cloth'), w, h); hung = projected = ''; }
    const words = name && narrow.matches && fonts, shadow = art[sized('silhouette')] as HTMLImageElement | undefined;
    if (shadow && shaded !== cloth) { shaded = cloth; cloth.backlight(shadow); hung = ''; }
    if (falling) return cloth.drop(u, S.back);
    project(words);
    const light = { front: S.t < OFF ? 1 : L.to === 'live' ? .22 : name ? .36 : .26, back: D.complete ? BACK[L.from] + (BACK[L.to] - BACK[L.from]) * k : L.to === 'live' ? k : L.from === 'live' ? 1 - k : 0, title: words ? .93 : 0 }, key = JSON.stringify(light);
    if (key !== hung) { hung = key; cloth.light(light); }
  }
  let shaded: Curtain | null = null, fonts = false;          // shaded 哪一塊幕已經有影子; fonts 歌名的字型到了沒
  // 等畫面上用到的那幾份到齊就好。用 fonts.load() 的話, 同一個名字的全站大檔 (113 KB) 也會一起抓
  title.getBoundingClientRect(); document.fonts.ready.then(() => { fonts = true; touch(); });

  /* ---------- 畫 ---------- */
  let painted = 0;                                         // 上一次畫的時候是第幾秒
  function render() {
    advance(); const { t } = S, dt = t - painted; painted = t; if (!W) return; count(dt);
    if (S.line !== singing) { for (const [i, key] of [[singing, 'off'], [S.line, 'on']] as const) if (people[i]) people[i][key] = t; people[singing]?.button.removeAttribute('aria-current'); people[S.line]?.button.setAttribute('aria-current', 'true'); singing = S.line; }
    const k = step((t - L.since) / FADE); drape(k);
    people.forEach((s, i) => { gesture(s, i, dt); s.pose = poseOf(s, i); }); const sway = people.map(swayOf), a = tone(L.from), b = tone(L.to), mix = a === b ? 1 : k, tv = (L.to === 'studio' ? k : 0) + (L.from === 'studio' ? 1 - k : 0), lit = people[S.line]?.state === 'none' && t >= GO ? S.line : -1;
    const P = wings.map((s, i) => { const u = risen(s); return u < .56 ? rising(u) : cheering() && !still.matches && noise(i * 9.1 + .5, 4.5, 79) < .22 ? 'hands' : 'stand'; }), most = mix >= .5 ? b : a;
    const turn = step((t - B.since) / FADE), dark = S.rest ? turn : 1 - turn;
    const outer = most + P, key = [a, b, mix, tv, lit, dark, S.line, point, people.map(s => s.pose), sway, outer].join('|');
    drawArms([...new Set<Tone>([a, b, 'hot', ...(tv ? ['tv'] as const : [])])].filter((l): l is ArmTone => l !== 'pre')); const up = people.filter(s => s.wave), hands = up.map(s => `${s.wave!.key} ${s.wave!.look.body} ${s.wave!.look.head}`).join('|');
    if (key === drawn) { if (hands !== held) { const only = up.filter((s, i) => hands.split('|')[i] !== held.split('|')[i]); held = hands; paint(a, b, mix, tv, sway, lit, dark, only); } return; }
    if (outer !== around) { around = outer; if (wings.length) paintWings(most, P); } drawn = key; held = hands; paint(a, b, mix, tv, sway, lit, dark);
  }

  /* 有東西要動才畫: 燈在換、幕在落的時候每一格都畫, 其他一秒 20 次; 7 秒沒有新的事 (暫停了) 就停。分頁不在畫面上、廳捲出畫面也停, 回來再補畫 */
  let raf = 0, nap = 0, until = 0, seen = true;
  function wake(again = false) {
    until = performance.now() + 7000; if (raf || nap || !seen || document.hidden) return;
    if (!again) painted = Math.max(painted, clock() - .05); raf = requestAnimationFrame(frame);      // 停著沒畫的那段時間什麼都沒動: 從停下來的樣子接著動, 手才不會一格就放完。切走分頁、捲出去再回來 (again) 的照真的過了多久算, 一回來就在拍子上
  }
  function frame() {
    raf = 0; render(); if (t0 < 0 || !seen || document.hidden || performance.now() > until) return;
    if (S.t - L.since < FADE || S.t - B.since < FADE || root.dataset.curtain === 'falling') raf = requestAnimationFrame(frame); else nap = window.setTimeout(() => { nap = 0; raf = requestAnimationFrame(frame); }, 40);
  }
  new IntersectionObserver(es => { seen = es.at(-1)!.isIntersecting; if (seen) wake(true); }).observe(back); document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(true); });

  /* ---------- 指到座位: 浮出那一句 ---------- */
  const tip = document.createElement('div'); tip.className = 'hl-tip'; tip.hidden = true; tip.setAttribute('aria-hidden', 'true'); box.append(tip);
  let touched = false, armed = -1;                         // touched 上一次是不是用手指點的; armed 手指點過一下的那個座位
  /** 指到的那一個有反應: 站著的舉手, 坐著的抬頭, 空椅的布亮起來 */
  function aim(i: number) {
    if (i === point) return; const t = clock();
    point = i; if (people[i]) { people[i].aim = t; load(['crowd-tv', 'seats-play']); } wake();
  }
  function showTip(i: number) {
    const s = people[i], { ja, zh } = lines[i], kind = D.kinds[i], line = document.createElement('div'), more = document.createElement('span'), tag = document.createElement('em'); aim(i);
    line.lang = 'ja'; line.append(...phrases(i)); tag.textContent = kind; if (kind) more.append(tag); if (zh && zh !== ja) more.append(zh); tip.replaceChildren(line, ...(more.hasChildNodes() ? [more] : []));
    tip.hidden = false; tip.dataset.seat = s.state; tip.style.cssText = 'left:0;top:0';
    const w = tip.offsetWidth, h = tip.offsetHeight, head = s.y - (s.state === 'live' && S.tLive >= 0 ? RAISED : tallNow(s));      // 站著的被指到會舉手: 從手算起
    const x = Math.round(Math.max(12, Math.min(W - 12 - w, s.x + 12 - w / 2))), y = tipTop(s, head, h);
    tip.style.cssText = `left:${x}px;top:${y}px;--x:${s.x + 10 - x}px;--h:${Math.max(0, head - 2 - y - h)}px`;
  }
  /** 浮出來的框放多高: 在頭上面, 用一條線連到那個人。
   *  電腦上不蓋住控制列: 第一排緊貼著控制列, 一律移到舞台前緣上面 (樂手那裡, 碰不到影片); 其他排頭上放不下的也是。
   *  頁面往下捲, 上面的位置到了畫面最上面那一條 (角落的位置), 就放在腳下 */
  function tipTop(s: Person, head: number, h: number) {
    let y = head - 8 - h;
    if (!narrow.matches) {
      const under = Math.max(y, -2);                         // 控制列的下緣在 -6
      y = s.r > 0 && under + h < head ? under : -54 - h;
    }
    const hidden = box.getBoundingClientRect().top + y < (document.querySelector('.sh-hd')?.getBoundingClientRect().bottom ?? 0);
    return hidden ? s.y + 8 : y;
  }
  const hideTip = () => { tip.hidden = true; armed = -1; aim(-1); };
  const seatAt = (e: Event) => { const b = (e.target as Element).closest?.<HTMLElement>('.hl-seats > button'); return b ? +b.dataset.i! : -1; };
  box.addEventListener('pointerover', e => { const i = seatAt(e); if (e.pointerType !== 'touch' && i >= 0) showTip(i); });
  box.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') hideTip(); });
  addEventListener('pointerdown', e => { touched = e.pointerType === 'touch'; if (seatAt(e) < 0 && !tip.hidden) hideTip(); });
  box.addEventListener('focusin', e => { const i = seatAt(e); if (!touched && i >= 0) showTip(i); }); box.addEventListener('focusout', () => { if (!touched) hideTip(); });
  box.addEventListener('click', e => {
    const i = seatAt(e); if (i < 0) return; if (touched && armed !== i) { armed = i; return showTip(i); }                 // 手機: 第一下看是哪一句, 第二下才播
    root.dispatchEvent(new CustomEvent('flp:goto', { detail: i })); hideTip();
  });
  /* 鍵盤: 整個觀眾席只佔一個 Tab 的位置, 進來以後用方向鍵換座位 (左右是前後句, 上下是前後排), Enter 從那一句播 */
  addEventListener('keydown', () => { touched = false; }, true);
  box.addEventListener('keydown', e => {
    const i = seatAt(e), s = people[i]; if (!s) return; if (e.key === 'Escape') return hideTip();
    // 前後排差半個座位, 斜的兩個一樣近: 往下挑左邊、往上挑右邊, 往下再往上才會回到原本那個
    const gap = (q: Person) => Math.abs(q.x - s.x), near = (r: number) => people.reduce((m, q, j) => q.r === r && (m < 0 || gap(q) < gap(people[m]) + (r < s.r ? 1 : 0)) ? j : m, -1);
    const to = e.key === 'ArrowLeft' ? i - 1 : e.key === 'ArrowRight' ? i + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : e.key === 'ArrowUp' ? near(s.r - 1) : e.key === 'ArrowDown' ? near(s.r + 1) : null;
    if (to === null) return; e.preventDefault(); if (people[to]) { s.button.tabIndex = -1; people[to].button.tabIndex = 0; people[to].button.focus(); }
  });

  /* ---------- 播放器 ---------- */
  /** 第一次按播放: 之後要用的圖開始抓; 頁面往下捲, 舞台的上緣停在角落的下緣 (56), 多出來的位置給觀眾席。
   *  完整 Live 的客席從這一刻開始暗: 播放器還在載、載不進來的時候也是暗場, 幕上是樂手的影子, 不是停在開演前的樣子 (留席照舊, 排到第一段才暗)。
   *  視窗太矮、控制列還沒露出來就再多捲一點, 最多捲到螢幕離那條線 12。860 以下多半是直的, 觀眾席本來就看得到: 控制列看得到就不捲。手機不捲 */
  let begun = false;
  function begin() {
    if (begun) return; begun = true; if (D.complete) { t0 = performance.now(); touch(); } load(needs('dim')); load(needs('live')).then(() => { root.setAttribute('data-on', ''); if (D.complete && !still.matches) cloth?.ready(); }); if (D.mixed) load(needs('studio')); if (narrow.matches) return;
    const at = (e: Element) => e.getBoundingClientRect(), head = at(document.querySelector('.sh-hd') ?? document.createElement('i')).height, wide = innerWidth > 860;
    const y = Math.max(wide ? Math.min(at(box).bottom - innerHeight, at(back).top - head) : 0, Math.min(at($('.flp-ctl')).bottom + 8 - innerHeight, at(stage).top - head - 12)); if (y > 1) scrollBy({ top: y, behavior: still.matches ? 'instant' : 'smooth' });
  }
  new MutationObserver(begin).observe(start, { attributes: true, attributeFilter: ['aria-busy', 'hidden'] });
  // 換到某一段不等於出聲了: 網路慢的時候影片會轉圈好幾秒。時間軸上這一段真的往前走 (連兩次), 燈和幕才跟著換。
  // 看的是這一段播了百分之幾, 不是那條線在第幾格: 視窗變寬、手機轉向的時候線也會往右, 影片並沒有在走
  let next: 'live' | 'studio' | null = null, x = NaN, moved = 0;
  const ears = new Map<string, (e: Event) => void>(), hear = (k: string, f: (e: Event) => void) => { ears.set(k, f); root.addEventListener(k, f); };
  hear('flp:clip', e => { Object.assign(M, { v: '', start: 0, rate: 1, seen: -9999 }, (e as CustomEvent<{ v: string; start: number; rate: number } | null>).detail); });
  hear('flp:seg', e => {
    const { gap, live, fill, line } = (e as CustomEvent<{ gap: boolean; live: boolean; fill?: string; line?: number }>).detail;
    begin(); if (t0 < 0) t0 = performance.now(); if (S.end >= 0) { S.end = -1; S.on = 'live'; } x = NaN; moved = 0; if (next !== 'studio') S.cut = clock(); next = live ? 'live' : 'studio'; S.heard = false; S.fill = !!fill; S.len = S.quiet = 0;
    // 沒有任何版本的那一段不會另外報句子。完整 Live 的幕還掛著就輪到這種段落 (影片都播不了): 當成還沒出聲, 暗場, 幕上是樂手的影子
    if (fill) S.line = -1; else if (gap) { S.line = line!; S.sung = true; S.on = D.complete && S.tLive < 0 ? null : next; next = null; } touch();
  });
  hear('flp:line', e => { const l = (e as CustomEvent<number>).detail; if (l === S.line) return; S.line = l; if (l >= 0) S.sung = true; wake(); });
  hear('flp:end', () => { S.line = -1; next = null; S.end = clock(); touch(); });
  new MutationObserver(() => {
    const cur = track.querySelector<HTMLElement>('.flp-seg.cur'), at = parseFloat(cur?.querySelector<HTMLElement>('.fill')?.style.width ?? ''); S.len = parseFloat(cur?.style.getPropertyValue('--w') ?? '') || 0;      // 一格的 --w 是那一段幾秒
    if (at > x) { moved++; S.quiet += (at - x) / 100 * S.len; M.at = M.start + at / 100 * S.len * M.rate; M.seen = performance.now(); wake(); } else if (at < x) moved = 0; x = at;
    if (next && moved > 1) { S.on = next; next = null; S.heard = true; touch(); }
  }).observe(track, { subtree: true, attributes: true, attributeFilter: ['style'] });

  /* ---------- 版面 ---------- */
  // 清單上面、下面還有的那一邊淡出
  const list = $('[data-list]'), edges = () => { list.classList.toggle('up', list.scrollTop > 3); list.classList.toggle('down', list.scrollTop + list.clientHeight < list.scrollHeight - 3); };
  list.addEventListener('scroll', edges, { passive: true }); new ResizeObserver(edges).observe(list);
  // 手機左下角的 N247i 鈕: 底下是影片的時候先滑開 (跟往下捲的時候同一個動作), 捲過去再回來。那顆鈕要等搜尋的索引到了才會出現
  function keepClear() {
    const pill = document.querySelector('.sh-cli'); if (!pill) return false; let eye: IntersectionObserver | undefined;
    const look = () => {
      eye?.disconnect(); const b = pill.getBoundingClientRect(); if (!b.width) return;
      eye = new IntersectionObserver(es => document.documentElement.classList.toggle('hl-under', es.at(-1)!.isIntersecting), { rootMargin: `${-Math.round(b.top)}px ${Math.round(b.right) - innerWidth}px ${Math.round(b.bottom) - innerHeight}px ${-Math.round(b.left)}px` }); eye.observe(stage);
    };
    addEventListener('resize', look); look(); return true;
  }
  if (!keepClear()) { const mo = new MutationObserver(() => { if (keepClear()) mo.disconnect(); }); mo.observe(document.body, { childList: true }); }
  let queued = 0, was = '';
  const fit = () => {
    queued = 0; const w = back.clientWidth, key = `${w} ${narrow.matches} ${small.matches} ${open.clientHeight}`; if (w < 200 || key === was) return; was = key;      // 視窗縮到看不見的時候不重排
    if (begun) load(needs('live')); if (D.complete && S.tLive < 0) load([sized('silhouette')]); W = w; hideTip(); seatAll(); render();
  };
  new ResizeObserver(() => { queued ||= requestAnimationFrame(fit); }).observe(back);
  load(['crowd-pre', 'seats-pre']); fit();
  if (start.hasAttribute('aria-busy')) begin(); said.forEach((detail, k) => ears.get(k)!(new CustomEvent(k, { detail })));      // 比播放晚到: 補上按下播放到現在的事 (只講給廳聽: 票根那些早就聽過了)
}
