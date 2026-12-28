/**
 * 日文的歌詞和歌名在哪裡換行 — 建站時先挑好, 頁面只能在挑中的位置換 (瀏覽器再用 text-wrap: balance 決定用哪幾個)。
 * 瀏覽器自己換的話會把詞切開 (スクロー／ル)、剩一兩個字; 只給它詞組的邊界, 它挑的是最平均的, 不管句子 (…とあの／時の…)。
 * 所以這裡列出放得下的每一種斷法, 選斷得順、長短差不多、沒有孤字的。寬度的單位是字: 一個全形字是 1。
 * 只給播放頁用。清單頁浮出的那一句是另一套 (phrase.ts 標位置、hallWrap.ts 當場折), 原因寫在 hallWrap.ts。
 */
import { jaModel } from 'budoux';

/** 正在唱的那一句 (24px) 一行放得下幾個字、有多要緊: 電腦和 390 寬的手機、360 寬的手機、平板 */
const LINES = [[13.2, 3], [12, 2], [15.6, 1]] as const;
/** 比 360 窄的手機 (320 寬): 上面挑的不夠用時多給幾個位置, 只在那種寬度有作用 */
const NARROW = 10.3;

const HAN = /\p{Script=Han}/u, KATA = /[\p{Script=Katakana}ー]/u, HIRA = /^\p{Script=Hiragana}+$/u, LATIN = /[A-Za-z0-9'\u2019&]/;
/** 不能放在一行開頭: 收尾的標點和括號、小字、長音、ん。不能放在一行最後: 開頭的括號和引號、加號 */
const NO_HEAD = /[\s、。，．,.！？!?)）」』】…～々ーぁぃぅぇぉっゃゅょァィゥェォッャュョん]/u, NO_TAIL = /[(（「『【“\u2018＋]/;
/** 中間不斷的: 模型會切錯的詞, 和八個字以內的括號 */
const WHOLE = /もう一度|(?:どん){2,}|匿名希望|日々|それぞれ|向こう|あのさ|いつの日か|ふて寝|裏切|時間切れ|分かりあ|寂しがり屋(?:たち)?|自意識過剰|はみ出|髪の毛|[(（「『【](?:[^)）」』】]{1,8}|[ -(*-~]{1,14})[)）」』】]/gu;
/** 要跟後面連在一起的: 指示詞 (この人)、接頭語 (お別れ)。副詞 (また会う) 盡量 */
const PRE = /(?:^|[^ほきなうくとこ])(?:この|その|あの|どの)$|(?:こんな|そんな|あんな|どんな|数ある)$|(?:^|[^\p{Script=Hiragana}]|[のはがをにへともてで])[おご]$/u;
const ADVERB = /(?:^|[^\p{Script=Hiragana}]|[はがをにへともてでれら])(?:もう|まだ|また|すぐ|ただ|ちょっと|とても)$|(?:^|\s)(?:だから|だって|でも|もし|もしも|ねぇ)$/u;
/** 要跟前面連在一起的: 形式名詞 (したこと)、助詞和語尾、…する時、身体二つ */
const POST = /^(?:こと|もの|とき|ため|ほう|まま|よう|はず|わけ|ところ|とこ|くらい|ぐらい|ほど|だけ|ばかり|ばっか|さえ|しか|って|じゃ|たち|みたい|らしい|そう|から|まで|より|けど|する|した|して|しよう|しない|なる|なっ|なれ|いる|いて|いた|ない|なく|なら|ゆく|いく|くれ|くだ|しま[うっい]|[のはがをにへともよねさしかわぜぞでな](?=\P{Script=Hiragana}|$)|[事時上下中子所頃前後方間物達様側](?!\p{Script=Han})|事(?=全部)|[一二三四五六七八九十]つ(?!の))/u;
/** て 後面的補助動詞 (壊れてしまう、変わって欲しい); 複合動詞的後半 (はみ出す、突き抜ける) */
const AFTER_TE = /^(?:しま[うっいわえ]|い[るてた]|く[るれ]|ゆ[くか]|いく|いっ|ほし|欲し|み[せた]|おい|あげ|もら)/u, SECOND = /^[出返抜裂尽干余合込切過上下続始終直付取回換替去消越掛落屋][\p{Script=Hiragana}]/u;
/** 一句話講完的地方; 新的一句話怎麼開頭 */
const CLAUSE = /(?:[てで]|たら|なら|[えけせてねべめれげ]ば|けど|から|ので|のに|って|ても|でも)$/u;
const PRONOUN = /^(?:これ|それ|あれ|ここ|そこ|ぼく|僕|俺|私|わたし|あたし|きみ|君|あなた|貴方|誰|何|どこ|いつ|みんな)/u, OPENING = /^(?:もう|でも|だから|だって|それとも|それでも|そして|ほら|ねぇ|さあ)/u;

/** 像素字的英文和半形標點多寬。多算 1%: Safari 剛好放滿的時候會多斷一行 */
const LETTER = Object.fromEntries(([[6, ' '], [8, "!',.:;Iijl|\u2018\u2019"], [10, '/\\<>`frt'], [14, '#&BCDEFGHKNPRSUZ{}'], [16, '%@AMOQTVXYmw'], [20, 'W']] as const).flatMap(([px, set]) => [...set].map(c => [c, px / 24 * 1.01])));
export const widthOf = (text: string) => [...text.trim()].reduce((w, c) => w + (LETTER[c] ?? (c < '\u2000' ? .505 : 1)), 0);

const words = new Intl.Segmenter('ja', { granularity: 'word' }), wordsOf = (text: string) => new Map([...words.segment(text)].map(w => [w.index, w.segment]));
const MODEL = jaModel as Record<string, Record<string, number>>, BIAS = -.5 * Object.values(MODEL).flatMap(g => Object.values(g)).reduce((a, b) => a + b, 0);
/** 模型看前後三個字: [哪一組權重, 從哪裡到哪裡] */
const AROUND = [['UW1', -3, -2], ['UW2', -2, -1], ['UW3', -1, 0], ['UW4', 0, 1], ['UW5', 1, 2], ['UW6', 2, 3], ['BW1', -2, 0], ['BW2', -1, 1], ['BW3', 0, 2], ['TW1', -3, 0], ['TW2', -2, 1], ['TW3', -1, 2], ['TW4', 0, 3]] as const;
/** 詞組的模型有多確定第 i 個字前面是詞組的邊界 (大於 0 就是) */
const sure = (text: string, i: number) => AROUND.reduce((n, [key, a, b]) => n + (i + a < 0 ? 0 : MODEL[key]?.[text.slice(i + a, i + b)] ?? 0), BIAS);

/** 在每個位置斷有多不順 (0 最順)。不能斷的不在裡面 */
function costsOf(text: string): Map<number, number> {
  const out = new Map<number, number>(), start = wordsOf(text), whole = [...text.matchAll(WHOLE)], inside = new Set(whole.flatMap(m => Array.from({ length: m[0].length - 1 }, (_, k) => m.index + k + 1)));
  const edge = new Set(whole.flatMap(m => { const end = m.index + m[0].length; return HIRA.test(text[end] ?? '') ? [m.index] : [m.index, end]; }));
  for (let i = 1; i < text.length; i++) {
    const a = text[i - 1], b = text[i], left = text.slice(0, i), right = text.slice(i), word = start.get(i), s = sure(text, i);
    if (NO_HEAD.test(b) || NO_TAIL.test(a) || inside.has(i) || (KATA.test(a) && KATA.test(b)) || (LATIN.test(a) && LATIN.test(b)) || (/\d/.test(a) && b !== ' ')) continue;
    if ((HIRA.test(a) && /^な(?:[いく]|かっ|きゃ|けれ)/u.test(right)) || (/[いきぎしちびみりえけげせねべめれ]$/.test(left) && /^き[るっれら]/.test(right))) continue;      // 死な|ない、やり|きる
    if ((b === '"' && !/\s/.test(a)) || (a === '"' && (i < 2 || /\s/.test(text[i - 2])))) continue;
    const tie = (PRE.test(left) ? 80 : ADVERB.test(left) ? 25 : 0) + (KATA.test(a) && /^し[たて]/.test(right) ? 40 : POST.test(right) || (/[てで]$/.test(left) && AFTER_TE.test(right)) ? 80 : /^なん[てか]/.test(right) ? 25 : 0);
    if (/[\s、。！？]/.test(a)) { out.set(i, (/\s/.test(a) && /[A-Za-z,]/.test(text[i - 2] ?? '') && /[A-Za-z]/.test(b) ? 30 : 0) + tie); continue; }
    // 漢字後面直接接括號是讀音 (現実(りある)), 不分開; 接英文是和聲 (五眼球(five eyes)), 可以
    if (/[)）」』】"]/.test(a) || NO_TAIL.test(b) || b === '"') { out.set(i, (HAN.test(a) && /[(（]/.test(b) && !LATIN.test(text[i + 1]) ? 85 : 5) + tie); continue; }

    let cost: number;
    if (s > 0) cost = 40 - Math.min(s, 200) / 10;
    else if (LATIN.test(a) !== LATIN.test(b)) cost = 28;
    else if ((HAN.test(a) && KATA.test(b)) || (KATA.test(a) && HAN.test(b)) || edge.has(i)) cost = 34;
    else if (/(?:のに|けど|から|ので|たら|れば)$/.test(left) && !/^[はもねよさなかのとでにだ]/.test(right)) cost = 50;
    else if (word && (/^なん[てか]/.test(right) || /なんて$/.test(left))) cost = 60;
    else if (!word || (HIRA.test(word) && word.length < 2)) continue;                     // 語尾和助詞前面不斷
    else if (CLAUSE.test(left) || KATA.test(a) || (HIRA.test(a) && KATA.test(b))) cost = 50;
    else if (/(?:にも|には|とは|では)$/.test(left) && word.length > 1) cost = 55;
    else if (/\p{Script=Hiragana}[事時]$/u.test(left) && word.length > 1) cost = 45;       // 叱られる事|全部し終わる時
    else if (HIRA.test(a) && HAN.test(b)) { if (/[いきぎしちびみりえけげせねべめれ]$/.test(left) && SECOND.test(right)) continue; cost = s > -100 ? 62 : 74; }
    else if (s > -40) cost = 55; else if (HIRA.test(word)) continue; else cost = 160 - s / 10;

    if (CLAUSE.test(left)) cost -= 15; else if (/[はも]$/.test(left)) cost -= 8; else if (/[のな]$/.test(left)) cost += OPENING.test(right) ? 0 : 20;
    else if (/を$/.test(left)) cost += 10; else if (/と$/.test(left)) cost += /^[^と]{1,6}と/u.test(right) ? 25 : 6;                  // 俺と|君と 不分開
    if ((PRONOUN.test(right) && /[いうくぐすつぬぶむるただよねさか\p{Script=Katakana}ー]$/u.test(left)) || (OPENING.test(right) && HIRA.test(a))) cost -= 25;
    else if (/^(?:僕|ぼく|俺|私|君|きみ|貴方|あなた|誰)(?:ら|たち)?[はがも]/u.test(right) && !/[のな]$/.test(left)) cost -= 12;
    if (/^\d/.test(right) && a !== 'の') cost += 8;
    out.set(i, Math.max(cost, 1) + tie);
  }
  // 一塊比最窄的一行還長: 重複的照重複的分, 其他 (整串片假名先換成平假名再看) 在兩個字以上的詞前面分
  const cuts = [0, ...out.keys(), text.length];
  cuts.slice(1).forEach((end, k) => {
    const from = cuts[k], part = text.slice(from, end); if (widthOf(part) <= NARROW) return;
    const same = part.match(/^(.{3,}?)\1+/u)?.[1].length; if (same) { for (let i = same; i < part.length; i += same) if (part.startsWith(part.slice(0, same), i)) out.set(from + i, 60); return; }
    const soft = part.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)), start = wordsOf(part);
    for (let i = 2; i < part.length - 1; i++) {
      if (NO_HEAD.test(part[i]) || NO_TAIL.test(part[i - 1]) || inside.has(from + i) || (LATIN.test(part[i - 1]) && LATIN.test(part[i])) || /^(?:な(?:[いく]|かっ|きゃ|けれ)|て|しょう)/.test(part.slice(i))) continue;
      const s = sure(soft, i); if (s > 0 || (start.get(i) ?? '').length > 1) out.set(from + i, 120 - Math.max(-600, Math.min(s, 200)) / 10);
    }
  });
  return out;
}

/** 照這些位置分, 每一行多寬 */
const rowsOf = (text: string, at: number[]) => [0, ...at].map((from, k) => widthOf(text.slice(from, at[k])));
const longest = (text: string, at: number[]) => Math.max(...rowsOf(text, at));
/** 瀏覽器怎麼用這些位置: 放不下才換行 */
function fill(text: string, at: number[], width: number): number[] {
  const out: number[] = [], stops = [...at, text.length]; let from = 0;
  for (let k = 0; k + 1 < stops.length; k++) if (widthOf(text.slice(from, stops[k + 1])) > width + .001) out.push(from = stops[k]);
  return out;
}
/** text-wrap: balance: 行數不變, 寬度縮到最小 */
function balance(text: string, at: number[], width: number): number[] {
  for (let best = fill(text, at, width); ;) {
    const now = longest(text, best), less = fill(text, at, Math.min(now, width) - .01); if (less.length > best.length || longest(text, less) >= now) return best; best = less;
  }
}
/** 行數一樣、最長的一行也差不多的斷法有好幾種的時候, 每個瀏覽器挑的不一樣: 全部列出來 */
function alike(text: string, at: number[], width: number): number[][] {
  const best = balance(text, at, width), now = longest(text, best), most = Math.min(Math.max(now * 1.17, now + 1), width), out: number[][] = [];
  const go = (from: number, q: number[]) => { if (q.length < best.length) { for (const i of at) if (i > from) go(i, [...q, i]); } else if (longest(text, q) <= most) out.push(q); };
  go(0, []); return out.length ? out : [best];
}
/** 一種斷法的分數, 越小越好: 每個位置順不順、長短差多少、有沒有孤字、全形字中間的空格有沒有拿來換行、分成幾行 */
function rate(text: string, costs: Map<number, number>, at: number[]): number {
  const rows = rowsOf(text, at), least = Math.min(...rows), gaps = at.length ? [...text.matchAll(/(?<=[^\x00-\x7f]) (?=[^\x00-\x7f])/g)].filter(m => !at.includes(m.index + 1)).length : 0;
  return at.reduce((n, i) => n + costs.get(i)!, 0) + (Math.max(...rows) - least) * 4 + (least < 2.6 ? 80 : least < 3.6 ? 25 : 0) + gaps * 30 + at.length * 40;
}
/** 所有放得下的斷法 (最多比最少的多一行), 好的在前面 */
function plans(text: string, costs: Map<number, number>, width: number): number[][] {
  const out: number[][] = [], fits = (from: number, to?: number) => widthOf(text.slice(from, to)) <= width;
  const go = (from: number, at: number[]) => { if (fits(from)) out.push(at); if (at.length < 4) for (const i of costs.keys()) if (i > from && fits(from, i)) go(i, [...at, i]); };
  go(0, []); const least = Math.min(...out.map(a => a.length));
  return out.filter(a => a.length <= least + 1).map(at => ({ at, score: rate(text, costs, at) })).sort((a, b) => a.score - b.score).map(p => p.at);
}

/** 一句歌詞可以換行的位置 (第幾個字的前面), 由前往後; 負的只有比 360 窄的手機才用。
 *  同一組位置要給每一種寬度用, 所以一種一種加, 每次都照瀏覽器的做法全部重排一遍, 留總分最好的 */
export function lineBreaks(text: string): number[] {
  const costs = costsOf(text), widths: (readonly [number, number])[] = []; let at: number[] = [];
  const add = (on: (readonly [number, number])[]) => {
    const all = plans(text, costs, on.at(-1)![0]).slice(0, 60); let least = Infinity, pick = at; if (!all.length) return at;
    for (const plan of [[], ...all]) {
      const next = [...new Set([...at, ...plan])].sort((a, b) => a - b); let sum = 0;
      for (const [width, weight] of on) { const got = balance(text, next, width); sum += weight * (longest(text, got) > width + .001 ? 1e4 : (rate(text, costs, got) + Math.max(...alike(text, next, width).map(q => rate(text, costs, q)))) / 2); }
      if (sum < least - .01) { least = sum; pick = next; }
    }
    return pick;
  };
  for (const line of LINES) if (widthOf(text) > line[0]) { widths.push(line); at = add(widths); }
  return (widthOf(text) > NARROW ? add([[NARROW, 1]]) : at).map(i => at.includes(i) ? i : -i);
}

/** 分成幾行放進這個寬度, 挑最順的 (歌名用)。沒有詞組的邊界可以分就在詞跟詞中間 (クランベリー／ジャムをかけて); 怎麼分都放不下就是原來那一行 */
export function linesOf(text: string, width: number): string[] {
  const any = new Map([...wordsOf(text).keys()].filter(i => i).map(i => [i, 50])), at = plans(text, costsOf(text), width)[0] ?? plans(text, any, width)[0] ?? [];
  return [0, ...at].map((from, k) => text.slice(from, at[k]));
}
